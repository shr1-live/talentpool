using Microsoft.EntityFrameworkCore;
using TalentMatch.Api.Auth;
using TalentMatch.Api.Contracts;
using TalentMatch.Api.Data;
using TalentMatch.Api.Domain;
using TalentMatch.Api.Matching;
using TalentMatch.Api.Services;

namespace TalentMatch.Api.Endpoints;

/// <summary>Sales-only: requirements, ranking, notes, shortlists, interviews, talent pool and the dashboard.</summary>
public static class SalesEndpoints
{
    public static void MapSales(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api").RequireAuthorization().AddEndpointFilter(new RequireRole(Roles.Sales)).WithTags("Sales");

        // ---------------------------------------------------------------- requirements
        g.MapGet("/requirements", async (AppDbContext db, string? status, CancellationToken ct) =>
        {
            var reqs = await db.Requirements.AsNoTracking()
                .Where(r => r.Status == (status ?? "open"))
                .Include(r => r.Skills).ThenInclude(s => s.Skill).Include(r => r.Client).Include(r => r.Creator)
                .OrderByDescending(r => r.CreatedAt).Take(200).ToListAsync(ct);
            var ids = reqs.Select(r => r.Id).ToList();
            var top = await db.MatchScores.Where(m => ids.Contains(m.RequirementId) && m.Rank == 1).ToDictionaryAsync(m => m.RequirementId, m => (int)m.Total, ct);
            var notified = (await db.Notifications.Where(n => n.RequirementId != null && ids.Contains(n.RequirementId.Value) && n.Type == NotificationTypes.Match)
                .Select(n => n.RequirementId!.Value).Distinct().ToListAsync(ct)).ToHashSet();
            var withIv = (await db.Interviews.Where(i => ids.Contains(i.RequirementId) && i.Status != InterviewStatuses.Cancelled)
                .Select(i => i.RequirementId).Distinct().ToListAsync(ct)).ToHashSet();
            var shortCounts = await db.Shortlists.Where(s => ids.Contains(s.RequirementId)).GroupBy(s => s.RequirementId)
                .Select(x => new { x.Key, Count = x.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            return reqs.Select(r => r.ToDto(top.TryGetValue(r.Id, out var t) ? t : null, notified.Contains(r.Id), withIv.Contains(r.Id), shortCounts.GetValueOrDefault(r.Id))).ToArray();
        });

        g.MapGet("/requirements/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var r = await db.Requirements.AsNoTracking().Include(x => x.Skills).ThenInclude(s => s.Skill).Include(x => x.Client).Include(x => x.Creator)
                .FirstOrDefaultAsync(x => x.Id == id, ct);
            return r is null ? Results.NotFound() : Results.Ok(r.ToDto(null, false, false, 0));
        });

        g.MapPost("/requirements", async (CreateRequirementRequest req, CurrentUser cu, AppDbContext db, SkillCatalog catalog, RankingService ranking, CancellationToken ct) =>
        {
            var errors = new Dictionary<string, string[]>();
            if (string.IsNullOrWhiteSpace(req.Title)) errors["title"] = new[] { "Add a role title." };
            if (req.MustSkills is null || req.MustSkills.All(string.IsNullOrWhiteSpace)) errors["mustSkills"] = new[] { "Add at least one must-have skill." };
            if (req.HoursNeeded is < 1 or > 40) errors["hoursNeeded"] = new[] { "Hours per week must be between 1 and 40." };
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var me = await cu.GetAsync(ct);
            Client? client = null;
            if (!string.IsNullOrWhiteSpace(req.ClientName))
            {
                var name = req.ClientName.Trim();
                client = await db.Clients.FirstOrDefaultAsync(c => c.Name.ToLower() == name.ToLower(), ct);
                if (client is null) { client = new Client { Id = Guid.NewGuid(), Name = name }; db.Clients.Add(client); }
            }

            var must = await catalog.ResolveOrCreateAsync(db, req.MustSkills!, ct);
            var nice = (await catalog.ResolveOrCreateAsync(db, req.NiceSkills ?? Array.Empty<string>(), ct)).Except(must).ToList();
            // Skills mentioned in the job description but not listed are added as nice-to-have.
            var fromJd = (await catalog.ExtractAsync(req.Description ?? "", ct)).Select(e => e.Id).Except(must).Except(nice).ToList();

            var r = new Requirement
            {
                Id = Guid.NewGuid(), Title = req.Title.Trim(), ShortTitle = string.IsNullOrWhiteSpace(req.ShortTitle) ? Shorten(req.Title) : req.ShortTitle.Trim(),
                ClientId = client?.Id, Description = req.Description?.Trim() ?? "", MinExperience = req.MinExperience, HoursNeeded = (short)req.HoursNeeded,
                StartDate = req.StartDate, AutoNotify = req.AutoNotify, LearningCredit = req.LearningCredit, CreatedBy = me.Id,
                CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
            };
            r.Skills.AddRange(must.Select(id => new RequirementSkill { RequirementId = r.Id, SkillId = id, Kind = SkillKinds.Must }));
            r.Skills.AddRange(nice.Select(id => new RequirementSkill { RequirementId = r.Id, SkillId = id, Kind = SkillKinds.Nice }));
            r.Skills.AddRange(fromJd.Select(id => new RequirementSkill { RequirementId = r.Id, SkillId = id, Kind = SkillKinds.Nice, Source = "jd" }));
            db.Requirements.Add(r);
            db.ActivityLog.Add(new ActivityLog { ActorId = me.Id, RequirementId = r.Id, Message = $"Requirement posted: {r.Title}", CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);

            var loaded = (await ranking.LoadRequirementAsync(r.Id, ct))!;
            var ranked = await ranking.RankAndStoreAsync(loaded, await ranking.LoadCandidatesAsync(ct), ct);
            var notifiedCount = r.AutoNotify ? await ranking.AutoNotifyAsync(loaded, ranked, me, ct) : 0;

            var dto = (await db.Requirements.AsNoTracking().Include(x => x.Skills).ThenInclude(s => s.Skill).Include(x => x.Client).Include(x => x.Creator).FirstAsync(x => x.Id == r.Id, ct))
                .ToDto(ranked.FirstOrDefault()?.Total, notifiedCount > 0, false, 0);
            return Results.Created($"/api/requirements/{r.Id}", new CreateRequirementResult(dto, ranked.Count, notifiedCount));
        });

        g.MapPut("/requirements/{id:guid}/status", async (Guid id, StatusBody body, AppDbContext db, CancellationToken ct) =>
        {
            if (body.Status is not ("open" or "on_hold" or "closed")) return Results.BadRequest(new { error = "Status must be open, on_hold or closed." });
            var n = await db.Requirements.Where(r => r.Id == id).ExecuteUpdateAsync(s => s.SetProperty(r => r.Status, body.Status), ct);
            return n == 0 ? Results.NotFound() : Results.NoContent();
        });

        // ---------------------------------------------------------------- ranking
        g.MapGet("/requirements/{id:guid}/matches", async (Guid id, bool? learningCredit, bool? hideBooked, AppDbContext db, RankingService ranking, CancellationToken ct) =>
        {
            var r = await ranking.LoadRequirementAsync(id, ct);
            if (r is null) return Results.NotFound();
            var candidates = await ranking.LoadCandidatesAsync(ct);
            // Default settings refresh the cache; "what if" toggles from the UI don't overwrite it.
            var ranked = learningCredit is null || learningCredit == r.LearningCredit
                ? await ranking.RankAndStoreAsync(r, candidates, ct)
                : ranking.Rank(r, candidates, learningCredit);

            var shortlisted = (await db.Shortlists.Where(s => s.RequirementId == id).Select(s => s.ProfileId).ToListAsync(ct)).ToHashSet();
            var notified = (await db.Notifications.Where(n => n.RequirementId == id && (n.Type == NotificationTypes.Match || n.Type == NotificationTypes.Note)).Select(n => n.ProfileId).ToListAsync(ct)).ToHashSet();
            var interested = (await db.Interests.Where(i => i.RequirementId == id).Select(i => i.ProfileId).ToListAsync(ct)).ToHashSet();
            var byId = candidates.ToDictionary(c => c.Id);

            var list = new List<MatchDto>();
            foreach (var m in ranked.Where(x => hideBooked != true || x.FreeHours > 0))
                list.Add(await ranking.ToDtoAsync(m, byId[m.ProfileId], r, shortlisted, notified, interested, ct));
            return Results.Ok(list);
        });

        g.MapPost("/requirements/{id:guid}/notify", async (Guid id, NotifyRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var r = await db.Requirements.Include(x => x.Client).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null) return Results.NotFound();
            if (body.ProfileIds is null || body.ProfileIds.Length == 0) return Results.BadRequest(new { error = "Pick at least one person." });
            var me = await cu.GetAsync(ct);
            var text = string.IsNullOrWhiteSpace(body.Message)
                ? $"You're a strong match for {r.Title}. Have a look and tell us if you're interested."
                : body.Message.Trim();
            var sent = await notify.SendAsync(body.ProfileIds, NotificationTypes.Note, $"{me.FullName} thinks you'd fit {r.Title}", text, r.Id, null, me, ct);
            await notify.LogAsync(me.Id, r.Id, $"Tailored note sent to {sent} for {r.Title}", ct);
            return Results.Ok(new { sent });
        });

        // ---------------------------------------------------------------- shortlist
        g.MapGet("/requirements/{id:guid}/shortlist", async (Guid id, AppDbContext db, CancellationToken ct) =>
            (await db.Shortlists.AsNoTracking().Where(s => s.RequirementId == id).Include(s => s.Profile!).ThenInclude(p => p.Skills).ThenInclude(s => s.Skill)
                .OrderBy(s => s.CreatedAt).ToListAsync(ct)).Select(s => s.Profile!.ToPoolDto()).ToArray());

        g.MapPut("/requirements/{id:guid}/shortlist/{profileId:guid}", async (Guid id, Guid profileId, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            if (!await db.Requirements.AnyAsync(r => r.Id == id, ct) || !await db.Profiles.AnyAsync(p => p.Id == profileId, ct)) return Results.NotFound();
            if (await db.Shortlists.AnyAsync(s => s.RequirementId == id && s.ProfileId == profileId, ct)) return Results.NoContent();
            var me = await cu.GetAsync(ct);
            db.Shortlists.Add(new Shortlist { RequirementId = id, ProfileId = profileId, AddedBy = me.Id, CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);
            var name = await db.Profiles.Where(p => p.Id == profileId).Select(p => p.FullName).FirstAsync(ct);
            await notify.LogAsync(me.Id, id, $"{name} shortlisted", ct);
            return Results.NoContent();
        });

        g.MapDelete("/requirements/{id:guid}/shortlist/{profileId:guid}", async (Guid id, Guid profileId, AppDbContext db, CancellationToken ct) =>
        {
            await db.Shortlists.Where(s => s.RequirementId == id && s.ProfileId == profileId).ExecuteDeleteAsync(ct);
            return Results.NoContent();
        });

        // ---------------------------------------------------------------- interviews
        g.MapGet("/requirements/{id:guid}/interviews", async (Guid id, AppDbContext db, CancellationToken ct) =>
            (await InterviewQuery(db).Where(i => i.RequirementId == id).OrderBy(i => i.StartsAt).ToListAsync(ct)).Select(i => i.ToDto()).ToArray());

        g.MapPost("/requirements/{id:guid}/interviews", async (Guid id, ScheduleInterviewRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var r = await db.Requirements.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null) return Results.NotFound();
            if (body.Mode is not (InterviewModes.Group or InterviewModes.Individual)) return Results.BadRequest(new { error = "Mode must be group or individual." });
            if (body.StartsAt < DateTimeOffset.UtcNow.AddMinutes(-5)) return Results.BadRequest(new { error = "Pick a time in the future." });

            var people = body.ProfileIds is { Length: > 0 }
                ? body.ProfileIds.ToList()
                : await db.Shortlists.Where(s => s.RequirementId == id).OrderBy(s => s.CreatedAt).Select(s => s.ProfileId).ToListAsync(ct);
            if (people.Count == 0) return Results.BadRequest(new { error = "Shortlist at least one person first." });

            var me = await cu.GetAsync(ct);
            var duration = (short)Math.Clamp(body.DurationMinutes, 15, 240);
            var created = new List<Interview>();
            if (body.Mode == InterviewModes.Group)
            {
                created.Add(NewInterview(r, body, duration, body.StartsAt, me, people));
            }
            else
            {
                // one-to-one slots back to back
                for (var i = 0; i < people.Count; i++)
                    created.Add(NewInterview(r, body, duration, body.StartsAt.AddMinutes(i * duration), me, new[] { people[i] }));
            }
            db.Interviews.AddRange(created);
            await db.SaveChangesAsync(ct);

            foreach (var iv in created)
                await notify.SendAsync(iv.Participants.Select(p => p.ProfileId), NotificationTypes.Invite, "Interview invite: " + r.Title,
                    $"{iv.StartsAt:ddd d MMM, HH:mm} UTC, {iv.DurationMinutes} min, {(iv.Mode == InterviewModes.Group ? "group interview" : "one-to-one")}.", r.Id, iv.Id, me, ct);
            await notify.LogAsync(me.Id, r.Id, $"{(body.Mode == InterviewModes.Group ? "Group invite" : "Individual invites")} sent to {people.Count} for {r.Title}", ct);

            var ids = created.Select(c => c.Id).ToList();
            return Results.Ok((await InterviewQuery(db).Where(i => ids.Contains(i.Id)).ToListAsync(ct)).Select(i => i.ToDto()).ToArray());
        });

        g.MapPut("/interviews/{id:guid}/reschedule", async (Guid id, RescheduleRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var iv = await db.Interviews.Include(i => i.Participants).Include(i => i.Requirement).FirstOrDefaultAsync(i => i.Id == id, ct);
            if (iv is null) return Results.NotFound();
            if (body.StartsAt == iv.StartsAt) return Results.BadRequest(new { error = "Pick a different time to reschedule." });
            var me = await cu.GetAsync(ct);
            var was = iv.StartsAt;
            iv.PreviousStartsAt = was;
            iv.StartsAt = body.StartsAt.ToUniversalTime();
            iv.Status = InterviewStatuses.Rescheduled;
            iv.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);

            var ids = iv.Participants.Select(p => p.ProfileId).ToList();
            var reason = string.IsNullOrWhiteSpace(body.Reason) ? "" : $" Reason: {body.Reason.Trim()}";
            await notify.SendAsync(ids, NotificationTypes.Reschedule, "Interview rescheduled: " + iv.Requirement!.Title,
                $"Now {iv.StartsAt:ddd d MMM, HH:mm} UTC (was {was:ddd d MMM, HH:mm}).{reason}", iv.RequirementId, iv.Id, me, ct);
            await notify.PingAsync(ids, "interviews", ct);
            await notify.LogAsync(me.Id, iv.RequirementId, $"Interview rescheduled for {iv.Requirement.Title}: now {iv.StartsAt:ddd d MMM HH:mm} (was {was:ddd d MMM HH:mm})", ct);
            return Results.Ok((await InterviewQuery(db).FirstAsync(i => i.Id == id, ct)).ToDto());
        });

        g.MapPut("/interviews/{id:guid}/participants/{profileId:guid}", async (Guid id, Guid profileId, ParticipantUpdateRequest body, AppDbContext db, CancellationToken ct) =>
        {
            var p = await db.InterviewParticipants.FirstOrDefaultAsync(x => x.InterviewId == id && x.ProfileId == profileId, ct);
            if (p is null) return Results.NotFound();
            if (body.Attendance is not null)
            {
                if (body.Attendance is not (AttendanceStatus.Pending or AttendanceStatus.Appeared or AttendanceStatus.NoShow)) return Results.BadRequest();
                p.Attendance = body.Attendance;
            }
            if (body.Outcome is not null)
            {
                if (body.Outcome is not (Outcomes.Pending or Outcomes.Selected or Outcomes.Rejected)) return Results.BadRequest();
                p.Outcome = body.Outcome;
                if (body.Outcome != Outcomes.Pending) p.Attendance = AttendanceStatus.Appeared;
            }
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/interviews/{id:guid}", async (Guid id, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var iv = await db.Interviews.Include(i => i.Participants).Include(i => i.Requirement).FirstOrDefaultAsync(i => i.Id == id, ct);
            if (iv is null) return Results.NotFound();
            iv.Status = InterviewStatuses.Cancelled;
            await db.SaveChangesAsync(ct);
            var me = await cu.GetAsync(ct);
            await notify.SendAsync(iv.Participants.Select(p => p.ProfileId), NotificationTypes.System, "Interview cancelled: " + iv.Requirement!.Title,
                $"The interview on {iv.StartsAt:ddd d MMM, HH:mm} UTC is cancelled.", iv.RequirementId, iv.Id, me, ct);
            return Results.NoContent();
        });

        g.MapGet("/requirements/{id:guid}/activity", async (Guid id, AppDbContext db, CancellationToken ct) =>
            (await db.ActivityLog.AsNoTracking().Where(a => a.RequirementId == id).OrderByDescending(a => a.CreatedAt).Take(50).ToListAsync(ct))
                .Select(a => new ActivityDto(a.Message, a.CreatedAt)).ToArray());

        g.MapGet("/activity", async (AppDbContext db, CancellationToken ct) =>
            (await db.ActivityLog.AsNoTracking().OrderByDescending(a => a.CreatedAt).Take(30).ToListAsync(ct))
                .Select(a => new ActivityDto(a.Message, a.CreatedAt)).ToArray());

        // ---------------------------------------------------------------- talent pool, clients, dashboard
        g.MapGet("/profiles", async (string? q, string? skill, int? minFreeHours, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var query = db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate).Include(p => p.Skills).ThenInclude(s => s.Skill).AsQueryable();
            if (minFreeHours is { } free) query = query.Where(p => 40 - p.HoursBooked >= free);
            if (!string.IsNullOrWhiteSpace(skill) && await catalog.ResolveAsync(skill, ct) is { } s)
                query = query.Where(p => p.Skills.Any(ps => ps.SkillId == s.Id && ps.Kind == SkillKinds.Has));
            if (!string.IsNullOrWhiteSpace(q))
            {
                var term = q.Trim().ToLower();
                query = query.Where(p => p.FullName.ToLower().Contains(term) || (p.Title ?? "").ToLower().Contains(term)
                    || p.Skills.Any(ps => ps.Skill!.Name.ToLower().Contains(term)));
            }
            return (await query.OrderBy(p => p.HoursBooked).ThenBy(p => p.FullName).Take(500).ToListAsync(ct)).Select(p => p.ToPoolDto()).ToArray();
        });

