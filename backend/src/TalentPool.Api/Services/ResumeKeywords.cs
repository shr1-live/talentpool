using TalentPool.Api.Contracts;

namespace TalentPool.Api.Services;

/// <summary>
/// What a resume for one requirement should mention: its must and nice skills, other skills named in the
/// job description, and ways of working the description asks for. Same rules as frontend/src/app/core/resume-keywords.ts.
/// </summary>
public static class ResumeKeywords
{
    public static readonly (string Term, string[] Phrases)[] PracticeTerms =
    {
        ("REST APIs", new[] { "rest api", "rest apis", "restful", "rest and graphql", "over rest" }),
        ("Microservices", new[] { "microservice", "microservices", "well-tested services", "into services", "six services" }),
        ("Unit testing", new[] { "unit test", "unit tests", "unit testing", "jest", "xunit", "testing library" }),
        ("Integration testing", new[] { "integration test", "integration tests", "integration testing" }),
        ("CI/CD", new[] { "ci/cd", "continuous integration", "continuous delivery", "devops pipelines", "github actions", "release pipeline" }),
        ("Agile", new[] { "agile", "scrum", "sprint", "sprints", "kanban" }),
        ("Code review", new[] { "code review", "code reviews", "pull request", "pull requests" }),
        ("Team leadership", new[] { "lead a squad", "lead a team", "team lead", "tech lead", "leading a team", "lead a squad of", "led a team" }),
        ("Mentoring", new[] { "mentor", "mentoring", "mentored", "coaching" }),
        ("Performance tuning", new[] { "performance tuning", "performance", "optimis", "optimiz", "query time", "load time" }),
        ("Accessibility", new[] { "accessibility", "accessible", "wcag", "a11y", "screen-reader", "screen reader" }),
        ("Responsive design", new[] { "responsive" }),
        ("Data modelling", new[] { "data model", "model data", "modelling", "modeling", "sql models" }),
        ("Streaming", new[] { "streaming", "real-time", "event-driven", "events a day", "event hubs" }),
        ("Monitoring", new[] { "monitoring", "observability", "alerting", "on-call" }),
        ("Data quality", new[] { "data quality", "data-quality" }),
        ("Stakeholder management", new[] { "stakeholder", "product owner", "business users" }),
        ("Dashboards", new[] { "dashboard", "dashboards" }),
        ("Legacy modernisation", new[] { "modernis", "moderniz", "monolith", "migration", "migrating" }),
        ("Security", new[] { "security", "authentication", "owasp", "oauth" }),
    };

    public static IEnumerable<ResumeKeywordDto> PracticeTermsIn(string description)
    {
        var jd = " " + (description ?? "").ToLowerInvariant() + " ";
        return PracticeTerms.Where(t => t.Phrases.Any(jd.Contains)).Select(t => new ResumeKeywordDto(t.Term, "term", t.Phrases));
    }
}
