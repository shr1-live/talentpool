using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Services;

namespace TalentPool.Api.Endpoints;

/// <summary>
/// Resource approvals: Sales asks a team lead to confirm a person is free; the lead answers with one tap.
/// /api/approvals is for signed-in Sales, managers and admins. /api/approval-links/{tokens} is the one-tap page
/// behind the email buttons: no sign-in, the secret token in the link says who is answering.
/// </summary>
public static class ApprovalEndpoints
{
    public static void MapApprovals(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/approvals").RequireAuthorization().AddEndpointFilter(new RequireRole(Roles.Sales)).WithTags("Approvals");

        // box: inbox (waiting for me to answer), sent (I asked), all (everything, newest first).
        g.MapGet("", async (string? box, string? status, CurrentUser cu, AppDbContext db, ApprovalService approvals, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var q = db.ResourceRequests.AsQueryable();
            q = box switch
            {
                "inbox" => ApprovalService.CanDecide(me) ? q.Where(x => x.Status == ApprovalStatus.Pending && (x.ApproverId == null || x.ApproverId == me.Id || me.Role == Roles.Admin)) : q.Where(x => false),
                "sent" => q.Where(x => x.RequestedBy == me.Id),
                _ => q,
            };
            if (status is { Length: > 0 } s && s != "all") q = q.Where(x => x.Status == s);
            return await approvals.LoadDtosAsync(q, me, ct);
        });

        g.MapGet("/summary", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var toDecide = ApprovalService.CanDecide(me)
                ? await db.ResourceRequests.CountAsync(x => x.Status == ApprovalStatus.Pending && (x.ApproverId == null || x.ApproverId == me.Id || me.Role == Roles.Admin), ct) : 0;
            var waiting = await db.ResourceRequests.CountAsync(x => x.Status == ApprovalStatus.Pending && x.RequestedBy == me.Id, ct);
            return new ApprovalSummaryDto(toDecide, waiting);
        });

