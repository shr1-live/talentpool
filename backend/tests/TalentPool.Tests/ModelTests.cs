using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using Xunit;

namespace TalentPool.Tests;

public class ModelTests
{
    /// <summary>
    /// Posting a requirement saves the requirement and its activity-log row together. Without a declared foreign key EF can insert the log row first,
    /// which the database refuses (this caused "Something went wrong" on every new requirement).
    /// </summary>
    [Fact]
    public void ActivityLog_declares_its_requirement_foreign_key_so_EF_orders_the_inserts()
    {
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=none").Options);
        var fks = db.Model.FindEntityType(typeof(ActivityLog))!.GetForeignKeys();
        Assert.Contains(fks, fk => fk.PrincipalEntityType.ClrType == typeof(Requirement));
    }

    /// <summary>Registered users must never see demo data: every table that holds people, requirements or what hangs off them is scoped.</summary>
    [Theory]
    [InlineData(typeof(Profile))]
    [InlineData(typeof(Requirement))]
    [InlineData(typeof(Client))]
    [InlineData(typeof(Interview))]
    [InlineData(typeof(Shortlist))]
    [InlineData(typeof(MatchScore))]
    [InlineData(typeof(InterviewParticipant))]
    [InlineData(typeof(ActivityLog))]
    [InlineData(typeof(Allocation))]
    public void Demo_scope_filters_exist(Type entity)
    {
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=none").Options);
        Assert.NotNull(db.Model.FindEntityType(entity)!.GetQueryFilter());
    }
}
