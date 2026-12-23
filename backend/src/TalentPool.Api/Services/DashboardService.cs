using System.Globalization;
using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

/// <summary>
/// KPIs, trends and breakdowns for the Sales dashboard and the candidate overview.
/// Data volumes are small (hundreds of people, thousands of interviews), so rows are loaded
/// and aggregated in memory; move to SQL views (see v_interview_facts) if that ever changes.
/// </summary>
public sealed class DashboardService(AppDbContext db)
{
    private sealed record Fact(DateTimeOffset StartsAt, Guid RequirementId, Guid? ClientId, Guid ProfileId, string Attendance, string Outcome);

    public sealed record Bucket(string Label, DateTimeOffset From, DateTimeOffset To);

    /// <summary>
    /// The period, the equal period before it, and the chart's bars. The bars cover the period exactly and (except calendar
    /// months) are the same length, so the bars always add up to the number on the card. Mirrored in the web app: core/local/periods.ts.
    /// </summary>
    public static (DateTimeOffset From, DateTimeOffset PrevFrom, Bucket[] Buckets) Window(string period, DateTimeOffset now)
    {
        if (period == "12m")
        {
            var first = new DateTimeOffset(now.Year, now.Month, 1, 0, 0, 0, TimeSpan.Zero).AddMonths(-11);
            var months = Enumerable.Range(0, 12).Select(i => first.AddMonths(i))
                .Select(m => new Bucket(m.ToString("MMM", CultureInfo.InvariantCulture), m, m.AddMonths(1) > now ? now : m.AddMonths(1))).ToArray();
            return (first, first.AddMonths(-12), months);
        }
        var (days, step) = period == "90d" ? (90, 10) : (30, 6);
        var from = now.AddDays(-days);
        var buckets = Enumerable.Range(0, days / step).Select(i => from.AddDays(i * step))
            .Select(d => new Bucket(d.ToString("d MMM", CultureInfo.InvariantCulture), d, d.AddDays(step))).ToArray();
        return (from, from.AddDays(-days), buckets);
    }

    public static string Normalise(string? period) => period is "90d" or "12m" ? period : "30d";

    /// <summary>One person in one interview that has started. Cards, chart and drill-down all read this, so they cannot disagree.</summary>
    private IQueryable<InterviewParticipant> Held(DateTimeOffset from, DateTimeOffset to) => db.InterviewParticipants.AsNoTracking()
        .Where(p => p.Interview!.Status != InterviewStatuses.Cancelled && p.Interview.StartsAt >= from && p.Interview.StartsAt <= to);

    private IQueryable<InterviewParticipant> Upcoming(DateTimeOffset now) => db.InterviewParticipants.AsNoTracking()
        .Where(p => p.Interview!.Status != InterviewStatuses.Cancelled && p.Interview.StartsAt > now && p.Rsvp != RsvpStatus.Declined);

    public async Task<DashboardDto> BuildAsync(string period, CancellationToken ct)
    {
        period = Normalise(period);
        var now = DateTimeOffset.UtcNow;
        var (since, prevSince, buckets) = Window(period, now);

        var all = await Held(prevSince, now)
            .Select(p => new Fact(p.Interview!.StartsAt, p.Interview.RequirementId, p.Interview.Requirement!.ClientId, p.ProfileId, p.Attendance, p.Outcome))
            .ToListAsync(ct);
        var past = all.Where(f => f.StartsAt >= since).ToList();
        var before = all.Where(f => f.StartsAt < since).ToList();

        var candidates = await db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate && p.Active)
            .Select(p => new { p.Id, p.HoursBooked }).ToListAsync(ct);
        var openReqs = await db.Requirements.AsNoTracking().Where(r => r.Status == "open")
            .Select(r => new { r.Id, r.ClientId }).ToListAsync(ct);

        var shortlistDays = await db.Shortlists.AsNoTracking().Where(s => s.CreatedAt >= since)
            .Join(db.Requirements, s => s.RequirementId, r => r.Id, (s, r) => new { s.CreatedAt, ReqCreated = r.CreatedAt })
            .ToListAsync(ct);

        static int Appeared(IEnumerable<Fact> f) => f.Count(x => x.Attendance == AttendanceStatus.Appeared);
        static int Selected(IEnumerable<Fact> f) => f.Count(x => x.Outcome == Outcomes.Selected);
        var appeared = Appeared(past);
        var selected = Selected(past);
        var noShows = past.Count(f => f.Attendance == AttendanceStatus.NoShow);
        var known = appeared + noShows; // people whose attendance nobody recorded yet are not counted as missing
        var kpis = new KpiDto(
            candidates.Count,
            candidates.Count(c => 40 - c.HoursBooked >= 32),
            openReqs.Count,
            past.Count,
            appeared,
            selected,
            known == 0 ? 0 : Math.Round(100.0 * appeared / known, 1),
            appeared == 0 ? 0 : Math.Round(100.0 * selected / appeared, 1),
            shortlistDays.Count == 0 ? 0 : Math.Round(shortlistDays.Average(x => (x.CreatedAt - x.ReqCreated).TotalDays), 1),
            await Upcoming(now).CountAsync(ct), noShows, past.Count - known, before.Count, Appeared(before), Selected(before));

