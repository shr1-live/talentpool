using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Assist;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Matching;
using TalentPool.Api.Services;

namespace TalentPool.Api.Endpoints;

/// <summary>Admin only: users and roles, clients, the skills list, and recomputing rankings.</summary>
public static class AdminEndpoints
{
    public static void MapAdmin(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/admin").RequireAuthorization().AddEndpointFilter(new RequireRole(Roles.Admin)).WithTags("Admin");

        // ---------------------------------------------------------------- users
        g.MapGet("/users", async (string? q, AppDbContext db, CancellationToken ct) =>
        {
            var query = db.Profiles.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var term = q.Trim().ToLower();
                query = query.Where(p => p.FullName.ToLower().Contains(term) || p.Email.ToLower().Contains(term));
            }
            return (await query.OrderByDescending(p => p.RequestedRole != null).ThenBy(p => p.Role).ThenBy(p => p.FullName).Take(500).ToListAsync(ct))
                .Select(p => new AdminUserDto(p.Id, p.FullName, p.Email, p.Role, p.Active, p.Title, p.UpdatedAt, p.UserId != null, p.RequestedRole)).ToArray();
        });

        g.MapPut("/users/{id:guid}", async (Guid id, AdminUserUpdate body, CurrentUser cu, AppDbContext db, NotificationService notify, IAssistSync assist, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            if (id == me.Id) return Results.BadRequest(new { error = "You can't change your own role or turn off your own account." });
            if (body.Role is not null && body.Role is not (Roles.Candidate or Roles.Sales or Roles.Manager or Roles.Admin)) return Results.BadRequest(new { error = "Role must be candidate, sales, manager or admin." });
            var p = await db.Profiles.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (p is null) return Results.NotFound();
            var changes = new List<string>();
            if (body.Role is { } role && role != p.Role) { changes.Add($"role {p.Role} → {role}"); p.Role = role; }
            // Any answer about the role settles the request made at sign-up, also when the answer is "stays a candidate".
            if (body.Role is not null && p.RequestedRole is not null) { if (changes.Count == 0) changes.Add($"request for {p.RequestedRole} access declined"); p.RequestedRole = null; }
            if (body.Active is { } active && active != p.Active) { changes.Add(active ? "turned on" : "turned off"); p.Active = active; }
            if (changes.Count == 0) return Results.NoContent();
            p.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            assist.QueueProfile(p.Id); // a role change or turning someone off changes who may read their resume
            await notify.LogAsync(me.Id, null, $"Admin: {p.FullName} {string.Join(", ", changes)}", ct);
            return Results.NoContent();
        });

