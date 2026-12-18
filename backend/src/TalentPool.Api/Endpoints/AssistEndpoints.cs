using TalentPool.Api.Assist;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Endpoints;

/// <summary>The Atlas assistant: a short-lived token for the widget, and an admin status and backfill. See docs/ASSIST.md.</summary>
public static class AssistEndpoints
{
    public static void MapAssist(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/assist").RequireAuthorization().WithTags("Assist");

        // Labels come from the signed-in person's role, never from the request.
        g.MapGet("/token", async (CurrentUser cu, AssistTokenService tokens, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            if (!tokens.Enabled) return Results.Ok(new AssistTokenDto(false, null, null, null));
            var (token, expiresAt) = tokens.Mint(AssistTokenService.Subject(me.Id), AssistLabels.ForUser(me.Role, me.IsDemo, me.Id), AssistTokenService.ScopeAsk);
            return Results.Ok(new AssistTokenDto(true, token, expiresAt, tokens.ApiUrl));
        }).RequireRateLimiting("assist");

        g.MapGet("/status", async (IAssistSync sync, CancellationToken ct) =>
        {
            var last = sync.LastBackfill;
            return Results.Ok(new AssistStatusDto(sync.Enabled, sync.Enabled && await sync.CheckHealthAsync(ct),
                last is null ? null : new AssistBackfillDto(last.At, last.Pushed, last.Failed)));
        }).AddEndpointFilter(new RequireRole(Roles.Admin)).RequireRateLimiting("auth");

        g.MapPost("/backfill", (IAssistSync sync) =>
            sync.QueueBackfill()
                ? Results.Accepted(value: new { status = "started" })
                : Results.Json(new { error = "The assistant is not set up." }, statusCode: 409))
            .AddEndpointFilter(new RequireRole(Roles.Admin)).RequireRateLimiting("auth");
    }
}
