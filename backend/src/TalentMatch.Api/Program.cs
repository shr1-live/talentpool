using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using TalentMatch.Api.Auth;
using TalentMatch.Api.Contracts;
using TalentMatch.Api.Data;
using TalentMatch.Api.Endpoints;
using TalentMatch.Api.Matching;
using TalentMatch.Api.Services;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// Render and most hosts give the port in $PORT.
if (Environment.GetEnvironmentVariable("PORT") is { Length: > 0 } port)
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

// ---------------------------------------------------------------- data
var connectionString = config.GetConnectionString("Default")
    ?? throw new InvalidOperationException("ConnectionStrings:Default is missing. See backend/README.md.");
builder.Services.AddDbContext<AppDbContext>(o => o
    .UseNpgsql(connectionString, npg => npg.EnableRetryOnFailure(3))
    .UseSnakeCaseNamingConvention());

// ---------------------------------------------------------------- app services
builder.Services.Configure<MatchingOptions>(config.GetSection("Matching"));
builder.Services.AddSingleton<SkillCatalog>();
builder.Services.AddScoped<RankingService>();
builder.Services.AddScoped<NotificationService>();
builder.Services.AddScoped<DashboardService>();
builder.Services.AddScoped<ResumeService>();
builder.Services.AddSingleton<IEmailSender, LoggingEmailSender>();
builder.Services.AddHttpClient("supabase");
builder.Services.AddSignalR();
builder.Services.AddTalentMatchAuth(config);

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

var origins = (config["Cors:Origins"] ?? "http://localhost:4200").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .SetIsOriginAllowed(origin => origins.Contains(origin) || origins.Any(a => a.StartsWith("*.") && new Uri(origin).Host.EndsWith(a[1..])))
    .AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(o => o.CustomSchemaIds(t => t.FullName!.Replace("+", ".")));
builder.Services.AddProblemDetails();

var app = builder.Build();

app.UseExceptionHandler(e => e.Run(async ctx =>
{
    var ex = ctx.Features.Get<IExceptionHandlerFeature>()?.Error;
    ctx.Response.StatusCode = ex is UnauthorizedAccessException ? 401 : 500;
    await ctx.Response.WriteAsJsonAsync(new { error = ex is UnauthorizedAccessException ? "Sign in again." : "Something went wrong. It has been logged." });
}));

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

if (app.Environment.IsDevelopment() || config.GetValue<bool>("Swagger:Enabled"))
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.MapGet("/health", async (AppDbContext db, CancellationToken ct) =>
    Results.Ok(new { status = "ok", database = await db.Database.CanConnectAsync(ct), demoMode = config.GetValue<bool>("Auth:DemoMode") }));

app.MapGet("/api/skills", async (SkillCatalog catalog, CancellationToken ct) =>
    (await catalog.AllAsync(ct)).Select(s => new SkillDto(s.Id, s.Slug, s.Name, s.Category)).ToArray());

// Demo accounts for the sign-in page (only when demo mode is on).
app.MapGet("/api/demo/accounts", async (AppDbContext db, CancellationToken ct) =>
    !config.GetValue<bool>("Auth:DemoMode")
        ? Results.NotFound()
        : Results.Ok(await db.Profiles.AsNoTracking().Where(p => p.UserId == null)
            .OrderBy(p => p.Role).ThenBy(p => p.FullName)
            .Select(p => new { p.Email, p.FullName, p.Role, p.Title }).Take(20).ToListAsync(ct)));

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

app.MapMe();
app.MapSales();
app.MapHub<NotificationHub>("/hubs/notifications").RequireAuthorization();

app.Run();

public partial class Program { }
