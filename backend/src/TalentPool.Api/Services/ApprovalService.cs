using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TalentPool.Api.Contracts;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

/// <summary>
/// Resource approvals. Sales asks "is this person free for this requirement?"; every lead (or one named lead) gets the
/// question in the app, by email and on the leads' Teams channel, each with one-tap Approve and Decline. The first answer
/// wins. An approval puts the person on the requirement's shortlist, so nobody has to do it again by hand.
/// </summary>
public sealed class ApprovalService(AppDbContext db, NotificationService notify, TeamsNotifier teams, IOptions<EmailOptions> email)
{
    /// <summary>One-tap links stop working after this, or as soon as the request is answered.</summary>
    public static readonly TimeSpan LinkLifetime = TimeSpan.FromDays(14);
    public const int MaxPerRequest = 25;

    private string App => email.Value.AppUrl.TrimEnd('/');

    public static bool CanDecide(Profile p) => p.Role is Roles.Manager or Roles.Admin;

    public static string NewToken() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    /// <summary>Who answers: the named lead, or every active manager (admins when there are no managers).</summary>
    public async Task<List<Profile>> ApproversForAsync(Guid? approverId, CancellationToken ct)
    {
        if (approverId is { } id)
            return await db.Profiles.Where(p => p.Id == id && p.Active && (p.Role == Roles.Manager || p.Role == Roles.Admin)).ToListAsync(ct);
        var managers = await db.Profiles.Where(p => p.Active && p.Role == Roles.Manager).ToListAsync(ct);
        return managers.Count > 0 ? managers : await db.Profiles.Where(p => p.Active && p.Role == Roles.Admin).ToListAsync(ct);
    }

    public async Task<(ApprovalDto[] Created, string? Error)> CreateAsync(CreateApprovalRequest body, Profile me, CancellationToken ct)
    {
        var ids = (body.ProfileIds ?? Array.Empty<Guid>()).Distinct().ToList();
        if (ids.Count == 0) return (Array.Empty<ApprovalDto>(), "Pick at least one person.");
        if (ids.Count > MaxPerRequest) return (Array.Empty<ApprovalDto>(), $"Ask about at most {MaxPerRequest} people at a time.");
        if (body.Note is { Length: > 500 }) return (Array.Empty<ApprovalDto>(), "Keep the note under 500 characters.");
        if (body.HoursPerWeek is < 1 or > 40) return (Array.Empty<ApprovalDto>(), "Hours per week must be between 1 and 40.");

        Requirement? r = null;
        if (body.RequirementId is { } rid)
        {
            r = await db.Requirements.Include(x => x.Client).FirstOrDefaultAsync(x => x.Id == rid, ct);
            if (r is null) return (Array.Empty<ApprovalDto>(), "That requirement no longer exists.");
        }
        var approvers = await ApproversForAsync(body.ApproverId, ct);
        if (approvers.Count == 0) return (Array.Empty<ApprovalDto>(), body.ApproverId is null ? "There is no team lead to ask yet. An admin can make someone a manager." : "That person can't approve requests.");

        var people = await db.Profiles.Where(p => ids.Contains(p.Id) && p.Active && p.Role == Roles.Candidate).ToListAsync(ct);
        if (people.Count == 0) return (Array.Empty<ApprovalDto>(), "Only active candidates can be requested.");

        // Already waiting for an answer: reuse it, so a double click or a second Sales person never asks twice.
        var existing = await db.ResourceRequests.Where(x => ids.Contains(x.ProfileId) && x.RequirementId == body.RequirementId && x.Status == ApprovalStatus.Pending).ToListAsync(ct);
        var now = DateTimeOffset.UtcNow;
        var created = new List<ResourceRequest>();
        foreach (var p in people.Where(p => existing.All(e => e.ProfileId != p.Id)))
        {
            var row = new ResourceRequest
            {
                Id = Guid.NewGuid(), ProfileId = p.Id, RequirementId = r?.Id, RequestedBy = me.Id, ApproverId = body.ApproverId,
                HoursPerWeek = (short)(body.HoursPerWeek ?? r?.HoursNeeded ?? 40), StartDate = body.StartDate ?? r?.StartDate,
                Note = string.IsNullOrWhiteSpace(body.Note) ? null : body.Note.Trim(), Status = ApprovalStatus.Pending, CreatedAt = now,
            };
            created.Add(row);
            db.ResourceRequests.Add(row);
        }

        var links = new List<ResourceRequestLink>();
        foreach (var row in created)
            foreach (var a in approvers)
                links.Add(new ResourceRequestLink { Token = NewToken(), RequestId = row.Id, ApproverId = a.Id, ExpiresAt = now + LinkLifetime, CreatedAt = now });
        db.ResourceRequestLinks.AddRange(links);
        await db.SaveChangesAsync(ct);

        if (created.Count > 0)
        {
            await AskAsync(created, people, approvers, links, r, me, ct);
            await notify.LogAsync(me.Id, r?.Id, created.Count == 1
                ? $"Asked a lead to confirm {people.First(p => p.Id == created[0].ProfileId).FullName}"
                : $"Asked a lead to confirm {created.Count} people", ct);
        }
        var all = created.Concat(existing).Select(x => x.Id).ToList();
        return (await LoadDtosAsync(db.ResourceRequests.Where(x => all.Contains(x.Id)), me, ct), null);
    }

