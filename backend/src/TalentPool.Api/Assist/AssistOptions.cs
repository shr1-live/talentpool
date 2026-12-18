namespace TalentPool.Api.Assist;

/// <summary>
/// The Atlas assistant: a shared document Q&amp;A service. The app signs short-lived tokens with its own private key and
/// pushes resume text to Atlas. Everything is off until BaseUrl, TenantId and PrivateKeyPem are all set.
/// PrivateKeyPem comes from configuration or environment only (Assist__PrivateKeyPem), never from a file in the repo.
/// </summary>
public sealed class AssistOptions
{
    /// <summary>Atlas base URL, for example https://atlas.example.com (no trailing slash needed).</summary>
    public string BaseUrl { get; set; } = "";
    /// <summary>The tenant id registered in Atlas. Sent as the token issuer.</summary>
    public string TenantId { get; set; } = "talentpool";
    /// <summary>RSA private key (PEM, PKCS#8 or PKCS#1). Literal \n sequences are accepted, so it fits in one env var.</summary>
    public string PrivateKeyPem { get; set; } = "";
    /// <summary>Optional key id, sent as the token header "kid" when Atlas holds more than one key for this tenant.</summary>
    public string KeyId { get; set; } = "";
    /// <summary>Per-request time limit for pushes to Atlas. A real resume takes Atlas several seconds to index, so this is generous.</summary>
    public int SyncTimeoutSeconds { get; set; } = 90;
    /// <summary>How many more times to try a push that Atlas answered "busy" (429), with a server error (502-504) or that timed out.</summary>
    public int RetryAttempts { get; set; } = 3;
    /// <summary>Wait before a retry when Atlas gives no Retry-After. Capped at 30 s.</summary>
    public int RetryDelaySeconds { get; set; } = 8;

    public bool Enabled => !string.IsNullOrWhiteSpace(BaseUrl) && !string.IsNullOrWhiteSpace(TenantId) && !string.IsNullOrWhiteSpace(PrivateKeyPem);

    public string ApiUrl => BaseUrl.Trim().TrimEnd('/');
}
