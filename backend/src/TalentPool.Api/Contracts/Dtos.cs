namespace TalentPool.Api.Contracts;

// Request/response shapes. Serialised as camelCase JSON. The Angular models in
// frontend/src/app/core/models.ts mirror these: change both together.

public sealed record SkillDto(int Id, string Slug, string Name, string Category);

public sealed record ProfileDto(
    Guid Id, string Email, string FullName, string Role, string? Title, decimal YearsExperience, string? Location,
    string? CurrentProject, string? ProjectRole, int HoursBooked, int FreeHours, bool OpenToWork,
    bool NotifyInApp, bool NotifyEmail, string? ResumeFileName, DateTimeOffset? ResumeUpdatedAt,
    string AvatarHue, string[] Skills, string[] Learning, DateTimeOffset UpdatedAt,
    DateOnly? ProjectEndDate, DateTimeOffset? AvailableSince, Guid? ManagerId = null, Guid? ProjectId = null, string? RequestedRole = null);

public sealed record UpdateProfileRequest(
    string? FullName, string? Title, decimal? YearsExperience, string? Location, string? CurrentProject,
    string? ProjectRole, int? HoursBooked, bool? OpenToWork, bool? NotifyInApp, bool? NotifyEmail,
    string[]? Skills, string[]? Learning,
    string? ProjectEndDate = null, // "yyyy-MM-dd" to set, "" to clear, null to leave as is
    string? ManagerId = null,      // a manager's id to set, "" to clear, null to leave as is
    string? ProjectId = null,      // a project's id to set, "" for no project, null to leave as is
    string? NewProjectName = null); // a project that isn't listed yet: created and chosen

public sealed record ResumeParseResult(string FileName, string[] SkillsFound, string[] SkillsAdded, decimal? YearsDetected, ProfileDto Profile);

public sealed record RequirementDto(
    Guid Id, string Title, string ShortTitle, string? Client, string Description, decimal MinExperience, int HoursNeeded,
    DateOnly? StartDate, string Status, bool AutoNotify, bool LearningCredit, string[] Must, string[] Nice, string[] FromJd,
    string? PostedBy, DateTimeOffset CreatedAt, int? TopScore, bool Notified, bool InterviewsScheduled, int ShortlistCount,
    string? ClosedReason, DateTimeOffset? ClosedAt);

public sealed record CreateRequirementRequest(
    string Title, string? ShortTitle, string? ClientName, string? Description, string[] MustSkills, string[]? NiceSkills,
    decimal MinExperience, int HoursNeeded, DateOnly? StartDate, bool AutoNotify = true, bool LearningCredit = true);

public sealed record CreateRequirementResult(RequirementDto Requirement, int Ranked, int Notified);
public sealed record CloseRequirementRequest(string Reason);
public sealed record CloseRequirementResult(int Released);

public sealed record ParamDto(string Label, string Value, double Ratio, double Points, double Max);

public sealed record MatchDto(
    int Rank, Guid ProfileId, string Name, string? Title, decimal YearsExperience, string? CurrentProject, string AvatarHue,
    int Total, ParamDto[] Params, string[] MustHit, string[] NiceHit, string[] Learning, string[] Missing, int FreeHours,
    bool Shortlisted, bool Notified, bool Interested, DateOnly? ProjectEndDate, DateTimeOffset? AvailableSince);

public sealed record NotifyRequest(Guid[] ProfileIds, string? Message);

public sealed record OpportunityDto(
    Guid RequirementId, string Title, string? Client, DateOnly? StartDate, int HoursNeeded, string? PostedBy, int Score, int Rank,
    string[] MustHit, string[] NiceHit, string[] Learning, string[] Missing, int FreeHours, string? Note, string? NoteFrom,
    bool Interested, DateTimeOffset PostedAt);

public sealed record OpportunitiesDto(OpportunityDto[] Matched, OpportunityDto[] Others);

// Ratings and the outcome reason are internal: candidates get them as null (Mapper.ForCandidate).
public sealed record ParticipantDto(
    Guid ProfileId, string Name, string AvatarHue, string Attendance, string Outcome,
    string Rsvp, string? RsvpReason, int? TechRating, int? CommRating, string? OutcomeReason, DateTimeOffset? FeedbackAt);

public sealed record InterviewDto(
    Guid Id, Guid RequirementId, string Title, string RequirementTitle, string? Client, string Mode, DateTimeOffset StartsAt,
    int DurationMinutes, string Status, DateTimeOffset? PreviousStartsAt, string? MeetingUrl, ParticipantDto[] Participants, int Round);

