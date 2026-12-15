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
}
