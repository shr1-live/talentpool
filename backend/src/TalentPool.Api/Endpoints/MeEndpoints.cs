using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Matching;
using TalentPool.Api.Services;

namespace TalentPool.Api.Endpoints;

/// <summary>Everything about the signed-in person: profile, resume, opportunities, interviews, notifications.</summary>
public static class MeEndpoints
{
    public static void MapMe(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/me").RequireAuthorization().WithTags("Me");

        g.MapGet("", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
            (await LoadMeAsync(cu, db, ct)).ToDto());

        g.MapPut("/profile", async (UpdateProfileRequest req, CurrentUser cu, AppDbContext db, SkillCatalog catalog, AvailabilityService availability, CancellationToken ct) =>
        {
            var me = await LoadMeAsync(cu, db, ct, tracking: true);
            var tooLong = new Dictionary<string, string[]>();
            if (req.FullName?.Trim().Length > Limits.Name) tooLong["fullName"] = new[] { $"Use at most {Limits.Name} characters." };
            foreach (var (key, value) in new[] { ("title", req.Title), ("location", req.Location), ("currentProject", req.CurrentProject), ("projectRole", req.ProjectRole) })
                if (value?.Trim().Length > Limits.Text) tooLong[key] = new[] { $"Use at most {Limits.Text} characters." };
            if ((req.Skills?.Length ?? 0) > 60 || (req.Learning?.Length ?? 0) > 60) tooLong["skills"] = new[] { "Use at most 60 skills." };
            if (req.YearsExperience is < 0 or > 50) tooLong["yearsExperience"] = new[] { "Must be between 0 and 50." };
            if (tooLong.Count > 0) return Results.ValidationProblem(tooLong);
            if (req.HoursBooked is < 0 or > 40) return Results.ValidationProblem(new Dictionary<string, string[]> { ["hoursBooked"] = new[] { "Must be between 0 and 40." } });
            DateOnly? endDate = null;
            if (req.ProjectEndDate is { Length: > 0 } raw)
            {
                if (!DateOnly.TryParseExact(raw, "yyyy-MM-dd", out var parsed))
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["projectEndDate"] = new[] { "Use a valid date." } });
                endDate = parsed;
            }

            var freeBefore = me.FreeHours();
            var openBefore = me.OpenToWork;
            var skillsBefore = me.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.SkillId).ToHashSet();

            if (req.FullName is { Length: > 0 }) me.FullName = req.FullName.Trim();
            if (req.Title is not null) me.Title = req.Title.Trim();
            if (req.YearsExperience is { } y) me.YearsExperience = Math.Clamp(y, 0, 50);
            if (req.Location is not null) me.Location = req.Location.Trim();
            if (req.CurrentProject is not null) me.CurrentProject = req.CurrentProject.Trim();
            if (req.ProjectRole is not null) me.ProjectRole = req.ProjectRole.Trim();
            if (req.HoursBooked is { } h) me.HoursBooked = (short)h;
            if (req.OpenToWork is { } o) me.OpenToWork = o;
            if (req.NotifyInApp is { } ia) me.NotifyInApp = ia;
            if (req.NotifyEmail is { } em) me.NotifyEmail = em;
            if (req.ProjectEndDate is not null) me.ProjectEndDate = endDate;
            if (req.ManagerId is not null || req.ProjectId is not null || !string.IsNullOrWhiteSpace(req.NewProjectName))
            {
                var linkError = await ProjectEndpoints.ApplyAsync(db, me, req.ManagerId, req.ProjectId, req.NewProjectName, me.Id, ct);
                if (linkError is not null) return Results.ValidationProblem(new Dictionary<string, string[]> { ["projectId"] = new[] { linkError } });
            }

