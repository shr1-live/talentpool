using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Assist;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Matching;
using TalentPool.Api.Services;

namespace TalentPool.Api.Endpoints;

/// <summary>
/// Reporting lines and projects.
/// /api/directory: anyone signed in can list managers and active projects (to pick their own).
/// /api/team/projects and /api/team/candidates/{id}: managers and admins keep the project list and edit their people.
/// </summary>
public static class ProjectEndpoints
{
    public static void MapProjects(this IEndpointRouteBuilder app)
    {
        var dir = app.MapGroup("/api/directory").RequireAuthorization().WithTags("Directory");

        dir.MapGet("/managers", async (AppDbContext db, CancellationToken ct) => await ManagersAsync(db, ct));

        dir.MapGet("/projects", async (AppDbContext db, CancellationToken ct) =>
            (await ProjectsAsync(db, ct)).Where(p => p.Status == "active").ToArray());

        var team = app.MapGroup("/api/team").RequireAuthorization().AddEndpointFilter(new RequireManager()).WithTags("Team");

        team.MapGet("/projects", async (AppDbContext db, CancellationToken ct) => await ProjectsAsync(db, ct));

        team.MapPost("/projects", async (SaveProjectRequest body, CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var (project, error) = await CreateProjectAsync(db, body.Name, body.Client, body.ManagerId ?? me.Id, me.Id, ct);
            return project is null ? Results.BadRequest(new { error }) : Results.Ok((await ProjectsAsync(db, ct)).First(p => p.Id == project.Id));
        });

        team.MapPut("/projects/{id:guid}", async (Guid id, SaveProjectRequest body, AppDbContext db, CancellationToken ct) =>
        {
            var p = await db.Projects.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (p is null) return Results.NotFound();
            var name = body.Name?.Trim() ?? "";
            if (name.Length is < 1 or > 120) return Results.BadRequest(new { error = "Give the project a name (at most 120 characters)." });
            if (await db.Projects.AnyAsync(x => x.Id != id && x.Name.ToLower() == name.ToLower(), ct)) return Results.BadRequest(new { error = "Another project already has that name." });
            if (body.ManagerId is { } mid && !await IsManagerAsync(db, mid, ct)) return Results.BadRequest(new { error = "Pick a manager or team lead." });
            if (body.Status is not null and not ("active" or "closed")) return Results.BadRequest(new { error = "Status is active or closed." });
            var renamed = p.Name != name;
            p.Name = name;
            p.ClientName = string.IsNullOrWhiteSpace(body.Client) ? null : body.Client.Trim();
            p.ManagerId = body.ManagerId;
            if (body.Status is { } st) p.Status = st;
            p.UpdatedAt = DateTimeOffset.UtcNow;
            if (renamed)
                foreach (var person in await db.Profiles.Where(x => x.ProjectId == id).ToListAsync(ct)) person.CurrentProject = name;
            await db.SaveChangesAsync(ct);
            return Results.Ok((await ProjectsAsync(db, ct)).First(x => x.Id == id));
        });

        // A manager edits anyone in their reporting tree (an admin: anyone): name, title, location, years, skills,
        // reporting line, project, role on it, hours and end date. /candidates/{id} is the same endpoint under its old name.
        async Task<IResult> EditMember(Guid id, EditCandidateRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, SkillCatalog catalog, IAssistSync assist, CancellationToken ct)
        {
            var me = await cu.GetAsync(ct);
            var c = await db.Profiles.Include(p => p.Skills).FirstOrDefaultAsync(p => p.Id == id && p.Role != Roles.Admin, ct);
            if (c is null) return Results.NotFound();
            if (c.Id == me.Id) return Results.BadRequest(new { error = "Edit your own details from your profile or account page." });
            var scope = await TeamScope.VisibleAsync(db, me, ct);
            if (scope is not null && !scope.Contains(c.Id)) return Results.Json(new { error = "That person is not in your team. They need to choose you as their manager first." }, statusCode: 403);
            if (body.HoursBooked is < 0 or > 40) return Results.BadRequest(new { error = "Hours booked must be between 0 and 40." });
            if (body.YearsExperience is < 0 or > 50) return Results.BadRequest(new { error = "Years of experience must be between 0 and 50." });
            if (body.ProjectRole?.Trim().Length > Limits.Text || body.Title?.Trim().Length > Limits.Text || body.Location?.Trim().Length > Limits.Text) return Results.BadRequest(new { error = $"Use at most {Limits.Text} characters." });
            if (body.FullName?.Trim().Length > Limits.Name) return Results.BadRequest(new { error = $"Use at most {Limits.Name} characters for the name." });
            if ((body.Skills?.Length ?? 0) > 60 || (body.Learning?.Length ?? 0) > 60) return Results.BadRequest(new { error = "Use at most 60 skills." });
            var error = await ApplyAsync(db, c, body.ManagerId, body.ProjectId, null, me.Id, ct);
            if (error is not null) return Results.BadRequest(new { error });
            if (body.ProjectEndDate is not null)
            {
                if (body.ProjectEndDate.Length == 0) c.ProjectEndDate = null;
                else if (DateOnly.TryParseExact(body.ProjectEndDate, "yyyy-MM-dd", out var end)) c.ProjectEndDate = end;
                else return Results.BadRequest(new { error = "Use a valid end date." });
            }
            if (body.FullName is { Length: > 0 }) c.FullName = body.FullName.Trim();
            if (body.ProjectRole is not null) c.ProjectRole = body.ProjectRole.Trim();
            if (body.Title is not null) c.Title = body.Title.Trim();
            if (body.Location is not null) c.Location = body.Location.Trim();
            if (body.YearsExperience is { } y) c.YearsExperience = y;
            if (body.OpenToWork is { } o) c.OpenToWork = o;
            if (body.Skills is not null || body.Learning is not null) await TeamScope.SetSkillsAsync(db, catalog, c, body.Skills, body.Learning, ct);
            if (body.HoursBooked is { } h) { c.HoursBooked = (short)h; c.TrackAvailability(DateTimeOffset.UtcNow); }
            c.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            assist.QueueProfile(c.Id);
            await notify.SendAsync(new[] { c.Id }, NotificationTypes.System, $"{me.FullName} updated your details",
                $"Project: {c.CurrentProject ?? "none"} · reports to {(c.ManagerId is null ? "nobody yet" : "your manager")}. Check your profile if anything looks wrong.", sender: me, ct: ct, sendEmail: false);
            await notify.PingAsync(new[] { c.Id, me.Id }, "profiles", ct);
            return Results.Ok(c.ToDto());
        }
        // People nobody manages yet, so a manager can add them to their team.
        team.MapGet("/members/unassigned", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var above = new HashSet<Guid>(); // the manager's own bosses can't be added under them
            var parents = await db.Profiles.AsNoTracking().Where(p => p.ManagerId != null).ToDictionaryAsync(p => p.Id, p => p.ManagerId!.Value, ct);
            for (var cur = me.Id; parents.TryGetValue(cur, out var up) && above.Add(up); cur = up) { }
            var list = await db.Profiles.AsNoTracking().Where(p => p.Active && p.ManagerId == null && p.Role != Roles.Admin && p.Id != me.Id)
                .OrderBy(p => p.FullName).Select(p => new UnassignedDto(p.Id, p.FullName, p.Role, p.Title, p.Email, p.Location, p.YearsExperience)).ToListAsync(ct);
            return list.Where(p => !above.Contains(p.Id)).ToArray();
        });

