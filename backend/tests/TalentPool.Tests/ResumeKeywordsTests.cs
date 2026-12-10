using TalentPool.Api.Services;
using Xunit;

namespace TalentPool.Tests;

public class ResumeKeywordsTests
{
    [Fact]
    public void Finds_ways_of_working_the_job_description_asks_for()
    {
        var terms = ResumeKeywords.PracticeTermsIn("Design REST APIs, write unit and integration tests with xUnit, and work in two-week Agile sprints.")
            .Select(t => t.Term).ToArray();
        Assert.Contains("REST APIs", terms);
        Assert.Contains("Unit testing", terms);
        Assert.Contains("Integration testing", terms);
        Assert.Contains("Agile", terms);
        Assert.DoesNotContain("Accessibility", terms);
    }

    [Fact]
    public void Empty_description_has_no_terms()
    {
        Assert.Empty(ResumeKeywords.PracticeTermsIn(""));
    }
}

public class ResumeScoreTests
{
    private static readonly TalentPool.Api.Contracts.ResumeKeywordDto[] Keys =
    {
        new("Java", "must", new[] { "java" }),
        new("SQL Server", "nice", new[] { "sql server", "mssql" }),
        new("Agile", "term", new[] { "agile", "scrum" }),
    };

    [Fact]
    public void Javascript_does_not_count_as_java()
    {
        using var d = System.Text.Json.JsonDocument.Parse("""{"skills":["JavaScript"],"summary":"Worked in scrum teams."}""");
        Assert.Equal(17, ResumeKeywords.Score(d.RootElement, Keys)); // only Agile (1 of 6)
    }

    [Fact]
    public void Bullets_and_skills_count()
    {
        using var d = System.Text.Json.JsonDocument.Parse("""{"skills":["Java"],"experience":[{"bullets":["Tuned SQL Server queries"]}]}""");
        Assert.Equal(83, ResumeKeywords.Score(d.RootElement, Keys));
    }
}
