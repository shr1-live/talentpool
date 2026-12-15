using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

/// <summary>Real-time channel. Each signed-in browser joins the group "profile:{id}".</summary>
public sealed class NotificationHub(CurrentUser current) : Hub
{
    public static string GroupFor(Guid profileId) => $"profile:{profileId}";

    public override async Task OnConnectedAsync()
    {
        var me = await current.GetAsync(Context.ConnectionAborted);
        await Groups.AddToGroupAsync(Context.ConnectionId, GroupFor(me.Id));
        await base.OnConnectedAsync();
    }
}

/// <summary>Stores a notification, pushes it live over SignalR and queues an email if the person opted in.</summary>
public sealed class NotificationService(AppDbContext db, IHubContext<NotificationHub> hub, IOptions<EmailOptions> email, TeamsNotifier teams)
{
    /// <param name="ics">Optional calendar file per recipient email (interview invites, reschedules, cancellations).</param>
    public async Task<int> SendAsync(
        IEnumerable<Guid> recipientIds, string type, string title, string body,
        Guid? requirementId = null, Guid? interviewId = null, Profile? sender = null, CancellationToken ct = default,
        Func<Profile, string?>? ics = null, bool sendEmail = true)
    {
        var ids = recipientIds.Distinct().ToList();
        if (ids.Count == 0) return 0;
        var recipients = await db.Profiles.Where(p => ids.Contains(p.Id) && p.Active).ToListAsync(ct);
        var rows = recipients.Select(r => new Notification
        {
            Id = Guid.NewGuid(), ProfileId = r.Id, Type = type, Title = title, Body = body,
            RequirementId = requirementId, InterviewId = interviewId, SenderId = sender?.Id, CreatedAt = DateTimeOffset.UtcNow
        }).ToList();
        db.Notifications.AddRange(rows);

        var app = email.Value.AppUrl.TrimEnd('/');
        foreach (var person in recipients.Where(p => p.NotifyEmail && sendEmail))
        {
            db.EmailOutbox.Add(new EmailOutbox
            {
                Id = Guid.NewGuid(), ToEmail = person.Email, Subject = title,
                Html = EmailTemplates.Wrap(title, body, "Open TalentPool", app + LinkFor(person, type)),
                Ics = ics?.Invoke(person), CreatedAt = DateTimeOffset.UtcNow,
            });
        }
        await db.SaveChangesAsync(ct);

        // Sales events also go to the Sales channel in Teams (when configured).
        if (rows.Count > 0 && ToTeams(type, title))
            teams.Post(title, body, type is NotificationTypes.Reminder or NotificationTypes.Rsvp ? "/sales/invites" : "/sales/ranked");

        foreach (var (row, person) in rows.Zip(recipients))
        {
            if (!person.NotifyInApp) continue;
            var dto = new NotificationDto(row.Id, row.Type, row.Title, row.Body, row.RequirementId, row.InterviewId, sender?.FullName, false, row.CreatedAt);
            await hub.Clients.Group(NotificationHub.GroupFor(person.Id)).SendAsync("notification", dto, ct);
        }
        return rows.Count;
    }

    /// <summary>Queues an email that has no in-app notification (the Monday summary).</summary>
    public async Task QueueEmailAsync(string to, string subject, string html, CancellationToken ct = default)
    {
        db.EmailOutbox.Add(new EmailOutbox { Id = Guid.NewGuid(), ToEmail = to, Subject = subject, Html = html, CreatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Which notifications are posted to the Sales Teams channel. Candidate-only messages never are.</summary>
    private static bool ToTeams(string type, string title) => type switch
    {
        NotificationTypes.Available or NotificationTypes.Interest => true,
        NotificationTypes.Rsvp => !title.StartsWith("Accepted"),
        NotificationTypes.Reminder => title.StartsWith("Feedback due"),
        _ => false,
    };

    private static string LinkFor(Profile p, string type) => (p.Role, type) switch
    {
        (Roles.Candidate, NotificationTypes.Invite or NotificationTypes.Reschedule or NotificationTypes.Reminder or NotificationTypes.Result) => "/candidate/interviews",
        (Roles.Candidate, NotificationTypes.Nudge) => "/candidate/profile",
        (Roles.Candidate, _) => "/candidate/opportunities",
        (_, NotificationTypes.Rsvp or NotificationTypes.Reminder) => "/sales/invites",
        (_, NotificationTypes.Approval) => "/sales/approvals",
        _ => "/sales/ranked",
    };

    /// <summary>Tells open pages to refetch (used when an interview moves, so both views update instantly).</summary>
    public Task PingAsync(IEnumerable<Guid> profileIds, string topic, CancellationToken ct = default) =>
        hub.Clients.Groups(profileIds.Distinct().Select(NotificationHub.GroupFor).ToList()).SendAsync("changed", topic, ct);

    public async Task LogAsync(Guid? actorId, Guid? requirementId, string message, CancellationToken ct = default)
    {
        db.ActivityLog.Add(new ActivityLog { ActorId = actorId, RequirementId = requirementId, Message = message, CreatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
    }
}