        var trend = buckets.Select((b, i) => Point(b.Label, past.Where(f => f.StartsAt >= b.From && (f.StartsAt < b.To || i == buckets.Length - 1)).ToList())).ToArray();

        var openIdList = openReqs.Select(r => r.Id).ToList();
        var withShortlist = await db.Shortlists.Where(s => openIdList.Contains(s.RequirementId)).Select(s => s.RequirementId).Distinct().CountAsync(ct);
        var attention = new[]
        {
            new AttentionDto("result_due", await db.InterviewParticipants.CountAsync(p => p.Outcome == Outcomes.Pending && p.Attendance != AttendanceStatus.NoShow
                && p.Rsvp != RsvpStatus.Declined && p.Interview!.Status != InterviewStatuses.Cancelled && p.Interview.StartsAt < now.AddHours(-1), ct)),
            new AttentionDto("new_time", await Upcoming(now).CountAsync(p => p.Rsvp == RsvpStatus.RescheduleRequested, ct)),
            new AttentionDto("no_shortlist", openReqs.Count - withShortlist),
        }.Where(a => a.Count > 0).ToArray();

        // funnel
        var reqIdsInPeriod = await db.Requirements.AsNoTracking().Where(r => r.CreatedAt >= since).Select(r => r.Id).ToListAsync(ct);
        var funnel = new[]
        {
            new FunnelStepDto("Matched automatically", await db.MatchScores.CountAsync(m => reqIdsInPeriod.Contains(m.RequirementId) && m.Total >= 50, ct)),
            new FunnelStepDto("Notified", await db.Notifications.CountAsync(n => n.CreatedAt >= since && n.RequirementId != null && reqIdsInPeriod.Contains(n.RequirementId.Value) && (n.Type == NotificationTypes.Match || n.Type == NotificationTypes.Note), ct)),
            new FunnelStepDto("Interested", await db.Interests.CountAsync(i => i.CreatedAt >= since && reqIdsInPeriod.Contains(i.RequirementId), ct)),
            new FunnelStepDto("Shortlisted", shortlistDays.Count),
            new FunnelStepDto("Appeared for interview", appeared),
            new FunnelStepDto("Selected", selected),
        };

        // tech stack: demand (open reqs), supply (candidates with skill), interviews and selections on reqs that need it
        var reqSkills = await db.RequirementSkills.AsNoTracking().Where(rs => rs.Kind == SkillKinds.Must)
            .Select(rs => new { rs.RequirementId, rs.SkillId }).ToListAsync(ct);
        var supply = await db.ProfileSkills.AsNoTracking().Where(ps => ps.Kind == SkillKinds.Has && db.Profiles.Any(p => p.Id == ps.ProfileId && p.Active && p.Role == Roles.Candidate))
            .GroupBy(ps => ps.SkillId).Select(g => new { SkillId = g.Key, Count = g.Count() }).ToListAsync(ct);
        var skills = await db.Skills.AsNoTracking().Include(s => s.Category).ToDictionaryAsync(s => s.Id, ct);
        var openIds = openReqs.Select(r => r.Id).ToHashSet();
        var factsByReq = past.GroupBy(f => f.RequirementId).ToDictionary(g => g.Key, g => g.ToList());

        var tech = reqSkills.GroupBy(x => x.SkillId).Select(g =>
        {
            var reqIds = g.Select(x => x.RequirementId).ToHashSet();
            var f = reqIds.Where(factsByReq.ContainsKey).SelectMany(id => factsByReq[id]).ToList();
            var demand = reqIds.Count(openIds.Contains);
            var sup = supply.FirstOrDefault(s => s.SkillId == g.Key)?.Count ?? 0;
            var sk = skills.GetValueOrDefault(g.Key);
            return new { Skill = sk?.Name ?? "?", Category = sk?.Category?.Name ?? "Other", Demand = demand, Supply = sup, Interviews = f.Count, Selected = f.Count(x => x.Outcome == Outcomes.Selected) };
        })
        .Where(x => x.Demand > 0 || x.Interviews > 0)
        .OrderByDescending(x => x.Selected).ThenByDescending(x => x.Demand).Take(12).ToList();

