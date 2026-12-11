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
            row.UpdatedBy = null;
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

        // Resume is null when nothing is saved: the builder drafts one from their master resume or profile.
        sales.MapGet("/{id:guid}/resumes/{profileId:guid}", async (Guid id, Guid profileId, AppDbContext db, SkillCatalog catalog, CancellationToken ct) =>
        {
            var doc = await DocAsync(db, catalog, profileId, id, ct);
            return doc is null ? Results.NotFound(new { error = "Not found." }) : Results.Ok(doc);
        });

        // Sales builds or edits the tailored resume for a candidate; the candidate is told and can change it.
        sales.MapPut("/{id:guid}/resumes/{profileId:guid}", async (Guid id, Guid profileId, SaveResumeRequest body, CurrentUser cu, AppDbContext db, NotificationService notify, CancellationToken ct) =>
        {
            if (body.Data.ValueKind != JsonValueKind.Object) return Results.BadRequest(new { error = "Send the resume as an object." });
            var json = body.Data.GetRawText();
            if (json.Length > MaxJsonLength) return Results.BadRequest(new { error = "The resume is too long. Keep it to about two pages." });
            var r = await db.Requirements.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (r is null || !await db.Profiles.AnyAsync(p => p.Id == profileId, ct)) return Results.NotFound(new { error = "Not found." });
            var self = await cu.GetAsync(ct);
            var now = DateTimeOffset.UtcNow;
            var row = await db.Resumes.FirstOrDefaultAsync(x => x.ProfileId == profileId && x.RequirementId == id, ct);
            if (row is null) db.Resumes.Add(row = new Resume { ProfileId = profileId, RequirementId = id, CreatedAt = now });
            row.Data = json;
            row.UpdatedBy = self.Id;
            row.UpdatedAt = now;
            await db.SaveChangesAsync(ct);
            await notify.SendAsync(new[] { profileId }, NotificationTypes.System, $"Resume prepared for {r.Title}",
                $"{self.FullName} prepared a resume for this role from your profile. Open Resume to check it and change anything that isn't right.",
                r.Id, null, self, ct);
            return Results.Ok(new { updatedAt = now });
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

    /// <summary>Optional AI help: off unless Ai:Provider is configured. Both candidates and Sales can use it.</summary>
    public static void MapResumeAi(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/resume-ai").RequireAuthorization().RequireRateLimiting("ai").WithTags("Resume builder");
        g.MapGet("/status", (AiClient ai) => new { enabled = ai.Enabled });

        g.MapPost("/{action}", async (string action, ResumeAiRequest body, AiClient ai, AppDbContext db, CancellationToken ct) =>
        {
            if (!ai.Enabled) return Results.Json(new { error = "AI isn't set up. Ask an admin to add an AI key." }, statusCode: 503);
            var jd = await db.Requirements.AsNoTracking().Where(r => r.Id == body.RequirementId).Select(r => r.Title + "\n" + r.Description).FirstOrDefaultAsync(ct);
            if (jd is null) return Results.NotFound(new { error = "That requirement no longer exists." });
            var resume = body.Resume.ValueKind == JsonValueKind.Object ? body.Resume.GetRawText() : "{}";
            if (resume.Length > MaxJsonLength || (body.Text?.Length ?? 0) > 1000) return Results.BadRequest(new { error = "Too long." });
            switch (action)
            {
                case "bullet":
                    if (string.IsNullOrWhiteSpace(body.Text)) return Results.BadRequest(new { error = "Write the bullet first." });
                    var b = await ai.CompleteAsync(ResumeAiPrompts.Rules, ResumeAiPrompts.Bullet(jd, body.Text), ct);
                    return b is null ? Unavailable() : Results.Ok(new { text = b.Trim().TrimStart('-', '•', ' ') });
                case "summary":
                    var sm = await ai.CompleteAsync(ResumeAiPrompts.Rules, ResumeAiPrompts.Summary(jd, resume), ct);
                    return sm is null ? Unavailable() : Results.Ok(new { text = sm.Trim() });
                case "review":
                    var rv = await ai.CompleteAsync(ResumeAiPrompts.Rules, ResumeAiPrompts.Review(jd, resume), ct);
                    if (rv is null) return Unavailable();
                    try
                    {
                        var start = rv.IndexOf('{'); var end = rv.LastIndexOf('}');
                        var r = JsonSerializer.Deserialize<ResumeAiReview>(rv[start..(end + 1)], new JsonSerializerOptions(JsonSerializerDefaults.Web));
                        return r is null ? Unavailable() : Results.Ok(r with { Score = Math.Clamp(r.Score, 0, 100) });
                    }
                    catch (Exception e) when (e is JsonException or ArgumentOutOfRangeException) { return Unavailable(); }
                default: return Results.NotFound();
            }
        });
    }

    private static IResult Unavailable() => Results.Json(new { error = "The AI service didn't answer. Try again in a moment." }, statusCode: 502);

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
        var editedBy = row?.UpdatedBy is { } by ? await db.Profiles.AsNoTracking().Where(x => x.Id == by).Select(x => x.FullName).FirstOrDefaultAsync(ct) : null;
        return new ResumeDocDto(Parse(row?.Data), row?.UpdatedAt, target, person, Parse(master?.Data), editedBy);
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
