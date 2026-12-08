namespace TalentMatch.Api.Domain;

// Entities map 1:1 to tables in database/migrations/0001_init.sql (snake_case via EFCore.NamingConventions).
// The database is created by SQL migrations, never by EF. Keep these in step with the SQL.

public static class Roles
{
    public const string Candidate = "candidate";
    public const string Sales = "sales";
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
}

public static class NotificationTypes
{
    public const string Match = "match";
    public const string Note = "note";
    public const string Invite = "invite";
    public const string Reschedule = "reschedule";
    public const string Interest = "interest";
    public const string System = "system";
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
    public Guid? UserId { get; set; }
    public string Email { get; set; } = "";
    public string FullName { get; set; } = "";
    public string Role { get; set; } = Roles.Candidate;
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
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public List<ProfileSkill> Skills { get; set; } = new();

    public int FreeHours(int capacity = 40) => Math.Max(capacity - HoursBooked, 0);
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
    public string Name { get; set; } = "";
    public string? Location { get; set; }
}

public class Requirement
{
    public Guid Id { get; set; }
    public string Title { get; set; } = "";
    public string? ShortTitle { get; set; }
    public Guid? ClientId { get; set; }
    public Client? Client { get; set; }
    public string Description { get; set; } = "";
    public decimal MinExperience { get; set; }
    public short HoursNeeded { get; set; } = 40;
    public DateOnly? StartDate { get; set; }
    public string Status { get; set; } = "open";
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
    public Guid? CreatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public List<InterviewParticipant> Participants { get; set; } = new();
}

public class InterviewParticipant
{
    public Guid InterviewId { get; set; }
    public Interview? Interview { get; set; }
    public Guid ProfileId { get; set; }
    public Profile? Profile { get; set; }
    public string Attendance { get; set; } = AttendanceStatus.Pending;
    public string Outcome { get; set; } = Outcomes.Pending;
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