    /// <summary>Sends the question: in-app to each approver, an email with one-tap buttons, and one Teams card.</summary>
    private async Task AskAsync(List<ResourceRequest> rows, List<Profile> people, List<Profile> approvers, List<ResourceRequestLink> links, Requirement? r, Profile me, CancellationToken ct)
    {
        string Who(ResourceRequest x) => people.First(p => p.Id == x.ProfileId).FullName;
        var target = r is null ? "general availability" : r.Title + (r.Client is null ? "" : $" ({r.Client.Name})");
        var title = rows.Count == 1 ? $"Is {Who(rows[0])} free? {me.FullName} is asking" : $"{me.FullName} is asking about {rows.Count} people";
        var body = $"For {target}. {Hours(rows[0])}{(rows[0].Note is { } n ? $" Note: {n}" : "")}";

        await notify.SendAsync(approvers.Select(a => a.Id), NotificationTypes.Approval, title, body, r?.Id, null, me, ct, sendEmail: false);

        foreach (var a in approvers.Where(a => a.NotifyEmail))
        {
            var mine = links.Where(l => l.ApproverId == a.Id).ToList();
            var rowsHtml = rows.Select(x =>
            {
                var p = people.First(pp => pp.Id == x.ProfileId);
                var tok = mine.First(l => l.RequestId == x.Id).Token;
                var details = $"{p.Title ?? "Candidate"} · {p.FreeHours()} h/week free now" + (p.CurrentProject is { Length: > 0 } cp ? $" · on {cp}" : "")
                    + (p.ProjectEndDate is { } end ? $" until {end:d MMM}" : "") + $" · needs {x.HoursPerWeek} h/week" + (x.StartDate is { } s ? $" from {s:d MMM}" : "");
                return (p.FullName, details, $"{App}/a/{tok}?d=approved&via=email", $"{App}/a/{tok}?d=declined&via=email");
            }).ToList();
            var all = rows.Count > 1 ? $"{App}/a/{string.Join(',', mine.Select(l => l.Token))}?d=approved&via=email" : null;
            db.EmailOutbox.Add(new EmailOutbox
            {
                Id = Guid.NewGuid(), ToEmail = a.Email, Subject = title, CreatedAt = DateTimeOffset.UtcNow,
                Html = EmailTemplates.Approval(title, $"{me.FullName} wants to propose {(rows.Count == 1 ? "this person" : "these people")} for {target}. One tap answers; no sign-in needed.",
                    rowsHtml, all, $"{App}/sales/approvals"),
            });
        }
        await db.SaveChangesAsync(ct);

        // Teams: the buttons open the app (signed in), so the answer is recorded against the person who tapped.
        var facts = rows.Take(8).Select(x => new TeamsFact(Who(x), $"{people.First(p => p.Id == x.ProfileId).FreeHours()} h free · needs {x.HoursPerWeek} h")).ToArray();
        if (rows.Count == 1)
            teams.PostToLeads(title, body, facts,
                ("Approve", $"/sales/approvals?open={rows[0].Id}&d=approved&via=teams"), ("Decline", $"/sales/approvals?open={rows[0].Id}&d=declined&via=teams"), ("Open", "/sales/approvals"));
        else
            teams.PostToLeads(title, body, facts, ("Review and approve", "/sales/approvals"));
    }

    private static string Hours(ResourceRequest x) => $"Needs {x.HoursPerWeek} h/week" + (x.StartDate is { } s ? $" from {s:d MMM yyyy}." : ".");