            if (req.Skills is not null || req.Learning is not null)
            {
                var has = req.Skills is null ? me.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.SkillId).ToList() : await catalog.ResolveOrCreateAsync(db, req.Skills, ct);
                var learning = req.Learning is null ? me.Skills.Where(s => s.Kind == SkillKinds.Learning).Select(s => s.SkillId).ToList() : await catalog.ResolveOrCreateAsync(db, req.Learning, ct);
                learning = learning.Except(has).ToList(); // a skill you have isn't one you're learning
                // Diff instead of clear-and-add so EF never tracks two rows with the same key.
                var desired = has.Select(id => (Id: id, Kind: SkillKinds.Has))
                    .Concat(learning.Select(id => (Id: id, Kind: SkillKinds.Learning)))
                    .ToDictionary(x => x.Id, x => x.Kind);
                foreach (var gone in me.Skills.Where(s => !desired.ContainsKey(s.SkillId)).ToList())
                {
                    me.Skills.Remove(gone);
                    db.ProfileSkills.Remove(gone);
                }
                foreach (var kept in me.Skills) kept.Kind = desired[kept.SkillId];
                foreach (var (id, kind) in desired.Where(d => me.Skills.All(s => s.SkillId != d.Key)).Select(d => (d.Key, d.Value)).ToList())
                    me.Skills.Add(new ProfileSkill { ProfileId = me.Id, SkillId = id, Kind = kind, Source = "manual", CreatedAt = DateTimeOffset.UtcNow });
            }
            me.UpdatedAt = DateTimeOffset.UtcNow;
            me.TrackAvailability(me.UpdatedAt);
            await db.SaveChangesAsync(ct);

            // More free hours, back open to work, or new skills: tell Sales if this person now fits an open role.
            var gainedSkills = me.Skills.Any(s => s.Kind == SkillKinds.Has && !skillsBefore.Contains(s.SkillId));
            if (me.Role == Roles.Candidate && (me.FreeHours() > freeBefore || (me.OpenToWork && !openBefore) || gainedSkills))
                await availability.CheckAsync(me.Id, ct);
            return Results.Ok((await LoadMeAsync(cu, db, ct, reload: true)).ToDto());
        });

        g.MapPost("/resume", async (IFormFile file, CurrentUser cu, AppDbContext db, SkillCatalog catalog, ResumeService resumes, CancellationToken ct) =>
        {
            if (file.Length == 0 || file.Length > ResumeService.MaxBytes) return Results.BadRequest(new { error = "The file must be between 1 byte and 5 MB." });
            if (!ResumeService.IsAllowed(file.FileName)) return Results.BadRequest(new { error = "Upload a PDF, DOCX or TXT file." });

            using var ms = new MemoryStream();
            await file.CopyToAsync(ms, ct);
            var bytes = ms.ToArray();
            var text = ResumeService.ExtractText(bytes, file.FileName);
            var found = await catalog.ExtractAsync(text, ct);
            var years = SkillCatalog.ExtractYears(text);

            var me = await LoadMeAsync(cu, db, ct, tracking: true);
            me.ResumePath = await resumes.StoreAsync(me.Id, bytes, file.FileName, ct);
            me.ResumeFileName = Path.GetFileName(file.FileName);
            me.ResumeUpdatedAt = DateTimeOffset.UtcNow;
            if (years is { } y && me.YearsExperience == 0) me.YearsExperience = y;

            // Add new skills from the resume; never remove what the person entered by hand.
            var existing = me.Skills.Select(s => s.SkillId).ToHashSet();
            var added = found.Where(f => !existing.Contains(f.Id)).ToList();
            foreach (var f in added)
                me.Skills.Add(new ProfileSkill { ProfileId = me.Id, SkillId = f.Id, Kind = SkillKinds.Has, Source = "resume", CreatedAt = DateTimeOffset.UtcNow });
            me.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);

            var dto = (await LoadMeAsync(cu, db, ct, reload: true)).ToDto();
            return Results.Ok(new ResumeParseResult(me.ResumeFileName, found.Select(f => f.Name).ToArray(), added.Select(f => f.Name).ToArray(), years, dto));
        }).DisableAntiforgery();

        g.MapGet("/resume-url", async (CurrentUser cu, ResumeService resumes, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var url = await resumes.SignedUrlAsync(me.ResumePath, ct);
            return url is null ? Results.NotFound() : Results.Ok(new { url, fileName = me.ResumeFileName });
        });

        g.MapGet("/overview", async (CurrentUser cu, AppDbContext db, DashboardService dash, CancellationToken ct) =>
            await dash.CandidateAsync(await LoadMeAsync(cu, db, ct), ct));

        g.MapGet("/opportunities", async (CurrentUser cu, AppDbContext db, RankingService ranking, SkillCatalog catalog, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var reqs = await db.Requirements.AsNoTracking().Where(r => r.Status == "open")
                .Include(r => r.Skills).Include(r => r.Client).Include(r => r.Creator)
                .OrderByDescending(r => r.CreatedAt).Take(100).ToListAsync(ct);
            var candidates = await ranking.LoadCandidatesAsync(ct);
            var notes = await db.Notifications.AsNoTracking().Include(n => n.Sender)
                .Where(n => n.ProfileId == me.Id && n.RequirementId != null && (n.Type == NotificationTypes.Match || n.Type == NotificationTypes.Note))
                .OrderByDescending(n => n.CreatedAt).ToListAsync(ct);
            var interested = (await db.Interests.Where(i => i.ProfileId == me.Id).Select(i => i.RequirementId).ToListAsync(ct)).ToHashSet();

            var matched = new List<OpportunityDto>();
            var others = new List<OpportunityDto>();
            foreach (var r in reqs)
            {
                var ranked = ranking.Rank(r, candidates);
                var mine = ranked.FirstOrDefault(m => m.ProfileId == me.Id);
                if (mine is null)
                {
                    // switched off "open to new projects": still show the role, scored, without a rank
                    var self = candidates.FirstOrDefault(c => c.Id == me.Id);
                    if (self is null) continue;
                    mine = MatchingEngine.Score(RankingService.ToInput(self), RankingService.ToInput(r), ranking.Options) with { Rank = 0 };
                }
                var reqNotes = notes.Where(n => n.RequirementId == r.Id).ToList();
                var personal = reqNotes.FirstOrDefault(n => n.Type == NotificationTypes.Note);
                async Task<string[]> Names(IEnumerable<int> ids) { var l = new List<string>(); foreach (var id in ids) l.Add(await catalog.NameAsync(id, ct)); return l.ToArray(); }

                var dto = new OpportunityDto(r.Id, r.Title, r.Client?.Name, r.StartDate, r.HoursNeeded, r.Creator?.FullName, mine.Total, mine.Rank,
                    await Names(mine.MustHit), await Names(mine.NiceHit), await Names(mine.LearningHit), await Names(mine.Missing), mine.FreeHours,
                    personal?.Body, personal?.Sender?.FullName, interested.Contains(r.Id), r.CreatedAt);
                (reqNotes.Count > 0 ? matched : others).Add(dto);
            }
            return new OpportunitiesDto(matched.ToArray(), others.OrderByDescending(o => o.Score).ToArray());
        });

        g.MapPost("/opportunities/{requirementId:guid}/interest", async (Guid requirementId, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var req = await db.Requirements.FirstOrDefaultAsync(r => r.Id == requirementId, ct);
            if (req is null) return Results.NotFound();
            if (await db.Interests.AnyAsync(i => i.RequirementId == requirementId && i.ProfileId == me.Id, ct)) return Results.NoContent();

            db.Interests.Add(new Interest { RequirementId = requirementId, ProfileId = me.Id, CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);
            if (req.CreatedBy is { } owner)
                await notify.SendAsync(new[] { owner }, NotificationTypes.Interest, $"{me.FullName} is interested", req.Title, req.Id, null, me, ct);
            await notify.LogAsync(me.Id, req.Id, $"{me.FullName} is interested in {req.Title}", ct);
            return Results.NoContent();
        });

        g.MapGet("/interviews", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var list = await db.Interviews.AsNoTracking()
                .Where(i => i.Status != InterviewStatuses.Cancelled && i.Participants.Any(p => p.ProfileId == me.Id) && i.StartsAt >= DateTimeOffset.UtcNow.AddDays(-1))
                .Include(i => i.Requirement!).ThenInclude(r => r.Client)
                .Include(i => i.Participants).ThenInclude(p => p.Profile)
                .OrderBy(i => i.StartsAt).ToListAsync(ct);
            // Group interviews show everyone; one-to-one interviews only the person themself. No ratings or reasons.
            return list.Select(i => i.ToDto().ForCandidate(me.Id)).ToArray();
        });

        // Accept, decline (with a reason) or ask for another time. Sales is told unless it's a plain accept.
        g.MapPut("/interviews/{id:guid}/response", async (Guid id, RsvpRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            if (!RsvpStatus.Answers.Contains(body.Response)) return Results.BadRequest(new { error = "Answer accepted, declined or reschedule_requested." });
            if (body.Response != RsvpStatus.Accepted && (body.Reason is null || !RsvpStatus.Reasons.Contains(body.Reason)))
                return Results.BadRequest(new { error = "Pick a reason." });
            var me = await cu.GetAsync(ct);
            var p = await db.InterviewParticipants.Include(x => x.Interview!).ThenInclude(i => i.Requirement)
                .FirstOrDefaultAsync(x => x.InterviewId == id && x.ProfileId == me.Id, ct);
            if (p is null) return Results.NotFound();
            if (p.Interview!.Status == InterviewStatuses.Cancelled) return Results.BadRequest(new { error = "This interview was cancelled." });
            if (p.Interview.StartsAt < DateTimeOffset.UtcNow) return Results.BadRequest(new { error = "This interview has already started." });

            p.Rsvp = body.Response;
            p.RsvpReason = body.Response == RsvpStatus.Accepted ? null : body.Reason;
            p.RsvpAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);

            var iv = p.Interview;
            var reason = (body.Reason ?? "").Replace('_', ' ');
            var (title, text) = body.Response switch
            {
                RsvpStatus.Accepted => ($"Accepted: {me.FullName}", $"{iv.Requirement!.Title}, {iv.StartsAt:ddd d MMM, HH:mm} UTC."),
                RsvpStatus.Declined => ($"Declined: {me.FullName}", $"{iv.Requirement!.Title}, {iv.StartsAt:ddd d MMM, HH:mm} UTC. Reason: {reason}."),
                _ => ($"New time requested: {me.FullName}", $"{iv.Requirement!.Title}, {iv.StartsAt:ddd d MMM, HH:mm} UTC. Reason: {reason}."),
            };
            if (iv.CreatedBy is { } owner) await notify.SendAsync(new[] { owner }, NotificationTypes.Rsvp, title, text, iv.RequirementId, iv.Id, me, ct);
            await notify.LogAsync(me.Id, iv.RequirementId, $"{title} ({iv.Requirement!.Title})", ct);
            if (iv.CreatedBy is { } o2) await notify.PingAsync(new[] { o2 }, "interviews", ct);
            return Results.NoContent();
        });

        // Calendar file for one interview ("Add to calendar").
        g.MapGet("/interviews/{id:guid}/calendar", async (Guid id, CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var iv = await db.Interviews.AsNoTracking().Include(i => i.Requirement).Include(i => i.Participants)
                .FirstOrDefaultAsync(i => i.Id == id && i.Participants.Any(p => p.ProfileId == me.Id), ct);
            if (iv is null) return Results.NotFound();
            var organiser = await db.Profiles.Where(p => p.Id == iv.CreatedBy).Select(p => p.Email).FirstOrDefaultAsync(ct) ?? "no-reply@talentpool.local";
            var ics = Ics.For(iv, $"Interview: {iv.Requirement!.Title}", organiser, new[] { me.Email }, cancel: iv.Status == InterviewStatuses.Cancelled);
            return Results.File(System.Text.Encoding.UTF8.GetBytes(ics), "text/calendar", "interview.ics");
        });

        // Your own portfolio: profile, projects and interview history, without internal ratings or reasons.
        g.MapGet("/portfolio", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
            await PortfolioAsync(db, (await cu.GetAsync(ct)).Id, internalView: false, ct));

        g.MapGet("/notifications", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            return (await db.Notifications.AsNoTracking().Include(n => n.Sender)
                .Where(n => n.ProfileId == me.Id).OrderByDescending(n => n.CreatedAt).Take(50).ToListAsync(ct))
                .Select(n => n.ToDto()).ToArray();
        });

        g.MapPost("/notifications/read-all", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            await db.Notifications.Where(n => n.ProfileId == me.Id && n.ReadAt == null)
                .ExecuteUpdateAsync(s => s.SetProperty(n => n.ReadAt, DateTimeOffset.UtcNow), ct);
            return Results.NoContent();
        });
    }

    /// <summary>One person's portfolio. Sales sees ratings and reasons; the person themself doesn't.</summary>
    internal static async Task<PortfolioDto?> PortfolioAsync(AppDbContext db, Guid profileId, bool internalView, CancellationToken ct)
    {
        var p = await db.Profiles.AsNoTracking().Include(x => x.Skills).ThenInclude(s => s.Skill).FirstOrDefaultAsync(x => x.Id == profileId, ct);
        if (p is null) return null;
        var allocations = await db.Allocations.AsNoTracking().Where(a => a.ProfileId == profileId).OrderByDescending(a => a.StartDate)
            .Select(a => new AllocationDto(a.Id, a.Project, a.HoursPerWeek, a.StartDate, a.EndDate, a.CreatedAt)).ToArrayAsync(ct);
        var interviews = await db.InterviewParticipants.AsNoTracking()
            .Where(x => x.ProfileId == profileId && x.Interview!.Status != InterviewStatuses.Cancelled && x.Interview.StartsAt < DateTimeOffset.UtcNow)
            .OrderByDescending(x => x.Interview!.StartsAt).Take(30)
            .Select(x => new PortfolioInterviewDto(x.Interview!.StartsAt, x.Interview.Requirement!.Title,
                x.Interview.Requirement.Client != null ? x.Interview.Requirement.Client.Name : null, x.Interview.Round, x.Attendance, x.Outcome,
                internalView ? x.TechRating : null, internalView ? x.CommRating : null, internalView ? x.OutcomeReason : null))
            .ToArrayAsync(ct);
        return new PortfolioDto(p.ToDto(), allocations, interviews, interviews.Count(i => i.Attendance == AttendanceStatus.NoShow), DateTimeOffset.UtcNow);
    }

    internal static async Task<Profile> LoadMeAsync(CurrentUser cu, AppDbContext db, CancellationToken ct, bool tracking = false, bool reload = false)
    {
        var id = (await cu.GetAsync(ct)).Id;
        if (reload) db.ChangeTracker.Clear();
        var q = db.Profiles.Include(p => p.Skills).ThenInclude(s => s.Skill).Where(p => p.Id == id);
        return await (tracking ? q : q.AsNoTracking()).FirstAsync(ct);
    }
}
