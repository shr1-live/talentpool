using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Auth;

public sealed class SupabaseOptions
{
    /// <summary>Project URL, e.g. https://abcd.supabase.co</summary>
    public string Url { get; set; } = "";
    /// <summary>Legacy HS256 JWT secret (Project settings &gt; API). Leave empty to use the project's JWKS signing keys.</summary>
    public string JwtSecret { get; set; } = "";
    /// <summary>Service role key: used only server-side for Storage (resume upload and signed URLs).</summary>
    public string ServiceRoleKey { get; set; } = "";
    public string ResumeBucket { get; set; } = "talentpool-resumes";
}

public sealed class DemoAuthOptions : AuthenticationSchemeOptions
{
    /// <summary>When true, the header X-Demo-Email (or ?demo_email=) signs in as that profile without a password. Never enable in production.</summary>
    public bool Enabled { get; set; }
}

public static class AuthSetup
{
    public const string DemoScheme = "Demo";
    public const string SmartScheme = "Smart";
    public const string DemoHeader = "X-Demo-Email";

    public static IServiceCollection AddTalentPoolAuth(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<SupabaseOptions>(config.GetSection("Supabase"));
        var supabase = config.GetSection("Supabase").Get<SupabaseOptions>() ?? new SupabaseOptions();
        var demoEnabled = config.GetValue<bool>("Auth:DemoMode");
        var keys = new SupabaseSigningKeys(supabase);

        services.AddAuthentication(SmartScheme)
            .AddPolicyScheme(SmartScheme, "JWT or demo", o =>
            {
                o.ForwardDefaultSelector = ctx =>
                    demoEnabled && (ctx.Request.Headers.ContainsKey(DemoHeader) || ctx.Request.Query.ContainsKey("demo_email"))
                        ? DemoScheme
                        : JwtBearerDefaults.AuthenticationScheme;
            })
            .AddJwtBearer(o =>
            {
                o.MapInboundClaims = false;
                o.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = !string.IsNullOrWhiteSpace(supabase.Url),
                    ValidIssuer = $"{supabase.Url.TrimEnd('/')}/auth/v1",
                    ValidateAudience = true,
                    ValidAudience = "authenticated",
                    ValidateLifetime = true,
                    ClockSkew = TimeSpan.FromMinutes(1),
                    IssuerSigningKeyResolver = (_, _, kid, _) => keys.Resolve(kid),
                    NameClaimType = "email",
                    // Only what Supabase signs with. Never "none", never a key type we do not expect.
                    ValidAlgorithms = new[] { "HS256", "RS256", "ES256" },
                };
                // SignalR sends the token on the query string because browsers can't set headers on WebSockets.
                o.Events = new JwtBearerEvents
                {
                    OnMessageReceived = ctx =>
                    {
                        var token = ctx.Request.Query["access_token"];
                        if (!string.IsNullOrEmpty(token) && ctx.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                            ctx.Token = token;
                        return Task.CompletedTask;
                    }
                };
            })
            .AddScheme<DemoAuthOptions, DemoAuthHandler>(DemoScheme, o => o.Enabled = demoEnabled);

        services.AddAuthorization();
        services.AddHttpContextAccessor();
        services.AddScoped<CurrentUser>();
        return services;
    }
}

/// <summary>Resolves Supabase signing keys: the HS256 secret if configured, otherwise the project's public JWKS.</summary>
internal sealed class SupabaseSigningKeys(SupabaseOptions options)
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(10) };
    private IReadOnlyList<SecurityKey> _jwks = Array.Empty<SecurityKey>();
    private DateTimeOffset _fetchedAt = DateTimeOffset.MinValue;
    private readonly object _gate = new();

    public IEnumerable<SecurityKey> Resolve(string? kid)
    {
        var result = new List<SecurityKey>();
        if (!string.IsNullOrWhiteSpace(options.JwtSecret))
            result.Add(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.JwtSecret)));

        if (!string.IsNullOrWhiteSpace(options.Url))
        {
            var jwks = GetJwks();
            if (kid is not null && jwks.All(k => k.KeyId != kid)) jwks = GetJwks(force: true); // key rotation
            result.AddRange(kid is null ? jwks : jwks.Where(k => k.KeyId == kid));
        }
        return result;
    }

    private IReadOnlyList<SecurityKey> GetJwks(bool force = false)
    {
        lock (_gate)
        {
            if (!force && DateTimeOffset.UtcNow - _fetchedAt < TimeSpan.FromHours(1)) return _jwks;
            if (force && DateTimeOffset.UtcNow - _fetchedAt < TimeSpan.FromMinutes(1)) return _jwks;
            try
            {
                var json = Http.GetStringAsync($"{options.Url.TrimEnd('/')}/auth/v1/.well-known/jwks.json").GetAwaiter().GetResult();
                var set = new JsonWebKeySet(json);
                // converted keys (RSA/EC) plus the raw JSON web keys, so ES256 and RS256 projects both validate
                _jwks = set.GetSigningKeys().Concat(set.Keys).ToList();
            }
            catch
            {
                // keep the previous keys; validation fails cleanly if there are none
            }
            _fetchedAt = DateTimeOffset.UtcNow;
            return _jwks;
        }
    }
}

