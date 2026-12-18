using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Services;

namespace TalentPool.Api.Assist;

/// <summary>What the rest of the app calls. All methods return at once and never throw.</summary>
public interface IAssistSync
{
    bool Enabled { get; }
    /// <summary>Pushes (or removes) one person's resume documents in the background. Text null: read it from the stored file.</summary>
    void QueueProfile(Guid profileId, string? resumeText = null);
    /// <summary>Re-pushes every resume in the background. Returns false when the assistant is off.</summary>
    bool QueueBackfill();
    /// <summary>Pushes every resume now and records the result. Never throws.</summary>
    Task<(int Done, int Failed)> BackfillAsync(CancellationToken ct);
    /// <summary>One short GET to Atlas /v1/assist/health. True when Atlas answered with anything below 500. Never throws.</summary>
    Task<bool> CheckHealthAsync(CancellationToken ct);
    /// <summary>The last finished backfill in this process, or null.</summary>
    AssistBackfillInfo? LastBackfill { get; }
}

public sealed record AssistBackfillInfo(DateTimeOffset At, int Pushed, int Failed);

public sealed record AssistDocument(string ExternalId, string Title, string Text, string Label);

/// <summary>
/// Keeps resume text in Atlas in step with the database. Fire-and-forget: a failure is logged with ids only (never text)
/// and never reaches the user's request. Pushes are idempotent upserts (PUT), so repeating them is safe.
/// </summary>
public sealed class AssistSync(IOptions<AssistOptions> options, AssistTokenService tokens, IHttpClientFactory http,
    IServiceScopeFactory scopes, ILogger<AssistSync> log) : IAssistSync
{
    public const string ClientName = "atlas";
    private const int MaxTextLength = 200_000;
    private const string SyncSubject = "talentpool-sync";

    private AssistBackfillInfo? _last;
    public AssistBackfillInfo? LastBackfill => Volatile.Read(ref _last);

    public bool Enabled => tokens.Enabled;

    public async Task<bool> CheckHealthAsync(CancellationToken ct)
    {
        if (!Enabled) return false;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(options.Value.SyncTimeoutSeconds, 1, 5)));
            using var res = await http.CreateClient(ClientName).GetAsync($"{options.Value.ApiUrl}/v1/assist/health", timeout.Token);
            return (int)res.StatusCode < 500;
        }
        catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            log.LogInformation("Atlas health check failed: {Error}", e.GetType().Name);
            return false;
        }
    }

    public void QueueProfile(Guid profileId, string? resumeText = null)
    {
        if (!Enabled) return;
        _ = Task.Run(() => SyncProfileAsync(profileId, resumeText, CancellationToken.None));
    }

    public bool QueueBackfill()
    {
        if (!Enabled) return false;
        _ = Task.Run(() => BackfillAsync(CancellationToken.None));
        return true;
    }

    /// <summary>Loads the person and pushes their documents; removes them when the person has no resume, is turned off or is gone.</summary>
    public async Task<bool> SyncProfileAsync(Guid profileId, string? resumeText, CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>(); // fresh scope: no demo filter, sees every profile
            var p = await db.Profiles.AsNoTracking().Include(x => x.Skills).ThenInclude(s => s.Skill).FirstOrDefaultAsync(x => x.Id == profileId, ct);
            if (p is null || !p.Active || p.ResumePath is null)
            {
                return await DeleteProfileAsync(profileId, ct);
            }
            var text = resumeText;
            if (text is null)
            {
                var file = await scope.ServiceProvider.GetRequiredService<ResumeService>().ReadTextAsync(p.ResumePath, p.ResumeFileName ?? "", ct);
                if (file is null) { log.LogWarning("Atlas sync skipped for profile {ProfileId}: resume file not readable", profileId); return false; }
                text = file;
            }
            var ok = await PushAllAsync(Build(p, text), ct);
            // A person who is no longer a candidate keeps only their own document.
            if (p.Role != Roles.Candidate) ok &= await DeleteAsync(AssistLabels.SalesDocumentId(profileId), ct);
            return ok;
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            log.LogWarning("Atlas sync failed for profile {ProfileId}: {Error}", profileId, e.GetType().Name);
            return false;
        }
    }

    /// <summary>Pushes every active person who has a resume file, one at a time. Safe to run again.</summary>
    public async Task<(int Done, int Failed)> BackfillAsync(CancellationToken ct)
    {
        int done = 0, failed = 0;
        try
        {
            List<Guid> ids;
            using (var scope = scopes.CreateScope())
                ids = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Profiles.AsNoTracking()
                    .Where(p => p.Active && p.ResumePath != null).Select(p => p.Id).ToListAsync(ct);
            foreach (var id in ids)
            {
                if (await SyncProfileAsync(id, null, ct)) done++; else failed++;
            }
            Volatile.Write(ref _last, new AssistBackfillInfo(DateTimeOffset.UtcNow, done, failed));
            log.LogInformation("Atlas backfill finished: {Done} pushed, {Failed} failed", done, failed);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            log.LogWarning("Atlas backfill stopped: {Error}", e.GetType().Name);
        }
        return (done, failed);
    }

        public static IReadOnlyList<AssistDocument> Build(Profile p, string resumeText)
    {
        var text = new StringBuilder();
        text.AppendLine($"Candidate: {p.FullName}");
        if (!string.IsNullOrWhiteSpace(p.Title)) text.AppendLine($"Title: {p.Title}");
        text.AppendLine($"Experience: {p.YearsExperience:0.#} years");
        if (!string.IsNullOrWhiteSpace(p.Location)) text.AppendLine($"Location: {p.Location}");
        var has = p.Skills.Where(s => s.Kind == SkillKinds.Has && s.Skill != null).Select(s => s.Skill!.Name).OrderBy(n => n).ToArray();
        var learning = p.Skills.Where(s => s.Kind == SkillKinds.Learning && s.Skill != null).Select(s => s.Skill!.Name).OrderBy(n => n).ToArray();
        if (has.Length > 0) text.AppendLine($"Skills: {string.Join(", ", has)}");
        if (learning.Length > 0) text.AppendLine($"Learning: {string.Join(", ", learning)}");
        text.AppendLine($"Open to new projects: {(p.OpenToWork ? "yes" : "no")}");
        text.AppendLine($"Free hours per week: {p.FreeHours()}");
        if (!string.IsNullOrWhiteSpace(p.CurrentProject)) text.AppendLine($"Current project: {p.CurrentProject}");
        text.AppendLine().AppendLine("Resume:").Append(resumeText.Trim());
        var body = text.Length > MaxTextLength ? text.ToString(0, MaxTextLength) : text.ToString();

        return AssistLabels.DocumentsFor(p.Role, p.IsDemo, p.Id).Select(d => new AssistDocument(
            d.ExternalId,
            d.ExternalId.StartsWith("resume-sales-") ? $"Resume of {p.FullName}" : "My resume",
            body, d.Label)).ToArray();
    }

    public async Task<bool> DeleteProfileAsync(Guid profileId, CancellationToken ct)
    {
        var a = await DeleteAsync(AssistLabels.OwnDocumentId(profileId), ct);
        var b = await DeleteAsync(AssistLabels.SalesDocumentId(profileId), ct);
        return a && b;
    }

    public async Task<bool> PushAllAsync(IEnumerable<AssistDocument> docs, CancellationToken ct)
    {
        var ok = true;
        foreach (var d in docs) ok &= await PushAsync(d, ct);
        return ok;
    }

    /// <summary>PUT one document. Returns false on any failure; never throws.</summary>
    public async Task<bool> PushAsync(AssistDocument doc, CancellationToken ct)
    {
        var body = JsonSerializer.Serialize(new { title = doc.Title, text = doc.Text, visibility = "label", label = doc.Label });
        return await SendAsync(HttpMethod.Put, doc.ExternalId, body, ct);
    }

    /// <summary>DELETE one document (204, or 404 when it was never there). Never throws.</summary>
    public Task<bool> DeleteAsync(string externalId, CancellationToken ct) => SendAsync(HttpMethod.Delete, externalId, null, ct);

    private async Task<bool> SendAsync(HttpMethod method, string externalId, string? json, CancellationToken ct)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(Math.Max(1, options.Value.SyncTimeoutSeconds)));
            var (token, _) = tokens.Mint(SyncSubject, Array.Empty<string>(), AssistTokenService.ScopeIngest);
            using var req = new HttpRequestMessage(method, $"{options.Value.ApiUrl}/v1/assist/documents/{Uri.EscapeDataString(externalId)}");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            if (json is not null) req.Content = new StringContent(json, Encoding.UTF8, "application/json");
            using var res = await http.CreateClient(ClientName).SendAsync(req, timeout.Token);
            if (res.IsSuccessStatusCode || (method == HttpMethod.Delete && (int)res.StatusCode == 404)) return true;
            log.LogWarning("Atlas {Method} failed for document {DocumentId}: status {Status}", method.Method, externalId, (int)res.StatusCode);
            return false;
        }
        catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            log.LogWarning("Atlas {Method} failed for document {DocumentId}: {Error}", method.Method, externalId, e.GetType().Name);
            return false;
        }
    }
}
