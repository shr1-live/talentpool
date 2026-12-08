using System.Globalization;
using System.Net;
using System.Text;
using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

/// <summary>The Sales "Reports" page, the CSV exports and the Monday summary email. The dashboard stays in DashboardService.</summary>
public sealed class ReportService(AppDbContext db)
{
    public static DateTimeOffset Since(string period, DateTimeOffset now) => period switch
    {
        "30d" => now.AddDays(-30),
        "12m" => now.AddMonths(-12),
        _ => now.AddDays(-90),
    };

    public async Task<ReportDto> BuildAsync(string period, CancellationToken ct)
    {
        period = period is "30d" or "12m" ? period : "90d";
        var now = DateTimeOffset.UtcNow;
        var since = Since(period, now);

        var facts = await db.InterviewParticipants.AsNoTracking()
            .Where(p => p.Interview!.Status != InterviewStatuses.Cancelled && p.Interview.StartsAt >= since && p.Interview.StartsAt <= now)
            .Select(p => new { p.ProfileId, p.Attendance, p.Outcome, p.OutcomeReason, p.Rsvp, p.RsvpReason, p.Interview!.StartsAt, p.Interview.RequirementId })
            .ToListAsync(ct);

        var appeared = facts.Count(f => f.Attendance == AttendanceStatus.Appeared);
        var selected = facts.Count(f => f.Outcome == Outcomes.Selected);
        var noShows = facts.Count(f => f.Attendance == AttendanceStatus.NoShow);
        var attended = appeared + noShows;

        // Days from a requirement being posted to its first selection.
        var selectedReqs = facts.Where(f => f.Outcome == Outcomes.Selected).GroupBy(f => f.RequirementId)
            .Select(g => new { Id = g.Key, At = g.Min(f => f.StartsAt) }).ToList();
        var reqIds = selectedReqs.Select(x => x.Id).ToList();
        var posted = await db.Requirements.AsNoTracking().Where(r => reqIds.Contains(r.Id)).ToDictionaryAsync(r => r.Id, r => r.CreatedAt, ct);
        var days = selectedReqs.Where(x => posted.ContainsKey(x.Id)).Select(x => (x.At - posted[x.Id]).TotalDays).ToList();

        var closed = await db.Requirements.AsNoTracking().Where(r => r.Status == "closed" && r.ClosedAt >= since && r.ClosedReason != null)
            .GroupBy(r => r.ClosedReason!).Select(g => new CountDto(g.Key, g.Count())).ToListAsync(ct);

        var candidates = await db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate && p.Active).ToListAsync(ct);
        var today = DateOnly.FromDateTime(now.UtcDateTime);
        var longest = candidates.Where(p => p.AvailableSince is not null && p.FreeHours() > 0)
            .Select(p => new PersonDaysDto(p.Id, p.FullName, p.Title, (int)(now - p.AvailableSince!.Value).TotalDays, p.FreeHours()))
            .OrderByDescending(x => x.Days).Take(10).ToArray();
        var soon = candidates.Where(p => p.ProjectEndDate is { } d && d >= today && d <= today.AddDays(30))
            .Select(p => new AvailableSoonDto(p.Id, p.FullName, p.Title, p.ProjectEndDate!.Value, p.ProjectEndDate.Value.DayNumber - today.DayNumber, p.CurrentProject))
            .OrderBy(x => x.DaysLeft).ToArray();

        var names = candidates.ToDictionary(p => p.Id, p => p.FullName);
        var repeat = facts.Where(f => f.Attendance == AttendanceStatus.NoShow).GroupBy(f => f.ProfileId)
            .Where(g => g.Count() >= 2).Select(g => new CountDto(names.GetValueOrDefault(g.Key, "Former user"), g.Count()))
            .OrderByDescending(x => x.Count).Take(10).ToArray();