        g.MapGet("/profiles/{id:guid}/resume-url", async (Guid id, AppDbContext db, ResumeService resumes, CancellationToken ct) =>
        {
            var path = await db.Profiles.Where(p => p.Id == id).Select(p => p.ResumePath).FirstOrDefaultAsync(ct);
            var url = await resumes.SignedUrlAsync(path, ct);
            return url is null ? Results.NotFound() : Results.Ok(new { url });
        });

        g.MapGet("/clients", async (AppDbContext db, CancellationToken ct) =>
            (await db.Clients.AsNoTracking().OrderBy(c => c.Name).ToListAsync(ct)).Select(c => new ClientDto(c.Id, c.Name, c.Location)).ToArray());

        g.MapGet("/dashboard", async (string? period, DashboardService dash, CancellationToken ct) => await dash.BuildAsync(period ?? "30d", ct));

        g.MapPost("/admin/recompute", async (AppDbContext db, RankingService ranking, CancellationToken ct) =>
        {
            var candidates = await ranking.LoadCandidatesAsync(ct);
            var ids = await db.Requirements.Where(r => r.Status == "open").Select(r => r.Id).ToListAsync(ct);
            foreach (var id in ids)
                await ranking.RankAndStoreAsync((await ranking.LoadRequirementAsync(id, ct))!, candidates, ct);
            return Results.Ok(new { requirements = ids.Count, candidates = candidates.Count });
        });
    }

    public sealed record StatusBody(string Status);

    private static IQueryable<Interview> InterviewQuery(AppDbContext db) => db.Interviews.AsNoTracking()
        .Include(i => i.Requirement!).ThenInclude(r => r.Client)
        .Include(i => i.Participants).ThenInclude(p => p.Profile);

    private static Interview NewInterview(Requirement r, ScheduleInterviewRequest body, short duration, DateTimeOffset start, Profile me, IEnumerable<Guid> people)
    {
        var iv = new Interview
        {
            Id = Guid.NewGuid(), RequirementId = r.Id, Mode = body.Mode, Title = body.Title ?? $"{r.Title}: technical round",
            StartsAt = start.ToUniversalTime(), DurationMinutes = duration, MeetingUrl = body.MeetingUrl, CreatedBy = me.Id,
            CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
        };
        iv.Participants.AddRange(people.Distinct().Select(p => new InterviewParticipant { InterviewId = iv.Id, ProfileId = p }));
        return iv;
    }

    private static string Shorten(string title) => title.Length <= 28 ? title.Trim() : title.Trim()[..28].TrimEnd() + "…";
}
