using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

// Email: notifications are queued in email_outbox (so a slow or failing mail server never breaks a request)
// and sent by EmailWorker through IEmailSender. Configure in appsettings "Email" (docs/DEPLOYMENT.md).

public sealed class EmailOptions
{
    /// <summary>"log" (default: write to the log only) or "smtp".</summary>
    public string Provider { get; set; } = "log";
    public string From { get; set; } = "TalentPool <no-reply@talentpool.local>";
    /// <summary>Web app address used in email links, e.g. https://talentpool.vercel.app.</summary>
    public string AppUrl { get; set; } = "http://localhost:4200";
    public string SmtpHost { get; set; } = "";
    public int SmtpPort { get; set; } = 587;
    public string SmtpUser { get; set; } = "";
    public string SmtpPassword { get; set; } = "";
    public bool SmtpSsl { get; set; } = true;
    /// <summary>Monday summary for Sales: off unless set.</summary>
    public bool WeeklySummary { get; set; } = true;
}

public sealed record EmailMessage(string To, string Subject, string Html, string? Ics = null);

public interface IEmailSender
{
    Task SendAsync(EmailMessage message, CancellationToken ct = default);
}

/// <summary>Default: logs instead of sending, so local runs never email anyone.</summary>
public sealed class LoggingEmailSender(ILogger<LoggingEmailSender> log) : IEmailSender
{
    public Task SendAsync(EmailMessage m, CancellationToken ct = default)
    {
        log.LogInformation("Email to {To}: {Subject}{Ics}", m.To, m.Subject, m.Ics is null ? "" : " (+ calendar invite)");
        return Task.CompletedTask;
    }
}

/// <summary>Plain SMTP: works with Microsoft 365 (smtp.office365.com:587), SendGrid (smtp.sendgrid.net:587) and most providers.</summary>
public sealed class SmtpEmailSender(IOptions<EmailOptions> options) : IEmailSender
{
    public async Task SendAsync(EmailMessage m, CancellationToken ct = default)
    {
        var o = options.Value;
        using var msg = new MailMessage { From = new MailAddress(ParseAddress(o.From).Address, ParseAddress(o.From).Name), Subject = m.Subject, IsBodyHtml = true, Body = m.Html };
        msg.To.Add(m.To);
        if (m.Ics is not null)
        {
            var calendar = new ContentType("text/calendar") { CharSet = "utf-8" };
            calendar.Parameters.Add("method", m.Ics.Contains("METHOD:CANCEL") ? "CANCEL" : "REQUEST");
            msg.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(m.Ics, calendar));
            msg.Attachments.Add(new Attachment(new MemoryStream(Encoding.UTF8.GetBytes(m.Ics)), "invite.ics", "text/calendar"));
        }
        using var client = new SmtpClient(o.SmtpHost, o.SmtpPort)
        {
            EnableSsl = o.SmtpSsl,
            Credentials = string.IsNullOrEmpty(o.SmtpUser) ? null : new NetworkCredential(o.SmtpUser, o.SmtpPassword),
        };
        await client.SendMailAsync(msg, ct);
    }

    private static (string Address, string? Name) ParseAddress(string from)
    {
        var lt = from.IndexOf('<');
        return lt < 0 ? (from.Trim(), null) : (from[(lt + 1)..].TrimEnd('>', ' '), from[..lt].Trim());
    }
}

/// <summary>Sends queued emails every 30 seconds. Gives up after 5 attempts.</summary>
public sealed class EmailWorker(IServiceScopeFactory scopes, IEmailSender sender, ILogger<EmailWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try { await SendBatchAsync(stop); }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogWarning(ex, "Email batch failed"); }
            await Task.Delay(TimeSpan.FromSeconds(30), stop);
        }
    }

    private async Task SendBatchAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var batch = await db.EmailOutbox.Where(e => e.Status == "queued").OrderBy(e => e.CreatedAt).Take(25).ToListAsync(ct);
        foreach (var e in batch)
        {
            try
            {
                await sender.SendAsync(new EmailMessage(e.ToEmail, e.Subject, e.Html, e.Ics), ct);
                e.Status = "sent";
                e.SentAt = DateTimeOffset.UtcNow;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                e.Attempts++;
                e.LastError = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
                if (e.Attempts >= 5) e.Status = "failed";
            }
        }
        if (batch.Count > 0) await db.SaveChangesAsync(ct);
    }
}