        return new ReportDto(
            period, appeared, selected, noShows,
            attended == 0 ? 0 : Math.Round(100.0 * noShows / attended, 1),
            days.Count == 0 ? 0 : Math.Round(days.Average(), 1),
            Count(facts.Where(f => f.Attendance == AttendanceStatus.Appeared && f.Outcome == Outcomes.Rejected).Select(f => f.OutcomeReason ?? "not given")),
            closed.OrderByDescending(c => c.Count).ToArray(),
            Count(facts.Where(f => f.Rsvp == RsvpStatus.Declined).Select(f => f.RsvpReason ?? "not given")),
            longest, soon, repeat);
    }

    private static CountDto[] Count(IEnumerable<string> labels) =>
        labels.GroupBy(x => x).Select(g => new CountDto(g.Key, g.Count())).OrderByDescending(x => x.Count).ToArray();

    // ---------------------------------------------------------------- CSV exports (open in Excel)

    public async Task<string> PipelineCsvAsync(CancellationToken ct)
    {
        var rows = await db.Shortlists.AsNoTracking()
            .Join(db.Requirements, s => s.RequirementId, r => r.Id, (s, r) => new { s, r })
            .Join(db.Profiles, x => x.s.ProfileId, p => p.Id, (x, p) => new
            {
                Requirement = x.r.Title, Client = x.r.Client != null ? x.r.Client.Name : "", Status = x.r.Status,
                Person = p.FullName, x.s.Stage, x.s.StageChangedAt, x.s.CreatedAt
            })
            .OrderBy(x => x.Requirement).ThenBy(x => x.Person).ToListAsync(ct);
        return Csv.Build(new[] { "Requirement", "Client", "Requirement status", "Person", "Stage", "Stage since", "Shortlisted on" },
            rows.Select(x => new object?[] { x.Requirement, x.Client, x.Status, x.Person, x.Stage, x.StageChangedAt, x.CreatedAt }));
    }

    public async Task<string> InterviewsCsvAsync(string period, CancellationToken ct)
    {
        var since = Since(period, DateTimeOffset.UtcNow);
        var rows = await db.InterviewParticipants.AsNoTracking()
            .Where(p => p.Interview!.StartsAt >= since)
            .Select(p => new
            {
                p.Interview!.StartsAt, Requirement = p.Interview.Requirement!.Title,
                Client = p.Interview.Requirement.Client != null ? p.Interview.Requirement.Client.Name : "",
                p.Interview.Round, p.Interview.Mode, InterviewStatus = p.Interview.Status, Person = p.Profile!.FullName,
                p.Rsvp, p.Attendance, p.Outcome, p.OutcomeReason, p.TechRating, p.CommRating
            })
            .OrderByDescending(x => x.StartsAt).ToListAsync(ct);
        return Csv.Build(new[] { "Date", "Requirement", "Client", "Round", "Mode", "Interview status", "Person", "Response", "Attendance", "Outcome", "Reason", "Technical (1-5)", "Communication (1-5)" },
            rows.Select(x => new object?[] { x.StartsAt, x.Requirement, x.Client, x.Round, x.Mode, x.InterviewStatus, x.Person, x.Rsvp, x.Attendance, x.Outcome, x.OutcomeReason, x.TechRating, x.CommRating }));
    }

    // ---------------------------------------------------------------- Monday summary

    public async Task<(string Subject, string Html)> WeeklySummaryAsync(string appUrl, DateTimeOffset now, CancellationToken ct)
    {
        var weekEnd = now.AddDays(7);
        var open = await db.Requirements.CountAsync(r => r.Status == "open", ct);
        var thisWeek = await db.Interviews.CountAsync(i => i.Status != InterviewStatuses.Cancelled && i.StartsAt >= now && i.StartsAt < weekEnd, ct);
        var selectedLastWeek = await db.InterviewParticipants.CountAsync(p => p.Outcome == Outcomes.Selected && p.FeedbackAt >= now.AddDays(-7), ct);
        var feedbackDue = await db.InterviewParticipants.CountAsync(p => p.Outcome == Outcomes.Pending && p.Attendance != AttendanceStatus.NoShow
            && p.Interview!.Status != InterviewStatuses.Cancelled && p.Interview.StartsAt < now.AddHours(-2), ct);
        var report = await BuildAsync("30d", ct);

        static string H(string s) => WebUtility.HtmlEncode(s);
        var longest = string.Join("", report.LongestAvailable.Take(5).Select(p => $"<li>{H(p.Name)}: {p.Days} days, {p.FreeHours} h free</li>"));
        var soon = string.Join("", report.AvailableSoon.Take(5).Select(p => $"<li>{H(p.Name)}: free from {p.EndDate:d MMM}</li>"));
        var body = $"""
            <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a">
              <div style="font-weight:700;font-size:15px;color:#000090;margin-bottom:20px">TalentPool</div>
              <h1 style="font-size:20px;margin:0 0 16px">Week of {now:d MMM}</h1>
              <table style="font-size:15px;line-height:1.8">
                <tr><td style="padding-right:24px">Open requirements</td><td><b>{open}</b></td></tr>
                <tr><td>Interviews this week</td><td><b>{thisWeek}</b></td></tr>
                <tr><td>Selected last week</td><td><b>{selectedLastWeek}</b></td></tr>
                <tr><td>Feedback still to record</td><td><b>{feedbackDue}</b></td></tr>
              </table>
              {(longest.Length > 0 ? $"<h2 style=\"font-size:15px;margin:20px 0 6px\">Available the longest</h2><ul style=\"margin:0;padding-left:18px\">{longest}</ul>" : "")}
              {(soon.Length > 0 ? $"<h2 style=\"font-size:15px;margin:20px 0 6px\">Free in the next 30 days</h2><ul style=\"margin:0;padding-left:18px\">{soon}</ul>" : "")}
              <p style="margin:24px 0 0"><a href="{H(appUrl.TrimEnd('/'))}/sales/reports" style="background:#000090;color:#fff;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block">Open reports</a></p>
            </div>
            """;
        return ($"TalentPool weekly summary, {now:d MMM}", body);
    }
}
