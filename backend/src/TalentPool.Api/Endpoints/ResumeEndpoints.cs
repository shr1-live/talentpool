using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Auth;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Matching;
using TalentPool.Api.Services;

namespace TalentPool.Api.Endpoints;

/// <summary>
/// Resume builder. A person keeps one master resume and a tailored copy per requirement; Sales can read the tailored
/// copy for a requirement and ask a candidate to make one.
/// </summary>
public static class ResumeEndpoints
{
    private const int MaxJsonLength = 60_000;

    public static void MapResumes(this IEndpointRouteBuilder app)
    {
        var me = app.MapGroup("/api/me/resumes").RequireAuthorization().WithTags("Resume builder");

        me.MapGet("", async (CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var self = await cu.GetAsync(ct);
            var rows = await db.Resumes.AsNoTracking().Where(r => r.ProfileId == self.Id)
                .Select(r => new { r.RequirementId, Title = r.Requirement != null ? r.Requirement.Title : null, Client = r.Requirement != null && r.Requirement.Client != null ? r.Requirement.Client.Name : null, r.UpdatedAt })
                .ToListAsync(ct);
            return rows.OrderBy(r => r.RequirementId is null ? 0 : 1).ThenByDescending(r => r.UpdatedAt)
                .Select(r => new ResumeListItemDto(r.RequirementId, r.Title ?? "Master resume", r.Client, r.UpdatedAt)).ToArray();
        });

        me.MapGet("/{key}", async (string key, CurrentUser cu, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            if (!TryKey(key, out var requirementId)) return Results.NotFound();
            var self = await cu.GetAsync(ct);
            var doc = await DocAsync(db, catalog, self.Id, requirementId, ct);
            return doc is null ? Results.NotFound(new { error = "That requirement no longer exists." }) : Results.Ok(doc);
        });

        me.MapPut("/{key}", async (string key, SaveResumeRequest body, CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            if (!TryKey(key, out var requirementId)) return Results.NotFound();
            if (body.Data.ValueKind != JsonValueKind.Object) return Results.BadRequest(new { error = "Send the resume as an object." });
            var json = body.Data.GetRawText();
            if (json.Length > MaxJsonLength) return Results.BadRequest(new { error = "The resume is too long. Keep it to about two pages." });
            foreach (var list in new[] { "skills", "experience", "projects", "education", "certifications", "links" })
                if (body.Data.TryGetProperty(list, out var v) && v.ValueKind != JsonValueKind.Array)
                    return Results.BadRequest(new { error = $"{list} must be a list." });
            if (requirementId is { } rid && !await db.Requirements.AnyAsync(r => r.Id == rid, ct))
                return Results.NotFound(new { error = "That requirement no longer exists." });

            var self = await cu.GetAsync(ct);
            var now = DateTimeOffset.UtcNow;
            var row = await db.Resumes.FirstOrDefaultAsync(r => r.ProfileId == self.Id && r.RequirementId == requirementId, ct);
            if (row is null) db.Resumes.Add(row = new Resume { ProfileId = self.Id, RequirementId = requirementId, CreatedAt = now });
            row.Data = json;
            row.UpdatedAt = now;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { updatedAt = now });
        });

        me.MapDelete("/{requirementId:guid}", async (Guid requirementId, CurrentUser cu, AppDbContext db, CancellationToken ct) =>
        {
            var self = await cu.GetAsync(ct);
            await db.Resumes.Where(r => r.ProfileId == self.Id && r.RequirementId == requirementId).ExecuteDeleteAsync(ct);
            return Results.NoContent();
        });

        var sales = app.MapGroup("/api/requirements").RequireAuthorization().AddEndpointFilter(new RequireRole(Roles.Sales)).WithTags("Resume builder");

        sales.MapGet("/{id:guid}/resumes/{profileId:guid}", async (Guid id, Guid profileId, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var doc = await DocAsync(db, catalog, profileId, id, ct);
            if (doc is null) return Results.NotFound(new { error = "Not found." });
            if (doc.Resume is null) return Results.NotFound(new { error = $"{doc.Person.FullName} hasn't saved a resume for this role yet." });
            return Results.Ok(doc);
        });