/// <summary>Simple, readable HTML email in the TalentPool look. No images, so it renders everywhere.</summary>
public static class EmailTemplates
{
    /// <summary>An availability question for a lead: one block per person with Approve and Decline buttons that work without signing in.</summary>
    public static string Approval(string title, string intro, IEnumerable<(string Person, string Details, string ApproveUrl, string DeclineUrl)> rows, string? allUrl, string openUrl)
    {
        static string H(string s) => WebUtility.HtmlEncode(s);
        static string Btn(string label, string url, string bg) =>
            $"<a href=\"{H(url)}\" style=\"background:{bg};color:#fff;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block;margin:0 8px 8px 0;min-width:96px;text-align:center\">{H(label)}</a>";
        var blocks = string.Concat(rows.Select(r => $"""
            <div style="border:1px solid #d9d9e3;padding:14px 16px;margin:0 0 12px">
              <div style="font-weight:700;font-size:15px">{H(r.Person)}</div>
              <div style="font-size:13px;color:#444;margin:4px 0 12px;line-height:1.5">{H(r.Details)}</div>
              {Btn("Approve", r.ApproveUrl, "#0a7d3b")}{Btn("Decline", r.DeclineUrl, "#a3271f")}
            </div>
            """));
        var all = allUrl is null ? "" : $"<p style=\"margin:16px 0 0\">{Btn("Approve all", allUrl, "#000090")}</p>";
        return $"""
            <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a">
              <div style="font-weight:700;font-size:15px;color:#000090;margin-bottom:20px">TalentPool</div>
              <h1 style="font-size:20px;line-height:1.3;margin:0 0 12px">{H(title)}</h1>
              <p style="font-size:15px;line-height:1.55;margin:0 0 16px">{H(intro)}</p>
              {blocks}{all}
              <p style="font-size:13px;margin-top:20px"><a href="{H(openUrl)}" style="color:#000090">Open in TalentPool</a></p>
              <p style="font-size:12px;color:#6b6b6b;margin-top:24px">The buttons work from any device without signing in. They are for you only, so please don't forward this email.</p>
            </div>
            """;
    }

    public static string Wrap(string title, string body, string? actionLabel, string? actionUrl)
    {
        static string H(string s) => WebUtility.HtmlEncode(s);
        var button = actionUrl is null ? "" :
            $"<p style=\"margin:24px 0 0\"><a href=\"{H(actionUrl)}\" style=\"background:#000090;color:#fff;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block\">{H(actionLabel ?? "Open TalentPool")}</a></p>";
        return $"""
            <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a">
              <div style="font-weight:700;font-size:15px;color:#000090;margin-bottom:20px">TalentPool</div>
              <h1 style="font-size:20px;line-height:1.3;margin:0 0 12px">{H(title)}</h1>
              <p style="font-size:15px;line-height:1.55;margin:0">{H(body)}</p>
              {button}
              <p style="font-size:12px;color:#6b6b6b;margin-top:32px">You get these emails because email notifications are on in your TalentPool profile.</p>
            </div>
            """;
    }
}

// ---------------------------------------------------------------- Teams channel (Sales)

public sealed class TeamsOptions
{
    /// <summary>
    /// Incoming webhook of a Sales channel. In Teams: channel ⋯ → Workflows → "Post to a channel when a webhook request is received".
    /// Leave empty to turn Teams posts off.
    /// </summary>
    public string WebhookUrl { get; set; } = "";
    /// <summary>
    /// Optional second webhook for the team leads' channel. Availability questions go here, with Approve and Decline
    /// buttons on the card. Empty: they go to <see cref="WebhookUrl"/>.
    /// </summary>
    public string ApprovalsWebhookUrl { get; set; } = "";
}

