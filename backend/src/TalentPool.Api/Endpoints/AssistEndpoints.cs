using TalentPool.Api.Assist;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Endpoints;

/// <summary>The Atlas assistant: a short-lived token for the widget, and an admin backfill. See docs/ASSIST.md.</summary>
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

        g.MapPost("/backfill", (IAssistSync sync) =>
            sync.QueueBackfill()
                ? Results.Accepted(value: new { status = "started" })
                : Results.Json(new { error = "The assistant is not set up." }, statusCode: 409))
            .AddEndpointFilter(new RequireRole(Roles.Admin)).RequireRateLimiting("auth");
    }
}
