using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

/// <summary>
/// "Now available" alerts: after a candidate frees up hours, switches on "open to new projects" or adds skills,
/// tells the owner of each open requirement where that person now ranks in the top N.
/// At most one alert per person per requirement per week; people already in that pipeline are skipped.
/// </summary>
public sealed class AvailabilityService(AppDbContext db, RankingService ranking, NotificationService notify)
{
    public async Task<int> CheckAsync(Guid profileId, CancellationToken ct)
    {
        var o = ranking.Options;
        var candidates = await ranking.LoadCandidatesAsync(ct);
        var person = candidates.FirstOrDefault(c => c.Id == profileId);
        if (person is null || !person.OpenToWork || person.FreeHours(o.WeeklyCapacityHours) == 0) return 0;

        var now = DateTimeOffset.UtcNow;
        var weekAgo = now.AddDays(-7);
        var recent = (await db.AvailabilityAlerts.Where(a => a.ProfileId == profileId && a.AlertedAt > weekAgo)
            .Select(a => a.RequirementId).ToListAsync(ct)).ToHashSet();
        var inPipeline = (await db.Shortlists.Where(s => s.ProfileId == profileId).Select(s => s.RequirementId).ToListAsync(ct)).ToHashSet();
        var openIds = await db.Requirements.Where(r => r.Status == "open" && r.CreatedBy != null).Select(r => r.Id).ToListAsync(ct);

        var sent = 0;
        foreach (var id in openIds.Where(id => !recent.Contains(id) && !inPipeline.Contains(id)))
        {
            var r = await ranking.LoadRequirementAsync(id, ct);
            if (r?.CreatedBy is not { } owner) continue;
            var mine = ranking.Rank(r, candidates).FirstOrDefault(m => m.ProfileId == profileId);
            if (mine is null || mine.Rank > o.AutoNotifyTopN || mine.Total < o.AutoNotifyMinScore) continue;

            var alert = await db.AvailabilityAlerts.FirstOrDefaultAsync(a => a.RequirementId == id && a.ProfileId == profileId, ct);
            if (alert is null) db.AvailabilityAlerts.Add(new AvailabilityAlert { RequirementId = id, ProfileId = profileId, AlertedAt = now });
            else alert.AlertedAt = now;
            await db.SaveChangesAsync(ct);

            await notify.SendAsync(new[] { owner }, NotificationTypes.Available,
                $"{person.FullName} is now a {mine.Total}% match",
                $"{r.Title}: {person.FullName} has {mine.FreeHours} h free and ranks #{mine.Rank}.", r.Id, null, null, ct);
            sent++;
        }
        return sent;
    }
}