    /// <summary>Records an answer. Approving also shortlists the person for the requirement.</summary>
    public async Task<(ResourceRequest? Row, string? Error)> DecideAsync(Guid id, string decision, string? note, string via, Profile decider, CancellationToken ct)
    {
        if (!ApprovalStatus.Decisions.Contains(decision)) return (null, "Answer approved or declined.");
        if (note is { Length: > 500 }) return (null, "Keep the note under 500 characters.");
        var row = await db.ResourceRequests.Include(x => x.Profile).Include(x => x.Requirement).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (row is null) return (null, "Not found.");
        if (row.Status != ApprovalStatus.Pending)
        {
            var by = row.DecidedBy is { } d ? await db.Profiles.Where(p => p.Id == d).Select(p => p.FullName).FirstOrDefaultAsync(ct) : null;
            return (row, row.Status == ApprovalStatus.Cancelled ? "Sales withdrew this request." : $"Already {row.Status}{(by is null ? "" : " by " + by)}.");
        }

        var now = DateTimeOffset.UtcNow;
        row.Status = decision;
        row.DecisionNote = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        row.DecidedBy = decider.Id;
        row.DecidedVia = ApprovalChannels.All.Contains(via) ? via : ApprovalChannels.App;
        row.DecidedAt = now;

        if (decision == ApprovalStatus.Approved && row.RequirementId is { } rid)
        {
            var sl = await db.Shortlists.FirstOrDefaultAsync(s => s.RequirementId == rid && s.ProfileId == row.ProfileId, ct);
            if (sl is null)
                db.Shortlists.Add(new Shortlist { RequirementId = rid, ProfileId = row.ProfileId, AddedBy = row.RequestedBy ?? decider.Id, Stage = PipelineStages.Shortlisted, StageChangedAt = now, CreatedAt = now });
            else if (sl.Stage == PipelineStages.Released) { sl.Stage = PipelineStages.Shortlisted; sl.StageChangedAt = now; }
        }
        await db.SaveChangesAsync(ct);

        var name = row.Profile?.FullName ?? "This person";
        var target = row.Requirement?.Title ?? "general availability";
        var verb = decision == ApprovalStatus.Approved ? "Approved" : "Declined";
        var title = $"{verb}: {name} for {target}";
        var text = $"{decider.FullName} {verb.ToLowerInvariant()} the request" + (row.DecisionNote is { } dn ? $": {dn}" : ".")
            + (decision == ApprovalStatus.Approved && row.RequirementId is not null ? " They are on the shortlist now." : "");
        if (row.RequestedBy is { } req) await notify.SendAsync(new[] { req }, NotificationTypes.Approval, title, text, row.RequirementId, null, decider, ct);
        await notify.LogAsync(decider.Id, row.RequirementId, $"{verb} {name} ({row.DecidedVia})", ct);
        var approvers = await db.ResourceRequestLinks.Where(l => l.RequestId == row.Id).Select(l => l.ApproverId).ToListAsync(ct);
        await notify.PingAsync(approvers.Append(decider.Id).Concat(row.RequestedBy is { } rb ? new[] { rb } : Array.Empty<Guid>()), "approvals", ct);
        teams.PostToLeads(title, text, Array.Empty<TeamsFact>());
        return (row, null);
    }

    public async Task<string?> RemindAsync(Guid id, Profile me, CancellationToken ct)
    {
        var row = await db.ResourceRequests.Include(x => x.Profile).Include(x => x.Requirement).ThenInclude(r => r!.Client).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (row is null) return "Not found.";
        if (row.Status != ApprovalStatus.Pending) return "This request is already answered.";
        if (row.RemindedAt is { } at && at > DateTimeOffset.UtcNow.AddHours(-2)) return "A reminder went out less than two hours ago.";
        var approvers = await ApproversForAsync(row.ApproverId, ct);
        var now = DateTimeOffset.UtcNow;
        var links = approvers.Select(a => new ResourceRequestLink { Token = NewToken(), RequestId = row.Id, ApproverId = a.Id, ExpiresAt = now + LinkLifetime, CreatedAt = now }).ToList();
        db.ResourceRequestLinks.AddRange(links);
        row.RemindedAt = now;
        await db.SaveChangesAsync(ct);
        await AskAsync(new List<ResourceRequest> { row }, new List<Profile> { row.Profile! }, approvers, links, row.Requirement, me, ct);
        return null;
    }

