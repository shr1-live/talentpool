using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

/// <summary>
/// Who a manager can see and edit: themselves and everyone who reports to them, directly or through other managers.
/// Admins see everyone (null means "no limit").
/// </summary>
public static class TeamScope
{
    public static async Task<HashSet<Guid>?> VisibleAsync(AppDbContext db, Profile me, CancellationToken ct)
    {
        if (me.Role == Roles.Admin) return null;
        var links = await db.Profiles.AsNoTracking().Where(p => p.Active && p.ManagerId != null)
            .Select(p => new { p.Id, ManagerId = p.ManagerId!.Value }).ToListAsync(ct);
        var byManager = links.ToLookup(l => l.ManagerId, l => l.Id);
        var seen = new HashSet<Guid> { me.Id };
        var queue = new Queue<Guid>();
        queue.Enqueue(me.Id);
        while (queue.Count > 0)
            foreach (var id in byManager[queue.Dequeue()])
                if (seen.Add(id)) queue.Enqueue(id);
        return seen;
    }

    /// <summary>True when putting <paramref name="managerId"/> above <paramref name="personId"/> would make someone their own boss.</summary>
    public static async Task<bool> WouldLoopAsync(AppDbContext db, Guid personId, Guid managerId, CancellationToken ct)
    {
        var parents = await db.Profiles.AsNoTracking().Where(p => p.ManagerId != null).ToDictionaryAsync(p => p.Id, p => p.ManagerId!.Value, ct);
        var cur = managerId;
        for (var hops = 0; hops < 100; hops++)
        {
            if (cur == personId) return true;
            if (!parents.TryGetValue(cur, out var next)) return false;
            cur = next;
        }
        return true;
    }

    /// <summary>Sets a person's skills (and learning list) from names, keeping existing rows where nothing changed.</summary>
    public static async Task SetSkillsAsync(AppDbContext db, Matching.SkillCatalog catalog, Profile person, string[]? skills, string[]? learning, CancellationToken ct)
    {
        var has = skills is null ? person.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.SkillId).ToList() : await catalog.ResolveOrCreateAsync(db, skills, ct);
        var learn = learning is null ? person.Skills.Where(s => s.Kind == SkillKinds.Learning).Select(s => s.SkillId).ToList() : await catalog.ResolveOrCreateAsync(db, learning, ct);
        learn = learn.Except(has).ToList();
        var desired = has.Select(id => (Id: id, Kind: SkillKinds.Has)).Concat(learn.Select(id => (Id: id, Kind: SkillKinds.Learning))).ToDictionary(x => x.Id, x => x.Kind);
        foreach (var gone in person.Skills.Where(s => !desired.ContainsKey(s.SkillId)).ToList()) { person.Skills.Remove(gone); db.ProfileSkills.Remove(gone); }
        foreach (var kept in person.Skills) kept.Kind = desired[kept.SkillId];
        foreach (var (id, kind) in desired.Where(d => person.Skills.All(s => s.SkillId != d.Key)).Select(d => (d.Key, d.Value)).ToList())
            person.Skills.Add(new ProfileSkill { ProfileId = person.Id, SkillId = id, Kind = kind, Source = "manual", CreatedAt = DateTimeOffset.UtcNow });
    }
}