/// <summary>
/// Runs every 5 minutes: interview reminders (24 h and 1 h before), "feedback due" for Sales after an interview,
/// a nudge to candidates whose profile is 60+ days old, and the Monday summary email for Sales.
/// </summary>
public sealed class ReminderWorker(IServiceScopeFactory scopes, ILogger<ReminderWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        await Task.Delay(TimeSpan.FromSeconds(20), stop); // let the app finish starting
        while (!stop.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                await RunOnceAsync(scope.ServiceProvider, DateTimeOffset.UtcNow, stop);
            }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogWarning(ex, "Reminder run failed"); }
            await Task.Delay(TimeSpan.FromMinutes(5), stop);
        }
    }

    public static async Task RunOnceAsync(IServiceProvider sp, DateTimeOffset now, CancellationToken ct)
    {
        var db = sp.GetRequiredService<AppDbContext>();
        var notify = sp.GetRequiredService<NotificationService>();
        var email = sp.GetRequiredService<IOptions<EmailOptions>>().Value;

        var live = new[] { InterviewStatuses.Scheduled, InterviewStatuses.Rescheduled };
        var upcoming = await db.Interviews.Include(i => i.Participants).Include(i => i.Requirement)
            .Where(i => live.Contains(i.Status) && i.StartsAt > now && i.StartsAt <= now.AddHours(24)
                        && (i.Reminded24hAt == null || (i.Reminded1hAt == null && i.StartsAt <= now.AddHours(1))))
            .ToListAsync(ct);
        foreach (var iv in upcoming)
        {
            var oneHour = iv.StartsAt <= now.AddHours(1);
            var people = iv.Participants.Where(p => p.Rsvp != RsvpStatus.Declined).Select(p => p.ProfileId).ToList();
            if (iv.CreatedBy is { } owner) people.Add(owner);
            var title = oneHour ? $"Interview in 1 hour: {iv.Requirement!.Title}" : $"Interview tomorrow: {iv.Requirement!.Title}";
            await notify.SendAsync(people, NotificationTypes.Reminder, title,
                $"{iv.StartsAt:ddd d MMM, HH:mm} UTC, {iv.DurationMinutes} min, round {iv.Round}.", iv.RequirementId, iv.Id, null, ct);
            if (oneHour) { iv.Reminded1hAt = now; iv.Reminded24hAt ??= now; }
            else iv.Reminded24hAt = now;
            await db.SaveChangesAsync(ct);
        }

        // Feedback due: 30 minutes after the end, once per interview, to the person who scheduled it.
        var ended = await db.Interviews.Include(i => i.Participants).Include(i => i.Requirement)
            .Where(i => live.Contains(i.Status) && i.CreatedBy != null && i.StartsAt < now
                        && i.Participants.Any(p => p.Outcome == Outcomes.Pending && p.Attendance != AttendanceStatus.NoShow && p.Rsvp != RsvpStatus.Declined))
            .ToListAsync(ct);
        foreach (var iv in ended.Where(i => i.EndsAt.AddMinutes(30) < now))
        {
            if (await db.Notifications.AnyAsync(n => n.InterviewId == iv.Id && n.Type == NotificationTypes.Reminder && n.Title.StartsWith("Feedback due"), ct)) continue;
            var pending = iv.Participants.Count(p => p.Outcome == Outcomes.Pending && p.Attendance != AttendanceStatus.NoShow && p.Rsvp != RsvpStatus.Declined);
            await notify.SendAsync(new[] { iv.CreatedBy!.Value }, NotificationTypes.Reminder, $"Feedback due: {iv.Requirement!.Title}",
                $"Record attendance and the result for {pending} {(pending == 1 ? "person" : "people")} (round {iv.Round}).", iv.RequirementId, iv.Id, null, ct);
        }

        // Profile nudge: no update for 60 days, at most once a month.
        var stale = await db.Profiles.Where(p => p.Role == Roles.Candidate && p.Active && p.UpdatedAt < now.AddDays(-60)
                                                 && (p.LastNudgedAt == null || p.LastNudgedAt < now.AddDays(-30)))
            .Take(200).ToListAsync(ct);
        foreach (var p in stale)
        {
            await notify.SendAsync(new[] { p.Id }, NotificationTypes.Nudge, "Is your profile up to date?",
                "Your profile hasn't changed in 2 months. Check your skills, booked hours and project end date so Sales sees the right picture.", null, null, null, ct);
            p.LastNudgedAt = now;
        }
        if (stale.Count > 0) await db.SaveChangesAsync(ct);

        // Monday summary for Sales, sent once between 09:00 and 12:00 IST (03:30 to 06:30 UTC).
        if (email.WeeklySummary && now.DayOfWeek == DayOfWeek.Monday && now.TimeOfDay >= new TimeSpan(3, 30, 0) && now.TimeOfDay < new TimeSpan(6, 30, 0)
            && !await db.EmailOutbox.AnyAsync(e => e.Subject.StartsWith("TalentPool weekly summary") && e.CreatedAt > now.AddDays(-6), ct))
        {
            var reports = sp.GetRequiredService<ReportService>();
            var (subject, html) = await reports.WeeklySummaryAsync(email.AppUrl, now, ct);
            var sales = await db.Profiles.Where(p => (p.Role == Roles.Sales || p.Role == Roles.Manager || p.Role == Roles.Admin) && p.Active && p.NotifyEmail).Select(p => p.Email).ToListAsync(ct);
            foreach (var to in sales) await notify.QueueEmailAsync(to, subject, html, ct);
        }
    }
}