/// <summary>Password-less sign-in for demos and local development. Disabled unless Auth:DemoMode is true.</summary>
public sealed class DemoAuthHandler(IOptionsMonitor<DemoAuthOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<DemoAuthOptions>(options, logger, encoder)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Options.Enabled) return Task.FromResult(AuthenticateResult.NoResult());
        string? email = Request.Headers[AuthSetup.DemoHeader];
        // The query-string form exists only for the realtime hub (browsers can't set headers on WebSockets).
        if (string.IsNullOrWhiteSpace(email) && Request.Path.StartsWithSegments("/hubs")) email = Request.Query["demo_email"];
        if (string.IsNullOrWhiteSpace(email)) return Task.FromResult(AuthenticateResult.NoResult());

        var identity = new ClaimsIdentity(new[] { new Claim("email", email.Trim().ToLowerInvariant()), new Claim("demo", "true") }, Scheme.Name, "email", "role");
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name)));
    }
}

/// <summary>The signed-in person's profile row, loaded once per request.</summary>
public sealed class CurrentUser(IHttpContextAccessor http, AppDbContext db)
{
    private Profile? _profile;

    public ClaimsPrincipal Principal => http.HttpContext?.User ?? new ClaimsPrincipal();

    public async Task<Profile> GetAsync(CancellationToken ct = default)
    {
        if (_profile is not null) return _profile;
        var user = Principal;
        if (user.Identity?.IsAuthenticated != true) throw new UnauthorizedAccessException();

        var email = user.FindFirstValue("email")?.ToLowerInvariant();
        Guid? userId = Guid.TryParse(user.FindFirstValue("sub"), out var g) ? g : null;

        Profile? p = null;
        var demo = user.FindFirstValue("demo") == "true";
        if (userId is not null && !demo) p = await db.Profiles.FirstOrDefaultAsync(x => x.UserId == userId, ct);
        // A demo header can only act as a seeded demo account (no Supabase user), never as a real person.
        if (p is null && email is not null) p = await db.Profiles.FirstOrDefaultAsync(x => x.Email == email && (!demo || x.UserId == null), ct);

        if (p is null)
        {
            if (user.FindFirstValue("demo") == "true" || email is null) throw new UnauthorizedAccessException("Unknown demo user.");
            // First request after sign-up when the database trigger is not installed (local Postgres): create the profile here.
            var (requested, name) = ReadMetadata(user.FindFirstValue("user_metadata"));
            p = new Profile { UserId = userId, Email = email, FullName = name ?? email.Split('@')[0], Role = Roles.Candidate, RequestedRole = requested };
            db.Profiles.Add(p);
            await db.SaveChangesAsync(ct);
        }
        else if (!p.Active)
        {
            throw new UnauthorizedAccessException("This account is turned off.");
        }
        else if (p.UserId is null && userId is not null)
        {
            p.UserId = userId; // link a pre-registered profile to its auth account
            await db.SaveChangesAsync(ct);
        }

        return _profile = p;
    }

    /// <summary>user_metadata is written by the person signing up, so a role in it is a request, never a grant.</summary>
    internal static (string? RequestedRole, string? Name) ReadMetadata(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return (null, null);
        try
        {
            using var doc = JsonDocument.Parse(json);
            var role = doc.RootElement.TryGetProperty("role", out var r) ? r.GetString() : null;
            var name = doc.RootElement.TryGetProperty("full_name", out var n) ? n.GetString() : null;
            return (role is Roles.Sales or Roles.Manager ? role : null, name);
        }
        catch (JsonException) { return (null, null); }
    }
}

/// <summary>Endpoint filter: only lets the listed roles through (admins always pass, managers pass wherever Sales does).</summary>
public sealed class RequireRole(params string[] roles) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var current = ctx.HttpContext.RequestServices.GetRequiredService<CurrentUser>();
        Profile me;
        try { me = await current.GetAsync(ctx.HttpContext.RequestAborted); }
        catch (UnauthorizedAccessException) { return Results.Unauthorized(); }
        var allowed = me.Role == Roles.Admin || roles.Contains(me.Role) || (me.Role == Roles.Manager && roles.Contains(Roles.Sales));
        if (!allowed) return Results.Forbid();
        return await next(ctx);
    }
}