        team.MapPost("/members/{id:guid}/claim", async (Guid id, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var c = await db.Profiles.FirstOrDefaultAsync(p => p.Id == id && p.Role != Roles.Admin && p.Active, ct);
            if (c is null) return Results.NotFound();
            if (c.Id == me.Id) return Results.BadRequest(new { error = "You can't add yourself." });
            if (c.ManagerId is not null && c.ManagerId != me.Id) return Results.BadRequest(new { error = "That person already has a manager. Ask them to change it, or ask an admin." });
            if (await TeamScope.WouldLoopAsync(db, c.Id, me.Id, ct)) return Results.BadRequest(new { error = "That would make someone their own boss." });
            c.ManagerId = me.Id;
            c.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            await notify.SendAsync(new[] { c.Id }, NotificationTypes.System, $"{me.FullName} added you to their team",
                "You now report to them. You can change this on your profile or account page.", sender: me, ct: ct, sendEmail: false);
            await notify.PingAsync(new[] { c.Id, me.Id }, "profiles", ct);
            return Results.Ok(c.ToDto());
        });
        // Add a resource to the pool: a person with no account yet, reporting to the manager who adds them.
        team.MapPost("/resources", async (CreateResourceRequest body, CurrentUser cu, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var name = body.FullName?.Trim() ?? "";
            if (name.Length is < 1 or > Limits.Name) return Results.BadRequest(new { error = $"Give the person a name (at most {Limits.Name} characters)." });
            if (body.YearsExperience is < 0 or > 50) return Results.BadRequest(new { error = "Years of experience must be between 0 and 50." });
            if (body.HoursBooked is < 0 or > 40) return Results.BadRequest(new { error = "Hours booked must be between 0 and 40." });
            if (body.Title?.Trim().Length > Limits.Text || body.Location?.Trim().Length > Limits.Text || body.ProjectRole?.Trim().Length > Limits.Text) return Results.BadRequest(new { error = $"Use at most {Limits.Text} characters." });
            if ((body.Skills?.Length ?? 0) > 60) return Results.BadRequest(new { error = "Use at most 60 skills." });
            var email = body.Email?.Trim().ToLowerInvariant();
            if (!string.IsNullOrEmpty(email))
            {
                if (email.Length > 254 || !System.Text.RegularExpressions.Regex.IsMatch(email, @"^[^@\s]+@[^@\s]+\.[^@\s]+$")) return Results.BadRequest(new { error = "That email address does not look right." });
                if (await db.Profiles.IgnoreQueryFilters().AnyAsync(p => p.Email == email, ct)) return Results.BadRequest(new { error = "Someone with that email is already in TalentPool. Use Add people to find them." });
            }
            else email = $"resource-{Guid.NewGuid():N}@no-email.invalid"; // no account yet; placeholder keeps the email column unique
            var now = DateTimeOffset.UtcNow;
            var person = new Profile
            {
                Id = Guid.NewGuid(), Email = email, FullName = name, Role = Roles.Candidate, Title = body.Title?.Trim(), Location = body.Location?.Trim(),
                YearsExperience = body.YearsExperience ?? 0, HoursBooked = (short)(body.HoursBooked ?? 0), OpenToWork = true, Active = true,
                ManagerId = me.Role == Roles.Admin ? null : me.Id, CreatedAt = now, UpdatedAt = now,
            };
            if (!string.IsNullOrWhiteSpace(body.ProjectId) || !string.IsNullOrWhiteSpace(body.ProjectRole))
            {
                var error = await ApplyAsync(db, person, null, body.ProjectId, null, me.Id, ct);
                if (error is not null) return Results.BadRequest(new { error });
                person.ProjectRole = body.ProjectRole?.Trim();
            }
            db.Profiles.Add(person);
            await db.SaveChangesAsync(ct);
            if (body.Skills is { Length: > 0 })
            {
                var loaded = await db.Profiles.Include(p => p.Skills).FirstAsync(p => p.Id == person.Id, ct);
                await TeamScope.SetSkillsAsync(db, catalog, loaded, body.Skills, null, ct);
                person.TrackAvailability(now);
                await db.SaveChangesAsync(ct);
            }
            return Results.Ok(person.ToDto());
        });

