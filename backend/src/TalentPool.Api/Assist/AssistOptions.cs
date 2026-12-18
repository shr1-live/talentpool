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
    /// <summary>Per-request time limit for pushes to Atlas.</summary>
    public int SyncTimeoutSeconds { get; set; } = 5;

    /// <summary>Push every resume to Atlas once after each start (Assist__AutoBackfill). On by default.</summary>
    public bool AutoBackfill { get; set; } = true;

    public bool Enabled => !string.IsNullOrWhiteSpace(BaseUrl) && !string.IsNullOrWhiteSpace(TenantId) && !string.IsNullOrWhiteSpace(PrivateKeyPem);

    public string ApiUrl => BaseUrl.Trim().TrimEnd('/');
}
