using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Services;

namespace TalentPool.Api.Endpoints;

/// <summary>Team lead and manager view: how each Sales person is doing and how each candidate is moving through interviews. Managers and admins only.</summary>
public static class TeamEndpoints
{
    public static void MapTeam(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/team").RequireAuthorization().AddEndpointFilter(new RequireManager()).WithTags("Team");

        g.MapGet("", async (string? period, CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var scope = await TeamScope.VisibleAsync(db, me, ct); // null = admin: everyone
            period = period is "90d" or "12m" ? period : "30d";
            var now = DateTimeOffset.UtcNow;
            var since = period switch { "90d" => now.AddDays(-90), "12m" => now.AddMonths(-12), _ => now.AddDays(-30) };

            var owners = (await db.Profiles.AsNoTracking().Where(p => p.Active && (p.Role == Roles.Sales || p.Role == Roles.Manager || p.Role == Roles.Admin))
                .Select(p => new { p.Id, p.FullName, p.Role, p.Title, p.ManagerId, p.Location, p.YearsExperience, p.Email }).ToListAsync(ct))
                .Where(p => scope is null || scope.Contains(p.Id)).ToList();
            var reqs = (await db.Requirements.AsNoTracking().Select(r => new { r.Id, r.CreatedBy, r.Status, r.CreatedAt }).ToListAsync(ct))
                .Where(r => scope is null || (r.CreatedBy != null && scope.Contains(r.CreatedBy.Value))).ToList();
            var reqOwner = reqs.Where(r => r.CreatedBy != null).ToDictionary(r => r.Id, r => r.CreatedBy!.Value);
            var reqIds = reqs.Select(r => r.Id).ToHashSet();
            var allShortlists = await db.Shortlists.AsNoTracking().Select(s => new { s.RequirementId, s.ProfileId, s.AddedBy, s.Stage, s.CreatedAt }).ToListAsync(ct);
            var shortlists = allShortlists.Where(s => reqIds.Contains(s.RequirementId)).ToList();
            var interviews = (await db.Interviews.AsNoTracking().Where(i => i.Status != InterviewStatuses.Cancelled && i.StartsAt >= since)
                .Select(i => new { i.Id, i.RequirementId, i.CreatedBy, i.StartsAt }).ToListAsync(ct))
                .Where(i => scope is null || (i.CreatedBy != null && scope.Contains(i.CreatedBy.Value))).ToList();
            var parts = await db.InterviewParticipants.AsNoTracking()
                .Where(p => p.Interview!.Status != InterviewStatuses.Cancelled)
                .Select(p => new { p.ProfileId, p.InterviewId, p.Attendance, p.Outcome, p.TechRating, p.CommRating, StartsAt = p.Interview!.StartsAt, Round = p.Interview.Round, p.Interview.RequirementId })
                .ToListAsync(ct);
            var lastLog = (await db.ActivityLog.AsNoTracking().Where(a => a.ActorId != null).GroupBy(a => a.ActorId!.Value)
                .Select(x => new { Id = x.Key, At = x.Max(a => a.CreatedAt) }).ToListAsync(ct)).ToDictionary(x => x.Id, x => x.At);

            // A manager's totals are about their own people and the roles their people posted, never the whole company.
            bool Mine(Guid profileId, Guid requirementId) => scope is null || scope.Contains(profileId) || reqIds.Contains(requirementId);
            var inPeriod = parts.Where(p => p.StartsAt >= since && p.StartsAt <= now.AddDays(60) && Mine(p.ProfileId, p.RequirementId)).ToList();
            var ivOwner = interviews.Where(i => i.CreatedBy != null).ToDictionary(i => i.Id, i => i.CreatedBy!.Value);

            var managerNames = await db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Manager || p.Role == Roles.Admin).ToDictionaryAsync(p => p.Id, p => p.FullName, ct);
            var members = owners.Select(o =>
            {
                var mine = reqs.Where(r => r.CreatedBy == o.Id).ToList();
                var mineIds = mine.Select(r => r.Id).ToHashSet();
                var sl = shortlists.Where(s => mineIds.Contains(s.RequirementId)).ToList();
                var times = mine.Select(r => shortlists.Where(s => s.RequirementId == r.Id).Select(s => (DateTimeOffset?)s.CreatedAt).Min()
                    is { } first ? (first - r.CreatedAt).TotalDays : (double?)null).Where(d => d != null).Select(d => Math.Max(0, d!.Value)).ToList();
                var ivs = interviews.Count(i => ivOwner.TryGetValue(i.Id, out var ow) && ow == o.Id);
                var sel = inPeriod.Count(p => reqOwner.TryGetValue(p.RequirementId, out var ow) && ow == o.Id && p.Outcome == Outcomes.Selected);
                return new TeamMemberDto(o.Id, o.FullName, o.Role, o.Title, mine.Count, mine.Count(r => r.Status == "open"), sl.Count, ivs, sel,
                    sl.Count(s => s.Stage == PipelineStages.Joined), times.Count == 0 ? null : Math.Round(times.Average(), 1), lastLog.TryGetValue(o.Id, out var la) ? la : null,
                    o.ManagerId, o.ManagerId is { } omid ? managerNames.GetValueOrDefault(omid) : null, o.Location, o.YearsExperience, o.Email);
            }).OrderByDescending(m => m.Requirements).ThenBy(m => m.FullName).ToArray();

            var candidates = await db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate && p.Active && (scope == null || scope.Contains(p.Id)))
                .Select(p => new { p.Id, p.FullName, p.Title, p.HoursBooked, p.CurrentProject, p.ProjectEndDate, p.ProjectRole, p.YearsExperience, p.Location, p.OpenToWork, p.AvailableSince, p.Email, p.ManagerId, p.ProjectId,
                    Skills = p.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.Skill!.Name).ToList() }).ToListAsync(ct);
            var approval = await ApprovalService.LatestAsync(db, candidates.Select(c => c.Id).ToList(), ct);
            var pendingApprovals = await db.ResourceRequests.CountAsync(x => x.Status == ApprovalStatus.Pending, ct);
            var allocs = (await db.Allocations.AsNoTracking().GroupBy(a => a.ProfileId).Select(x => new { Id = x.Key, N = x.Count() }).ToListAsync(ct)).ToDictionary(x => x.Id, x => x.N);
            var track = candidates.Select(c =>
            {
                var mine = parts.Where(p => p.ProfileId == c.Id && p.StartsAt <= now).OrderByDescending(p => p.StartsAt).ToList();
                var tech = mine.Where(p => p.TechRating != null).Select(p => (double)p.TechRating!.Value).ToList();
                var comm = mine.Where(p => p.CommRating != null).Select(p => (double)p.CommRating!.Value).ToList();
                var last = mine.FirstOrDefault();
                var ahead = parts.Where(p => p.ProfileId == c.Id && p.StartsAt > now).OrderBy(p => p.StartsAt).ToList();
                return new CandidateTrackDto(c.Id, c.FullName, c.Title, mine.Count, mine.Count(p => p.Attendance == AttendanceStatus.Appeared), mine.Count(p => p.Attendance == AttendanceStatus.NoShow),
                    mine.Count(p => p.Outcome == Outcomes.Selected), mine.Count(p => p.Outcome == Outcomes.Rejected), mine.Count(p => p.Outcome is Outcomes.NextRound or Outcomes.OnHold),
                    mine.Count == 0 ? 0 : mine.Max(p => (int)p.Round), last?.StartsAt, last?.Outcome, tech.Count == 0 ? null : Math.Round(tech.Average(), 1),
                    comm.Count == 0 ? null : Math.Round(comm.Average(), 1), allocs.GetValueOrDefault(c.Id),
                    ahead.Count, ahead.FirstOrDefault()?.StartsAt, Math.Max(40 - c.HoursBooked, 0), c.CurrentProject, c.ProjectEndDate, approval.GetValueOrDefault(c.Id),
                    c.HoursBooked, c.ProjectRole, c.YearsExperience, c.Location, c.OpenToWork, c.Skills.ToArray(), c.AvailableSince, c.Email,
                    c.ManagerId, c.ManagerId is { } mid ? managerNames.GetValueOrDefault(mid) : null, c.ProjectId);
            }).OrderByDescending(t => t.Interviews).ThenBy(t => t.FullName).ToArray();

            var past = inPeriod.Where(p => p.StartsAt <= now).ToList();
            var appeared = past.Count(p => p.Attendance == AttendanceStatus.Appeared);
            var selected = past.Count(p => p.Outcome == Outcomes.Selected);
            var totals = new TeamTotalsDto(owners.Count, reqs.Count(r => r.Status == "open"), past.Count, selected,
                allShortlists.Count(s => s.Stage == PipelineStages.Joined && Mine(s.ProfileId, s.RequirementId)), past.Count(p => p.Attendance == AttendanceStatus.NoShow), appeared == 0 ? null : Math.Round(100.0 * selected / appeared, 0));
            return new TeamDto(totals, members, track, period, pendingApprovals);
        });
    }
}

/// <summary>Managers and admins only (a plain Sales user is refused).</summary>
public sealed class RequireManager : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var current = ctx.HttpContext.RequestServices.GetRequiredService<CurrentUser>();
        Profile me;
        try { me = await current.GetAsync(ctx.HttpContext.RequestAborted); }
        catch (UnauthorizedAccessException) { return Results.Unauthorized(); }
        return me.Role is Roles.Manager or Roles.Admin ? await next(ctx) : Results.Forbid();
    }
}