        var techRows = tech.Select((x, i) => new TechRowDto(x.Skill, x.Category, x.Demand, x.Supply, x.Interviews, x.Selected,
            i == 0 && x.Selected > 0 ? "Most hired"
            : x.Supply == 0 || (double)x.Demand / x.Supply >= 0.5 ? "Short supply"
            : (double)x.Demand / x.Supply <= 0.25 ? "Oversupplied" : "Balanced")).ToArray();

        // clients
        var clientNames = await db.Clients.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.Name, ct);
        var clients = clientNames.Select(c =>
        {
            var f = past.Where(x => x.ClientId == c.Key).ToList();
            var app = f.Count(x => x.Attendance == AttendanceStatus.Appeared);
            var sel = f.Count(x => x.Outcome == Outcomes.Selected);
            var reqIds = f.Select(x => x.RequirementId).Concat(openReqs.Where(r => r.ClientId == c.Key).Select(r => r.Id)).ToHashSet();
            var top = reqSkills.Where(rs => reqIds.Contains(rs.RequirementId)).GroupBy(rs => rs.SkillId)
                .OrderByDescending(gr => gr.Count()).Take(2).Select(gr => skills.GetValueOrDefault(gr.Key)?.Name ?? "").ToArray();
            return new ClientRowDto(c.Value, string.Join(", ", top), openReqs.Count(r => r.ClientId == c.Key), f.Count, app, sel,
                app == 0 ? 0 : Math.Round(100.0 * sel / app, 1));
        })
        .Where(c => c.Interviews > 0 || c.OpenRequirements > 0)
        .OrderByDescending(c => c.Selected).ThenByDescending(c => c.Interviews).ToArray();

        var availability = new[]
        {
            new AvailabilityBucketDto("Fully booked", candidates.Count(c => c.HoursBooked >= 40)),
            new AvailabilityBucketDto("1–15 h free", candidates.Count(c => 40 - c.HoursBooked is >= 1 and <= 15)),
            new AvailabilityBucketDto("16–31 h free", candidates.Count(c => 40 - c.HoursBooked is >= 16 and <= 31)),
            new AvailabilityBucketDto("32 h+ free", candidates.Count(c => 40 - c.HoursBooked >= 32)),
        };

        return new DashboardDto(period, kpis, trend, funnel, techRows, clients, availability, attention);

        static TrendPointDto Point(string label, List<Fact> slice) => new(label, slice.Count, Appeared(slice), Selected(slice),
            slice.Count(f => f.Attendance == AttendanceStatus.NoShow), slice.Count(f => f.Attendance == AttendanceStatus.Pending));
    }

    /// <summary>The rows behind one card (at most 50, newest first). Total is counted with the same rule as the card. Null for an unknown metric.</summary>
    public async Task<DashboardDetailDto?> DetailsAsync(string metric, string period, CancellationToken ct)
    {
        const int max = 50;
        period = Normalise(period);
        var now = DateTimeOffset.UtcNow;
        var since = Window(period, now).From;

        if (metric is "interviews" or "attended" or "hired" or "upcoming")
        {
            var q = metric == "upcoming" ? Upcoming(now) : Held(since, now);
            if (metric == "attended") q = q.Where(p => p.Attendance == AttendanceStatus.Appeared);
            if (metric == "hired") q = q.Where(p => p.Outcome == Outcomes.Selected);
            var total = await q.CountAsync(ct);
            var ordered = metric == "upcoming" ? q.OrderBy(p => p.Interview!.StartsAt) : q.OrderByDescending(p => p.Interview!.StartsAt);
            var rows = await ordered.Take(max).Select(p => new
            {
                p.ProfileId, Name = p.Profile!.FullName, p.Attendance, p.Outcome, p.Rsvp, p.Interview!.StartsAt, p.Interview.RequirementId,
                Role = p.Interview.Requirement!.Title, Client = p.Interview.Requirement.Client != null ? p.Interview.Requirement.Client.Name : null,
            }).ToListAsync(ct);
            return new DashboardDetailDto(metric, period, total, rows.Select(r => new DashboardItemDto(r.Name,
                r.Client is null ? r.Role : $"{r.Role} · {r.Client}", metric == "upcoming" ? r.Rsvp : StatusOf(r.Attendance, r.Outcome), r.StartsAt, r.RequirementId, r.ProfileId, null)).ToArray());
        }
        if (metric == "open")
        {
            var q = db.Requirements.AsNoTracking().Where(r => r.Status == "open");
            var total = await q.CountAsync(ct);
            var rows = await q.OrderByDescending(r => r.CreatedAt).Take(max)
                .Select(r => new { r.Id, r.Title, Client = r.Client != null ? r.Client.Name : null, r.CreatedAt, Shortlisted = db.Shortlists.Count(s => s.RequirementId == r.Id) }).ToListAsync(ct);
            return new DashboardDetailDto(metric, period, total, rows.Select(r => new DashboardItemDto(r.Title, r.Client, null, r.CreatedAt, r.Id, null, r.Shortlisted)).ToArray());
        }
        if (metric == "available")
        {
            var q = db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate && p.Active && 40 - p.HoursBooked >= 32);
            var total = await q.CountAsync(ct);
            var rows = await q.OrderBy(p => p.AvailableSince == null).ThenBy(p => p.AvailableSince).ThenBy(p => p.FullName).Take(max)
                .Select(p => new { p.Id, p.FullName, p.Title, p.AvailableSince, p.HoursBooked }).ToListAsync(ct);
            return new DashboardDetailDto(metric, period, total, rows.Select(p => new DashboardItemDto(p.FullName, p.Title, null, p.AvailableSince, null, p.Id, 40 - p.HoursBooked)).ToArray());
        }
        return null;
    }

    /// <summary>One word for how an interview went: the result once there is one, otherwise the attendance ("pending" = nobody recorded it).</summary>
    private static string StatusOf(string attendance, string outcome) => outcome != Outcomes.Pending ? outcome : attendance;

    public async Task<CandidateOverviewDto> CandidateAsync(Profile me, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var mine = await db.InterviewParticipants.AsNoTracking()
            .Where(p => p.ProfileId == me.Id && p.Interview!.Status != InterviewStatuses.Cancelled)
            .Include(p => p.Interview!).ThenInclude(i => i.Requirement!).ThenInclude(r => r.Client)
            .ToListAsync(ct);

        var next = await db.Interviews.AsNoTracking()
            .Where(i => i.StartsAt >= now && i.Status != InterviewStatuses.Cancelled && i.Participants.Any(p => p.ProfileId == me.Id))
            .OrderBy(i => i.StartsAt)
            .Include(i => i.Requirement!).ThenInclude(r => r.Client)
            .Include(i => i.Participants).ThenInclude(p => p.Profile)
            .FirstOrDefaultAsync(ct);

        var mySkillIds = me.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.SkillId).ToList();
        var demand = await db.RequirementSkills.AsNoTracking()
            .Where(rs => mySkillIds.Contains(rs.SkillId))
            .Join(db.Requirements.Where(r => r.Status == "open"), rs => rs.RequirementId, r => r.Id, (rs, r) => rs.SkillId)
            .GroupBy(id => id).Select(g => new { SkillId = g.Key, Count = g.Count() }).ToListAsync(ct);
        var skillDemand = me.Skills.Where(s => s.Kind == SkillKinds.Has)
            .Select(s => new SkillDemandDto(s.Skill?.Name ?? "", demand.FirstOrDefault(d => d.SkillId == s.SkillId)?.Count ?? 0))
            .OrderByDescending(d => d.OpenRequirements).ToArray();

        var sixMonths = new DateTimeOffset(now.Year, now.Month, 1, 0, 0, 0, TimeSpan.Zero).AddMonths(-5);
        var matchDates = await db.Notifications.AsNoTracking()
            .Where(n => n.ProfileId == me.Id && (n.Type == NotificationTypes.Match || n.Type == NotificationTypes.Note) && n.CreatedAt >= sixMonths)
            .Select(n => n.CreatedAt).ToListAsync(ct);
        var perMonth = Enumerable.Range(0, 6).Select(i => sixMonths.AddMonths(i))
            .Select(m => new MonthCountDto(m.ToString("MMM", CultureInfo.InvariantCulture), matchDates.Count(d => d >= m && d < m.AddMonths(1)))).ToArray();

        var pastRows = mine.Where(p => p.Interview!.StartsAt < now).OrderByDescending(p => p.Interview!.StartsAt).ToList();
        var history = pastRows.Take(12).Select(p => new HistoryRowDto(p.Interview!.StartsAt, p.Interview.Requirement?.Title ?? p.Interview.Title,
            p.Interview.Requirement?.Client?.Name, p.Attendance, p.Outcome)).ToArray();

        var strength = Math.Min(100,
            40 + Math.Min(me.Skills.Count(s => s.Kind == SkillKinds.Has), 6) * 5 + (me.Skills.Any(s => s.Kind == SkillKinds.Learning) ? 5 : 0)
            + (me.ResumePath is not null ? 15 : 0) + (string.IsNullOrWhiteSpace(me.CurrentProject) ? 0 : 5) + (string.IsNullOrWhiteSpace(me.Title) ? 0 : 5));

        return new CandidateOverviewDto(
            strength,
            matchDates.Count(d => d >= now.AddDays(-30)),
            pastRows.Count(p => p.Attendance == AttendanceStatus.Appeared),
            pastRows.Count(p => p.Outcome == Outcomes.Selected),
            me.FreeHours(), me.OpenToWork, next?.ToDto().ForCandidate(me.Id), skillDemand, perMonth, history);
    }
}