public sealed record TeamsAction(string Title, string Url);
public sealed record TeamsFact(string Title, string Value);
public sealed record TeamsMessage(string Title, string Text, string? Url, TeamsAction[]? Actions = null, TeamsFact[]? Facts = null, bool Leads = false);

/// <summary>
/// Posts Sales events to one Teams channel as adaptive cards. Messages are queued in memory and sent by a
/// background loop, so a slow or failing webhook never delays a request. Personal Teams messages need Graph (phase 3).
/// </summary>
public sealed class TeamsNotifier(IOptions<TeamsOptions> options, IOptions<EmailOptions> email, IHttpClientFactory http, ILogger<TeamsNotifier> log) : BackgroundService
{
    private readonly System.Threading.Channels.Channel<TeamsMessage> _queue =
        System.Threading.Channels.Channel.CreateBounded<TeamsMessage>(new System.Threading.Channels.BoundedChannelOptions(500) { FullMode = System.Threading.Channels.BoundedChannelFullMode.DropOldest });

    public bool Enabled => !string.IsNullOrWhiteSpace(options.Value.WebhookUrl);
    private string? LeadsUrl => string.IsNullOrWhiteSpace(options.Value.ApprovalsWebhookUrl) ? (Enabled ? options.Value.WebhookUrl : null) : options.Value.ApprovalsWebhookUrl;

    /// <summary>Posts a card to the leads' channel with one-tap buttons. Paths are app paths, e.g. /sales/approvals.</summary>
    public void PostToLeads(string title, string text, TeamsFact[] facts, params (string Title, string Path)[] actions)
    {
        if (LeadsUrl is null) return;
        var app = email.Value.AppUrl.TrimEnd('/');
        _queue.Writer.TryWrite(new TeamsMessage(title, text, null, actions.Select(a => new TeamsAction(a.Title, app + a.Path)).ToArray(), facts, Leads: true));
    }

    /// <param name="path">App path for the "Open" button, e.g. /sales/ranked.</param>
    public void Post(string title, string text, string? path = null)
    {
        if (!Enabled) return;
        _queue.Writer.TryWrite(new TeamsMessage(title, text, path is null ? null : email.Value.AppUrl.TrimEnd('/') + path));
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        await foreach (var m in _queue.Reader.ReadAllAsync(stop))
        {
            try
            {
                using var client = http.CreateClient("teams");
                client.Timeout = TimeSpan.FromSeconds(10);
                var url = m.Leads ? LeadsUrl : options.Value.WebhookUrl;
                if (string.IsNullOrWhiteSpace(url)) continue;
                var res = await client.PostAsJsonAsync(url, Card(m), stop);
                if (!res.IsSuccessStatusCode) log.LogWarning("Teams webhook answered {Status}", (int)res.StatusCode);
            }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogWarning(ex, "Teams post failed"); }
        }
    }

    internal static object Card(TeamsMessage m) => new
    {
        type = "message",
        attachments = new[]
        {
            new
            {
                contentType = "application/vnd.microsoft.card.adaptive",
                content = new Dictionary<string, object?>
                {
                    ["$schema"] = "http://adaptivecards.io/schemas/adaptive-card.json",
                    ["type"] = "AdaptiveCard",
                    ["version"] = "1.4",
                    ["body"] = new object[]
                    {
                        new { type = "TextBlock", text = m.Title, weight = "Bolder", size = "Medium", wrap = true },
                        new { type = "TextBlock", text = m.Text, wrap = true },
                    }.Concat(m.Facts is { Length: > 0 } f ? new object[] { new { type = "FactSet", facts = f.Select(x => new { title = x.Title, value = x.Value }).ToArray() } } : Array.Empty<object>()).ToArray(),
                    ["actions"] = m.Actions is { Length: > 0 } a
                        ? a.Select(x => (object)new { type = "Action.OpenUrl", title = x.Title, url = x.Url }).ToArray()
                        : m.Url is null ? Array.Empty<object>() : new object[] { new { type = "Action.OpenUrl", title = "Open TalentPool", url = m.Url } },
                },
            },
        },
    };
}
