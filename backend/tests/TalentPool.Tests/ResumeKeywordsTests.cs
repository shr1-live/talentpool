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
