namespace TalentPool.Api.Matching;

/// <summary>
/// Weights and rules for ranking. Bound from the "Matching" section of appsettings.json.
/// The four weights should add up to 100 so a score reads as a percentage.
/// See docs/MATCHING.md for the full explanation.
/// </summary>
public sealed class MatchingOptions
{
    public double MustWeight { get; set; } = 50;
    public double NiceWeight { get; set; } = 10;
    public double ExperienceWeight { get; set; } = 15;
    public double BandwidthWeight { get; set; } = 25;

    /// <summary>Credit for a must-have skill the person is learning (0..1).</summary>
    public double LearningMustCredit { get; set; } = 0.25;

    /// <summary>Credit for a nice-to-have skill the person is learning (0..1).</summary>
    public double LearningNiceCredit { get; set; } = 0.5;

    public int WeeklyCapacityHours { get; set; } = 40;

    /// <summary>How many top profiles get the automatic "you might want to check this" notification.</summary>
    public int AutoNotifyTopN { get; set; } = 3;

    /// <summary>Nobody below this score is auto-notified, even if they are in the top N.</summary>
    public int AutoNotifyMinScore { get; set; } = 60;
}

public sealed record CandidateInput(
    Guid ProfileId,
    string Name,
    IReadOnlySet<int> Has,
    IReadOnlySet<int> Learning,
    double YearsExperience,
    int HoursBooked,
    bool OpenToWork);

public sealed record RequirementInput(
    IReadOnlyCollection<int> Must,
    IReadOnlyCollection<int> Nice,
    double MinExperience,
    int HoursNeeded,
    bool LearningCredit);

public sealed record MatchResult(
    Guid ProfileId,
    int Total,
    double MustScore,
    double NiceScore,
    double ExperienceScore,
    double BandwidthScore,
    double MustRatio,
    double NiceRatio,
    double ExperienceRatio,
    double BandwidthRatio,
    int FreeHours,
    IReadOnlyList<int> MustHit,
    IReadOnlyList<int> NiceHit,
    IReadOnlyList<int> LearningHit,
    IReadOnlyList<int> Missing)
{
    public int Rank { get; init; }
}

/// <summary>
/// Pure, side-effect free scoring. No database access, so it is fully unit-tested.
///
///   total = must% * MustWeight + nice% * NiceWeight + experience% * ExperienceWeight + bandwidth% * BandwidthWeight
///
///   must%       = sum over must skills of (has ? 1 : learning ? LearningMustCredit : 0) / number of must skills
///   nice%       = same for nice-to-have skills, with LearningNiceCredit
///   experience% = min(years / minimum years, 1)
///   bandwidth%  = min(free hours / hours needed, 1), where free hours = capacity - hours booked
/// </summary>
public static class MatchingEngine
{
    public static MatchResult Score(CandidateInput c, RequirementInput r, MatchingOptions o)
    {
        bool Has(int id) => c.Has.Contains(id);
        bool Learns(int id) => r.LearningCredit && c.Learning.Contains(id);

        double Ratio(IReadOnlyCollection<int> skills, double learningCredit)
        {
            if (skills.Count == 0) return 1;
            double sum = 0;
            foreach (var id in skills) sum += Has(id) ? 1 : Learns(id) ? learningCredit : 0;
            return sum / skills.Count;
        }

        var mustRatio = Ratio(r.Must, o.LearningMustCredit);
        var niceRatio = Ratio(r.Nice, o.LearningNiceCredit);
        var expRatio = r.MinExperience <= 0 ? 1 : Math.Min(Math.Max(c.YearsExperience, 0) / r.MinExperience, 1);
        var free = Math.Max(o.WeeklyCapacityHours - c.HoursBooked, 0);
        var bwRatio = Math.Min(free / (double)Math.Max(r.HoursNeeded, 1), 1);

        var must = mustRatio * o.MustWeight;
        var nice = niceRatio * o.NiceWeight;
        var exp = expRatio * o.ExperienceWeight;
        var bw = bwRatio * o.BandwidthWeight;

        var all = r.Must.Concat(r.Nice).Distinct().ToList();
        return new MatchResult(
            c.ProfileId,
            (int)Math.Round(must + nice + exp + bw, MidpointRounding.AwayFromZero),
            Math.Round(must, 2), Math.Round(nice, 2), Math.Round(exp, 2), Math.Round(bw, 2),
            mustRatio, niceRatio, expRatio, bwRatio,
            free,
            r.Must.Where(Has).ToList(),
            r.Nice.Where(Has).ToList(),
            all.Where(id => !Has(id) && Learns(id)).ToList(),
            all.Where(id => !Has(id) && !Learns(id)).ToList());
    }

    /// <summary>
    /// Scores everyone and sorts best first. Ties break on more free hours, then more experience,
    /// then name, so the order is stable between runs. People who switched off "open to new projects"
    /// are excluded.
    /// </summary>
    public static IReadOnlyList<MatchResult> Rank(IEnumerable<CandidateInput> candidates, RequirementInput r, MatchingOptions o)
    {
        var scored = candidates
            .Where(c => c.OpenToWork)
            .Select(c => (c, m: Score(c, r, o)))
            .OrderByDescending(x => x.m.Total)
            .ThenByDescending(x => x.m.FreeHours)
            .ThenByDescending(x => x.c.YearsExperience)
            .ThenBy(x => x.c.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        return scored.Select((x, i) => x.m with { Rank = i + 1 }).ToList();
    }

    /// <summary>Who gets the automatic notification for a newly posted requirement.</summary>
    public static IReadOnlyList<MatchResult> SelectForAutoNotify(IReadOnlyList<MatchResult> ranked, MatchingOptions o) =>
        ranked.Take(o.AutoNotifyTopN).Where(m => m.Total >= o.AutoNotifyMinScore).ToList();
}
