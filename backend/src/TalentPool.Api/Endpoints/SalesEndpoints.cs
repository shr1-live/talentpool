using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Matching;
using TalentPool.Api.Services;

namespace TalentPool.Api.Endpoints;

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

        g.MapPost("/requirements", async (CreateRequirementRequest req, CurrentUser cu, AppDbContext db, SkillCatalog catalog, RankingService ranking, TeamsNotifier teams, CancellationToken ct) =>
        {
            var errors = Validate(req);
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var me = await cu.GetAsync(ct);
            var client = await FindOrCreateClientAsync(db, req.ClientName, ct);

            var r = new Requirement
            {
                Id = Guid.NewGuid(), Title = req.Title.Trim(), ShortTitle = string.IsNullOrWhiteSpace(req.ShortTitle) ? Shorten(req.Title) : req.ShortTitle.Trim(),
                ClientId = client?.Id, Description = req.Description?.Trim() ?? "", MinExperience = req.MinExperience, HoursNeeded = (short)req.HoursNeeded,
                StartDate = req.StartDate, AutoNotify = req.AutoNotify, LearningCredit = req.LearningCredit, CreatedBy = me.Id,
                CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
            };
            r.Skills.AddRange(await SkillRowsAsync(r.Id, req, catalog, db, ct));
            db.Requirements.Add(r);
            db.ActivityLog.Add(new ActivityLog { ActorId = me.Id, RequirementId = r.Id, Message = $"Requirement posted: {r.Title}", CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);

            var loaded = (await ranking.LoadRequirementAsync(r.Id, ct))!;
            var ranked = await ranking.RankAndStoreAsync(loaded, await ranking.LoadCandidatesAsync(ct), ct);
            var notifiedCount = r.AutoNotify ? await ranking.AutoNotifyAsync(loaded, ranked, me, ct) : 0;
            teams.Post($"New requirement: {r.Title}",
                $"{(loaded.Client?.Name is { } cn ? cn + ", " : "")}{r.HoursNeeded} h/week. {ranked.Count(m => m.Total >= 60)} strong matches; top {notifiedCount} notified. Posted by {me.FullName}.", "/sales/ranked");

            var dto = (await RequirementQuery(db).FirstAsync(x => x.Id == r.Id, ct)).ToDto(ranked.FirstOrDefault()?.Total, notifiedCount > 0, false, 0);
            return Results.Created($"/api/requirements/{r.Id}", new CreateRequirementResult(dto, ranked.Count, notifiedCount));
        }).AddEndpointFilter(new SalesPostsRequirements());

        g.MapPut("/requirements/{id:guid}/status", async (Guid id, StatusBody body, AppDbContext db, CancellationToken ct) =>
        {
            if (body.Status is not ("open" or "on_hold")) return Results.BadRequest(new { error = "Use open or on_hold here; close a requirement with POST /close." });
            var n = await db.Requirements.Where(r => r.Id == id && r.Status != "closed").ExecuteUpdateAsync(s => s.SetProperty(r => r.Status, body.Status), ct);
            return n == 0 ? Results.NotFound() : Results.NoContent();
        }).AddEndpointFilter(new SalesPostsRequirements());

        // Edit: same fields as posting. Re-ranks, and notifies anyone newly in the top N (once per person, as on create).
        g.MapPut("/requirements/{id:guid}", async (Guid id, CreateRequirementRequest req, CurrentUser cu, AppDbContext db, SkillCatalog catalog, RankingService ranking, CancellationToken ct) =>
        {
            var errors = Validate(req);
            if (errors.Count > 0) return Results.ValidationProblem(errors);
            var r = await db.Requirements.Include(x => x.Skills).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null) return Results.NotFound();
            if (r.Status == "closed") return Results.BadRequest(new { error = "Reopen the requirement before editing it." });
            var me = await cu.GetAsync(ct);

            r.Title = req.Title.Trim();
            r.ShortTitle = string.IsNullOrWhiteSpace(req.ShortTitle) ? Shorten(req.Title) : req.ShortTitle.Trim();
            r.ClientId = (await FindOrCreateClientAsync(db, req.ClientName, ct))?.Id;
            r.Description = req.Description?.Trim() ?? "";
            r.MinExperience = req.MinExperience;
            r.HoursNeeded = (short)req.HoursNeeded;
            r.StartDate = req.StartDate;
            r.AutoNotify = req.AutoNotify;
            r.LearningCredit = req.LearningCredit;
            r.UpdatedAt = DateTimeOffset.UtcNow;

            var desired = await SkillRowsAsync(r.Id, req, catalog, db, ct);
            foreach (var gone in r.Skills.Where(x => desired.All(d => d.SkillId != x.SkillId)).ToList()) { r.Skills.Remove(gone); db.RequirementSkills.Remove(gone); }
            foreach (var row in desired)
            {
                var have = r.Skills.FirstOrDefault(x => x.SkillId == row.SkillId);
                if (have is null) r.Skills.Add(row);
                else { have.Kind = row.Kind; have.Source = row.Source; }
            }
            db.ActivityLog.Add(new ActivityLog { ActorId = me.Id, RequirementId = r.Id, Message = $"Requirement edited: {r.Title}", CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);

            var loaded = (await ranking.LoadRequirementAsync(r.Id, ct))!;
            var ranked = await ranking.RankAndStoreAsync(loaded, await ranking.LoadCandidatesAsync(ct), ct);
            var notifiedCount = r.AutoNotify && r.Status == "open" ? await ranking.AutoNotifyAsync(loaded, ranked, me, ct) : 0;
            var dto = (await RequirementQuery(db).FirstAsync(x => x.Id == r.Id, ct)).ToDto(ranked.FirstOrDefault()?.Total, notifiedCount > 0, false, 0);
            return Results.Ok(new CreateRequirementResult(dto, ranked.Count, notifiedCount));
        }).AddEndpointFilter(new SalesPostsRequirements());

        // Close with a reason. Everyone still in the pipeline who wasn't selected is released and told.
        g.MapPost("/requirements/{id:guid}/close", async (Guid id, CloseRequirementRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, MicrosoftGraph graph, CancellationToken ct) =>
        {
            if (!ClosedReasons.All.Contains(body.Reason)) return Results.BadRequest(new { error = "Reason must be filled, cancelled or no_candidates." });
            var r = await db.Requirements.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null) return Results.NotFound();
            var me = await cu.GetAsync(ct);
            var now = DateTimeOffset.UtcNow;
            r.Status = "closed";
            r.ClosedReason = body.Reason;
            r.ClosedAt = now;
            r.UpdatedAt = now;

            var release = await db.Shortlists.Where(s => s.RequirementId == id && (s.Stage == PipelineStages.Shortlisted || s.Stage == PipelineStages.Interview)).ToListAsync(ct);
            foreach (var s in release) { s.Stage = PipelineStages.Released; s.StageChangedAt = now; }
            // Pending results on this role become "not selected: role closed"; upcoming interviews are cancelled.
            var pending = await db.InterviewParticipants.Where(p => p.Interview!.RequirementId == id && p.Outcome == Outcomes.Pending).ToListAsync(ct);
            foreach (var p in pending) { p.Outcome = Outcomes.Rejected; p.OutcomeReason = "role_closed"; p.FeedbackAt = now; p.FeedbackBy = me.Id; }
            var outlook = await db.Interviews.Where(i => i.RequirementId == id && i.StartsAt > now && i.Status != InterviewStatuses.Cancelled && i.GraphEventId != null).Select(i => i.GraphEventId!).ToListAsync(ct);
            await db.Interviews.Where(i => i.RequirementId == id && i.StartsAt > now && i.Status != InterviewStatuses.Cancelled)
                .ExecuteUpdateAsync(x => x.SetProperty(i => i.Status, InterviewStatuses.Cancelled).SetProperty(i => i.IcalSequence, i => i.IcalSequence + 1), ct);
            db.ActivityLog.Add(new ActivityLog { ActorId = me.Id, RequirementId = id, Message = $"Requirement closed ({body.Reason.Replace('_', ' ')}): {r.Title}", CreatedAt = now });
            await db.SaveChangesAsync(ct);

            foreach (var ev in outlook) await graph.CancelAsync(ev, "This requirement is closed.", ct);
            if (release.Count > 0)
                await notify.SendAsync(release.Select(s => s.ProfileId), NotificationTypes.Closed, $"{r.Title} is now closed",
                    "Thanks for your time on this one. You're back in the pool for new roles.", r.Id, null, me, ct);
            await notify.PingAsync(release.Select(s => s.ProfileId), "interviews", ct);
            return Results.Ok(new CloseRequirementResult(release.Count));
        }).AddEndpointFilter(new SalesPostsRequirements());

        g.MapPost("/requirements/{id:guid}/reopen", async (Guid id, CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var r = await db.Requirements.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null) return Results.NotFound();
            if (r.Status != "closed") return Results.NoContent();
            var me = await cu.GetAsync(ct);
            r.Status = "open";
            r.ClosedReason = null;
            r.ClosedAt = null;
            r.UpdatedAt = DateTimeOffset.UtcNow;
            db.ActivityLog.Add(new ActivityLog { ActorId = me.Id, RequirementId = id, Message = $"Requirement reopened: {r.Title}", CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).AddEndpointFilter(new SalesPostsRequirements());

        // ---------------------------------------------------------------- ranking
        g.MapGet("/requirements/{id:guid}/matches", async (Guid id, bool? learningCredit, bool? hideBooked, int? top, AppDbContext db, RankingService ranking, CancellationToken ct) =>
        {
            var r = await ranking.LoadRequirementAsync(id, ct);
            if (r is null) return Results.NotFound();
            var candidates = await ranking.LoadCandidatesAsync(ct);
            // Ranking in memory is cheap; rewriting match_scores is not. Store only when a profile or the requirement
            // changed since the last stored ranking, so many Sales people opening the page don't each rewrite 300 rows.
            // "What if" toggles from the UI never overwrite the cache.
            IReadOnlyList<Matching.MatchResult> ranked;
            if (learningCredit is null || learningCredit == r.LearningCredit)
            {
                var computedAt = await db.MatchScores.Where(m => m.RequirementId == id).MaxAsync(m => (DateTimeOffset?)m.ComputedAt, ct);
                var changedAt = new[] { r.UpdatedAt, candidates.Count > 0 ? candidates.Max(c => c.UpdatedAt) : r.UpdatedAt }.Max();
                var storedCount = computedAt is null ? 0 : await db.MatchScores.CountAsync(m => m.RequirementId == id, ct);
                ranked = computedAt is null || computedAt < changedAt || storedCount != candidates.Count
                    ? await ranking.RankAndStoreAsync(r, candidates, ct)
                    : ranking.Rank(r, candidates);
            }
            else ranked = ranking.Rank(r, candidates, learningCredit);

            var shortlisted = (await db.Shortlists.Where(s => s.RequirementId == id).Select(s => s.ProfileId).ToListAsync(ct)).ToHashSet();
            var notified = (await db.Notifications.Where(n => n.RequirementId == id && (n.Type == NotificationTypes.Match || n.Type == NotificationTypes.Note)).Select(n => n.ProfileId).ToListAsync(ct)).ToHashSet();
            var interested = (await db.Interests.Where(i => i.RequirementId == id).Select(i => i.ProfileId).ToListAsync(ct)).ToHashSet();
            var byId = candidates.ToDictionary(c => c.Id);

            var list = new List<MatchDto>();
            foreach (var m in ranked.Where(x => hideBooked != true || x.FreeHours > 0).Take(top is > 0 ? top.Value : int.MaxValue))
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
        // People still in play (shortlisted or interviewing); the full history is in /pipeline.
        g.MapGet("/requirements/{id:guid}/shortlist", async (Guid id, AppDbContext db, CancellationToken ct) =>
            (await db.Shortlists.AsNoTracking().Where(s => s.RequirementId == id && (s.Stage == PipelineStages.Shortlisted || s.Stage == PipelineStages.Interview))
                .Include(s => s.Profile!).ThenInclude(p => p.Skills).ThenInclude(s => s.Skill)
                .OrderBy(s => s.CreatedAt).ToListAsync(ct)).Select(s => s.Profile!.ToPoolDto()).ToArray());

        g.MapGet("/requirements/{id:guid}/pipeline", async (Guid id, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var rows = await db.Shortlists.AsNoTracking().Where(s => s.RequirementId == id).Include(s => s.Profile).OrderBy(s => s.CreatedAt).ToListAsync(ct);
            var scores = await db.MatchScores.AsNoTracking().Where(m => m.RequirementId == id).ToDictionaryAsync(m => m.ProfileId, m => (int)m.Total, ct);
            var resumeRows = await db.Resumes.AsNoTracking().Where(r => r.RequirementId == id).Select(r => new { r.ProfileId, r.Data }).ToListAsync(ct);
            var withResume = resumeRows.Select(r => r.ProfileId).ToHashSet();
            var target = resumeRows.Count > 0 ? await ResumeEndpoints.TargetAsync(db, catalog, id, ct) : null;
            var resumeScore = resumeRows.ToDictionary(r => r.ProfileId, r =>
            {
                using var j = System.Text.Json.JsonDocument.Parse(r.Data);
                return target is null ? (int?)null : ResumeKeywords.Score(j.RootElement, target.Keywords);
            });
            var parts = await db.InterviewParticipants.AsNoTracking()
                .Where(p => p.Interview!.RequirementId == id && p.Interview.Status != InterviewStatuses.Cancelled)
                .Select(p => new { p.ProfileId, p.Rsvp, p.Outcome, p.TechRating, p.CommRating, p.Interview!.Round, p.Interview.StartsAt })
                .ToListAsync(ct);
            return rows.Select(s =>
            {
                var last = parts.Where(p => p.ProfileId == s.ProfileId).OrderByDescending(p => p.Round).ThenByDescending(p => p.StartsAt).FirstOrDefault();
                return new PipelineEntryDto(s.ProfileId, s.Profile!.FullName, s.Profile.Title, s.Profile.AvatarHue, s.Stage, s.StageChangedAt,
                    scores.TryGetValue(s.ProfileId, out var sc) ? sc : null, s.Profile.FreeHours(),
                    last?.Rsvp, last?.Outcome, last?.Round, last?.TechRating, last?.CommRating, withResume.Contains(s.ProfileId), resumeScore.GetValueOrDefault(s.ProfileId));
            }).ToArray();
        });

        // Manual moves. "Joined" only happens through /allocate, so booked hours stay right.
        g.MapPut("/requirements/{id:guid}/pipeline/{profileId:guid}", async (Guid id, Guid profileId, PipelineMoveRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            if (body.Stage is not (PipelineStages.Shortlisted or PipelineStages.Interview or PipelineStages.Selected or PipelineStages.Released))
                return Results.BadRequest(new { error = "Move to shortlisted, interview, selected or released. Use Allocate to mark someone as joined." });
            var s = await db.Shortlists.Include(x => x.Profile).FirstOrDefaultAsync(x => x.RequirementId == id && x.ProfileId == profileId, ct);
            if (s is null) return Results.NotFound();
            if (s.Stage == body.Stage) return Results.NoContent();
            var me = await cu.GetAsync(ct);
            s.Stage = body.Stage;
            s.StageChangedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            await notify.LogAsync(me.Id, id, $"{s.Profile!.FullName} moved to {body.Stage}", ct);
            return Results.NoContent();
        });

        g.MapPut("/requirements/{id:guid}/shortlist/{profileId:guid}", async (Guid id, Guid profileId, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            if (!await db.Requirements.AnyAsync(r => r.Id == id, ct)) return Results.NotFound();
            var role = await db.Profiles.Where(p => p.Id == profileId).Select(p => p.Role).FirstOrDefaultAsync(ct);
            if (role is null) return Results.NotFound();
            if (role != Roles.Candidate) return Results.BadRequest(new { error = "Only candidates can be shortlisted." });
            var existing = await db.Shortlists.FirstOrDefaultAsync(s => s.RequirementId == id && s.ProfileId == profileId, ct);
            if (existing is not null)
            {
                // Shortlisting a released person again puts them back in the pipeline.
                if (existing.Stage == PipelineStages.Released) { existing.Stage = PipelineStages.Shortlisted; existing.StageChangedAt = DateTimeOffset.UtcNow; await db.SaveChangesAsync(ct); }
                return Results.NoContent();
            }
            var me = await cu.GetAsync(ct);
            db.Shortlists.Add(new Shortlist { RequirementId = id, ProfileId = profileId, AddedBy = me.Id, Stage = PipelineStages.Shortlisted, StageChangedAt = DateTimeOffset.UtcNow, CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);
            var name = await db.Profiles.Where(p => p.Id == profileId).Select(p => p.FullName).FirstAsync(ct);
            await notify.LogAsync(me.Id, id, $"{name} shortlisted", ct);
            return Results.NoContent();
        });

        g.MapDelete("/requirements/{id:guid}/shortlist/{profileId:guid}", async (Guid id, Guid profileId, AppDbContext db, CancellationToken ct) =>
        {
            // Someone who has been interviewed stays in the history as "released"; otherwise the row goes.
            var interviewed = await db.InterviewParticipants.AnyAsync(p => p.ProfileId == profileId && p.Interview!.RequirementId == id, ct);
            if (interviewed)
                await db.Shortlists.Where(s => s.RequirementId == id && s.ProfileId == profileId)
                    .ExecuteUpdateAsync(x => x.SetProperty(s => s.Stage, PipelineStages.Released).SetProperty(s => s.StageChangedAt, DateTimeOffset.UtcNow), ct);
            else
                await db.Shortlists.Where(s => s.RequirementId == id && s.ProfileId == profileId).ExecuteDeleteAsync(ct);
            return Results.NoContent();
        });

        // ---------------------------------------------------------------- interviews
        g.MapGet("/requirements/{id:guid}/interviews", async (Guid id, AppDbContext db, CancellationToken ct) =>
            (await InterviewQuery(db).Where(i => i.RequirementId == id).OrderBy(i => i.StartsAt).ToListAsync(ct)).Select(i => i.ToDto()).ToArray());

        // Overlapping interviews for these people (used by the form to warn before sending).
        g.MapGet("/interviews/clashes", async (string profileIds, DateTimeOffset startsAt, int? durationMinutes, Guid? ignoreInterviewId, AppDbContext db, CancellationToken ct) =>
        {
            var ids = profileIds.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(x => Guid.TryParse(x, out var g) ? g : Guid.Empty).Where(g => g != Guid.Empty).ToList();
            return await FindClashesAsync(db, ids, startsAt, durationMinutes ?? 45, ignoreInterviewId, ct);
        });

        g.MapGet("/interviews/feedback-due", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var list = await InterviewQuery(db)
                .Where(i => i.Status != InterviewStatuses.Cancelled && i.StartsAt < now
                            && i.Participants.Any(p => p.Outcome == Outcomes.Pending && p.Rsvp != RsvpStatus.Declined))
                .OrderBy(i => i.StartsAt).Take(50).ToListAsync(ct);
            return list.Where(i => i.EndsAt < now).Select(i => new FeedbackDueDto(i.Id, i.RequirementId, i.Requirement?.Title ?? "", i.StartsAt, i.Round,
                i.Participants.Where(p => p.Outcome == Outcomes.Pending && p.Rsvp != RsvpStatus.Declined).Select(p => p.ToDto()).ToArray())).ToArray();
        });

        g.MapPost("/requirements/{id:guid}/interviews", async (Guid id, ScheduleInterviewRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, MicrosoftGraph graph, CancellationToken ct) =>
        {
            var r = await db.Requirements.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null) return Results.NotFound();
            if (body.Mode is not (InterviewModes.Group or InterviewModes.Individual)) return Results.BadRequest(new { error = "Mode must be group or individual." });
            if (body.StartsAt < DateTimeOffset.UtcNow.AddMinutes(-5)) return Results.BadRequest(new { error = "Pick a time in the future." });
            if (body.StartsAt > DateTimeOffset.UtcNow.AddYears(1)) return Results.BadRequest(new { error = "Pick a time within the next year." });
            if (!string.IsNullOrWhiteSpace(body.MeetingUrl) && (body.MeetingUrl.Length > 2000 || !Uri.TryCreate(body.MeetingUrl.Trim(), UriKind.Absolute, out var link) || link.Scheme != Uri.UriSchemeHttps))
                return Results.BadRequest(new { error = "The meeting link must be a full https:// address." });

            var people = body.ProfileIds is { Length: > 0 }
                ? body.ProfileIds.Distinct().ToList()
                : await db.Shortlists.Where(s => s.RequirementId == id && (s.Stage == PipelineStages.Shortlisted || s.Stage == PipelineStages.Interview)).OrderBy(s => s.CreatedAt).Select(s => s.ProfileId).ToListAsync(ct);
            if (people.Count == 0) return Results.BadRequest(new { error = "Shortlist at least one person first." });
            if (r.Status == "closed") return Results.BadRequest(new { error = "This requirement is closed." });
            if (people.Count > 50) return Results.BadRequest(new { error = "Invite at most 50 people at a time." });
            if (await db.Profiles.CountAsync(p => people.Contains(p.Id) && p.Role == Roles.Candidate && p.Active, ct) != people.Count)
                return Results.BadRequest(new { error = "Someone on that list is no longer in the talent pool. Refresh and try again." });

            var me = await cu.GetAsync(ct);
            var duration = (short)Math.Clamp(body.DurationMinutes, 15, 240);
            var span = body.Mode == InterviewModes.Group ? duration : duration * people.Count;
            if (!body.AllowClash)
            {
                var clashes = await FindClashesAsync(db, people, body.StartsAt, span, null, ct);
                if (clashes.Length > 0)
                    return Results.Conflict(new { error = $"{string.Join(", ", clashes.Select(c => c.Name).Distinct())} already {(clashes.Length == 1 ? "has an interview" : "have interviews")} at that time.", clashes });
            }
            // Round = one more than the latest round these people had for this role.
            var round = (short)(1 + (await db.InterviewParticipants
                .Where(p => people.Contains(p.ProfileId) && p.Interview!.RequirementId == id && p.Interview.Status != InterviewStatuses.Cancelled)
                .Select(p => (int?)p.Interview!.Round).MaxAsync(ct) ?? 0));
            var created = new List<Interview>();
            if (body.Mode == InterviewModes.Group)
            {
                created.Add(NewInterview(r, body, duration, body.StartsAt, me, people, round));
            }
            else
            {
                // one-to-one slots back to back
                for (var i = 0; i < people.Count; i++)
                    created.Add(NewInterview(r, body, duration, body.StartsAt.AddMinutes(i * duration), me, new[] { people[i] }, round));
            }
            db.Interviews.AddRange(created);
            await MoveStageAsync(db, id, people, PipelineStages.Interview, me.Id, ct);
            await db.SaveChangesAsync(ct);

            // Microsoft 365: an Outlook event per interview (Outlook sends the invites), with a Teams link when none was given.
            if (graph.Enabled)
            {
                var emails = await db.Profiles.Where(p => people.Contains(p.Id)).Select(p => new { p.Id, p.Email, p.FullName }).ToListAsync(ct);
                foreach (var iv in created)
                {
                    var who = emails.Where(e => iv.Participants.Any(p => p.ProfileId == e.Id)).Select(e => (e.Email, e.FullName)).Append((me.Email, me.FullName));
                    var ev = await graph.CreateAsync(iv, $"Interview: {r.Title}{(round > 1 ? $" (round {round})" : "")}",
                        $"Interview for {r.Title}. Accept or decline in TalentPool too, so Sales can see it.", who, ct);
                    if (ev is null) continue;
                    iv.GraphEventId = ev.Id;
                    if (string.IsNullOrWhiteSpace(iv.MeetingUrl) && ev.JoinUrl is not null) iv.MeetingUrl = ev.JoinUrl;
                }
                await db.SaveChangesAsync(ct);
            }

            foreach (var iv in created)
                await notify.SendAsync(iv.Participants.Select(p => p.ProfileId), NotificationTypes.Invite, $"Interview invite: {r.Title}{(round > 1 ? $" (round {round})" : "")}",
                    $"{iv.StartsAt:ddd d MMM, HH:mm} UTC, {iv.DurationMinutes} min, {(iv.Mode == InterviewModes.Group ? "group interview" : "one-to-one")}. Please accept or decline in TalentPool.",
                    r.Id, iv.Id, me, ct, ics: iv.GraphEventId is null ? person => Ics.For(iv, $"Interview: {r.Title}", me.Email, new[] { person.Email }) : null);
            await notify.LogAsync(me.Id, r.Id, $"{(body.Mode == InterviewModes.Group ? "Group invite" : "Individual invites")} sent to {people.Count} for {r.Title}", ct);

            var ids = created.Select(c => c.Id).ToList();
            return Results.Ok((await InterviewQuery(db).Where(i => ids.Contains(i.Id)).ToListAsync(ct)).Select(i => i.ToDto()).ToArray());
        });

        g.MapPut("/interviews/{id:guid}/reschedule", async (Guid id, RescheduleRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, MicrosoftGraph graph, CancellationToken ct) =>
        {
            var iv = await db.Interviews.Include(i => i.Participants).Include(i => i.Requirement).FirstOrDefaultAsync(i => i.Id == id, ct);
            if (iv is null) return Results.NotFound();
            if (iv.Status is InterviewStatuses.Cancelled or InterviewStatuses.Completed) return Results.BadRequest(new { error = $"This interview is {iv.Status}. Schedule a new one instead." });
            if (body.StartsAt < DateTimeOffset.UtcNow.AddMinutes(-5)) return Results.BadRequest(new { error = "Pick a time in the future." });
            if (body.StartsAt > DateTimeOffset.UtcNow.AddYears(1)) return Results.BadRequest(new { error = "Pick a time within the next year." });
            if (body.StartsAt == iv.StartsAt) return Results.BadRequest(new { error = "Pick a different time to reschedule." });
            var me = await cu.GetAsync(ct);
            var was = iv.StartsAt;
            iv.PreviousStartsAt = was;
            iv.StartsAt = body.StartsAt.ToUniversalTime();
            iv.Status = InterviewStatuses.Rescheduled;
            iv.UpdatedAt = DateTimeOffset.UtcNow;
            iv.IcalSequence++;
            iv.Reminded24hAt = null;
            iv.Reminded1hAt = null;
            // A new time needs a new answer, except from people who already declined the role.
            foreach (var p in iv.Participants.Where(p => p.Rsvp != RsvpStatus.Declined)) { p.Rsvp = RsvpStatus.Pending; p.RsvpReason = null; p.RsvpAt = null; }
            await db.SaveChangesAsync(ct);
            if (iv.GraphEventId is not null) await graph.MoveAsync(iv.GraphEventId, iv.StartsAt, iv.DurationMinutes, ct);

            var ids = iv.Participants.Select(p => p.ProfileId).ToList();
            var reason = string.IsNullOrWhiteSpace(body.Reason) ? "" : $" Reason: {body.Reason.Trim()}";
            await notify.SendAsync(ids, NotificationTypes.Reschedule, "Interview rescheduled: " + iv.Requirement!.Title,
                $"Now {iv.StartsAt:ddd d MMM, HH:mm} UTC (was {was:ddd d MMM, HH:mm}).{reason}", iv.RequirementId, iv.Id, me, ct,
                ics: iv.GraphEventId is null ? person => Ics.For(iv, $"Interview: {iv.Requirement.Title}", me.Email, new[] { person.Email }) : null);
            await notify.PingAsync(ids, "interviews", ct);
            await notify.LogAsync(me.Id, iv.RequirementId, $"Interview rescheduled for {iv.Requirement.Title}: now {iv.StartsAt:ddd d MMM HH:mm} (was {was:ddd d MMM HH:mm})", ct);
            return Results.Ok((await InterviewQuery(db).FirstAsync(i => i.Id == id, ct)).ToDto());
        });

        // Feedback after the interview: attendance, ratings and the outcome. The candidate is told the result
        // (never the ratings or reason), and the pipeline stage follows the outcome.
        g.MapPut("/interviews/{id:guid}/participants/{profileId:guid}", async (Guid id, Guid profileId, ParticipantUpdateRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var p = await db.InterviewParticipants.Include(x => x.Interview!).ThenInclude(i => i.Requirement).Include(x => x.Interview!.Participants)
                .FirstOrDefaultAsync(x => x.InterviewId == id && x.ProfileId == profileId, ct);
            if (p is null) return Results.NotFound();
            var errors = new Dictionary<string, string[]>();
            if (body.Attendance is not null && body.Attendance is not (AttendanceStatus.Pending or AttendanceStatus.Appeared or AttendanceStatus.NoShow)) errors["attendance"] = new[] { "Unknown attendance value." };
            if (body.Outcome is not null && !Outcomes.All.Contains(body.Outcome)) errors["outcome"] = new[] { "Unknown outcome." };
            if (body.Outcome == Outcomes.Rejected && body.OutcomeReason is null && p.OutcomeReason is null) errors["outcomeReason"] = new[] { "Pick a reason." };
            if (body.OutcomeReason is not null && !OutcomeReasons.All.Contains(body.OutcomeReason)) errors["outcomeReason"] = new[] { "Unknown reason." };
            if (body.TechRating is < 1 or > 5) errors["techRating"] = new[] { "Rate from 1 to 5." };
            if (body.CommRating is < 1 or > 5) errors["commRating"] = new[] { "Rate from 1 to 5." };
            if (body.Attendance == AttendanceStatus.NoShow && body.Outcome is not (null or Outcomes.Pending or Outcomes.Rejected)) errors["outcome"] = new[] { "A no-show can't be selected." };
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var me = await cu.GetAsync(ct);
            var now = DateTimeOffset.UtcNow;
            var before = p.Outcome;
            if (body.Attendance is not null) p.Attendance = body.Attendance;
            if (body.TechRating is { } t) p.TechRating = (short)t;
            if (body.CommRating is { } c) p.CommRating = (short)c;
            if (body.Outcome is not null)
            {
                p.Outcome = body.Outcome;
                p.OutcomeReason = body.Outcome == Outcomes.Rejected ? body.OutcomeReason ?? p.OutcomeReason : null;
                if (body.Outcome is not Outcomes.Pending && p.Attendance == AttendanceStatus.Pending) p.Attendance = AttendanceStatus.Appeared;
            }
            p.FeedbackAt = now;
            p.FeedbackBy = me.Id;
            var iv = p.Interview!;
            if (iv.StartsAt <= now && iv.Participants.All(x => x.Outcome != Outcomes.Pending || x.Rsvp == RsvpStatus.Declined)) iv.Status = InterviewStatuses.Completed;

            var stage = p.Outcome switch
            {
                Outcomes.Selected => PipelineStages.Selected,
                Outcomes.Rejected => PipelineStages.Released,
                Outcomes.NextRound or Outcomes.OnHold => PipelineStages.Interview,
                _ => null,
            };
            if (stage is not null) await MoveStageAsync(db, iv.RequirementId, new[] { profileId }, stage, me.Id, ct);
            await db.SaveChangesAsync(ct);

            if (p.Outcome != before)
            {
                var role = iv.Requirement!.Title;
                (string Title, string Body)? message = p.Outcome switch
                {
                    Outcomes.Selected => ($"Selected: {role}", "Congratulations! You've been selected. Sales will confirm your start date and hours."),
                    Outcomes.Rejected when p.OutcomeReason != "role_closed" => ($"Update on {role}", "You weren't selected this time. Thanks for your time; you're back in the pool for new roles."),
                    Outcomes.NextRound => ($"Next round: {role}", "You're through to the next round. Sales will send the invite."),
                    _ => null,
                };
                if (message is { } m) await notify.SendAsync(new[] { profileId }, NotificationTypes.Result, m.Title, m.Body, iv.RequirementId, iv.Id, me, ct);
                var name = await db.Profiles.Where(x => x.Id == profileId).Select(x => x.FullName).FirstAsync(ct);
                await notify.LogAsync(me.Id, iv.RequirementId, $"{name}: {p.Outcome.Replace('_', ' ')} (round {iv.Round}){(p.OutcomeReason is { } r ? $", {r.Replace('_', ' ')}" : "")}", ct);
            }
            await notify.PingAsync(new[] { profileId }, "interviews", ct);
            return Results.NoContent();
        });

        // Selected → joined: records the allocation, books the hours, sets the current project.
        g.MapPost("/requirements/{id:guid}/allocate", async (Guid id, AllocateRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var r = await db.Requirements.Include(x => x.Client).FirstOrDefaultAsync(x => x.Id == id, ct);
            var person = await db.Profiles.FirstOrDefaultAsync(x => x.Id == body.ProfileId, ct);
            if (r is null || person is null) return Results.NotFound();
            var errors = new Dictionary<string, string[]>();
            if (body.HoursPerWeek is < 1 or > 40) errors["hoursPerWeek"] = new[] { "Hours per week must be between 1 and 40." };
            if (body.EndDate is { } end && end < body.StartDate) errors["endDate"] = new[] { "End date must be after the start date." };
            if (person.HoursBooked + body.HoursPerWeek > 40) errors["hoursPerWeek"] = new[] { $"{person.FullName} only has {person.FreeHours()} h free." };
            if (errors.Count > 0) return Results.ValidationProblem(errors);
            var stage = await db.Shortlists.FirstOrDefaultAsync(s => s.RequirementId == id && s.ProfileId == body.ProfileId, ct);
            if (stage is null || stage.Stage != PipelineStages.Selected) return Results.BadRequest(new { error = "Only selected people can be allocated." });

            var me = await cu.GetAsync(ct);
            var now = DateTimeOffset.UtcNow;
            // Take the hours first, in one statement that only succeeds while they are still free: two Sales people allocating the
            // same person at the same moment cannot both win.
            var hours = (short)body.HoursPerWeek;
            var taken = await db.Profiles.Where(x => x.Id == person.Id && x.HoursBooked + hours <= 40)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.HoursBooked, x => (short)(x.HoursBooked + hours)), ct);
            if (taken == 0) return Results.Conflict(new { error = $"Someone just booked {person.FullName}. Refresh to see the hours left." });
            var project = r.Client?.Name is { } client ? $"{r.Title} ({client})" : r.Title;
            var allocationId = Guid.NewGuid();
            db.Allocations.Add(new Allocation
            {
                Id = allocationId, ProfileId = person.Id, RequirementId = r.Id, Project = project, HoursPerWeek = (short)body.HoursPerWeek,
                StartDate = body.StartDate, EndDate = body.EndDate, CreatedBy = me.Id, CreatedAt = now,
            });
            await db.Entry(person).ReloadAsync(ct); // the hours as they are now
            person.CurrentProject = project;
            person.ProjectRole = r.ShortTitle ?? r.Title;
            if (body.EndDate is not null) person.ProjectEndDate = body.EndDate;
            person.TrackAvailability(now);
            person.UpdatedAt = now;
            stage.Stage = PipelineStages.Joined;
            stage.StageChangedAt = now;
            try { await db.SaveChangesAsync(ct); }
            catch
            {
                // The hours are only taken when the allocation is recorded.
                await db.Profiles.Where(x => x.Id == person.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.HoursBooked, x => (short)(x.HoursBooked - hours)), CancellationToken.None);
                throw;
            }

            await notify.SendAsync(new[] { person.Id }, NotificationTypes.Result, $"You're allocated to {r.Title}",
                $"Starts {body.StartDate:d MMM yyyy}, {body.HoursPerWeek} h/week{(body.EndDate is { } e ? $", until {e:d MMM yyyy}" : "")}. Your booked hours are updated.", r.Id, null, me, ct);
            await notify.LogAsync(me.Id, r.Id, $"{person.FullName} joined from {body.StartDate:d MMM} ({body.HoursPerWeek} h/week)", ct);
            return Results.Ok(new AllocationDto(allocationId, project, body.HoursPerWeek, body.StartDate, body.EndDate, now));
        });

        g.MapDelete("/interviews/{id:guid}", async (Guid id, CurrentUser cu, AppDbContext db, NotificationService notify, MicrosoftGraph graph, CancellationToken ct) =>
        {
            var iv = await db.Interviews.Include(i => i.Participants).Include(i => i.Requirement).FirstOrDefaultAsync(i => i.Id == id, ct);
            if (iv is null) return Results.NotFound();
            if (iv.Status == InterviewStatuses.Cancelled) return Results.NoContent(); // already told everyone
            iv.Status = InterviewStatuses.Cancelled;
            iv.IcalSequence++;
            await db.SaveChangesAsync(ct);
            if (iv.GraphEventId is not null) await graph.CancelAsync(iv.GraphEventId, "This interview is cancelled.", ct);
            var me = await cu.GetAsync(ct);
            await notify.SendAsync(iv.Participants.Select(p => p.ProfileId), NotificationTypes.System, "Interview cancelled: " + iv.Requirement!.Title,
                $"The interview on {iv.StartsAt:ddd d MMM, HH:mm} UTC is cancelled.", iv.RequirementId, iv.Id, me, ct,
                ics: iv.GraphEventId is null ? person => Ics.For(iv, $"Interview: {iv.Requirement.Title}", me.Email, new[] { person.Email }, cancel: true) : null);
            return Results.NoContent();
        });

        g.MapGet("/requirements/{id:guid}/activity", async (Guid id, AppDbContext db, CancellationToken ct) =>
            (await db.ActivityLog.AsNoTracking().Where(a => a.RequirementId == id).OrderByDescending(a => a.CreatedAt).Take(50).ToListAsync(ct))
                .Select(a => new ActivityDto(a.Message, a.CreatedAt)).ToArray());

        g.MapGet("/activity", async (AppDbContext db, CancellationToken ct) =>
            (await db.ActivityLog.AsNoTracking().OrderByDescending(a => a.CreatedAt).Take(30).ToListAsync(ct))
                .Select(a => new ActivityDto(a.Message, a.CreatedAt)).ToArray());

        // ---------------------------------------------------------------- talent pool, clients, dashboard
        g.MapGet("/profiles", async (string? q, string? skill, int? minFreeHours, bool? availableSoon, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var query = db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate && p.Active).Include(p => p.Skills).ThenInclude(s => s.Skill).AsQueryable();
            if (minFreeHours is { } free) query = query.Where(p => 40 - p.HoursBooked >= free);
            if (availableSoon == true)
            {
                var limit = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(30));
                query = query.Where(p => p.ProjectEndDate != null && p.ProjectEndDate <= limit);
            }
            if (!string.IsNullOrWhiteSpace(skill) && await catalog.ResolveAsync(skill, ct) is { } s)
                query = query.Where(p => p.Skills.Any(ps => ps.SkillId == s.Id && ps.Kind == SkillKinds.Has));
            if (!string.IsNullOrWhiteSpace(q))
            {
                var term = q.Trim().ToLower();
                query = query.Where(p => p.FullName.ToLower().Contains(term) || (p.Title ?? "").ToLower().Contains(term)
                    || p.Skills.Any(ps => ps.Skill!.Name.ToLower().Contains(term)));
            }
            var list = await query.OrderBy(p => p.HoursBooked).ThenBy(p => p.FullName).Take(2000).ToListAsync(ct);
            var ids = list.Select(p => p.Id).ToList();
            var noShows = await NoShowsAsync(db, ids, ct);
            var appeared = await ApprovalService.AppearedAsync(db, ids, ct);
            var upcoming = await ApprovalService.UpcomingAsync(db, ids, ct);
            var approval = await ApprovalService.LatestAsync(db, ids, ct);
            return list.Select(p => p.ToPoolDto(noShows.GetValueOrDefault(p.Id), appeared.GetValueOrDefault(p.Id), upcoming.GetValueOrDefault(p.Id), approval.GetValueOrDefault(p.Id))).ToArray();
        });

        g.MapGet("/profiles/{id:guid}/resume-url", async (Guid id, AppDbContext db, ResumeService resumes, CancellationToken ct) =>
        {
            var file = await db.Profiles.Where(p => p.Id == id).Select(p => new { p.ResumePath, p.ResumeFileName }).FirstOrDefaultAsync(ct);
            var url = await resumes.SignedUrlAsync(file?.ResumePath, ct);
            return url is null ? Results.NotFound() : Results.Ok(new { url, fileName = file!.ResumeFileName });
        });

        g.MapGet("/profiles/{id:guid}/portfolio", async (Guid id, AppDbContext db, CancellationToken ct) =>
            await MeEndpoints.PortfolioAsync(db, id, internalView: true, ct) is { } pf ? Results.Ok(pf) : Results.NotFound());

        // ---------------------------------------------------------------- reports and exports (CSV opens in Excel)
        g.MapGet("/reports", async (string? period, ReportService reports, CancellationToken ct) => await reports.BuildAsync(period ?? "90d", ct));

        g.MapGet("/exports/pool.csv", async (AppDbContext db, CancellationToken ct) =>
        {
            var people = await db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate && p.Active)
                .Include(p => p.Skills).ThenInclude(s => s.Skill).OrderBy(p => p.FullName).ToListAsync(ct);
            var noShows = await NoShowsAsync(db, people.Select(p => p.Id).ToList(), ct);
            var now = DateTimeOffset.UtcNow;
            var csv = Csv.Build(
                new[] { "Name", "Email", "Title", "Years", "Location", "Skills", "Learning", "Booked h/week", "Free h/week", "Current project", "Project ends", "Available for (days)", "Open to new projects", "No-shows", "Resume", "Profile updated" },
                people.Select(p => new object?[]
                {
                    p.FullName, p.Email, p.Title, p.YearsExperience, p.Location,
                    string.Join("; ", p.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.Skill!.Name).OrderBy(n => n)),
                    string.Join("; ", p.Skills.Where(s => s.Kind == SkillKinds.Learning).Select(s => s.Skill!.Name).OrderBy(n => n)),
                    p.HoursBooked, p.FreeHours(), p.CurrentProject, p.ProjectEndDate,
                    p.AvailableSince is { } since ? (int)(now - since).TotalDays : null,
                    p.OpenToWork ? "Yes" : "No", noShows.GetValueOrDefault(p.Id), p.ResumeFileName is null ? "No" : "Yes", p.UpdatedAt,
                }));
            return Results.File(System.Text.Encoding.UTF8.GetBytes(csv), "text/csv", $"talent-pool-{now:yyyy-MM-dd}.csv");
        });

        g.MapGet("/exports/pipeline.csv", async (ReportService reports, CancellationToken ct) =>
            Results.File(System.Text.Encoding.UTF8.GetBytes(await reports.PipelineCsvAsync(ct)), "text/csv", $"pipeline-{DateTime.UtcNow:yyyy-MM-dd}.csv"));

        g.MapGet("/exports/interviews.csv", async (string? period, ReportService reports, CancellationToken ct) =>
            Results.File(System.Text.Encoding.UTF8.GetBytes(await reports.InterviewsCsvAsync(period ?? "90d", ct)), "text/csv", $"interviews-{DateTime.UtcNow:yyyy-MM-dd}.csv"));

        g.MapGet("/clients", async (AppDbContext db, CancellationToken ct) =>
            (await db.Clients.AsNoTracking().OrderBy(c => c.Name).ToListAsync(ct)).Select(c => new ClientDto(c.Id, c.Name, c.Location)).ToArray());

        g.MapGet("/dashboard", async (string? period, DashboardService dash, CancellationToken ct) => await dash.BuildAsync(period ?? "30d", ct));

        // The people, interviews or roles behind one card.
        g.MapGet("/dashboard/details", async (string? metric, string? period, DashboardService dash, CancellationToken ct) =>
            await dash.DetailsAsync(metric ?? "", period ?? "30d", ct) is { } d ? Results.Ok(d) : Results.BadRequest(new { error = "Metric must be interviews, attended, hired, open or available." }));
    }

    public sealed record StatusBody(string Status);

    internal static IQueryable<Requirement> RequirementQuery(AppDbContext db) => db.Requirements.AsNoTracking()
        .Include(x => x.Skills).ThenInclude(s => s.Skill).Include(x => x.Client).Include(x => x.Creator);

    private static Dictionary<string, string[]> Validate(CreateRequirementRequest req)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(req.Title)) errors["title"] = new[] { "Add a role title." };
        if (req.MustSkills is null || req.MustSkills.All(string.IsNullOrWhiteSpace)) errors["mustSkills"] = new[] { "Add at least one must-have skill." };
        if (req.HoursNeeded is < 1 or > 40) errors["hoursNeeded"] = new[] { "Hours per week must be between 1 and 40." };
        if (req.Title?.Trim().Length > Limits.Title) errors["title"] = new[] { $"Keep the title under {Limits.Title} characters." };
        if (req.ShortTitle?.Trim().Length > 40) errors["shortTitle"] = new[] { "Keep the short title under 40 characters." };
        if (req.ClientName?.Trim().Length > Limits.Name) errors["clientName"] = new[] { $"Keep the client name under {Limits.Name} characters." };
        if (req.Description?.Length > Limits.Description) errors["description"] = new[] { "The job description is too long (20,000 characters at most)." };
        if ((req.MustSkills?.Length ?? 0) + (req.NiceSkills?.Length ?? 0) > Limits.Skills) errors["mustSkills"] = new[] { $"Use at most {Limits.Skills} skills." };
        if ((req.MustSkills ?? []).Concat(req.NiceSkills ?? []).Any(x => x?.Trim().Length > Limits.Skill)) errors["mustSkills"] = new[] { $"Keep each skill under {Limits.Skill} characters." };
        if (req.MinExperience is < 0 or > 50) errors["minExperience"] = new[] { "Experience must be between 0 and 50 years." };
        return errors;
    }

    private static async Task<Client?> FindOrCreateClientAsync(AppDbContext db, string? clientName, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(clientName)) return null;
        var name = clientName.Trim();
        var client = await db.Clients.FirstOrDefaultAsync(c => c.Name.ToLower() == name.ToLower(), ct);
        if (client is null) { client = new Client { Id = Guid.NewGuid(), Name = name }; db.Clients.Add(client); }
        return client;
    }

    /// <summary>Must and nice skills, plus skills found in the job description (added as nice-to-have).</summary>
    private static async Task<List<RequirementSkill>> SkillRowsAsync(Guid requirementId, CreateRequirementRequest req, SkillCatalog catalog, AppDbContext db, CancellationToken ct)
    {
        var must = await catalog.ResolveOrCreateAsync(db, req.MustSkills!, ct);
        var nice = (await catalog.ResolveOrCreateAsync(db, req.NiceSkills ?? Array.Empty<string>(), ct)).Except(must).ToList();
        var fromJd = (await catalog.ExtractAsync(req.Description ?? "", ct)).Select(e => e.Id).Except(must).Except(nice).ToList();
        return must.Select(id => new RequirementSkill { RequirementId = requirementId, SkillId = id, Kind = SkillKinds.Must })
            .Concat(nice.Select(id => new RequirementSkill { RequirementId = requirementId, SkillId = id, Kind = SkillKinds.Nice }))
            .Concat(fromJd.Select(id => new RequirementSkill { RequirementId = requirementId, SkillId = id, Kind = SkillKinds.Nice, Source = "jd" }))
            .ToList();
    }

    /// <summary>Moves people to a pipeline stage for a requirement, adding them to the shortlist if needed. Joined people stay joined.</summary>
    internal static async Task MoveStageAsync(AppDbContext db, Guid requirementId, IEnumerable<Guid> profileIds, string stage, Guid actorId, CancellationToken ct)
    {
        var ids = profileIds.Distinct().ToList();
        var rows = await db.Shortlists.Where(s => s.RequirementId == requirementId && ids.Contains(s.ProfileId)).ToListAsync(ct);
        var now = DateTimeOffset.UtcNow;
        foreach (var id in ids)
        {
            var row = rows.FirstOrDefault(r => r.ProfileId == id);
            if (row is null)
                db.Shortlists.Add(new Shortlist { RequirementId = requirementId, ProfileId = id, AddedBy = actorId, Stage = stage, StageChangedAt = now, CreatedAt = now });
            else if (row.Stage != stage && row.Stage != PipelineStages.Joined)
            {
                row.Stage = stage;
                row.StageChangedAt = now;
            }
        }
    }

    /// <summary>Interviews (not cancelled) for these people that overlap the given slot.</summary>
    internal static async Task<ClashDto[]> FindClashesAsync(AppDbContext db, IReadOnlyCollection<Guid> profileIds, DateTimeOffset startsAt, int minutes, Guid? ignoreInterviewId, CancellationToken ct)
    {
        if (profileIds.Count == 0) return Array.Empty<ClashDto>();
        var start = startsAt.ToUniversalTime();
        var end = start.AddMinutes(minutes);
        var from = start.AddHours(-6); // longest interview is 4 h, so this window is enough
        var rows = await db.InterviewParticipants.AsNoTracking()
            .Where(p => profileIds.Contains(p.ProfileId) && p.Rsvp != RsvpStatus.Declined
                        && p.Interview!.Status != InterviewStatuses.Cancelled && p.Interview.StartsAt < end && p.Interview.StartsAt > from
                        && (ignoreInterviewId == null || p.InterviewId != ignoreInterviewId))
            .Select(p => new { p.ProfileId, Name = p.Profile!.FullName, p.InterviewId, p.Interview!.Title, p.Interview.StartsAt, p.Interview.DurationMinutes })
            .ToListAsync(ct);
        return rows.Where(x => Schedule.Overlaps(start, end, x.StartsAt, x.StartsAt.AddMinutes(x.DurationMinutes)))
            .Select(x => new ClashDto(x.ProfileId, x.Name, x.InterviewId, x.Title, x.StartsAt, x.DurationMinutes)).ToArray();
    }

    internal static async Task<Dictionary<Guid, int>> NoShowsAsync(AppDbContext db, List<Guid> ids, CancellationToken ct) =>
        await db.InterviewParticipants.Where(p => ids.Contains(p.ProfileId) && p.Attendance == AttendanceStatus.NoShow)
            .GroupBy(p => p.ProfileId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);

    private static IQueryable<Interview> InterviewQuery(AppDbContext db) => db.Interviews.AsNoTracking()
        .Include(i => i.Requirement!).ThenInclude(r => r.Client)
        .Include(i => i.Participants).ThenInclude(p => p.Profile);

    private static Interview NewInterview(Requirement r, ScheduleInterviewRequest body, short duration, DateTimeOffset start, Profile me, IEnumerable<Guid> people, short round)
    {
        var iv = new Interview
        {
            Id = Guid.NewGuid(), RequirementId = r.Id, Mode = body.Mode, Round = round,
            Title = body.Title ?? $"{r.Title}: {(round == 1 ? "technical round" : $"round {round}")}",
            StartsAt = start.ToUniversalTime(), DurationMinutes = duration, MeetingUrl = body.MeetingUrl, CreatedBy = me.Id,
            CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
        };
        iv.Participants.AddRange(people.Distinct().Select(p => new InterviewParticipant { InterviewId = iv.Id, ProfileId = p }));
        return iv;
    }

    private static string Shorten(string title) => title.Length <= 28 ? title.Trim() : title.Trim()[..28].TrimEnd() + "…";
}

/** Input limits shared by every endpoint; the frontend uses the same numbers. */
public static class Limits
{
    public const int Name = 100, Title = 200, Description = 20_000, Skills = 30, Skill = 60, Text = 200;
}

/// <summary>Requirements are posted and changed by Sales only. Managers see everything but do not post (admins still can, to fix data).</summary>
public sealed class SalesPostsRequirements : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var me = await ctx.HttpContext.RequestServices.GetRequiredService<CurrentUser>().GetAsync(ctx.HttpContext.RequestAborted);
        return me.Role == Roles.Manager ? Results.Json(new { error = "Requirements are posted by Sales. Ask a Sales colleague to post or change it." }, statusCode: 403) : await next(ctx);
    }
}
