namespace TalentPool.Api.Domain;

// Entities map 1:1 to tables in database/migrations/*.sql (snake_case via EFCore.NamingConventions).
// The database is created by SQL migrations, never by EF. Keep these in step with the SQL.

public static class Roles
{
    public const string Candidate = "candidate";
    public const string Sales = "sales";
    /// <summary>Team lead or manager: everything Sales can do, plus the Team page.</summary>
    public const string Manager = "manager";
    public const string Admin = "admin";
}

public static class SkillKinds
{
    public const string Has = "has";
    public const string Learning = "learning";
    public const string Must = "must";
    public const string Nice = "nice";
}

public static class InterviewModes
{
    public const string Group = "group";
    public const string Individual = "individual";
}

public static class InterviewStatuses
{
    public const string Scheduled = "scheduled";
    public const string Rescheduled = "rescheduled";
    public const string Cancelled = "cancelled";
    public const string Completed = "completed";
}

public static class AttendanceStatus
{
    public const string Pending = "pending";
    public const string Appeared = "appeared";
    public const string NoShow = "no_show";
}

public static class Outcomes
{
    public const string Pending = "pending";
    public const string Selected = "selected";
    public const string Rejected = "rejected";
    public const string OnHold = "on_hold";
    public const string NextRound = "next_round";
    public static readonly string[] All = { Pending, Selected, Rejected, OnHold, NextRound };
}

/// <summary>Why a candidate was not selected. Fixed list, so reports can count them.</summary>
public static class OutcomeReasons
{
    public static readonly string[] All = { "technical", "communication", "experience", "availability", "role_closed" };
}

/// <summary>A candidate's answer to an interview invite.</summary>
public static class RsvpStatus
{
    public const string Pending = "pending";
    public const string Accepted = "accepted";
    public const string Declined = "declined";
    public const string RescheduleRequested = "reschedule_requested";
    public static readonly string[] Answers = { Accepted, Declined, RescheduleRequested };
    public static readonly string[] Reasons = { "on_leave", "time_clash", "project_deadline", "not_interested" };
}

/// <summary>Where a shortlisted person is in a requirement's pipeline.</summary>
public static class PipelineStages
{
    public const string Shortlisted = "shortlisted";
    public const string Interview = "interview";
    public const string Selected = "selected";
    public const string Joined = "joined";
    public const string Released = "released";
    public static readonly string[] All = { Shortlisted, Interview, Selected, Joined, Released };
}

public static class ClosedReasons
{
    public static readonly string[] All = { "filled", "cancelled", "no_candidates" };
}

public static class NotificationTypes
{
    public const string Match = "match";
    public const string Note = "note";
    public const string Invite = "invite";
    public const string Reschedule = "reschedule";
    public const string Interest = "interest";
    public const string System = "system";
    public const string Available = "available";
    public const string Reminder = "reminder";
    public const string Result = "result";
    public const string Rsvp = "rsvp";
    public const string Nudge = "nudge";
    public const string Closed = "closed";
    public const string Approval = "approval";
}

/// <summary>A Sales person's question to a team lead: "is this person free for this requirement?"</summary>
public static class ApprovalStatus
{
    public const string Pending = "pending";
    public const string Approved = "approved";
    public const string Declined = "declined";
    public const string Cancelled = "cancelled";
    public static readonly string[] Decisions = { Approved, Declined };
}

/// <summary>Where a lead answered from.</summary>
public static class ApprovalChannels
{
    public const string App = "app";
    public const string Email = "email";
    public const string Teams = "teams";
    public const string Mobile = "mobile";
    public static readonly string[] All = { App, Email, Teams, Mobile };
}

public class SkillCategory
{
    public short Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public short SortOrder { get; set; }
}

public class Skill
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public short CategoryId { get; set; }
    public SkillCategory? Category { get; set; }
    public string[] Aliases { get; set; } = Array.Empty<string>();
    public DateTimeOffset CreatedAt { get; set; }
}

