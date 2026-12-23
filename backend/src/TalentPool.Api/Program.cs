using Microsoft.AspNetCore.DataProtection;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Assist;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Endpoints;
using TalentPool.Api.Matching;
using TalentPool.Api.Services;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// Render and most hosts give the port in $PORT.
if (Environment.GetEnvironmentVariable("PORT") is { Length: > 0 } port)
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

// ---------------------------------------------------------------- data
var connectionString = config.GetConnectionString("Default")
    ?? throw new InvalidOperationException("ConnectionStrings:Default is missing. See backend/README.md.");
builder.Services.AddScoped<DataScope>();
builder.Services.AddDbContext<AppDbContext>(o => o
    .UseNpgsql(connectionString, npg => npg.EnableRetryOnFailure(3))
    .UseSnakeCaseNamingConvention());

// ---------------------------------------------------------------- app services
builder.Services.Configure<MatchingOptions>(config.GetSection("Matching"));
builder.Services.AddSingleton<SkillCatalog>();
builder.Services.AddScoped<RankingService>();
builder.Services.AddScoped<NotificationService>();
builder.Services.AddScoped<DashboardService>();
builder.Services.AddHttpContextAccessor();
// Behind Render's proxy: use the real scheme and host (for links we build) and the caller's address (for rate limits).
builder.Services.Configure<Microsoft.AspNetCore.Builder.ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedFor | Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedProto | Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedHost;
    o.KnownNetworks.Clear();
    o.KnownProxies.Clear();
});
// Keys for the short-lived resume download links live in the database, so a restart or a second instance still accepts a link.
builder.Services.AddDataProtection().SetApplicationName("talentpool").PersistKeysToDbContext<AppDbContext>();
builder.Services.AddScoped<ResumeService>();
builder.Services.AddScoped<AvailabilityService>();
builder.Services.AddScoped<ReportService>();
builder.Services.AddScoped<ApprovalService>();

// Email (queued, sent in the background) and the Sales channel in Teams. Both are off until configured.
builder.Services.Configure<EmailOptions>(config.GetSection("Email"));
builder.Services.Configure<TeamsOptions>(config.GetSection("Teams"));
if (string.Equals(config["Email:Provider"], "smtp", StringComparison.OrdinalIgnoreCase))
    builder.Services.AddSingleton<IEmailSender, SmtpEmailSender>();
else
    builder.Services.AddSingleton<IEmailSender, LoggingEmailSender>();
builder.Services.AddHostedService<EmailWorker>();
builder.Services.AddHttpClient("teams");
builder.Services.Configure<AiOptions>(config.GetSection("Ai"));
builder.Services.AddHttpClient("ai");
builder.Services.Configure<MicrosoftOptions>(config.GetSection("Microsoft"));
builder.Services.AddHttpClient("graph");
builder.Services.AddSingleton<MicrosoftGraph>();
builder.Services.AddSingleton<AiClient>();
builder.Services.AddSingleton<TeamsNotifier>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<TeamsNotifier>());
// Interview reminders, "feedback due", profile nudges and the Monday summary. Off with Jobs:Enabled=false.
if (config.GetValue("Jobs:Enabled", true)) builder.Services.AddHostedService<ReminderWorker>();
builder.Services.AddHttpClient("supabase");
// Atlas assistant (off until Assist:BaseUrl, Assist:TenantId and Assist:PrivateKeyPem are set; see docs/ASSIST.md).
builder.Services.Configure<AssistOptions>(config.GetSection("Assist"));
builder.Services.AddHttpClient(AssistSync.ClientName);
builder.Services.AddSingleton<AssistTokenService>();
builder.Services.AddSingleton<IAssistSync, AssistSync>();
builder.Services.AddSignalR();
builder.Services.AddTalentPoolAuth(config);

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

var origins = (config["Cors:Origins"] ?? "http://localhost:4200").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .SetIsOriginAllowed(origin => OriginRules.Allows(origins, origin))
    .AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