public sealed record ScheduleInterviewRequest(
    string Mode, DateTimeOffset StartsAt, int DurationMinutes = 45, string? MeetingUrl = null, Guid[]? ProfileIds = null, string? Title = null,
    bool AllowClash = false);
public sealed record ClashDto(Guid ProfileId, string Name, Guid InterviewId, string Title, DateTimeOffset StartsAt, int DurationMinutes);

public sealed record RescheduleRequest(DateTimeOffset StartsAt, string? Reason);

// Interview feedback. A rejection needs a reason; ratings are 1 to 5.
public sealed record ParticipantUpdateRequest(string? Attendance, string? Outcome, string? OutcomeReason = null, int? TechRating = null, int? CommRating = null);
public sealed record RsvpRequest(string Response, string? Reason);
public sealed record FeedbackDueDto(Guid InterviewId, Guid RequirementId, string RequirementTitle, DateTimeOffset StartsAt, int Round, ParticipantDto[] Pending);

// ---------------------------------------------------------------- pipeline and allocation
public sealed record PipelineEntryDto(
    Guid ProfileId, string Name, string? Title, string AvatarHue, string Stage, DateTimeOffset StageChangedAt, int? Score, int FreeHours,
    string? Rsvp, string? LastOutcome, int? Round, int? TechRating, int? CommRating, bool HasResume, int? ResumeScore = null);
public sealed record PipelineMoveRequest(string Stage);
public sealed record AllocateRequest(Guid ProfileId, DateOnly StartDate, int HoursPerWeek, DateOnly? EndDate);
public sealed record AllocationDto(Guid Id, string Project, int HoursPerWeek, DateOnly StartDate, DateOnly? EndDate, DateTimeOffset CreatedAt);

public sealed record NotificationDto(
    Guid Id, string Type, string Title, string Body, Guid? RequirementId, Guid? InterviewId, string? From, bool Read, DateTimeOffset CreatedAt);

public sealed record ActivityDto(string Message, DateTimeOffset At);

public sealed record PoolEntryDto(
    Guid ProfileId, string Name, string? Title, decimal YearsExperience, string? CurrentProject, string AvatarHue,
    int HoursBooked, int FreeHours, bool OpenToWork, string[] Skills, string[] Learning, DateTimeOffset UpdatedAt, bool HasResume,
    DateOnly? ProjectEndDate, DateTimeOffset? AvailableSince, int NoShows,
    int InterviewsAppeared = 0, int UpcomingInterviews = 0, string? Approval = null);

public sealed record ClientDto(Guid Id, string Name, string? Location);

// ---------------------------------------------------------------- dashboards

public sealed record KpiDto(
    int RegisteredProfiles, int AvailableProfiles, int OpenRequirements, int InterviewsScheduled, int InterviewsAppeared,
    int Selected, double ShowRate, double SelectionRate, double AvgDaysToShortlist,
    int UpcomingInterviews, int NoShows, int AwaitingResult, int PrevInterviews, int PrevAppeared, int PrevSelected);

/// <summary>Scheduled = Appeared + NoShow + Waiting (no attendance recorded). Selected is part of Appeared.</summary>
public sealed record TrendPointDto(string Label, int Scheduled, int Appeared, int Selected, int NoShow, int Waiting);
public sealed record FunnelStepDto(string Label, int Value);
public sealed record TechRowDto(string Skill, string Category, int Demand, int Supply, int Interviews, int Selected, string Status);
public sealed record ClientRowDto(string Client, string TopStack, int OpenRequirements, int Interviews, int Appeared, int Selected, double Conversion);
public sealed record AvailabilityBucketDto(string Label, int Count);

public sealed record DashboardDto(
    string Period, KpiDto Kpis, TrendPointDto[] Trend, FunnelStepDto[] Funnel, TechRowDto[] TechStack, ClientRowDto[] Clients, AvailabilityBucketDto[] Availability,
    AttentionDto[] Attention);

/// <summary>Something waiting for Sales. Kind: result_due, new_time, no_shortlist.</summary>
public sealed record AttentionDto(string Kind, int Count);

/// <summary>The rows behind one dashboard number. Total always equals the number on the card.</summary>
public sealed record DashboardDetailDto(string Metric, string Period, int Total, DashboardItemDto[] Items);
public sealed record DashboardItemDto(string Title, string? Subtitle, string? Status, DateTimeOffset? At, Guid? RequirementId, Guid? ProfileId, int? Value);

