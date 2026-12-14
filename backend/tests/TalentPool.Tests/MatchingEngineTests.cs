using TalentPool.Api.Matching;
using Xunit;

namespace TalentPool.Tests;

public class MatchingEngineTests
{
    // skill ids used in these tests
    private const int Angular = 1, DotNet = 2, SqlServer = 3, Azure = 4, React = 5;

    private static readonly MatchingOptions Defaults = new();

    private static readonly RequirementInput FullStack = new(
        Must: new[] { Angular, DotNet, SqlServer }, Nice: new[] { Azure }, MinExperience: 5, HoursNeeded: 24, LearningCredit: true);

    private static CandidateInput Person(string name, int[] has, int[]? learning = null, double years = 5, int booked = 0, bool open = true) =>
        new(Guid.NewGuid(), name, has.ToHashSet(), (learning ?? Array.Empty<int>()).ToHashSet(), years, booked, open);

    [Fact]
    public void Perfect_fit_scores_100()
    {
        var m = MatchingEngine.Score(Person("A", new[] { Angular, DotNet, SqlServer, Azure }, years: 8), FullStack, Defaults);
        Assert.Equal(100, m.Total);
        Assert.Empty(m.Missing);
    }

    [Fact]
    public void John_example_from_the_docs_scores_96()
    {
        // all must-haves, Azure, 8 years, 20 h booked -> 20 of 24 needed hours free
        var m = MatchingEngine.Score(Person("John", new[] { Angular, DotNet, SqlServer, Azure }, years: 8, booked: 20), FullStack, Defaults);
        Assert.Equal(50, m.MustScore);
        Assert.Equal(10, m.NiceScore);
        Assert.Equal(15, m.ExperienceScore);
        Assert.Equal(20.83, m.BandwidthScore, 2);
        Assert.Equal(96, m.Total);
    }

    [Fact]
    public void Learning_a_must_have_earns_quarter_credit()
    {
        var learner = MatchingEngine.Score(Person("L", new[] { Angular, SqlServer }, new[] { DotNet }), FullStack, Defaults);
        var nonLearner = MatchingEngine.Score(Person("N", new[] { Angular, SqlServer }), FullStack, Defaults);
        Assert.Equal(37.5, learner.MustScore, 2);       // (1 + 0.25 + 1) / 3 * 50
        Assert.Equal(33.33, nonLearner.MustScore, 2);   // 2 / 3 * 50
        Assert.Contains(DotNet, learner.LearningHit);
        Assert.Contains(DotNet, nonLearner.Missing);
    }

    [Fact]
    public void Learning_credit_can_be_switched_off_per_requirement()
    {
        var req = FullStack with { LearningCredit = false };
        var m = MatchingEngine.Score(Person("L", new[] { Angular, SqlServer }, new[] { DotNet }), req, Defaults);
        Assert.Equal(33.33, m.MustScore, 2);
        Assert.Empty(m.LearningHit);
    }

    [Fact]
    public void Experience_is_capped_at_full_marks()
    {
        var junior = MatchingEngine.Score(Person("J", new[] { Angular }, years: 2.5), FullStack, Defaults);
        var senior = MatchingEngine.Score(Person("S", new[] { Angular }, years: 20), FullStack, Defaults);
        Assert.Equal(7.5, junior.ExperienceScore, 2);
        Assert.Equal(15, senior.ExperienceScore, 2);
    }

    [Fact]
    public void Fully_booked_people_get_no_bandwidth_points()
    {
        var m = MatchingEngine.Score(Person("B", new[] { Angular, DotNet, SqlServer }, booked: 40), FullStack, Defaults);
        Assert.Equal(0, m.FreeHours);
        Assert.Equal(0, m.BandwidthScore);
    }

    [Fact]
    public void Ranking_sorts_by_score_then_free_hours_and_skips_people_not_open_to_work()
    {
        var a = Person("A", new[] { Angular, DotNet, SqlServer, Azure }, years: 8, booked: 30);
        var b = Person("B", new[] { Angular, DotNet, SqlServer, Azure }, years: 8, booked: 0);
        var c = Person("C", new[] { React });
        var hidden = Person("Hidden", new[] { Angular, DotNet, SqlServer, Azure }, years: 10, open: false);

        var ranked = MatchingEngine.Rank(new[] { a, b, c, hidden }, FullStack, Defaults);

        Assert.Equal(new[] { b.ProfileId, a.ProfileId, c.ProfileId }, ranked.Select(r => r.ProfileId));
        Assert.Equal(new[] { 1, 2, 3 }, ranked.Select(r => r.Rank));
    }

    [Fact]
    public void Auto_notify_takes_top_three_above_the_minimum_score()
    {
        var people = new[]
        {
            Person("1", new[] { Angular, DotNet, SqlServer, Azure }, years: 8),
            Person("2", new[] { Angular, DotNet, SqlServer }, years: 6),
            Person("3", new[] { React }, years: 1, booked: 40), // well below 60
            Person("4", new[] { Angular, DotNet }, years: 5),
        };
        var ranked = MatchingEngine.Rank(people, FullStack, Defaults);
        var picks = MatchingEngine.SelectForAutoNotify(ranked, Defaults);

        Assert.Equal(3, picks.Count);
        Assert.All(picks, p => Assert.True(p.Total >= Defaults.AutoNotifyMinScore));
        Assert.DoesNotContain(picks, p => p.ProfileId == people[2].ProfileId);
    }

    [Fact]
    public void Empty_skill_lists_count_as_fully_met()
    {
        var req = new RequirementInput(Array.Empty<int>(), Array.Empty<int>(), 0, 40, true);
        var m = MatchingEngine.Score(Person("X", Array.Empty<int>()), req, Defaults);
        Assert.Equal(100, m.Total);
    }

    [Fact]
    public void Score_stays_between_0_and_100_for_odd_input()
    {
        foreach (var booked in new[] { -10, 0, 20, 40, 80 })
        foreach (var years in new[] { -2.0, 0, 3, 50 })
        {
            var t = MatchingEngine.Score(Person("X", new[] { React }, years: years, booked: booked), FullStack, Defaults).Total;
            Assert.InRange(t, 0, 100);
        }
    }

    [Fact]
    public void No_must_haves_does_not_divide_by_zero()
    {
        var r = FullStack with { Must = Array.Empty<int>(), Nice = Array.Empty<int>() };
        var t = MatchingEngine.Score(Person("X", new[] { Angular }), r, Defaults).Total;
        Assert.InRange(t, 0, 100);
    }
}
