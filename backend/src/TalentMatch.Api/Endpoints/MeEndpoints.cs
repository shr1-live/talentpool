using Microsoft.EntityFrameworkCore;
using TalentMatch.Api.Auth;
using TalentMatch.Api.Contracts;
using TalentMatch.Api.Data;
using TalentMatch.Api.Domain;
using TalentMatch.Api.Matching;
using TalentMatch.Api.Services;

namespace TalentMatch.Api.Endpoints;

/// <summary>Everything about the signed-in person: profile, resume, opportunities, interviews, notifications.</summary>
public static class MeEndpoints
{
    public static void MapMe(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/me").RequireAuthorization().WithTags("Me");

        g.MapGet("", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
            (await LoadMeAsync(cu, db, ct)).ToDto());

        g.MapPut("/profile", async (UpdateProfileRequest req, CurrentUser cu, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var me = await LoadMeAsync(cu, db, ct, tracking: true);
            if (req.HoursBooked is < 0 or > 40) return Results.ValidationProblem(new Dictionary<string, string[]> { ["hoursBooked"] = new[] { "Must be between 0 and 40." } });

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
            await db.SaveChangesAsync(ct);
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
            return url is null ? Results.NotFound() : Results.Ok(new { url });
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
            // Group interviews show everyone; one-to-one interviews only show the person themself.
            return list.Select(i => i.Mode == InterviewModes.Individual
                ? i.ToDto() with { Participants = i.ToDto().Participants.Where(p => p.ProfileId == me.Id).ToArray() }
                : i.ToDto()).ToArray();
        });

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

    internal static async Task<Profile> LoadMeAsync(CurrentUser cu, AppDbContext db, CancellationToken ct, bool tracking = false, bool reload = false)
    {
        var id = (await cu.GetAsync(ct)).Id;
        if (reload) db.ChangeTracker.Clear();
        var q = db.Profiles.Include(p => p.Skills).ThenInclude(s => s.Skill).Where(p => p.Id == id);
        return await (tracking ? q : q.AsNoTracking()).FirstAsync(ct);
    }
}
