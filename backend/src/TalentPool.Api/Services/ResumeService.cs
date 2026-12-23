using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using DocumentFormat.OpenXml.Packaging;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TalentPool.Api.Auth;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using UglyToad.PdfPig;

namespace TalentPool.Api.Services;

/// <summary>
/// Reads resumes (PDF, DOCX, TXT) to plain text and stores the file in Supabase Storage.
/// Without Supabase credentials the file is kept in the database (table resume_files), so a redeploy never loses it.
/// Older files saved on local disk ("local:" paths) can still be read when the disk has them.
/// </summary>
public sealed class ResumeService(IOptions<SupabaseOptions> supabase, IHttpClientFactory httpFactory, IWebHostEnvironment env, ILogger<ResumeService> log,
    AppDbContext db, IDataProtectionProvider protection, IHttpContextAccessor http)
{
    private const string DbPrefix = "db:";
    private static readonly TimeSpan LinkLife = TimeSpan.FromMinutes(3);
    private const string Purpose = "TalentPool.ResumeFile.v1";

    public const long MaxBytes = 5 * 1024 * 1024;
    private static readonly string[] Allowed = { ".pdf", ".docx", ".txt" };

    public static bool IsAllowed(string fileName) => Allowed.Contains(Path.GetExtension(fileName).ToLowerInvariant());

    /// <summary>The extension is only a claim. A PDF starts with %PDF, a DOCX is a ZIP, and text has no NUL bytes.</summary>
    public static bool LooksLike(byte[] bytes, string fileName)
    {
        ReadOnlySpan<byte> head = bytes.AsSpan(0, Math.Min(bytes.Length, 1024));
        return Path.GetExtension(fileName).ToLowerInvariant() switch
        {
            ".pdf" => head.IndexOf("%PDF-"u8) >= 0,
            ".docx" => head.StartsWith("PK\u0003\u0004"u8),
            ".txt" => head.IndexOf((byte)0) < 0,
            _ => false,
        };
    }

    /// <summary>Text of an uploaded file, or null when it is damaged, locked or too large once unpacked.</summary>
    public static string? TryExtractText(byte[] bytes, string fileName)
    {
        try { return ExtractText(bytes, fileName); }
        catch (Exception e) when (e is not OutOfMemoryException) { return null; } // the readers throw many types on a bad file
    }

    private const int MaxPages = 60;
    private const long MaxDocxCharacters = 5_000_000; // stops a small file that unpacks to gigabytes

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
                foreach (var page in pdf.GetPages().Take(MaxPages)) sb.AppendLine(page.Text);
                return sb.ToString();
            }
            case ".docx":
            {
                using var ms = new MemoryStream(bytes);
                using var doc = WordprocessingDocument.Open(ms, false, new OpenSettings { MaxCharactersInPart = MaxDocxCharacters });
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
        var path = $"{profileId}/{DateTimeOffset.UtcNow:yyyyMMddHHmmss}_{Guid.NewGuid().ToString("N")[..6]}_{safeName}";
        var o = supabase.Value;

        if (string.IsNullOrWhiteSpace(o.Url) || string.IsNullOrWhiteSpace(o.ServiceRoleKey))
        {
            db.ResumeFiles.Add(new ResumeFile { Path = path, Content = bytes, ContentType = ContentTypeFor(fileName), CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);
            log.LogWarning("Supabase Storage is not configured; resume saved in the database as {Path}", path);
            return DbPrefix + path;
        }

        var client = Client(o);
        using var content = new ByteArrayContent(bytes);
        content.Headers.ContentType = new MediaTypeHeaderValue(ContentTypeFor(fileName));
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{o.Url.TrimEnd('/')}/storage/v1/object/{o.ResumeBucket}/{path}") { Content = content };
        req.Headers.Add("x-upsert", "true");
        using var res = await client.SendAsync(req, ct);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException($"Resume upload failed ({(int)res.StatusCode}): {await res.Content.ReadAsStringAsync(ct)}");
        return path;
    }

    /// <summary>A link that works for 10 minutes. Local files are served by GET /api/files/{path} in development.</summary>
    public async Task<string?> SignedUrlAsync(string? path, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        if (path.StartsWith(DbPrefix, StringComparison.Ordinal)) return DbLink(path[DbPrefix.Length..]);
        if (path.StartsWith("local:", StringComparison.Ordinal)) return env.IsDevelopment() ? "/api/files/" + path["local:".Length..] : null; // a disk file does not survive a deploy
        var o = supabase.Value;
        var client = Client(o);
        using var res = await client.PostAsJsonAsync($"{o.Url.TrimEnd('/')}/storage/v1/object/sign/{o.ResumeBucket}/{path}", new { expiresIn = 600 }, ct);
        if (!res.IsSuccessStatusCode) return null;
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct));
        var rel = doc.RootElement.TryGetProperty("signedURL", out var s) ? s.GetString() : null;
        return rel is null ? null : $"{o.Url.TrimEnd('/')}/storage/v1{rel}";
    }

    /// <summary>Deletes a replaced resume, wherever it is kept, so old personal data does not pile up. A failure is logged, never thrown.</summary>
    public async Task DeleteAsync(string? path, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(path) || path.StartsWith("local:", StringComparison.Ordinal)) return;
        if (!path.StartsWith(DbPrefix, StringComparison.Ordinal))
        {
            var o = supabase.Value;
            if (string.IsNullOrWhiteSpace(o.Url) || string.IsNullOrWhiteSpace(o.ServiceRoleKey)) return;
            try
            {
                using var res = await Client(o).DeleteAsync($"{o.Url.TrimEnd('/')}/storage/v1/object/{o.ResumeBucket}/{path}", ct);
                if (!res.IsSuccessStatusCode) log.LogWarning("Could not delete a replaced resume: {Status}", (int)res.StatusCode);
            }
            catch (HttpRequestException e) { log.LogWarning("Could not delete a replaced resume: {Error}", e.GetType().Name); }
            return;
        }
        var dbPath = path[DbPrefix.Length..];
        db.ResumeFiles.Remove(db.ResumeFiles.Local.FirstOrDefault(x => x.Path == dbPath) ?? new ResumeFile { Path = dbPath }); // by key: the file bytes are not loaded
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { /* already gone */ }
    }

    /// <summary>A link to a database-stored file that works for a few minutes (a signed token, not the path). Null without a request to build the address from.</summary>
    private string? DbLink(string path)
    {
        var req = http.HttpContext?.Request;
        if (req is null || !req.Host.HasValue) return null;
        var token = protection.CreateProtector(Purpose).ToTimeLimitedDataProtector().Protect(path, LinkLife);
        return $"{req.Scheme}://{req.Host.Value}/api/files/db/{Uri.EscapeDataString(token)}";
    }

    /// <summary>Opens a link made by DbLink. Null when the link is expired, forged or the file is gone.</summary>
    public async Task<(byte[] Bytes, string ContentType)?> OpenDbLinkAsync(string token, CancellationToken ct)
    {
        string path;
        try { path = protection.CreateProtector(Purpose).ToTimeLimitedDataProtector().Unprotect(token); }
        catch (System.Security.Cryptography.CryptographicException) { return null; }
        var f = await db.ResumeFiles.AsNoTracking().FirstOrDefaultAsync(x => x.Path == path, ct);
        return f is null ? null : (f.Content, f.ContentType);
    }

    /// <summary>Reads a stored resume back to plain text. Null when the file is missing or cannot be read.</summary>
    public async Task<string?> ReadTextAsync(string path, string fileName, CancellationToken ct)
    {
        try
        {
            byte[] bytes;
            if (path.StartsWith(DbPrefix, StringComparison.Ordinal))
            {
                var dbPath = path[DbPrefix.Length..];
                var f = await db.ResumeFiles.AsNoTracking().FirstOrDefaultAsync(x => x.Path == dbPath, ct);
                if (f is null) return null;
                bytes = f.Content;
            }
            else if (path.StartsWith("local:", StringComparison.Ordinal))
            {
                var root = Path.GetFullPath(Path.Combine(env.ContentRootPath, "uploads"));
                var full = Path.GetFullPath(Path.Combine(root, path["local:".Length..]));
                if (!full.StartsWith(root) || !File.Exists(full)) return null;
                bytes = await File.ReadAllBytesAsync(full, ct);
            }
            else
            {
                var o = supabase.Value;
                var client = Client(o);
                using var res = await client.GetAsync($"{o.Url.TrimEnd('/')}/storage/v1/object/{o.ResumeBucket}/{path}", ct);
                if (!res.IsSuccessStatusCode) return null;
                bytes = await res.Content.ReadAsByteArrayAsync(ct);
            }
            var name = string.IsNullOrWhiteSpace(fileName) ? path : fileName;
            return IsAllowed(name) ? TryExtractText(bytes, name) : null;
        }
        catch (Exception e) when (e is IOException or HttpRequestException or InvalidDataException or UnauthorizedAccessException or System.Data.Common.DbException)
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