        // ---------------------------------------------------------------- clients
        g.MapGet("/clients", async (AppDbContext db, CancellationToken ct) =>
        {
            var counts = await db.Requirements.Where(r => r.ClientId != null).GroupBy(r => r.ClientId!.Value)
                .Select(x => new { x.Key, Count = x.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            return (await db.Clients.AsNoTracking().OrderBy(c => c.Name).ToListAsync(ct))
                .Select(c => new AdminClientDto(c.Id, c.Name, c.Location, counts.GetValueOrDefault(c.Id))).ToArray();
        });

        g.MapPut("/clients/{id:guid}", async (Guid id, RenameRequest body, AppDbContext db, CancellationToken ct) =>
        {
            var name = body.Name?.Trim() ?? "";
            if (name.Length == 0) return Results.BadRequest(new { error = "Add a name." });
            var c = await db.Clients.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (c is null) return Results.NotFound();
            if (await db.Clients.AnyAsync(x => x.Id != id && x.Name.ToLower() == name.ToLower(), ct))
                return Results.Conflict(new { error = "Another client already has that name. Merge them instead." });
            c.Name = name;
            c.Location = body.Location?.Trim() is { Length: > 0 } loc ? loc : c.Location;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/clients/{id:guid}/merge", async (Guid id, MergeClientRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            if (id == body.IntoId) return Results.BadRequest(new { error = "Pick a different client to merge into." });
            var from = await db.Clients.FirstOrDefaultAsync(x => x.Id == id, ct);
            var into = await db.Clients.FirstOrDefaultAsync(x => x.Id == body.IntoId, ct);
            if (from is null || into is null) return Results.NotFound();
            await db.Requirements.Where(r => r.ClientId == id).ExecuteUpdateAsync(x => x.SetProperty(r => r.ClientId, body.IntoId), ct);
            db.Clients.Remove(from);
            await db.SaveChangesAsync(ct);
            await notify.LogAsync((await cu.GetAsync(ct)).Id, null, $"Admin: client {from.Name} merged into {into.Name}", ct);
            return Results.NoContent();
        });

        // ---------------------------------------------------------------- skills
        g.MapGet("/skills", async (string? q, AppDbContext db, CancellationToken ct) =>
        {
            var query = db.Skills.AsNoTracking().Include(s => s.Category).AsQueryable();
            if (!string.IsNullOrWhiteSpace(q))
            {
                var term = q.Trim().ToLower();
                query = query.Where(s => s.Name.ToLower().Contains(term) || s.Slug.Contains(term));
            }
            var skills = await query.OrderBy(s => s.Category!.SortOrder).ThenBy(s => s.Name).Take(500).ToListAsync(ct);
            var ids = skills.Select(s => s.Id).ToList();
            var people = await db.ProfileSkills.Where(x => ids.Contains(x.SkillId)).GroupBy(x => x.SkillId).Select(x => new { x.Key, Count = x.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var reqs = await db.RequirementSkills.Where(x => ids.Contains(x.SkillId)).GroupBy(x => x.SkillId).Select(x => new { x.Key, Count = x.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            return skills.Select(s => new AdminSkillDto(s.Id, s.Slug, s.Name, s.Category?.Name ?? "Other", s.Aliases,
                people.GetValueOrDefault(s.Id), reqs.GetValueOrDefault(s.Id))).ToArray();
        });

        g.MapGet("/skill-categories", async (AppDbContext db, CancellationToken ct) =>
            await db.SkillCategories.AsNoTracking().OrderBy(c => c.SortOrder).Select(c => c.Name).ToArrayAsync(ct));

        g.MapPut("/skills/{id:int}", async (int id, SkillUpdateRequest body, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var s = await db.Skills.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (s is null) return Results.NotFound();
            if (body.Name is { } name)
            {
                name = name.Trim();
                if (name.Length == 0) return Results.BadRequest(new { error = "Add a name." });
                if (await db.Skills.AnyAsync(x => x.Id != id && x.Name.ToLower() == name.ToLower(), ct))
                    return Results.Conflict(new { error = "Another skill already has that name. Merge them instead." });
                s.Name = name;
            }
            if (body.Aliases is not null)
                s.Aliases = body.Aliases.Select(a => SkillCatalog.Normalise(a)).Where(a => a.Length > 0).Distinct().ToArray();
            if (body.Category is { Length: > 0 } cat)
            {
                var c = await db.SkillCategories.FirstOrDefaultAsync(x => x.Name == cat, ct);
                if (c is null) return Results.BadRequest(new { error = "Unknown category." });
                s.CategoryId = c.Id;
            }
            await db.SaveChangesAsync(ct);
            catalog.Invalidate();
            return Results.NoContent();
        }).AddEndpointFilter(new RealAdminOnly());

        // Moves everyone's skill (and every requirement's) to the target, keeps the old name as an alias, deletes the duplicate.
        g.MapPost("/skills/{id:int}/merge", async (int id, MergeSkillRequest body, CurrentUser cu, AppDbContext db, SkillCatalog catalog, NotificationService notify, CancellationToken ct) =>
        {
            if (id == body.IntoId) return Results.BadRequest(new { error = "Pick a different skill to merge into." });
            var from = await db.Skills.FirstOrDefaultAsync(x => x.Id == id, ct);
            var into = await db.Skills.FirstOrDefaultAsync(x => x.Id == body.IntoId, ct);
            if (from is null || into is null) return Results.NotFound();

            // Retry-on-failure is on, so EF only allows a transaction inside its execution strategy (a bare BeginTransaction throws).
            var moved = (People: 0, Requirements: 0);
            await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
            {
                db.ChangeTracker.Clear(); // a retry starts from what is in the database
                from = await db.Skills.FirstAsync(x => x.Id == id, ct);
                into = await db.Skills.FirstAsync(x => x.Id == body.IntoId, ct);
                await using var tx = await db.Database.BeginTransactionAsync(ct);
                // Profiles: move rows unless the person already has the target skill ("has" wins over "learning").
                var fromRows = await db.ProfileSkills.Where(x => x.SkillId == id).ToListAsync(ct);
                var intoRows = await db.ProfileSkills.Where(x => x.SkillId == body.IntoId).ToDictionaryAsync(x => x.ProfileId, ct);
                foreach (var row in fromRows)
                {
                    if (intoRows.TryGetValue(row.ProfileId, out var existing)) { if (row.Kind == SkillKinds.Has) existing.Kind = SkillKinds.Has; }
                    else db.ProfileSkills.Add(new ProfileSkill { ProfileId = row.ProfileId, SkillId = body.IntoId, Kind = row.Kind, Source = row.Source, CreatedAt = row.CreatedAt });
                    db.ProfileSkills.Remove(row);
                }
                // Requirements: "must" wins over "nice".
                var fromReq = await db.RequirementSkills.Where(x => x.SkillId == id).ToListAsync(ct);
                var intoReq = await db.RequirementSkills.Where(x => x.SkillId == body.IntoId).ToDictionaryAsync(x => x.RequirementId, ct);
                foreach (var row in fromReq)
                {
                    if (intoReq.TryGetValue(row.RequirementId, out var existing)) { if (row.Kind == SkillKinds.Must) existing.Kind = SkillKinds.Must; }
                    else db.RequirementSkills.Add(new RequirementSkill { RequirementId = row.RequirementId, SkillId = body.IntoId, Kind = row.Kind, Source = row.Source });
                    db.RequirementSkills.Remove(row);
                }
                into.Aliases = into.Aliases.Concat(from.Aliases).Append(SkillCatalog.Normalise(from.Name)).Distinct().ToArray();
                await db.SaveChangesAsync(ct);
                await db.Skills.Where(x => x.Id == id).ExecuteDeleteAsync(ct);
                await tx.CommitAsync(ct);
                moved = (fromRows.Count, fromReq.Count);
            });
            catalog.Invalidate();
            await notify.LogAsync((await cu.GetAsync(ct)).Id, null, $"Admin: skill {from.Name} merged into {into.Name}", ct);
            return Results.Ok(new { people = moved.People, requirements = moved.Requirements });
        }).AddEndpointFilter(new RealAdminOnly());

        g.MapPost("/recompute", async (AppDbContext db, RankingService ranking, CancellationToken ct) =>
        {
            var candidates = await ranking.LoadCandidatesAsync(ct);
            var ids = await db.Requirements.Where(r => r.Status == "open").Select(r => r.Id).ToListAsync(ct);
            foreach (var id in ids)
                await ranking.RankAndStoreAsync((await ranking.LoadRequirementAsync(id, ct))!, candidates, ct);
            return Results.Ok(new { requirements = ids.Count, candidates = candidates.Count });
        });
    }
}

/// <summary>The skills list is shared by demo and real data, so a password-less demo admin may look but not change it (local development is exempt).</summary>
public sealed class RealAdminOnly : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var services = ctx.HttpContext.RequestServices;
        var blocked = services.GetRequiredService<DataScope>().Demo == true && !services.GetRequiredService<IWebHostEnvironment>().IsDevelopment();
        return blocked ? Results.Json(new { error = "Demo accounts can't change the shared skills list." }, statusCode: 403) : await next(ctx);
    }
}