    /// <summary>Loads requests with everything a lead needs to answer without opening another page.</summary>
    public async Task<ApprovalDto[]> LoadDtosAsync(IQueryable<ResourceRequest> query, Profile? viewer, CancellationToken ct)
    {
        var rows = await query.AsNoTracking().Include(x => x.Profile).Include(x => x.Requirement).ThenInclude(r => r!.Client).Include(x => x.Requester)
            .OrderByDescending(x => x.CreatedAt).Take(500).ToListAsync(ct);
        if (rows.Count == 0) return Array.Empty<ApprovalDto>();
        var personIds = rows.Select(x => x.ProfileId).Distinct().ToList();
        var nameIds = rows.SelectMany(x => new[] { x.ApproverId, x.DecidedBy }).Where(x => x != null).Select(x => x!.Value).Distinct().ToList();
        var names = await db.Profiles.AsNoTracking().Where(p => nameIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.FullName, ct);
        var upcoming = await UpcomingAsync(db, personIds, ct);
        var pending = await db.ResourceRequests.AsNoTracking().Where(x => personIds.Contains(x.ProfileId) && x.Status == ApprovalStatus.Pending)
            .GroupBy(x => x.ProfileId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct);
        var canDecide = viewer is not null && CanDecide(viewer);
        var reqIds = rows.Select(x => x.Id).ToList();
        var now = DateTimeOffset.UtcNow;
        var mine = canDecide
            ? (await db.ResourceRequestLinks.AsNoTracking().Where(l => l.ApproverId == viewer!.Id && reqIds.Contains(l.RequestId) && l.ExpiresAt > now).ToListAsync(ct))
                .GroupBy(l => l.RequestId).ToDictionary(g => g.Key, g => g.OrderByDescending(l => l.ExpiresAt).First().Token)
            : new Dictionary<Guid, string>();
        return rows.Select(x => ToDto(x, names, upcoming.GetValueOrDefault(x.ProfileId), Math.Max(0, pending.GetValueOrDefault(x.ProfileId) - (x.Status == ApprovalStatus.Pending ? 1 : 0)), canDecide,
            x.Status == ApprovalStatus.Pending ? mine.GetValueOrDefault(x.Id) : null)).ToArray();
    }

    public static ApprovalDto ToDto(ResourceRequest x, IReadOnlyDictionary<Guid, string> names, int upcoming, int otherPending, bool canDecide, string? myLink = null)
    {
        var p = x.Profile!;
        return new ApprovalDto(x.Id, x.ProfileId, p.FullName, p.Title, p.AvatarHue, x.RequirementId, x.Requirement?.Title, x.Requirement?.Client?.Name,
            x.Requester?.FullName, x.ApproverId is { } a ? names.GetValueOrDefault(a) : null, x.HoursPerWeek, x.StartDate, x.Note, x.Status, x.DecisionNote,
            x.DecidedBy is { } d ? names.GetValueOrDefault(d) : null, x.DecidedVia, x.DecidedAt, x.CreatedAt,
            p.FreeHours(), p.HoursBooked, p.CurrentProject, p.ProjectEndDate, upcoming, otherPending, canDecide && x.Status == ApprovalStatus.Pending, myLink);
    }

    /// <summary>Interviews still ahead per person (not cancelled or completed).</summary>
    public static async Task<Dictionary<Guid, int>> UpcomingAsync(AppDbContext db, List<Guid> ids, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        return await db.InterviewParticipants.AsNoTracking()
            .Where(p => ids.Contains(p.ProfileId) && p.Interview!.StartsAt > now && p.Interview.Status != InterviewStatuses.Cancelled && p.Interview.Status != InterviewStatuses.Completed)
            .GroupBy(p => p.ProfileId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct);
    }

    /// <summary>Interviews each person attended.</summary>
    public static async Task<Dictionary<Guid, int>> AppearedAsync(AppDbContext db, List<Guid> ids, CancellationToken ct) =>
        await db.InterviewParticipants.AsNoTracking().Where(p => ids.Contains(p.ProfileId) && p.Attendance == AttendanceStatus.Appeared)
            .GroupBy(p => p.ProfileId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct);

    /// <summary>The latest approval state per person: "pending", or "approved"/"declined" from the last 30 days.</summary>
    public static async Task<Dictionary<Guid, string>> LatestAsync(AppDbContext db, List<Guid> ids, CancellationToken ct)
    {
        var since = DateTimeOffset.UtcNow.AddDays(-30);
        var rows = await db.ResourceRequests.AsNoTracking()
            .Where(x => ids.Contains(x.ProfileId) && (x.Status == ApprovalStatus.Pending || ((x.Status == ApprovalStatus.Approved || x.Status == ApprovalStatus.Declined) && x.DecidedAt >= since)))
            .Select(x => new { x.ProfileId, x.Status, x.CreatedAt }).ToListAsync(ct);
        return rows.GroupBy(x => x.ProfileId).ToDictionary(g => g.Key,
            g => g.Any(x => x.Status == ApprovalStatus.Pending) ? ApprovalStatus.Pending : g.OrderByDescending(x => x.CreatedAt).First().Status);
    }
}