        g.MapGet("/approvers", async (AppDbContext db, CancellationToken ct) =>
        {
            var leads = await db.Profiles.AsNoTracking().Where(p => p.Active && (p.Role == Roles.Manager || p.Role == Roles.Admin))
                .OrderBy(p => p.Role == Roles.Admin).ThenBy(p => p.FullName).Select(p => new { p.Id, p.FullName, p.Title }).ToListAsync(ct);
            var pending = await db.ResourceRequests.AsNoTracking().Where(x => x.Status == ApprovalStatus.Pending && x.ApproverId != null)
                .GroupBy(x => x.ApproverId!.Value).Select(x => new { x.Key, N = x.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct);
            return leads.Select(l => new ApproverDto(l.Id, l.FullName, l.Title, pending.GetValueOrDefault(l.Id))).ToArray();
        });

        g.MapPost("", async (CreateApprovalRequest body, CurrentUser cu, ApprovalService approvals, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var (created, error) = await approvals.CreateAsync(body, me, ct);
            return error is null ? Results.Ok(created) : Results.BadRequest(new { error });
        });

        g.MapPost("/{id:guid}/decision", async (Guid id, DecideApprovalRequest body, CurrentUser cu, ApprovalService approvals, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            if (!ApprovalService.CanDecide(me)) return Results.Json(new { error = "Only team leads and managers can answer." }, statusCode: 403);
            var (row, error) = await approvals.DecideAsync(id, body.Decision, body.Note, body.Via ?? ApprovalChannels.App, me, ct);
            if (row is null) return error == "Not found." ? Results.NotFound() : Results.BadRequest(new { error });
            if (error is not null) return Results.Conflict(new { error });
            return Results.Ok((await approvals.LoadDtosAsync(db.ResourceRequests.Where(x => x.Id == id), me, ct))[0]);
        });

        // "Approve all" from the inbox: one tap for a whole batch.
        g.MapPost("/decisions", async (DecideManyRequest body, CurrentUser cu, ApprovalService approvals, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            if (!ApprovalService.CanDecide(me)) return Results.Json(new { error = "Only team leads and managers can answer." }, statusCode: 403);
            var ids = (body.Ids ?? Array.Empty<Guid>()).Distinct().Take(100).ToList();
            var done = 0;
            foreach (var id in ids)
                if ((await approvals.DecideAsync(id, body.Decision, body.Note, ApprovalChannels.App, me, ct)).Error is null) done++;
            return Results.Ok(new { decided = done, skipped = ids.Count - done });
        });

        g.MapPost("/{id:guid}/remind", async (Guid id, CurrentUser cu, ApprovalService approvals, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var error = await approvals.RemindAsync(id, me, ct);
            return error is null ? Results.NoContent() : error == "Not found." ? Results.NotFound() : Results.BadRequest(new { error });
        });

        // The person who asked (or a manager) withdraws a request that is still open.
        g.MapDelete("/{id:guid}", async (Guid id, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var row = await db.ResourceRequests.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (row is null) return Results.NotFound();
            if (row.RequestedBy != me.Id && !ApprovalService.CanDecide(me)) return Results.Json(new { error = "Only the person who asked can withdraw it." }, statusCode: 403);
            if (row.Status != ApprovalStatus.Pending) return Results.Conflict(new { error = "This request is already answered." });
            row.Status = ApprovalStatus.Cancelled;
            row.DecidedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            var approvers = await db.ResourceRequestLinks.Where(l => l.RequestId == id).Select(l => l.ApproverId).ToListAsync(ct);
            await notify.PingAsync(approvers.Append(me.Id), "approvals", ct);
            return Results.NoContent();
        });

        // ---------------------------------------------------------------- one-tap links (no sign-in)
        var links = app.MapGroup("/api/approval-links").AllowAnonymous().RequireRateLimiting("auth").WithTags("Approvals");

        links.MapGet("/{tokens}", async (string tokens, AppDbContext db, ApprovalService approvals, CancellationToken ct) =>
        {
            var found = await FindLinksAsync(tokens, db, ct);
            if (found.Count == 0) return Results.NotFound(new { error = "This link has expired. Open TalentPool to answer." });
            return Results.Ok(await LinkDtosAsync(found, db, approvals, ct));
        });

        links.MapPost("/{tokens}", async (string tokens, DecideApprovalRequest body, AppDbContext db, ApprovalService approvals, CancellationToken ct) =>
        {
            var found = await FindLinksAsync(tokens, db, ct);
            if (found.Count == 0) return Results.NotFound(new { error = "This link has expired. Open TalentPool to answer." });
            var via = body.Via is ApprovalChannels.Mobile or ApprovalChannels.Teams ? body.Via : ApprovalChannels.Email;
            foreach (var l in found)
            {
                var approver = await db.Profiles.FirstAsync(p => p.Id == l.ApproverId, ct);
                if (!approver.Active || !ApprovalService.CanDecide(approver)) continue;
                var (_, error) = await approvals.DecideAsync(l.RequestId, body.Decision, body.Note, via, approver, ct);
                if (error is not null && error != "Not found." && !error.StartsWith("Already") && !error.StartsWith("Sales withdrew"))
                    return Results.BadRequest(new { error });
            }
            return Results.Ok(await LinkDtosAsync(found, db, approvals, ct));
        });
    }

    private static async Task<List<ResourceRequestLink>> FindLinksAsync(string tokens, AppDbContext db, CancellationToken ct)
    {
        var list = tokens.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Where(t => t.Length is >= 32 and <= 100).Distinct().Take(ApprovalService.MaxPerRequest).ToList();
        if (list.Count == 0) return new();
        var now = DateTimeOffset.UtcNow;
        return await db.ResourceRequestLinks.AsNoTracking().Where(l => list.Contains(l.Token) && l.ExpiresAt > now).ToListAsync(ct);
    }

    private static async Task<ApprovalLinkDto[]> LinkDtosAsync(List<ResourceRequestLink> found, AppDbContext db, ApprovalService approvals, CancellationToken ct)
    {
        var ids = found.Select(l => l.RequestId).ToList();
        var approverIds = found.Select(l => l.ApproverId).Distinct().ToList();
        var approvers = await db.Profiles.AsNoTracking().Where(p => approverIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
        var dtos = await approvals.LoadDtosAsync(db.ResourceRequests.Where(x => ids.Contains(x.Id)), null, ct);
        return found.Select(l => (Link: l, Dto: dtos.FirstOrDefault(d => d.Id == l.RequestId)))
            .Where(x => x.Dto is not null)
            .Select(x => new ApprovalLinkDto(x.Dto! with { CanDecide = x.Dto!.Status == ApprovalStatus.Pending }, approvers.TryGetValue(x.Link.ApproverId, out var a) ? a.FullName : "", x.Link.Token))
            .ToArray();
    }
}
