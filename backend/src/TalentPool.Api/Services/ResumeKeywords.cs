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

    private static readonly Dictionary<string, double> Weight = new() { ["must"] = 3, ["nice"] = 2, ["jd"] = 1.5, ["term"] = 1 };

    /// <summary>Everything a reader would search in a saved resume, lower-cased. Same fields as resumeText() in resume-tools.ts.</summary>
    public static string Text(System.Text.Json.JsonElement d)
    {
        var parts = new List<string>();
        void Str(System.Text.Json.JsonElement e, string name) { if (e.TryGetProperty(name, out var v) && v.ValueKind == System.Text.Json.JsonValueKind.String) parts.Add(v.GetString()!); }
        void Arr(System.Text.Json.JsonElement e, string name) { if (e.TryGetProperty(name, out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Array) foreach (var x in v.EnumerateArray()) if (x.ValueKind == System.Text.Json.JsonValueKind.String) parts.Add(x.GetString()!); }
        if (d.ValueKind != System.Text.Json.JsonValueKind.Object) return " ";
        Str(d, "headline"); Str(d, "summary"); Arr(d, "skills"); Arr(d, "certifications");
        foreach (var list in new[] { "experience", "projects" })
            if (d.TryGetProperty(list, out var items) && items.ValueKind == System.Text.Json.JsonValueKind.Array)
                foreach (var x in items.EnumerateArray())
                    if (x.ValueKind == System.Text.Json.JsonValueKind.Object) { Str(x, "title"); Str(x, "company"); Str(x, "name"); Arr(x, "tech"); Arr(x, "bullets"); }
        return " " + string.Join(" \n ", parts).ToLowerInvariant() + " ";
    }

    public static bool Mentions(string text, ResumeKeywordDto k) => k.Kind == "term"
        ? k.Aliases.Any(text.Contains)
        : k.Aliases.Any(a => a.Length > 0 && System.Text.RegularExpressions.Regex.IsMatch(text,
            "(?<![a-z0-9+#])" + System.Text.RegularExpressions.Regex.Escape(a.ToLowerInvariant()) + "(?![a-z0-9+#])"));

    /// <summary>Weighted share of the role's keywords the resume mentions, 0–100. Same weights as coverage() in resume-tools.ts.</summary>
    public static int Score(System.Text.Json.JsonElement data, IReadOnlyCollection<ResumeKeywordDto> keywords)
    {
        if (keywords.Count == 0) return 0;
        var text = Text(data);
        double got = 0, total = 0;
        foreach (var k in keywords) { var w = Weight.GetValueOrDefault(k.Kind, 1); total += w; if (Mentions(text, k)) got += w; }
        return (int)Math.Round(100 * got / total, MidpointRounding.AwayFromZero);
    }
}
