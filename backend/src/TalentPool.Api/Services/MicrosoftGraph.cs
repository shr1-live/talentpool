using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

/// <summary>
/// Microsoft 365 through Microsoft Graph (app-only). Off unless TenantId, ClientId, ClientSecret and OrganizerEmail are set.
/// Entra app permission needed: Calendars.ReadWrite (application), admin-consented, ideally limited to the organiser
/// mailbox with an application access policy. With CreateTeamsMeetings the event gets a Teams link.
/// </summary>
public sealed class MicrosoftOptions
{
    public string TenantId { get; set; } = "";
    public string ClientId { get; set; } = "";
    public string ClientSecret { get; set; } = "";
    /// <summary>Mailbox that owns interview events, e.g. talentpool@company.com.</summary>
    public string OrganizerEmail { get; set; } = "";
    public bool CreateTeamsMeetings { get; set; } = true;
}

public sealed record GraphEvent(string Id, string? JoinUrl);

public sealed class MicrosoftGraph(IOptions<MicrosoftOptions> options, IHttpClientFactory http, ILogger<MicrosoftGraph> log)
{
    private readonly MicrosoftOptions o = options.Value;
    private string? token;
    private DateTimeOffset tokenExpires;
    private readonly SemaphoreSlim gate = new(1, 1);

    public bool Enabled => !string.IsNullOrWhiteSpace(o.TenantId) && !string.IsNullOrWhiteSpace(o.ClientId)
        && !string.IsNullOrWhiteSpace(o.ClientSecret) && !string.IsNullOrWhiteSpace(o.OrganizerEmail);

    private async Task<HttpClient?> ClientAsync(CancellationToken ct)
    {
        if (!Enabled) return null;
        await gate.WaitAsync(ct);
        try
        {
            if (token is null || DateTimeOffset.UtcNow > tokenExpires)
            {
                using var c = http.CreateClient("graph");
                var res = await c.PostAsync($"https://login.microsoftonline.com/{o.TenantId}/oauth2/v2.0/token", new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["client_id"] = o.ClientId, ["client_secret"] = o.ClientSecret, ["scope"] = "https://graph.microsoft.com/.default", ["grant_type"] = "client_credentials",
                }), ct);
                if (!res.IsSuccessStatusCode) { log.LogWarning("Graph token request failed: {Status}", res.StatusCode); return null; }
                var j = await res.Content.ReadFromJsonAsync<JsonNode>(ct);
                token = j?["access_token"]?.GetValue<string>();
                tokenExpires = DateTimeOffset.UtcNow.AddSeconds((j?["expires_in"]?.GetValue<int>() ?? 3600) - 120);
            }
        }
        finally { gate.Release(); }
        var client = http.CreateClient("graph");
        client.BaseAddress = new Uri("https://graph.microsoft.com/v1.0/");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private string Mailbox => $"users/{Uri.EscapeDataString(o.OrganizerEmail)}/events";

    private static object Time(DateTimeOffset t) => new { dateTime = t.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss"), timeZone = "UTC" };

    /// <summary>Creates the Outlook event (Outlook sends the invites) with a Teams link. Null when off or on failure.</summary>
    public async Task<GraphEvent?> CreateAsync(Interview iv, string subject, string body, IEnumerable<(string Email, string Name)> attendees, CancellationToken ct)
    {
        try
        {
            using var c = await ClientAsync(ct);
            if (c is null) return null;
            var res = await c.PostAsJsonAsync(Mailbox, new
            {
                subject,
                body = new { contentType = "text", content = body },
                start = Time(iv.StartsAt),
                end = Time(iv.StartsAt.AddMinutes(iv.DurationMinutes)),
                attendees = attendees.Select(a => new { emailAddress = new { address = a.Email, name = a.Name }, type = "required" }),
                isOnlineMeeting = o.CreateTeamsMeetings && string.IsNullOrWhiteSpace(iv.MeetingUrl),
                onlineMeetingProvider = "teamsForBusiness",
                location = string.IsNullOrWhiteSpace(iv.MeetingUrl) ? null : new { displayName = iv.MeetingUrl },
                allowNewTimeProposals = true,
                transactionId = iv.Id.ToString(),
            }, ct);
            if (!res.IsSuccessStatusCode) { log.LogWarning("Graph create event failed: {Status}", res.StatusCode); return null; }
            var j = await res.Content.ReadFromJsonAsync<JsonNode>(ct);
            return new GraphEvent(j!["id"]!.GetValue<string>(), j["onlineMeeting"]?["joinUrl"]?.GetValue<string>());
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogWarning(e, "Graph create event failed"); return null; }
    }

    public async Task MoveAsync(string eventId, DateTimeOffset start, int minutes, CancellationToken ct)
    {
        try
        {
            using var c = await ClientAsync(ct);
            if (c is null) return;
            var res = await c.PatchAsJsonAsync($"{Mailbox}/{Uri.EscapeDataString(eventId)}", new { start = Time(start), end = Time(start.AddMinutes(minutes)) }, ct);
            if (!res.IsSuccessStatusCode) log.LogWarning("Graph move event failed: {Status}", res.StatusCode);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogWarning(e, "Graph move event failed"); }
    }

    public async Task CancelAsync(string eventId, string comment, CancellationToken ct)
    {
        try
        {
            using var c = await ClientAsync(ct);
            if (c is null) return;
            var res = await c.PostAsJsonAsync($"{Mailbox}/{Uri.EscapeDataString(eventId)}/cancel", new { comment }, ct);
            if (!res.IsSuccessStatusCode) log.LogWarning("Graph cancel event failed: {Status}", res.StatusCode);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogWarning(e, "Graph cancel event failed"); }
    }
}
