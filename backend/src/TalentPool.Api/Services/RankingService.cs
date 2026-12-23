using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using TalentPool.Api.Matching;

namespace TalentPool.Api.Services;

/// <summary>
/// Loads requirements and candidate profiles from the database, runs <see cref="MatchingEngine"/>,
/// caches the result in match_scores and sends the automatic top-N notifications.
/// </summary>
public sealed class RankingService(AppDbContext db, IOptions<MatchingOptions> options, SkillCatalog catalog, NotificationService notifications)
{
    public MatchingOptions Options => options.Value;

    public Task<List<Profile>> LoadCandidatesAsync(CancellationToken ct) =>
        db.Profiles.AsNoTracking().Where(p => p.Role == Roles.Candidate && p.Active).Include(p => p.Skills).ToListAsync(ct);

    public Task<Requirement?> LoadRequirementAsync(Guid id, CancellationToken ct) =>
        db.Requirements.Include(r => r.Skills).Include(r => r.Client).Include(r => r.Creator).FirstOrDefaultAsync(r => r.Id == id, ct);

    public static CandidateInput ToInput(Profile p) => new(
        p.Id, p.FullName,
        p.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.SkillId).ToHashSet(),
        p.Skills.Where(s => s.Kind == SkillKinds.Learning).Select(s => s.SkillId).ToHashSet(),
        (double)p.YearsExperience, p.HoursBooked, p.OpenToWork);

    public static RequirementInput ToInput(Requirement r, bool? learningCredit = null) => new(
        r.Skills.Where(s => s.Kind == SkillKinds.Must).Select(s => s.SkillId).ToList(),
        r.Skills.Where(s => s.Kind == SkillKinds.Nice).Select(s => s.SkillId).ToList(),
        (double)r.MinExperience, r.HoursNeeded, learningCredit ?? r.LearningCredit);

    public IReadOnlyList<MatchResult> Rank(Requirement r, IEnumerable<Profile> candidates, bool? learningCredit = null) =>
        MatchingEngine.Rank(candidates.Select(ToInput), ToInput(r, learningCredit), Options);

    /// <summary>Ranks everyone for one requirement and refreshes the match_scores cache.</summary>
    public async Task<IReadOnlyList<MatchResult>> RankAndStoreAsync(Requirement r, List<Profile> candidates, CancellationToken ct)
    {
        var ranked = Rank(r, candidates);
        await db.MatchScores.Where(m => m.RequirementId == r.Id).ExecuteDeleteAsync(ct);
        db.MatchScores.AddRange(ranked.Select(m => new MatchScore
        {
            RequirementId = r.Id, ProfileId = m.ProfileId, Total = (short)m.Total, Rank = m.Rank,
            MustScore = (decimal)m.MustScore, NiceScore = (decimal)m.NiceScore,
            ExpScore = (decimal)m.ExperienceScore, BandwidthScore = (decimal)m.BandwidthScore,
            ComputedAt = DateTimeOffset.UtcNow
        }));
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            // Someone else stored the same ranking at the same moment. The result is identical, so keep theirs.
            foreach (var e in db.ChangeTracker.Entries().Where(e => e.Entity is MatchScore).ToList()) e.State = EntityState.Detached;
        }
        return ranked;
    }

    /// <summary>Sends "you might want to check this" to the top N, once per person per requirement.</summary>
    public async Task<int> AutoNotifyAsync(Requirement r, IReadOnlyList<MatchResult> ranked, Profile sender, CancellationToken ct)
    {
        var picks = MatchingEngine.SelectForAutoNotify(ranked, Options).Select(m => m.ProfileId).ToList();
        var already = await db.Notifications
            .Where(n => n.RequirementId == r.Id && n.Type == NotificationTypes.Match && picks.Contains(n.ProfileId))
            .Select(n => n.ProfileId).ToListAsync(ct);
        var targets = picks.Except(already).ToList();
        if (targets.Count == 0) return 0;

        var client = r.Client?.Name is { } c ? $" for {c}" : "";
        await notifications.SendAsync(targets, NotificationTypes.Match,
            "You might want to check this",
            $"{r.Title}{client} matches your skills and free hours. Starts {(r.StartDate?.ToString("d MMM yyyy") ?? "soon")}, {r.HoursNeeded} h/week.",
            r.Id, null, sender, ct);
        await notifications.LogAsync(sender.Id, r.Id, $"Top {targets.Count} profiles auto-notified for {r.Title}", ct);
        return targets.Count;
    }

    /// <summary>Turns an engine result into the API shape with skill names and the per-parameter breakdown.</summary>
    public async Task<MatchDto> ToDtoAsync(MatchResult m, Profile p, Requirement r, ISet<Guid> shortlisted, ISet<Guid> notified, ISet<Guid> interested, CancellationToken ct)
    {
        var o = Options;
        async Task<string[]> Names(IEnumerable<int> ids)
        {
            var list = new List<string>();
            foreach (var id in ids) list.Add(await catalog.NameAsync(id, ct));
            return list.ToArray();
        }
        var mustCount = r.Skills.Count(s => s.Kind == SkillKinds.Must);
        var niceCount = r.Skills.Count(s => s.Kind == SkillKinds.Nice);
        var @params = new[]
        {
            new ParamDto("Must-have skills", $"{m.MustHit.Count}/{mustCount}", m.MustRatio, m.MustScore, o.MustWeight),
            new ParamDto("Nice-to-have", $"{m.NiceHit.Count}/{niceCount}", m.NiceRatio, m.NiceScore, o.NiceWeight),
            new ParamDto("Experience", $"{p.YearsExperience:0.#} yrs", m.ExperienceRatio, m.ExperienceScore, o.ExperienceWeight),
            new ParamDto("Bandwidth", $"{m.FreeHours} h free", m.BandwidthRatio, m.BandwidthScore, o.BandwidthWeight),
        };
        return new MatchDto(m.Rank, p.Id, p.FullName, p.Title, p.YearsExperience, p.CurrentProject, p.AvatarHue, m.Total, @params,
            await Names(m.MustHit), await Names(m.NiceHit), await Names(m.LearningHit), await Names(m.Missing), m.FreeHours,
            shortlisted.Contains(p.Id), notified.Contains(p.Id), interested.Contains(p.Id), p.ProjectEndDate, p.AvailableSince);
    }
}