// Abuse limits per client IP: a general cap, and a tighter one for AI calls (they cost money) and sign-in helpers.
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (ctx, ct) => await ctx.HttpContext.Response.WriteAsJsonAsync(new { error = "Too many requests. Wait a minute and try again." }, ct);
    // Per person once signed in, so one office behind one address does not share a single limit. A demo header is not proof of
    // identity, so demo and anonymous calls count per address.
    static string Key(HttpContext c) => c.User.FindFirst("sub")?.Value is { Length: > 0 } sub && c.User.FindFirst("demo") is null
        ? "u:" + sub : "ip:" + (c.Connection.RemoteIpAddress?.ToString() ?? "unknown");
    o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(c =>
        RateLimitPartition.GetFixedWindowLimiter(Key(c), _ => new FixedWindowRateLimiterOptions { PermitLimit = config.GetValue("RateLimit:PerMinute", 600), Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("ai", c => RateLimitPartition.GetFixedWindowLimiter(Key(c), _ => new FixedWindowRateLimiterOptions { PermitLimit = config.GetValue("RateLimit:AiPerMinute", 20), Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("assist", c => RateLimitPartition.GetFixedWindowLimiter(Key(c), _ => new FixedWindowRateLimiterOptions { PermitLimit = config.GetValue("RateLimit:AssistPerMinute", 30), Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("auth", c => RateLimitPartition.GetFixedWindowLimiter(Key(c), _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
});
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 12 * 1024 * 1024); // resumes are capped at 10 MB

// Gzip/Brotli for JSON: ranked lists and the pool are the largest responses (300+ people).
builder.Services.AddResponseCompression(o => { o.EnableForHttps = true; o.MimeTypes = new[] { "application/json", "text/csv", "text/plain" }; });

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(o => o.CustomSchemaIds(t => t.FullName!.Replace("+", ".")));
builder.Services.AddProblemDetails();

var app = builder.Build();

app.UseForwardedHeaders();

app.UseExceptionHandler(e => e.Run(async ctx =>
{
    var ex = ctx.Features.Get<IExceptionHandlerFeature>()?.Error;
    if (ex is not UnauthorizedAccessException)
        ctx.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("Errors")
            .LogError(ex, "Unhandled error on {Method} {Path} (trace {Trace})", ctx.Request.Method, ctx.Request.Path, ctx.TraceIdentifier);
    ctx.Response.StatusCode = ex is UnauthorizedAccessException ? 401 : 500;
    await ctx.Response.WriteAsJsonAsync(new { error = ex is UnauthorizedAccessException ? "Sign in again." : $"Something went wrong. It has been logged as {ctx.TraceIdentifier}." });
}));

// Security headers on every API response.
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Request-Id"] = ctx.TraceIdentifier; // the same id is in the logs
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "DENY";
    h["Referrer-Policy"] = "no-referrer";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    if (!ctx.Request.Path.StartsWithSegments("/swagger")) h["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
    if (!app.Environment.IsDevelopment()) h["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains";
    await next();
});
if (!app.Environment.IsDevelopment() && config.GetValue<bool>("Auth:DemoMode"))
    app.Logger.LogWarning("Auth:DemoMode is on: anyone can sign in as a demo account without a password. Turn it off for real use.");

app.UseResponseCompression();
app.UseCors();
app.UseAuthentication();
app.UseRateLimiter(); // after sign-in is read, so limits can be per person
app.UseAuthorization();

// Demo sign-ins see only demo data; registered users see only real data (see DataScope). Public endpoints and workers see all.
app.Use(async (ctx, next) =>
{
    if (ctx.User.Identity?.IsAuthenticated == true)
        ctx.RequestServices.GetRequiredService<DataScope>().Demo = ctx.User.FindFirst("demo")?.Value == "true";
    await next();
});

if (app.Environment.IsDevelopment() || config.GetValue<bool>("Swagger:Enabled"))
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

// /health: the process is up (hosts restart the app when this fails, so a database outage must not fail it).
// /health/ready: the database answers too; point uptime monitoring here.
app.MapGet("/health/ready", async (AppDbContext db, CancellationToken ct) =>
    await db.Database.CanConnectAsync(ct) ? Results.Ok(new { status = "ready" }) : Results.Json(new { status = "database unavailable" }, statusCode: 503));

app.MapGet("/health", async (AppDbContext db, CancellationToken ct) =>
    Results.Ok(new { status = "ok", database = await db.Database.CanConnectAsync(ct), demoMode = config.GetValue<bool>("Auth:DemoMode") }));

// Error monitoring: the web app reports its own crashes here, so they land in the same logs as API errors
// (Render log stream, or Application Insights / Sentry if the host forwards logs). Small, rate limited, no personal data.
app.MapPost("/api/client-errors", (ClientErrorReport body, HttpContext ctx, ILoggerFactory lf) =>
{
    static string Cut(string? s, int n) => string.IsNullOrEmpty(s) ? "" : s.Length > n ? s[..n] : s;
    lf.CreateLogger("ClientErrors").LogError("Web app error: {Message} at {Url} ({Release}) {Stack}",
        Cut(body.Message, 500), Cut(body.Url, 300), Cut(body.Release, 40), Cut(body.Stack, 4000));
    return Results.NoContent();
}).RequireRateLimiting("auth");

app.MapGet("/api/skills", async (SkillCatalog catalog, CancellationToken ct) =>
    (await catalog.AllAsync(ct)).Select(s => new SkillDto(s.Id, s.Slug, s.Name, s.Category)).ToArray());

// Demo accounts for the sign-in page (only when demo mode is on).
app.MapGet("/api/demo/accounts", async (AppDbContext db, CancellationToken ct) =>
    !config.GetValue<bool>("Auth:DemoMode")
        ? Results.NotFound()
        : Results.Ok(await db.Profiles.AsNoTracking().Where(p => p.UserId == null && p.Active)
            .OrderBy(p => p.Role).ThenBy(p => p.FullName)
            .Select(p => new { p.Email, p.FullName, p.Role, p.Title }).Take(20).ToListAsync(ct))).RequireRateLimiting("auth");

// Local resume files, development only (production uses Supabase Storage signed URLs).
// Paths contain the profile id and a timestamp, so they are not guessable.
if (app.Environment.IsDevelopment())
{
    app.MapGet("/api/files/{**path}", (string path, IWebHostEnvironment env) =>
    {
        var root = Path.GetFullPath(Path.Combine(env.ContentRootPath, "uploads"));
        var full = Path.GetFullPath(Path.Combine(root, path));
        if (!full.StartsWith(root) || !File.Exists(full)) return Results.NotFound();
        return Results.File(full, ResumeService.ContentTypeFor(full));
    });
}

// Resume files kept in the database: opened with a signed 3-minute link made by ResumeService.SignedUrlAsync.
app.MapGet("/api/files/db/{token}", async (string token, HttpContext ctx, ResumeService resumes, CancellationToken ct) =>
{
    var file = await resumes.OpenDbLinkAsync(token, ct);
    if (file is null) return Results.NotFound();
    ctx.Response.Headers.CacheControl = "private, no-store";
    return Results.File(file.Value.Bytes, file.Value.ContentType);
});

app.MapMe();
app.MapSales();
app.MapAdmin();
app.MapTeam();
app.MapApprovals();
app.MapProjects();
app.MapResumes();
app.MapResumeAi();
app.MapAssist();
app.MapHub<NotificationHub>("/hubs/notifications").RequireAuthorization();

app.Run();

public partial class Program { }

public sealed record ClientErrorReport(string? Message, string? Stack, string? Url, string? Release);

/// <summary>Which web addresses may call the API: exact origins, or "*.host" for any subdomain over https.</summary>
public static class OriginRules
{
    public static bool Allows(string[] allowed, string? origin)
    {
        if (string.IsNullOrEmpty(origin)) return false;
        if (allowed.Contains(origin.TrimEnd('/'), StringComparer.OrdinalIgnoreCase)) return true;
        // "null" (sandboxed pages, files) and malformed values are refused, not thrown on.
        return Uri.TryCreate(origin, UriKind.Absolute, out var u) && u.Scheme == Uri.UriSchemeHttps
            && allowed.Any(a => a.StartsWith("*.", StringComparison.Ordinal) && u.Host.EndsWith(a[1..], StringComparison.OrdinalIgnoreCase));
    }
}