        // Remove a resource from the pool. The profile is switched off, not erased: history stays and an admin can turn it back on.
        team.MapDelete("/members/{id:guid}", async (Guid id, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var me = await cu.GetAsync(ct);
            var c = await db.Profiles.FirstOrDefaultAsync(p => p.Id == id && p.Role != Roles.Admin && p.Active, ct);
            if (c is null) return Results.NotFound();
            if (c.Id == me.Id) return Results.BadRequest(new { error = "You can't remove yourself." });
            var scope = await TeamScope.VisibleAsync(db, me, ct);
            if (scope is not null && !scope.Contains(c.Id)) return Results.Json(new { error = "That person is not in your team." }, statusCode: 403);
            c.Active = false;
            c.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            await notify.LogAsync(me.Id, null, $"{me.FullName} removed {c.FullName} from the pool", ct);
            await notify.PingAsync(new[] { me.Id }, "profiles", ct);
            return Results.NoContent();
        });

        team.MapPut("/members/{id:guid}", EditMember);
        team.MapPut("/candidates/{id:guid}", EditMember);
    }

    public static async Task<ManagerOptionDto[]> ManagersAsync(AppDbContext db, CancellationToken ct)
    {
        var sizes = await db.Profiles.AsNoTracking().Where(p => p.Active && p.ManagerId != null).GroupBy(p => p.ManagerId!.Value)
            .Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct);
        return (await db.Profiles.AsNoTracking().Where(p => p.Active && p.Role == Roles.Manager).OrderBy(p => p.FullName)
            .Select(p => new { p.Id, p.FullName, p.Title }).ToListAsync(ct))
            .Select(p => new ManagerOptionDto(p.Id, p.FullName, p.Title, sizes.GetValueOrDefault(p.Id))).ToArray();
    }

    public static async Task<ProjectDto[]> ProjectsAsync(AppDbContext db, CancellationToken ct)
    {
        var projects = await db.Projects.AsNoTracking().OrderBy(p => p.Status).ThenBy(p => p.Name).ToListAsync(ct);
        var people = await db.Profiles.AsNoTracking().Where(p => p.Active && p.ProjectId != null)
            .GroupBy(p => p.ProjectId!.Value).Select(g => new { g.Key, N = g.Count(), H = g.Sum(x => (int)x.HoursBooked) }).ToDictionaryAsync(x => x.Key, ct);
        var mids = projects.Where(p => p.ManagerId != null).Select(p => p.ManagerId!.Value).Distinct().ToList();
        var names = await db.Profiles.AsNoTracking().Where(p => mids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.FullName, ct);
        return projects.Select(p => new ProjectDto(p.Id, p.Name, p.ClientName, p.ManagerId, p.ManagerId is { } m ? names.GetValueOrDefault(m) : null, p.Status,
            people.TryGetValue(p.Id, out var x) ? x.N : 0, people.TryGetValue(p.Id, out var y) ? y.H : 0)).ToArray();
    }

    private static Task<bool> IsManagerAsync(AppDbContext db, Guid id, CancellationToken ct) =>
        db.Profiles.AnyAsync(p => p.Id == id && p.Active && (p.Role == Roles.Manager || p.Role == Roles.Admin), ct);

    public static async Task<(Project? Project, string? Error)> CreateProjectAsync(AppDbContext db, string? rawName, string? client, Guid? managerId, Guid? createdBy, CancellationToken ct)
    {
        var name = rawName?.Trim() ?? "";
        if (name.Length is < 1 or > 120) return (null, "Give the project a name (at most 120 characters).");
        var existing = await db.Projects.FirstOrDefaultAsync(p => p.Name.ToLower() == name.ToLower(), ct);
        if (existing is not null) return (existing, null);
        if (managerId is { } mid && !await IsManagerAsync(db, mid, ct)) managerId = null;
        var now = DateTimeOffset.UtcNow;
        var p = new Project { Id = Guid.NewGuid(), Name = name, ClientName = string.IsNullOrWhiteSpace(client) ? null : client.Trim(), ManagerId = managerId, CreatedBy = createdBy, CreatedAt = now, UpdatedAt = now };
        db.Projects.Add(p);
        await db.SaveChangesAsync(ct);
        return (p, null);
    }

    /// <summary>
    /// Sets a person's manager and project from request strings ("" clears, null leaves as is). A new project name is
    /// created on the spot. Picking a project with an owner and no manager yet also sets the manager.
    /// </summary>
    public static async Task<string?> ApplyAsync(AppDbContext db, Profile person, string? managerId, string? projectId, string? newProjectName, Guid actorId, CancellationToken ct)
    {
        if (managerId is not null)
        {
            if (managerId.Length == 0) person.ManagerId = null;
            else if (Guid.TryParse(managerId, out var mid) && mid != person.Id && await IsManagerAsync(db, mid, ct))
            {
                if (await TeamScope.WouldLoopAsync(db, person.Id, mid, ct)) return "That would make someone their own boss. Pick a manager who does not report to this person.";
                person.ManagerId = mid;
            }
            else return "Pick a manager or team lead from the list.";
        }
        Project? chosen = null;
        if (!string.IsNullOrWhiteSpace(newProjectName))
        {
            var (p, error) = await CreateProjectAsync(db, newProjectName, null, person.ManagerId, actorId, ct);
            if (p is null) return error;
            chosen = p;
        }
        else if (projectId is not null)
        {
            if (projectId.Length == 0) { person.ProjectId = null; person.CurrentProject = null; return null; }
            if (!Guid.TryParse(projectId, out var pid) || (chosen = await db.Projects.FirstOrDefaultAsync(p => p.Id == pid && p.Status == "active", ct)) is null)
                return "Pick a project from the list.";
        }
        if (chosen is not null)
        {
            person.ProjectId = chosen.Id;
            person.CurrentProject = chosen.Name;
            if (person.ManagerId is null && chosen.ManagerId is { } owner && owner != person.Id) person.ManagerId = owner;
        }
        return null;
    }
}
