using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using TalentMatch.Api.Auth;
using TalentMatch.Api.Contracts;
using TalentMatch.Api.Data;
using TalentMatch.Api.Domain;

namespace TalentMatch.Api.Services;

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

public interface IEmailSender
{
    Task SendAsync(string to, string subject, string body, CancellationToken ct = default);
}

/// <summary>Default email sender: logs instead of sending. Swap for SendGrid, SES or SMTP in production (docs/ROADMAP.md).</summary>
public sealed class LoggingEmailSender(ILogger<LoggingEmailSender> log) : IEmailSender
{
    public Task SendAsync(string to, string subject, string body, CancellationToken ct = default)
    {
        log.LogInformation("Email to {To}: {Subject}", to, subject);
        return Task.CompletedTask;
    }
}

/// <summary>Stores a notification, pushes it live over SignalR and emails it if the person opted in.</summary>
public sealed class NotificationService(AppDbContext db, IHubContext<NotificationHub> hub, IEmailSender email)
{
    public async Task<int> SendAsync(
        IEnumerable<Guid> recipientIds, string type, string title, string body,
        Guid? requirementId = null, Guid? interviewId = null, Profile? sender = null, CancellationToken ct = default)
    {
        var ids = recipientIds.Distinct().ToList();
        if (ids.Count == 0) return 0;
        var recipients = await db.Profiles.Where(p => ids.Contains(p.Id)).ToListAsync(ct);

        var rows = recipients.Select(r => new Notification
        {
            Id = Guid.NewGuid(), ProfileId = r.Id, Type = type, Title = title, Body = body,
            RequirementId = requirementId, InterviewId = interviewId, SenderId = sender?.Id, CreatedAt = DateTimeOffset.UtcNow
        }).ToList();
        db.Notifications.AddRange(rows);
        await db.SaveChangesAsync(ct);

        foreach (var (row, person) in rows.Zip(recipients))
        {
            var dto = new NotificationDto(row.Id, row.Type, row.Title, row.Body, row.RequirementId, row.InterviewId, sender?.FullName, false, row.CreatedAt);
            if (person.NotifyInApp)
                await hub.Clients.Group(NotificationHub.GroupFor(person.Id)).SendAsync("notification", dto, ct);
            if (person.NotifyEmail)
                await email.SendAsync(person.Email, title, body, ct);
        }
        return rows.Count;
    }

    /// <summary>Tells open pages to refetch (used when an interview moves, so both views update instantly).</summary>
    public Task PingAsync(IEnumerable<Guid> profileIds, string topic, CancellationToken ct = default) =>
        hub.Clients.Groups(profileIds.Distinct().Select(NotificationHub.GroupFor).ToList()).SendAsync("changed", topic, ct);

    public async Task LogAsync(Guid? actorId, Guid? requirementId, string message, CancellationToken ct = default)
    {
        db.ActivityLog.Add(new ActivityLog { ActorId = actorId, RequirementId = requirementId, Message = message, CreatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
    }
}
