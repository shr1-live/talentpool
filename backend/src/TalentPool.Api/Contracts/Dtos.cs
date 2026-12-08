namespace TalentPool.Api.Contracts;

// Request/response shapes. Serialised as camelCase JSON. The Angular models in
// frontend/src/app/core/models.ts mirror these: change both together.

public sealed record SkillDto(int Id, string Slug, string Name, string Category);

public sealed record ProfileDto(
    Guid Id, string Email, string FullName, string Role, string? Title, decimal YearsExperience, string? Location,
    string? CurrentProject, string? ProjectRole, int HoursBooked, int FreeHours, bool OpenToWork,
    bool NotifyInApp, bool NotifyEmail, string? ResumeFileName, DateTimeOffset? ResumeUpdatedAt,
    string AvatarHue, string[] Skills, string[] Learning, DateTimeOffset UpdatedAt);

public sealed record UpdateProfileRequest(
    string? FullName, string? Title, decimal? YearsExperience, string? Location, string? CurrentProject,
    string? ProjectRole, int? HoursBooked, bool? OpenToWork, bool? NotifyInApp, bool? NotifyEmail,
    string[]? Skills, string[]? Learning);

public sealed record ResumeParseResult(string FileName, string[] SkillsFound, string[] SkillsAdded, decimal? YearsDetected, ProfileDto Profile);

public sealed record RequirementDto(
    Guid Id, string Title, string ShortTitle, string? Client, string Description, decimal MinExperience, int HoursNeeded,
    DateOnly? StartDate, string Status, bool AutoNotify, bool LearningCredit, string[] Must, string[] Nice, string[] FromJd,
    string? PostedBy, DateTimeOffset CreatedAt, int? TopScore, bool Notified, bool InterviewsScheduled, int ShortlistCount);

public sealed record CreateRequirementRequest(
    string Title, string? ShortTitle, string? ClientName, string? Description, string[] MustSkills, string[]? NiceSkills,
    decimal MinExperience, int HoursNeeded, DateOnly? StartDate, bool AutoNotify = true, bool LearningCredit = true);

public sealed record CreateRequirementResult(RequirementDto Requirement, int Ranked, int Notified);

public sealed record ParamDto(string Label, string Value, double Ratio, double Points, double Max);

public sealed record MatchDto(
    int Rank, Guid ProfileId, string Name, string? Title, decimal YearsExperience, string? CurrentProject, string AvatarHue,
    int Total, ParamDto[] Params, string[] MustHit, string[] NiceHit, string[] Learning, string[] Missing, int FreeHours,
    bool Shortlisted, bool Notified, bool Interested);

public sealed record NotifyRequest(Guid[] ProfileIds, string? Message);

public sealed record OpportunityDto(
    Guid RequirementId, string Title, string? Client, DateOnly? StartDate, int HoursNeeded, string? PostedBy, int Score, int Rank,
    string[] MustHit, string[] NiceHit, string[] Learning, string[] Missing, int FreeHours, string? Note, string? NoteFrom,
    bool Interested, DateTimeOffset PostedAt);

public sealed record OpportunitiesDto(OpportunityDto[] Matched, OpportunityDto[] Others);

public sealed record ParticipantDto(Guid ProfileId, string Name, string AvatarHue, string Attendance, string Outcome);

public sealed record InterviewDto(
    Guid Id, Guid RequirementId, string Title, string RequirementTitle, string? Client, string Mode, DateTimeOffset StartsAt,
    int DurationMinutes, string Status, DateTimeOffset? PreviousStartsAt, string? MeetingUrl, ParticipantDto[] Participants);

public sealed record ScheduleInterviewRequest(
    string Mode, DateTimeOffset StartsAt, int DurationMinutes = 45, string? MeetingUrl = null, Guid[]? ProfileIds = null, string? Title = null);

public sealed record RescheduleRequest(DateTimeOffset StartsAt, string? Reason);

public sealed record ParticipantUpdateRequest(string? Attendance, string? Outcome);

public sealed record NotificationDto(
    Guid Id, string Type, string Title, string Body, Guid? RequirementId, Guid? InterviewId, string? From, bool Read, DateTimeOffset CreatedAt);

public sealed record ActivityDto(string Message, DateTimeOffset At);

public sealed record PoolEntryDto(
    Guid ProfileId, string Name, string? Title, decimal YearsExperience, string? CurrentProject, string AvatarHue,
    int HoursBooked, int FreeHours, bool OpenToWork, string[] Skills, string[] Learning, DateTimeOffset UpdatedAt, bool HasResume);

public sealed record ClientDto(Guid Id, string Name, string? Location);

// ---------------------------------------------------------------- dashboards

public sealed record KpiDto(
    int RegisteredProfiles, int AvailableProfiles, int OpenRequirements, int InterviewsScheduled, int InterviewsAppeared,
    int Selected, double ShowRate, double SelectionRate, double AvgDaysToShortlist);

public sealed record TrendPointDto(string Label, int Scheduled, int Appeared, int Selected);
public sealed record FunnelStepDto(string Label, int Value);
public sealed record TechRowDto(string Skill, string Category, int Demand, int Supply, int Interviews, int Selected, string Status);
public sealed record ClientRowDto(string Client, string TopStack, int OpenRequirements, int Interviews, int Appeared, int Selected, double Conversion);
public sealed record AvailabilityBucketDto(string Label, int Count);

public sealed record DashboardDto(
    string Period, KpiDto Kpis, TrendPointDto[] Trend, FunnelStepDto[] Funnel, TechRowDto[] TechStack, ClientRowDto[] Clients, AvailabilityBucketDto[] Availability);

public sealed record SkillDemandDto(string Skill, int OpenRequirements);
public sealed record MonthCountDto(string Label, int Count);
public sealed record HistoryRowDto(DateTimeOffset Date, string Role, string? Client, string Attendance, string Outcome);

public sealed record CandidateOverviewDto(
    int ProfileStrength, int MatchesLast30Days, int InterviewsAppeared, int Selected, int FreeHours, bool OpenToWork,
    InterviewDto? NextInterview, SkillDemandDto[] SkillDemand, MonthCountDto[] MatchesPerMonth, HistoryRowDto[] History);
