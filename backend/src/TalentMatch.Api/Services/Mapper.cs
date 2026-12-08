using TalentMatch.Api.Contracts;
using TalentMatch.Api.Domain;

namespace TalentMatch.Api.Services;

public static class Mapper
{
    /// <summary>Profile must be loaded with Skills.ThenInclude(Skill).</summary>
    public static ProfileDto ToDto(this Profile p) => new(
        p.Id, p.Email, p.FullName, p.Role, p.Title, p.YearsExperience, p.Location, p.CurrentProject, p.ProjectRole,
        p.HoursBooked, p.FreeHours(), p.OpenToWork, p.NotifyInApp, p.NotifyEmail, p.ResumeFileName, p.ResumeUpdatedAt,
        p.AvatarHue,
        p.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.Skill?.Name ?? "").Where(n => n.Length > 0).OrderBy(n => n).ToArray(),
        p.Skills.Where(s => s.Kind == SkillKinds.Learning).Select(s => s.Skill?.Name ?? "").Where(n => n.Length > 0).OrderBy(n => n).ToArray(),
        p.UpdatedAt);

    /// <summary>Interview must be loaded with Requirement.Client and Participants.Profile.</summary>
    public static InterviewDto ToDto(this Interview i) => new(
        i.Id, i.RequirementId, i.Title, i.Requirement?.Title ?? "", i.Requirement?.Client?.Name, i.Mode, i.StartsAt, i.DurationMinutes,
        i.Status, i.PreviousStartsAt, i.MeetingUrl,
        i.Participants.Select(p => new ParticipantDto(p.ProfileId, p.Profile?.FullName ?? "", p.Profile?.AvatarHue ?? "#D4DBFF", p.Attendance, p.Outcome)).ToArray());

    public static NotificationDto ToDto(this Notification n) =>
        new(n.Id, n.Type, n.Title, n.Body, n.RequirementId, n.InterviewId, n.Sender?.FullName, n.ReadAt is not null, n.CreatedAt);

    /// <summary>Requirement must be loaded with Skills.Skill, Client and Creator.</summary>
    public static RequirementDto ToDto(this Requirement r, int? topScore, bool notified, bool interviews, int shortlistCount) => new(
        r.Id, r.Title, r.ShortTitle ?? r.Title, r.Client?.Name, r.Description, r.MinExperience, r.HoursNeeded, r.StartDate, r.Status,
        r.AutoNotify, r.LearningCredit,
        r.Skills.Where(s => s.Kind == SkillKinds.Must).Select(s => s.Skill?.Name ?? "").ToArray(),
        r.Skills.Where(s => s.Kind == SkillKinds.Nice).Select(s => s.Skill?.Name ?? "").ToArray(),
        r.Skills.Where(s => s.Source == "jd").Select(s => s.Skill?.Name ?? "").ToArray(),
        r.Creator?.FullName, r.CreatedAt, topScore, notified, interviews, shortlistCount);

    public static PoolEntryDto ToPoolDto(this Profile p) => new(
        p.Id, p.FullName, p.Title, p.YearsExperience, p.CurrentProject, p.AvatarHue, p.HoursBooked, p.FreeHours(), p.OpenToWork,
        p.Skills.Where(s => s.Kind == SkillKinds.Has).Select(s => s.Skill?.Name ?? "").OrderBy(n => n).ToArray(),
        p.Skills.Where(s => s.Kind == SkillKinds.Learning).Select(s => s.Skill?.Name ?? "").OrderBy(n => n).ToArray(),
        p.UpdatedAt, p.ResumePath is not null);
}
