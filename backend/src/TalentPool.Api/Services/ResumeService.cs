using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using DocumentFormat.OpenXml.Packaging;
using Microsoft.Extensions.Options;
using TalentPool.Api.Auth;
using UglyToad.PdfPig;

namespace TalentPool.Api.Services;

/// <summary>
/// Reads resumes (PDF, DOCX, TXT) to plain text and stores the file in Supabase Storage.
/// Without Supabase credentials the file is kept on local disk under ./uploads (development only).
/// </summary>
public sealed class ResumeService(IOptions<SupabaseOptions> supabase, IHttpClientFactory httpFactory, IWebHostEnvironment env, ILogger<ResumeService> log)
{
    public const long MaxBytes = 5 * 1024 * 1024;
    private static readonly string[] Allowed = { ".pdf", ".docx", ".txt" };

    public static bool IsAllowed(string fileName) => Allowed.Contains(Path.GetExtension(fileName).ToLowerInvariant());

    public static string ContentTypeFor(string fileName) => Path.GetExtension(fileName).ToLowerInvariant() switch
    {
        ".pdf" => "application/pdf",
        ".docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        _ => "text/plain"
    };

    public static string ExtractText(byte[] bytes, string fileName)
    {
        switch (Path.GetExtension(fileName).ToLowerInvariant())
        {
            case ".pdf":
            {
                using var pdf = PdfDocument.Open(bytes);
                var sb = new StringBuilder();
                foreach (var page in pdf.GetPages()) sb.AppendLine(page.Text);
                return sb.ToString();
            }
            case ".docx":
            {
                using var ms = new MemoryStream(bytes);
                using var doc = WordprocessingDocument.Open(ms, false);
                return doc.MainDocumentPart?.Document?.Body?.InnerText ?? "";
            }
            default:
                return Encoding.UTF8.GetString(bytes);
        }
    }

    /// <summary>Saves the file and returns its storage path.</summary>
    public async Task<string> StoreAsync(Guid profileId, byte[] bytes, string fileName, CancellationToken ct)
    {
        var safeName = string.Concat(Path.GetFileName(fileName).Select(ch => char.IsLetterOrDigit(ch) || ch is '.' or '-' or '_' ? ch : '_'));
        var path = $"{profileId}/{DateTimeOffset.UtcNow:yyyyMMddHHmmss}_{safeName}";
        var o = supabase.Value;

        if (string.IsNullOrWhiteSpace(o.Url) || string.IsNullOrWhiteSpace(o.ServiceRoleKey))
        {
            var dir = Path.Combine(env.ContentRootPath, "uploads", profileId.ToString());
            Directory.CreateDirectory(dir);
            await File.WriteAllBytesAsync(Path.Combine(env.ContentRootPath, "uploads", path), bytes, ct);
            log.LogWarning("Supabase Storage is not configured; resume saved to local disk at uploads/{Path}", path);
            return "local:" + path;
        }

        var http = Client(o);
        using var content = new ByteArrayContent(bytes);
        content.Headers.ContentType = new MediaTypeHeaderValue(ContentTypeFor(fileName));
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{o.Url.TrimEnd('/')}/storage/v1/object/{o.ResumeBucket}/{path}") { Content = content };
        req.Headers.Add("x-upsert", "true");
        using var res = await http.SendAsync(req, ct);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException($"Resume upload failed ({(int)res.StatusCode}): {await res.Content.ReadAsStringAsync(ct)}");
        return path;
    }

    /// <summary>A link that works for 10 minutes. Local files are served by GET /api/files/{path} in development.</summary>
    public async Task<string?> SignedUrlAsync(string? path, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        if (path.StartsWith("local:")) return "/api/files/" + path["local:".Length..];
        var o = supabase.Value;
        var http = Client(o);
        using var res = await http.PostAsJsonAsync($"{o.Url.TrimEnd('/')}/storage/v1/object/sign/{o.ResumeBucket}/{path}", new { expiresIn = 600 }, ct);
        if (!res.IsSuccessStatusCode) return null;
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct));
        var rel = doc.RootElement.TryGetProperty("signedURL", out var s) ? s.GetString() : null;
        return rel is null ? null : $"{o.Url.TrimEnd('/')}/storage/v1{rel}";
    }

    /// <summary>Reads a stored resume back to plain text. Null when the file is missing or cannot be read.</summary>
    public async Task<string?> ReadTextAsync(string path, string fileName, CancellationToken ct)
    {
        try
        {
            byte[] bytes;
            if (path.StartsWith("local:"))
            {
                var root = Path.GetFullPath(Path.Combine(env.ContentRootPath, "uploads"));
                var full = Path.GetFullPath(Path.Combine(root, path["local:".Length..]));
                if (!full.StartsWith(root) || !File.Exists(full)) return null;
                bytes = await File.ReadAllBytesAsync(full, ct);
            }
            else
            {
                var o = supabase.Value;
                var http = Client(o);
                using var res = await http.GetAsync($"{o.Url.TrimEnd('/')}/storage/v1/object/{o.ResumeBucket}/{path}", ct);
                if (!res.IsSuccessStatusCode) return null;
                bytes = await res.Content.ReadAsByteArrayAsync(ct);
            }
            var name = string.IsNullOrWhiteSpace(fileName) ? path : fileName;
            return IsAllowed(name) ? ExtractText(bytes, name) : null;
        }
        catch (Exception e) when (e is IOException or HttpRequestException or InvalidDataException or UnauthorizedAccessException)
        {
            log.LogWarning("Could not read a stored resume: {Error}", e.GetType().Name);
            return null;
        }
    }

    private HttpClient Client(SupabaseOptions o)
    {
        var http = httpFactory.CreateClient("supabase");
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", o.ServiceRoleKey);
        if (!http.DefaultRequestHeaders.Contains("apikey")) http.DefaultRequestHeaders.Add("apikey", o.ServiceRoleKey);
        return http;
    }
}
