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
            var rsa = RSA.Create();
            rsa.ImportFromPem(_o.PrivateKeyPem.Replace("\\n", "\n"));
            _rsa = rsa;
        }
        catch (Exception e) when (e is CryptographicException or ArgumentException)
        {
            log?.LogError("Assist:PrivateKeyPem is not a valid RSA private key; the assistant stays off.");
        }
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