public sealed record SkillDemandDto(string Skill, int OpenRequirements);
public sealed record MonthCountDto(string Label, int Count);
public sealed record HistoryRowDto(DateTimeOffset Date, string Role, string? Client, string Attendance, string Outcome);

public sealed record CandidateOverviewDto(
    int ProfileStrength, int MatchesLast30Days, int InterviewsAppeared, int Selected, int FreeHours, bool OpenToWork,
    InterviewDto? NextInterview, SkillDemandDto[] SkillDemand, MonthCountDto[] MatchesPerMonth, HistoryRowDto[] History);

// ---------------------------------------------------------------- reports (Sales)
public sealed record CountDto(string Label, int Count);
public sealed record PersonDaysDto(Guid ProfileId, string Name, string? Title, int Days, int FreeHours);
public sealed record AvailableSoonDto(Guid ProfileId, string Name, string? Title, DateOnly EndDate, int DaysLeft, string? CurrentProject);
public sealed record ReportDto(
    string Period, int Appeared, int Selected, int NoShows, double NoShowRate, double AvgDaysToSelect,
    CountDto[] RejectionReasons, CountDto[] ClosedReasons, CountDto[] DeclineReasons,
    PersonDaysDto[] LongestAvailable, AvailableSoonDto[] AvailableSoon, CountDto[] RepeatNoShows);

// ---------------------------------------------------------------- admin
public sealed record AdminUserDto(Guid Id, string Name, string Email, string Role, bool Active, string? Title, DateTimeOffset UpdatedAt, bool Linked, string? RequestedRole = null);
public sealed record AdminUserUpdate(string? Role, bool? Active);
public sealed record AdminClientDto(Guid Id, string Name, string? Location, int Requirements);
public sealed record RenameRequest(string Name, string? Location = null);
public sealed record MergeClientRequest(Guid IntoId);
public sealed record AdminSkillDto(int Id, string Slug, string Name, string Category, string[] Aliases, int People, int Requirements);
public sealed record SkillUpdateRequest(string? Name, string[]? Aliases, string? Category);
public sealed record MergeSkillRequest(int IntoId);

// ---------------------------------------------------------------- portfolio (one-page profile to download)
public sealed record PortfolioInterviewDto(DateTimeOffset Date, string Role, string? Client, int Round, string Attendance, string Outcome,
    int? TechRating, int? CommRating, string? OutcomeReason);
public sealed record PortfolioDto(ProfileDto Profile, AllocationDto[] Allocations, PortfolioInterviewDto[] Interviews, int NoShows, DateTimeOffset GeneratedAt);

// ---------------------------------------------------------------- resume builder
public sealed record ResumeKeywordDto(string Term, string Kind, string[] Aliases);
public sealed record ResumeTargetDto(Guid RequirementId, string Title, string? Client, string Description, ResumeKeywordDto[] Keywords);
public sealed record ResumePersonDto(Guid ProfileId, string FullName, string Email, string? Location, string? Title, decimal YearsExperience, string[] Skills);
/// <summary>Resume is null when nothing is saved yet: the builder drafts one from the master resume or the profile.</summary>
public sealed record ResumeDocDto(System.Text.Json.JsonElement? Resume, DateTimeOffset? UpdatedAt, ResumeTargetDto? Target, ResumePersonDto Person, System.Text.Json.JsonElement? Master, string? EditedBy = null);
public sealed record ResumeListItemDto(Guid? RequirementId, string Title, string? Client, DateTimeOffset UpdatedAt);
public sealed record SaveResumeRequest(System.Text.Json.JsonElement Data);
public sealed record ResumeRequestBody(Guid ProfileId);
public sealed record ResumeAiRequest(Guid RequirementId, System.Text.Json.JsonElement Resume, string? Text);
public sealed record ResumeAiReview(int Score, string[] Strengths, string[] Gaps, string[] Suggestions);

// ---------------------------------------------------------------- team (manager view)
public sealed record TeamMemberDto(Guid Id, string FullName, string Role, string? Title, int Requirements, int OpenRequirements, int Shortlisted, int Interviews,
    int Selected, int Joined, double? AvgDaysToShortlist, DateTimeOffset? LastActivity,
    Guid? ManagerId = null, string? ManagerName = null, string? Location = null, decimal YearsExperience = 0, string? Email = null);
