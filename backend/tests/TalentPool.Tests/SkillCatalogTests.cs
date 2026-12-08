using TalentPool.Api.Matching;
using Xunit;

namespace TalentPool.Tests;

public class SkillCatalogTests
{
    private static SkillCatalog Catalog()
    {
        var c = new SkillCatalog(null!);
        c.Prime(new[]
        {
            new SkillCatalog.Entry(1, "dotnet-core", ".NET Core", "Backend: .NET", new[] { ".net core", "dotnet", ".net 8", "asp.net core" }),
            new SkillCatalog.Entry(2, "csharp", "C#", "Backend: .NET", new[] { "c#", "csharp" }),
            new SkillCatalog.Entry(3, "angular", "Angular", "Frontend", new[] { "angular" }),
            new SkillCatalog.Entry(4, "go", "Go", "Backend", new[] { "golang" }),
            new SkillCatalog.Entry(5, "sql-server", "SQL Server", "Databases", new[] { "sql server", "mssql" }),
            new SkillCatalog.Entry(6, "java", "Java", "Backend: Java", new[] { "java" }),
            new SkillCatalog.Entry(7, "sql", "SQL", "Databases", new[] { "sql" }),
        });
        return c;
    }

    [Theory]
    [InlineData("dotnet", 1)]
    [InlineData("ASP.NET Core", 1)]
    [InlineData(".NET Core", 1)]
    [InlineData("C#", 2)]
    [InlineData("  angular ", 3)]
    [InlineData("MSSQL", 5)]
    public async Task Resolves_names_and_aliases(string input, int expected)
    {
        var e = await Catalog().ResolveAsync(input);
        Assert.Equal(expected, e?.Id);
    }

    [Fact]
    public async Task Extracts_skills_from_resume_text()
    {
        var text = "Senior engineer, 8+ years. Built APIs in ASP.NET Core and C#, front ends in Angular, data in MSSQL.";
        var found = (await Catalog().ExtractAsync(text)).Select(e => e.Id).OrderBy(i => i).ToArray();
        Assert.Equal(new[] { 1, 2, 3, 5 }, found);
    }

    [Fact]
    public async Task Does_not_match_inside_other_words()
    {
        // "go" must not match "good" or "going"; "java" must not match "javascript"
        var found = await Catalog().ExtractAsync("Good team player, going places, strong JavaScript.");
        Assert.Empty(found);
    }

    [Theory]
    [InlineData("8+ years of experience", 8)]
    [InlineData("Experience: 10 yrs in fintech, 3 years Angular", 10)]
    [InlineData("no numbers here", null)]
    public void Detects_years_of_experience(string text, int? expected)
    {
        Assert.Equal(expected, (int?)SkillCatalog.ExtractYears(text));
    }

    [Fact]
    public async Task Ignores_a_skill_found_only_inside_a_longer_skill_name()
    {
        var c = Catalog();
        var inSqlServer = (await c.ExtractAsync("APIs on .NET Core with SQL Server.")).Select(e => e.Id).OrderBy(i => i).ToArray();
        Assert.Equal(new[] { 1, 5 }, inSqlServer);

        var both = (await c.ExtractAsync("SQL Server for the app, plain SQL for reports.")).Select(e => e.Id).OrderBy(i => i).ToArray();
        Assert.Equal(new[] { 5, 7 }, both);
    }
}
