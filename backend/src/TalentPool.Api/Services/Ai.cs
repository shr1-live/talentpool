using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;

namespace TalentPool.Api.Services;

/// <summary>
/// Optional AI for the resume builder. Provider "none" (default) turns it off and the app uses the rule-based matching only.
/// "anthropic" uses Claude (ApiKey, Model); "azure" uses Azure OpenAI (Endpoint, Deployment, ApiKey).
/// </summary>
public sealed class AiOptions
{
    public string Provider { get; set; } = "none";
    public string ApiKey { get; set; } = "";
    public string Model { get; set; } = "claude-sonnet-4-5";
    public string Endpoint { get; set; } = "";
    public string Deployment { get; set; } = "";
    public int MaxTokens { get; set; } = 900;
}

public sealed class AiClient(IOptions<AiOptions> options, IHttpClientFactory http, ILogger<AiClient> log)
{
    private readonly AiOptions o = options.Value;

    public bool Enabled => o.Provider is "anthropic" or "azure" && !string.IsNullOrWhiteSpace(o.ApiKey)
        && (o.Provider != "azure" || (!string.IsNullOrWhiteSpace(o.Endpoint) && !string.IsNullOrWhiteSpace(o.Deployment)));

    /// <summary>Sends one prompt and returns the model's text, or null if AI is off or the call failed.</summary>
    public async Task<string?> CompleteAsync(string system, string user, CancellationToken ct)
    {
        if (!Enabled) return null;
        var client = http.CreateClient("ai");
        client.Timeout = TimeSpan.FromSeconds(45);
        try
        {
            HttpResponseMessage res;
            if (o.Provider == "anthropic")
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.anthropic.com/v1/messages")
                {
                    Content = JsonContent.Create(new { model = o.Model, max_tokens = o.MaxTokens, system, messages = new[] { new { role = "user", content = user } } }),
                };
                req.Headers.Add("x-api-key", o.ApiKey);
                req.Headers.Add("anthropic-version", "2023-06-01");
                res = await client.SendAsync(req, ct);
                if (!res.IsSuccessStatusCode) { log.LogWarning("AI call failed: {Status}", res.StatusCode); return null; }
                var j = await res.Content.ReadFromJsonAsync<JsonNode>(ct);
                return j?["content"]?[0]?["text"]?.GetValue<string>();
            }
            using (var req = new HttpRequestMessage(HttpMethod.Post, $"{o.Endpoint.TrimEnd('/')}/openai/deployments/{o.Deployment}/chat/completions?api-version=2024-06-01")
            {
                Content = JsonContent.Create(new { max_tokens = o.MaxTokens, messages = new[] { new { role = "system", content = system }, new { role = "user", content = user } } }),
            })
            {
                req.Headers.Add("api-key", o.ApiKey);
                res = await client.SendAsync(req, ct);
            }
            if (!res.IsSuccessStatusCode) { log.LogWarning("AI call failed: {Status}", res.StatusCode); return null; }
            var a = await res.Content.ReadFromJsonAsync<JsonNode>(ct);
            return a?["choices"]?[0]?["message"]?["content"]?.GetValue<string>();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException)
        {
            log.LogWarning(e, "AI call failed");
            return null;
        }
    }
}

/// <summary>Prompts for the resume builder. Every prompt forbids inventing facts.</summary>
public static class ResumeAiPrompts
{
    public const string Rules =
        "You help an internal staffing team present a consultant's real experience for a job description. " +
        "Never invent employers, dates, numbers, skills, tools or achievements that are not in the material given. " +
        "Use plain British English, no buzzword padding, no first person pronouns in bullets.";

    public static string Bullet(string jd, string bullet) =>
        $"Job description:\n{jd}\n\nResume bullet:\n{bullet}\n\n" +
        "Rewrite the bullet so it starts with a strong past-tense or present-tense verb, is under 30 words, and uses the job description's wording " +
        "where it describes the same thing. Keep every fact and number; add none. Reply with the bullet only.";

    public static string Summary(string jd, string resume) =>
        $"Job description:\n{jd}\n\nResume (JSON):\n{resume}\n\n" +
        "Write a 2-3 sentence professional summary (50-80 words) for this person aimed at this role, using only facts from the resume. Reply with the summary only.";

    public static string Review(string jd, string resume) =>
        $"Job description:\n{jd}\n\nResume (JSON):\n{resume}\n\n" +
        "Assess how well this resume fits the job. Count related experience even when worded differently. Reply with JSON only, no code fence: " +
        "{\"score\": 0-100, \"strengths\": [up to 4 short points], \"gaps\": [up to 4 short points], \"suggestions\": [up to 4 concrete edits the person could make if true]}";
}