public sealed record CandidateTrackDto(Guid Id, string FullName, string? Title, int Interviews, int Appeared, int NoShows, int Selected, int Rejected, int InProgress,
    int Rounds, DateTimeOffset? LastInterview, string? LastOutcome, double? AvgTech, double? AvgComm, int Allocations,
    int Upcoming = 0, DateTimeOffset? NextInterview = null, int FreeHours = 0, string? CurrentProject = null, DateOnly? ProjectEndDate = null,
    string? Approval = null, int HoursBooked = 0, string? ProjectRole = null, decimal YearsExperience = 0, string? Location = null,
    bool OpenToWork = true, string[]? Skills = null, DateTimeOffset? AvailableSince = null, string? Email = null,
    Guid? ManagerId = null, string? ManagerName = null, Guid? ProjectId = null);
public sealed record TeamTotalsDto(int Members, int OpenRequirements, int InterviewsInPeriod, int Selections, int Joined, int NoShows, double? SelectionRate);
public sealed record TeamDto(TeamTotalsDto Totals, TeamMemberDto[] Members, CandidateTrackDto[] Candidates, string Period, int PendingApprovals = 0);

// ---------------------------------------------------------------- resource approvals (Sales asks a lead: is this person free?)
/// <summary>One question to a lead, with what the lead needs to answer without opening anything else.</summary>
public sealed record ApprovalDto(
    Guid Id, Guid ProfileId, string Name, string? Title, string AvatarHue, Guid? RequirementId, string? RequirementTitle, string? Client,
    string? RequestedBy, string? Approver, int HoursPerWeek, DateOnly? StartDate, string? Note, string Status, string? DecisionNote,
    string? DecidedBy, string? DecidedVia, DateTimeOffset? DecidedAt, DateTimeOffset CreatedAt,
    int FreeHours, int HoursBooked, string? CurrentProject, DateOnly? ProjectEndDate, int UpcomingInterviews, int OtherPending, bool CanDecide,
    string? MyLink = null); // the viewer's own one-tap token (leads only), to open the phone view
/// <summary>ApproverId null asks every manager; the first answer wins. Hours and start date default from the requirement.</summary>
public sealed record CreateApprovalRequest(Guid[] ProfileIds, Guid? RequirementId, Guid? ApproverId = null, int? HoursPerWeek = null, DateOnly? StartDate = null, string? Note = null);
public sealed record DecideApprovalRequest(string Decision, string? Note = null, string? Via = null);
public sealed record DecideManyRequest(Guid[] Ids, string Decision, string? Note = null);
public sealed record ApproverDto(Guid Id, string FullName, string? Title, int Pending);
public sealed record ApprovalSummaryDto(int ToDecide, int Waiting);
/// <summary>The one-tap page (no sign-in): the request and who the link belongs to.</summary>
public sealed record ApprovalLinkDto(ApprovalDto Request, string ApproverName, string Token);

// ---------------------------------------------------------------- reporting lines and projects
public sealed record ManagerOptionDto(Guid Id, string FullName, string? Title, int TeamSize);
public sealed record ProjectDto(Guid Id, string Name, string? Client, Guid? ManagerId, string? ManagerName, string Status, int Members, int HoursBooked);
/// <summary>A manager adds a person to the pool who has no account yet. If an email is given, signing up with it later claims this profile.</summary>
public sealed record CreateResourceRequest(string FullName, string? Email = null, string? Title = null, decimal? YearsExperience = null, string? Location = null,
    string[]? Skills = null, int? HoursBooked = null, string? ProjectId = null, string? ProjectRole = null);
public sealed record UnassignedDto(Guid Id, string FullName, string Role, string? Title, string? Email, string? Location, decimal YearsExperience);
public sealed record SaveProjectRequest(string Name, string? Client = null, Guid? ManagerId = null, string? Status = null);
/// <summary>A manager edits a candidate. For ManagerId, ProjectId and ProjectEndDate: "" clears, null leaves as is.</summary>
public sealed record EditCandidateRequest(string? ManagerId = null, string? ProjectId = null, string? ProjectRole = null, int? HoursBooked = null,
    string? ProjectEndDate = null, string? Title = null, bool? OpenToWork = null,
    string? FullName = null, decimal? YearsExperience = null, string? Location = null, string[]? Skills = null, string[]? Learning = null);

// ---------------------------------------------------------------- Atlas assistant
/// <summary>Enabled false means the assistant is not set up: the other fields are null and the app hides every control.</summary>
public sealed record AssistTokenDto(bool Enabled, string? Token, DateTimeOffset? ExpiresAt, string? ApiUrl);
