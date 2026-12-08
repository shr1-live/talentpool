using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Matching;

/// <summary>
/// In-memory copy of the skills taxonomy (database table "skills").
/// Resolves free text ("dotnet", "ASP.NET Core", ".NET 8") to one canonical skill and finds skills in
/// resumes and job descriptions. Loaded once on first use; call <see cref="Invalidate"/> after adding skills.
/// </summary>
public sealed class SkillCatalog(IServiceScopeFactory scopes)
{
    private readonly SemaphoreSlim _lock = new(1, 1);
    private Snapshot? _snapshot;

    public sealed record Entry(int Id, string Slug, string Name, string Category, IReadOnlyList<string> Aliases);

    internal sealed record Snapshot(
        IReadOnlyDictionary<int, Entry> ById,
        IReadOnlyDictionary<string, Entry> ByKey,
        IReadOnlyList<(Regex Pattern, Entry Entry)> Patterns);

    public void Invalidate() => _snapshot = null;

    /// <summary>Loads a fixed taxonomy without a database (unit tests).</summary>
    internal void Prime(IEnumerable<Entry> entries) => _snapshot = BuildSnapshot(entries);

    public async Task<IReadOnlyCollection<Entry>> AllAsync(CancellationToken ct = default) =>
        (await LoadAsync(ct)).ById.Values.OrderBy(e => e.Category).ThenBy(e => e.Name).ToList();

    public async Task<Entry?> GetAsync(int id, CancellationToken ct = default) =>
        (await LoadAsync(ct)).ById.GetValueOrDefault(id);

    public async Task<string> NameAsync(int id, CancellationToken ct = default) =>
        (await GetAsync(id, ct))?.Name ?? $"#{id}";

    /// <summary>Exact lookup by slug, display name or alias (case-insensitive).</summary>
    public async Task<Entry?> ResolveAsync(string text, CancellationToken ct = default)
    {
        var key = Normalise(text);
        return key.Length == 0 ? null : (await LoadAsync(ct)).ByKey.GetValueOrDefault(key);
    }

    /// <summary>
    /// Resolves names to skill ids. Unknown names are added to the taxonomy under "Other"
    /// so a new technology never blocks posting a requirement.
    /// </summary>
    public async Task<List<int>> ResolveOrCreateAsync(AppDbContext db, IEnumerable<string> names, CancellationToken ct = default)
    {
        var ids = new List<int>();
        var created = false;
        foreach (var raw in names.Select(n => n.Trim()).Where(n => n.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            var found = await ResolveAsync(raw, ct);
            if (found is not null) { ids.Add(found.Id); continue; }

            var other = await db.SkillCategories.FirstOrDefaultAsync(c => c.Slug == "other", ct)
                        ?? throw new InvalidOperationException("Skill category 'other' is missing. Run database/migrations/0003_seed_skills.sql.");
            var slug = Regex.Replace(raw.ToLowerInvariant(), "[^a-z0-9#+.]+", "-").Trim('-');
            var existing = await db.Skills.FirstOrDefaultAsync(s => s.Slug == slug, ct);
            if (existing is null)
            {
                existing = new Skill { Slug = slug, Name = raw, CategoryId = other.Id, Aliases = new[] { Normalise(raw) } };
                db.Skills.Add(existing);
                await db.SaveChangesAsync(ct);
                created = true;
            }
            ids.Add(existing.Id);
        }
        if (created) Invalidate();
        return ids.Distinct().ToList();
    }

    /// <summary>
    /// Finds every taxonomy skill mentioned in free text (resume, job description).
    /// A match that sits inside a longer match of another skill is ignored: "SQL Server" is SQL Server, not also SQL.
    /// </summary>
    public async Task<IReadOnlyList<Entry>> ExtractAsync(string text, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(text)) return Array.Empty<Entry>();
        var haystack = " " + text.ToLowerInvariant().Replace('\n', ' ').Replace('\r', ' ') + " ";
        var snap = await LoadAsync(ct);
        var hits = snap.Patterns
            .SelectMany(p => p.Pattern.Matches(haystack).Select(m => (p.Entry, Start: m.Index, End: m.Index + m.Length)))
            .ToList();
        bool Inside((Entry Entry, int Start, int End) h) => hits.Any(o =>
            o.Entry.Id != h.Entry.Id && o.Start <= h.Start && o.End >= h.End && o.End - o.Start > h.End - h.Start);
        return hits.Where(h => !Inside(h)).Select(h => h.Entry).DistinctBy(e => e.Id).ToList();
    }

    /// <summary>Rough years of experience from phrases like "8+ years" or "10 yrs". Returns null when absent.</summary>
    public static decimal? ExtractYears(string text)
    {
        var matches = Regex.Matches(text ?? "", @"(\d{1,2})(?:\.\d)?\s*\+?\s*(?:years|yrs|year)", RegexOptions.IgnoreCase);
        var values = matches.Select(m => int.Parse(m.Groups[1].Value)).Where(v => v is > 0 and < 45).ToList();
        return values.Count == 0 ? null : values.Max();
    }

    internal static string Normalise(string s) => Regex.Replace(s.Trim().ToLowerInvariant(), @"\s+", " ");

    /// <summary>Builds the matcher for one alias. Short or symbol-heavy aliases need whole-word boundaries.</summary>
    internal static Regex BuildPattern(string alias) =>
        new($@"(?<![a-z0-9+#]){Regex.Escape(alias)}(?![a-z0-9+#])", RegexOptions.Compiled | RegexOptions.CultureInvariant);

    internal static Snapshot BuildSnapshot(IEnumerable<Entry> entries)
    {
        var list = entries.ToList();
        var byKey = new Dictionary<string, Entry>(StringComparer.Ordinal);
        var patterns = new List<(Regex, Entry)>();
        foreach (var e in list)
        {
            foreach (var key in new[] { e.Slug, e.Name }.Concat(e.Aliases).Select(Normalise).Where(k => k.Length > 0))
                byKey.TryAdd(key, e);
            // Only aliases are used for free-text search; names like "Go" would match ordinary words.
            foreach (var alias in e.Aliases.Select(Normalise).Where(a => a.Length >= 2).Distinct())
                patterns.Add((BuildPattern(alias), e));
        }
        return new Snapshot(list.ToDictionary(e => e.Id), byKey, patterns);
    }

    private async Task<Snapshot> LoadAsync(CancellationToken ct)
    {
        if (_snapshot is not null) return _snapshot;
        await _lock.WaitAsync(ct);
        try
        {
            if (_snapshot is not null) return _snapshot;
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var rows = await db.Skills.AsNoTracking().Include(s => s.Category).ToListAsync(ct);
            _snapshot = BuildSnapshot(rows.Select(s => new Entry(s.Id, s.Slug, s.Name, s.Category?.Name ?? "Other", s.Aliases)));
            return _snapshot;
        }
        finally { _lock.Release(); }
    }
}