public class Profile
{
    public Guid Id { get; set; }
    /// <summary>Seeded demo person. Demo sign-ins see only demo data; registered users see only real data.</summary>
    public bool IsDemo { get; set; }
    public Guid? UserId { get; set; }
    public string Email { get; set; } = "";
    public string FullName { get; set; } = "";
    public string Role { get; set; } = Roles.Candidate;
    /// <summary>Staff role asked for at sign-up (sales or manager). An admin grants or dismisses it; it gives no access by itself.</summary>
    public string? RequestedRole { get; set; }
    public string? Title { get; set; }
    public decimal YearsExperience { get; set; }
    public string? Location { get; set; }
    public string? CurrentProject { get; set; }
    public string? ProjectRole { get; set; }
    public short HoursBooked { get; set; }
    public bool OpenToWork { get; set; } = true;
    public bool NotifyInApp { get; set; } = true;
    public bool NotifyEmail { get; set; } = true;
    public string? ResumePath { get; set; }
    public string? ResumeFileName { get; set; }
    public DateTimeOffset? ResumeUpdatedAt { get; set; }
    public string AvatarHue { get; set; } = "#D4DBFF";
    public DateOnly? ProjectEndDate { get; set; }
    /// <summary>When the person last went from fully booked to having free hours; null while fully booked.</summary>
    public DateTimeOffset? AvailableSince { get; set; }
    public bool Active { get; set; } = true;
    public DateTimeOffset? LastNudgedAt { get; set; }
    /// <summary>The manager or team lead this person reports to.</summary>
    public Guid? ManagerId { get; set; }
    /// <summary>The project the person is on now; CurrentProject keeps its name.</summary>
    public Guid? ProjectId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public List<ProfileSkill> Skills { get; set; } = new();

    public int FreeHours(int capacity = 40) => Math.Max(capacity - HoursBooked, 0);

    /// <summary>Keeps <see cref="AvailableSince"/> in step with booked hours. Call after changing them.</summary>
    public void TrackAvailability(DateTimeOffset now)
    {
        if (FreeHours() == 0) AvailableSince = null;
        else AvailableSince ??= now;
    }
}

public class ProfileSkill
{
    public Guid ProfileId { get; set; }
    public int SkillId { get; set; }
    public Skill? Skill { get; set; }
    public string Kind { get; set; } = SkillKinds.Has;
    public string Source { get; set; } = "manual";
    public DateTimeOffset CreatedAt { get; set; }
}

public class Client
{
    public Guid Id { get; set; }
    public bool IsDemo { get; set; }
    public string Name { get; set; } = "";
    public string? Location { get; set; }
}