        sales.MapPost("/{id:guid}/resume-request", async (Guid id, ResumeRequestBody body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            var r = await db.Requirements.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null || !await db.Profiles.AnyAsync(p => p.Id == body.ProfileId, ct)) return Results.NotFound(new { error = "Not found." });
            var self = await cu.GetAsync(ct);
            await notify.SendAsync(new[] { body.ProfileId }, NotificationTypes.System, $"Tailor your resume for {r.Title}",
                $"{self.FullName} asked for a resume tailored to this role. Open the resume builder from Opportunities, check the keywords, and save.",
                r.Id, null, self, ct);
            return Results.NoContent();
        });
    }

    private static bool TryKey(string key, out Guid? requirementId)
    {
        requirementId = null;
        if (key == "master") return true;
        if (Guid.TryParse(key, out var g)) { requirementId = g; return true; }
        return false;
    }

    private static async Task<ResumeDocDto?> DocAsync(AppDbContext db, SkillCatalog catalog, Guid profileId, Guid? requirementId, CancellationToken ct)
    {
        var p = await db.Profiles.AsNoTracking().Include(x => x.Skills).ThenInclude(s => s.Skill).FirstOrDefaultAsync(x => x.Id == profileId, ct);
        if (p is null) return null;
        ResumeTargetDto? target = null;
        if (requirementId is { } rid)
        {
            target = await TargetAsync(db, catalog, rid, ct);
            if (target is null) return null;
        }
        var rows = await db.Resumes.AsNoTracking().Where(r => r.ProfileId == profileId && (r.RequirementId == requirementId || r.RequirementId == null)).ToListAsync(ct);
        var row = rows.FirstOrDefault(r => r.RequirementId == requirementId);
        var master = requirementId is null ? null : rows.FirstOrDefault(r => r.RequirementId == null);
        var person = new ResumePersonDto(p.Id, p.FullName, p.Email, p.Location, p.Title, p.YearsExperience,
            p.Skills.Where(s => s.Kind == SkillKinds.Has && s.Skill != null).Select(s => s.Skill!.Name).ToArray());
        return new ResumeDocDto(Parse(row?.Data), row?.UpdatedAt, target, person, Parse(master?.Data));
    }

    private static JsonElement? Parse(string? json) => json is null ? null : JsonDocument.Parse(json).RootElement.Clone();

    /// <summary>The requirement's keywords: must and nice skills, other skills in the job description, and practice terms.</summary>
    public static async Task<ResumeTargetDto?> TargetAsync(AppDbContext db, SkillCatalog catalog, Guid requirementId, CancellationToken ct)
    {
        var r = await db.Requirements.AsNoTracking().Include(x => x.Client).Include(x => x.Skills).FirstOrDefaultAsync(x => x.Id == requirementId, ct);
        if (r is null) return null;
        var keywords = new List<ResumeKeywordDto>();
        var seen = new HashSet<int>();
        async Task AddAsync(IEnumerable<int> ids, string kind)
        {
            foreach (var id in ids)
            {
                if (!seen.Add(id)) continue;
                var s = await catalog.GetAsync(id, ct);
                if (s is null) continue;
                keywords.Add(new ResumeKeywordDto(s.Name, kind, s.Aliases.Prepend(s.Name).Select(a => a.ToLowerInvariant()).Distinct().ToArray()));
            }
        }
        await AddAsync(r.Skills.Where(x => x.Kind == SkillKinds.Must).Select(x => x.SkillId), "must");
        await AddAsync(r.Skills.Where(x => x.Kind == SkillKinds.Nice).Select(x => x.SkillId), "nice");
        await AddAsync((await catalog.ExtractAsync(r.Description, ct)).Select(e => e.Id), "jd");
        // A practice term that is also a skill keyword (Agile, say) is listed once, as the skill.
        var skillAliases = keywords.SelectMany(k => k.Aliases).ToHashSet();
        keywords.AddRange(ResumeKeywords.PracticeTermsIn(r.Description).Where(t => !t.Aliases.Any(skillAliases.Contains)));
        return new ResumeTargetDto(r.Id, r.Title, r.Client?.Name, r.Description, keywords.ToArray());
    }
}
