using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace TalentPool.Api.Assist;

/// <summary>
/// Mints the RS256 tokens Atlas expects: iss = tenant id, aud = "atlas-assist", sub = person id, iat, exp (5 minutes),
/// labels (what the token may read) and scope ("ask" or "ingest"). Uses System.Security.Cryptography only.
/// </summary>
public sealed class AssistTokenService : IDisposable
{
    public const string Audience = "atlas-assist";
    public const string ScopeAsk = "ask";
    public const string ScopeIngest = "ingest";
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(5);
    private const int MaxLabels = 50;

    private readonly AssistOptions _o;
    private readonly RSA? _rsa;

    public AssistTokenService(IOptions<AssistOptions> options, ILogger<AssistTokenService>? log = null)
    {
        _o = options.Value;
        if (!_o.Enabled) return;
        try
        {
            _rsa = ReadKey(_o.PrivateKeyPem);
        }
        catch (Exception e) when (e is CryptographicException or ArgumentException)
        {
            log?.LogError("Assist:PrivateKeyPem is not a valid RSA private key; the assistant stays off. Shape: {Shape}", Describe(_o.PrivateKeyPem));
        }
    }

    /// <summary>
    /// Reads a private key pasted into a settings box. Forgiving on purpose: surrounding quotes, literal \n, spaces or lost line
    /// breaks inside the key, or the bare base64 body without the BEGIN/END lines all work. PKCS#8 and PKCS#1 are both accepted.
    /// </summary>
    public static RSA ReadKey(string pasted)
    {
        var t = (pasted ?? "").Trim().Trim('"', '\'').Replace("\\r", "").Replace("\\n", "\n");
        var kind = System.Text.RegularExpressions.Regex.IsMatch(t, @"BEGIN\s+RSA\s+PRIVATE\s+KEY") ? "RSA PRIVATE KEY" : "PRIVATE KEY";
        // Drop the BEGIN/END lines even when their dashes were lost, then all white space and stray dashes.
        t = System.Text.RegularExpressions.Regex.Replace(t, @"-*\s*(BEGIN|END)\s+(RSA\s+|ENCRYPTED\s+)?PRIVATE\s+KEY\s*-*", " ", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var b64 = new string(t.Where(c => !char.IsWhiteSpace(c) && c != '-' ).ToArray()).Replace('_', '/');
        byte[] der;
        try { der = Convert.FromBase64String(b64); }
        catch (FormatException) { throw new ArgumentException("not base64"); }
        var rsa = RSA.Create();
        try
        {
            if (kind.StartsWith("RSA", StringComparison.Ordinal)) rsa.ImportRSAPrivateKey(der, out _);
            else
            {
                try { rsa.ImportPkcs8PrivateKey(der, out _); }
                catch (CryptographicException) { rsa.ImportRSAPrivateKey(der, out _); }
            }
            return rsa;
        }
        catch { rsa.Dispose(); throw; }
    }

    /// <summary>Facts about a pasted key that are safe to log (never any of its content), to see why it was refused.</summary>
    public static string Describe(string? pasted)
    {
        var t = pasted ?? "";
        var body = System.Text.RegularExpressions.Regex.Replace(t, @"-*\s*(BEGIN|END)\s+[A-Z ]*KEY\s*-*", " ", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var nonB64 = body.Count(c => !(char.IsLetterOrDigit(c) || c is '+' or '/' or '=' || char.IsWhiteSpace(c)));
        return $"length={t.Length}, hasBegin={t.Contains("BEGIN", StringComparison.OrdinalIgnoreCase)}, hasEnd={t.Contains("END", StringComparison.OrdinalIgnoreCase)}, "
             + $"kind={(t.Contains("PUBLIC", StringComparison.OrdinalIgnoreCase) ? "PUBLIC?" : t.Contains("ENCRYPTED", StringComparison.OrdinalIgnoreCase) ? "ENCRYPTED?" : "private-or-unknown")}, "
             + $"newlines={t.Count(c => c == '\n')}, literalBackslashN={System.Text.RegularExpressions.Regex.Matches(t, @"\\n").Count}, nonBase64Chars={nonB64}";
    }

    /// <summary>True when the three settings are present and the key parses.</summary>
    public bool Enabled => _rsa is not null;

    public string ApiUrl => _o.ApiUrl;

    /// <summary>Signs a token. <paramref name="subject"/> must match [A-Za-z0-9_-]{1,64}; labels [a-z0-9_-]{1,40}, at most 50.</summary>
    public (string Token, DateTimeOffset ExpiresAt) Mint(string subject, IReadOnlyCollection<string> labels, string scope, DateTimeOffset? now = null)
    {
        if (_rsa is null) throw new InvalidOperationException("The assistant is not configured.");
        if (!ValidSubject(subject)) throw new ArgumentException("Invalid subject.", nameof(subject));
        if (labels.Count > MaxLabels || labels.Any(l => !ValidLabel(l))) throw new ArgumentException("Invalid labels.", nameof(labels));
        if (scope is not (ScopeAsk or ScopeIngest)) throw new ArgumentException("Invalid scope.", nameof(scope));

        var iat = now ?? DateTimeOffset.UtcNow;
        var exp = iat + Lifetime;
        var header = new Dictionary<string, object> { ["alg"] = "RS256", ["typ"] = "JWT" };
        if (!string.IsNullOrWhiteSpace(_o.KeyId)) header["kid"] = _o.KeyId;
        var payload = new Dictionary<string, object>
        {
            ["iss"] = _o.TenantId,
            ["aud"] = Audience,
            ["sub"] = subject,
            ["iat"] = iat.ToUnixTimeSeconds(),
            ["exp"] = exp.ToUnixTimeSeconds(),
            ["labels"] = labels.ToArray(),
            ["scope"] = scope,
        };
        var signingInput = B64(JsonSerializer.SerializeToUtf8Bytes(header)) + "." + B64(JsonSerializer.SerializeToUtf8Bytes(payload));
        var sig = _rsa.SignData(Encoding.ASCII.GetBytes(signingInput), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        return (signingInput + "." + B64(sig), exp);
    }

    /// <summary>A Talent Pool user id as a token subject: 32 hex characters.</summary>
    public static string Subject(Guid id) => id.ToString("N");

    public static bool ValidSubject(string s) => s.Length is >= 1 and <= 64 && s.All(c => c is (>= 'a' and <= 'z') or (>= 'A' and <= 'Z') or (>= '0' and <= '9') or '_' or '-');
    public static bool ValidLabel(string s) => s.Length is >= 1 and <= 40 && s.All(c => c is (>= 'a' and <= 'z') or (>= '0' and <= '9') or '_' or '-');

    private static string B64(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public void Dispose() => _rsa?.Dispose();
}