public class Requirement
{
    public Guid Id { get; set; }
    public bool IsDemo { get; set; }
    public string Title { get; set; } = "";
    public string? ShortTitle { get; set; }
    public Guid? ClientId { get; set; }
    public Client? Client { get; set; }
    public string Description { get; set; } = "";
    public decimal MinExperience { get; set; }
    public short HoursNeeded { get; set; } = 40;
    public DateOnly? StartDate { get; set; }
    public string Status { get; set; } = "open";
    public string? ClosedReason { get; set; }
    public DateTimeOffset? ClosedAt { get; set; }
    public bool AutoNotify { get; set; } = true;
    public bool LearningCredit { get; set; } = true;
    public Guid? CreatedBy { get; set; }
    public Profile? Creator { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public List<RequirementSkill> Skills { get; set; } = new();
}

public class RequirementSkill
{
    public Guid RequirementId { get; set; }
    public int SkillId { get; set; }
    public Skill? Skill { get; set; }
    public string Kind { get; set; } = SkillKinds.Must;
    public string Source { get; set; } = "manual";
}

public class MatchScore
{
    public Guid RequirementId { get; set; }
    public Guid ProfileId { get; set; }
    public short Total { get; set; }
    public decimal MustScore { get; set; }
    public decimal NiceScore { get; set; }
    public decimal ExpScore { get; set; }
    public decimal BandwidthScore { get; set; }
    public int Rank { get; set; }
    public DateTimeOffset ComputedAt { get; set; }
}

public class Interest
{
    public Guid RequirementId { get; set; }
    public Guid ProfileId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public class Shortlist
{
    public Guid RequirementId { get; set; }
    public Guid ProfileId { get; set; }
    public Profile? Profile { get; set; }
    public Guid? AddedBy { get; set; }
    public string Stage { get; set; } = PipelineStages.Shortlisted;
    public DateTimeOffset StageChangedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public class Interview
{
    public Guid Id { get; set; }
    public Guid RequirementId { get; set; }
    public Requirement? Requirement { get; set; }
    public string Mode { get; set; } = InterviewModes.Group;
    public string Title { get; set; } = "";
    public DateTimeOffset StartsAt { get; set; }
    public short DurationMinutes { get; set; } = 45;
    public string Status { get; set; } = InterviewStatuses.Scheduled;
    public DateTimeOffset? PreviousStartsAt { get; set; }
    public string? MeetingUrl { get; set; }
    /// <summary>Outlook event id when Microsoft 365 is connected.</summary>
    public string? GraphEventId { get; set; }
    public short Round { get; set; } = 1;
    public DateTimeOffset? Reminded24hAt { get; set; }
    public DateTimeOffset? Reminded1hAt { get; set; }
    /// <summary>Bumped on every reschedule or cancel so calendar apps update the same event.</summary>
    public int IcalSequence { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public List<InterviewParticipant> Participants { get; set; } = new();

    public DateTimeOffset EndsAt => StartsAt.AddMinutes(DurationMinutes);
}

public class InterviewParticipant
{
    public Guid InterviewId { get; set; }
    public Interview? Interview { get; set; }
    public Guid ProfileId { get; set; }
    public Profile? Profile { get; set; }
    public string Attendance { get; set; } = AttendanceStatus.Pending;
    public string Outcome { get; set; } = Outcomes.Pending;
    public string Rsvp { get; set; } = RsvpStatus.Pending;
    public string? RsvpReason { get; set; }
    public DateTimeOffset? RsvpAt { get; set; }
    public short? TechRating { get; set; }
    public short? CommRating { get; set; }
    public string? OutcomeReason { get; set; }
    public Guid? FeedbackBy { get; set; }
    public DateTimeOffset? FeedbackAt { get; set; }
}

public class Notification
{
    public Guid Id { get; set; }
    public Guid ProfileId { get; set; }
    public string Type { get; set; } = NotificationTypes.System;
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public Guid? RequirementId { get; set; }
    public Guid? InterviewId { get; set; }
    public Guid? SenderId { get; set; }
    public Profile? Sender { get; set; }
    public DateTimeOffset? ReadAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public class ActivityLog
{
    public long Id { get; set; }
    public Guid? ActorId { get; set; }
    public Guid? RequirementId { get; set; }
    public string Message { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
}

public class Allocation
{
    public Guid Id { get; set; }
    public Guid ProfileId { get; set; }
    public Profile? Profile { get; set; }
    public Guid? RequirementId { get; set; }
    public string Project { get; set; } = "";
    public short HoursPerWeek { get; set; }
    public DateOnly StartDate { get; set; }
    public DateOnly? EndDate { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>An uploaded resume file kept in the database (used when Supabase Storage is not configured; a host disk is wiped on every deploy).</summary>
public class ResumeFile
{
    public string Path { get; set; } = "";
    public byte[] Content { get; set; } = Array.Empty<byte>();
    public string ContentType { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>Resume builder: a person's master resume (RequirementId null) or a copy tailored to one requirement.</summary>
public class Resume
{
    public Guid Id { get; set; }
    public Guid ProfileId { get; set; }
    public Profile? Profile { get; set; }
    public Guid? RequirementId { get; set; }
    public Requirement? Requirement { get; set; }
    /// <summary>The resume as JSON (headline, summary, skills, experience, projects, education, certifications).</summary>
    public string Data { get; set; } = "{}";
    /// <summary>The Sales person who last saved it; null when the candidate did.</summary>
    public Guid? UpdatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public class AvailabilityAlert
{
    public Guid RequirementId { get; set; }
    public Guid ProfileId { get; set; }
    public DateTimeOffset AlertedAt { get; set; }
}

public class EmailOutbox
{
    public Guid Id { get; set; }
    public string ToEmail { get; set; } = "";
    public string Subject { get; set; } = "";
    public string Html { get; set; } = "";
    public string? Ics { get; set; }
    public string Status { get; set; } = "queued";
    public short Attempts { get; set; }
    public string? LastError { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? SentAt { get; set; }
}

/// <summary>Sales asks a lead to confirm a person is free. One tap to approve or decline (resource_requests).</summary>
public class ResourceRequest
{
    public Guid Id { get; set; }
    public Guid ProfileId { get; set; }
    public Profile? Profile { get; set; }
    public Guid? RequirementId { get; set; }
    public Requirement? Requirement { get; set; }
    public Guid? RequestedBy { get; set; }
    public Profile? Requester { get; set; }
    /// <summary>A named lead; null means any manager can answer.</summary>
    public Guid? ApproverId { get; set; }
    public short HoursPerWeek { get; set; } = 40;
    public DateOnly? StartDate { get; set; }
    public string? Note { get; set; }
    public string Status { get; set; } = ApprovalStatus.Pending;
    public string? DecisionNote { get; set; }
    public Guid? DecidedBy { get; set; }
    public string? DecidedVia { get; set; }
    public DateTimeOffset? DecidedAt { get; set; }
    public DateTimeOffset? RemindedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>A one-tap link for one approver (resource_request_links). Works until the request is decided or it expires.</summary>
public class ResourceRequestLink
{
    public string Token { get; set; } = "";
    public Guid RequestId { get; set; }
    public ResourceRequest? Request { get; set; }
    public Guid ApproverId { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>A real project (projects): a name, an optional client and the manager who owns it.</summary>
public class Project
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string? ClientName { get; set; }
    public Guid? ManagerId { get; set; }
    public string Status { get; set; } = "active";
    public bool IsDemo { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
