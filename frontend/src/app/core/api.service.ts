import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  Activity, AddResource, UnassignedPerson, AdminClient, EditCandidate, ManagerOption, ProjectInfo, SaveProject, Approval, ApprovalLink, ApprovalSummary, Approver, CreateApproval, AdminSkill, AdminUser, Allocation, AppNotification, CandidateOverview, Clash, ClosedReason, CreateRequirement,
  CreateRequirementResult, Dashboard, Team, DemoAccount, Feedback, FeedbackDue, Interview, Match, Opportunities, PipelineEntry, PoolEntry, Portfolio,
  AssistStatus, AssistToken, Profile, Report, Requirement, ResumeAiReview, ResumeLink, ResumeData, ResumeDoc, ResumeListItem, ResumeParseResult, Role, Rsvp, RsvpReason, ScheduleInterview, Skill, Stage, UpdateProfile,
} from './models';

/** Typed wrapper over the .NET API. One method per endpoint; see docs/API.md. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private base = environment.apiUrl.replace(/\/$/, '');

  private url(path: string) { return `${this.base}${path}`; }

  // public
  skills(): Observable<Skill[]> { return this.http.get<Skill[]>(this.url('/api/skills')); }
  demoAccounts(): Observable<DemoAccount[]> { return this.http.get<DemoAccount[]>(this.url('/api/demo/accounts')); }

  // assistant (Atlas)
  assistToken(): Observable<AssistToken> { return this.http.get<AssistToken>(this.url('/api/assist/token')); }

  assistStatus(): Observable<AssistStatus> { return this.http.get<AssistStatus>(this.url('/api/assist/status')); }
  /** 202: the backfill runs in the background; read assistStatus() for the result. */
  assistBackfill(): Observable<{ status: string }> { return this.http.post<{ status: string }>(this.url('/api/assist/backfill'), {}); }

  // me
  me(): Observable<Profile> { return this.http.get<Profile>(this.url('/api/me')); }
  updateProfile(body: UpdateProfile): Observable<Profile> { return this.http.put<Profile>(this.url('/api/me/profile'), body); }
  uploadResume(file: File): Observable<ResumeParseResult> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<ResumeParseResult>(this.url('/api/me/resume'), form);
  }
  myResumeUrl(): Observable<ResumeLink> { return this.http.get<ResumeLink>(this.url('/api/me/resume-url')); }
  /** Signed URLs are absolute; local development files come back as /api/files/... */
  absolute(url: string): string { return url.startsWith('/') ? this.url(url) : url; }
  overview(): Observable<CandidateOverview> { return this.http.get<CandidateOverview>(this.url('/api/me/overview')); }
  opportunities(): Observable<Opportunities> { return this.http.get<Opportunities>(this.url('/api/me/opportunities')); }
  markInterested(requirementId: string): Observable<void> { return this.http.post<void>(this.url(`/api/me/opportunities/${requirementId}/interest`), {}); }
  myInterviews(): Observable<Interview[]> { return this.http.get<Interview[]>(this.url('/api/me/interviews')); }
  notifications(): Observable<AppNotification[]> { return this.http.get<AppNotification[]>(this.url('/api/me/notifications')); }
  readAll(): Observable<void> { return this.http.post<void>(this.url('/api/me/notifications/read-all'), {}); }

  // sales
  requirements(status = 'open'): Observable<Requirement[]> { return this.http.get<Requirement[]>(this.url('/api/requirements'), { params: { status } }); }
  createRequirement(body: CreateRequirement): Observable<CreateRequirementResult> { return this.http.post<CreateRequirementResult>(this.url('/api/requirements'), body); }
  setStatus(id: string, status: string): Observable<void> { return this.http.put<void>(this.url(`/api/requirements/${id}/status`), { status }); }
  matches(id: string, opts: { learningCredit?: boolean; hideBooked?: boolean } = {}): Observable<Match[]> {
    let params = new HttpParams();
    if (opts.learningCredit !== undefined) params = params.set('learningCredit', String(opts.learningCredit));
    if (opts.hideBooked) params = params.set('hideBooked', 'true');
    return this.http.get<Match[]>(this.url(`/api/requirements/${id}/matches`), { params });
  }
  notify(id: string, profileIds: string[], message?: string): Observable<{ sent: number }> {
    return this.http.post<{ sent: number }>(this.url(`/api/requirements/${id}/notify`), { profileIds, message });
  }
  shortlist(id: string): Observable<PoolEntry[]> { return this.http.get<PoolEntry[]>(this.url(`/api/requirements/${id}/shortlist`)); }
  addToShortlist(id: string, profileId: string): Observable<void> { return this.http.put<void>(this.url(`/api/requirements/${id}/shortlist/${profileId}`), {}); }
  removeFromShortlist(id: string, profileId: string): Observable<void> { return this.http.delete<void>(this.url(`/api/requirements/${id}/shortlist/${profileId}`)); }
  interviews(id: string): Observable<Interview[]> { return this.http.get<Interview[]>(this.url(`/api/requirements/${id}/interviews`)); }
  schedule(id: string, body: ScheduleInterview): Observable<Interview[]> { return this.http.post<Interview[]>(this.url(`/api/requirements/${id}/interviews`), body); }
  reschedule(interviewId: string, startsAt: string, reason?: string): Observable<Interview> {
    return this.http.put<Interview>(this.url(`/api/interviews/${interviewId}/reschedule`), { startsAt, reason });
  }
  setParticipant(interviewId: string, profileId: string, body: Feedback): Observable<void> {
    return this.http.put<void>(this.url(`/api/interviews/${interviewId}/participants/${profileId}`), body);
  }
  cancelInterview(interviewId: string): Observable<void> { return this.http.delete<void>(this.url(`/api/interviews/${interviewId}`)); }
  activity(id?: string): Observable<Activity[]> { return this.http.get<Activity[]>(this.url(id ? `/api/requirements/${id}/activity` : '/api/activity')); }
  pool(filter: { q?: string; skill?: string; minFreeHours?: number; availableSoon?: boolean }): Observable<PoolEntry[]> {
    let params = new HttpParams();
    if (filter.q) params = params.set('q', filter.q);
    if (filter.skill) params = params.set('skill', filter.skill);
    if (filter.minFreeHours) params = params.set('minFreeHours', String(filter.minFreeHours));
    if (filter.availableSoon) params = params.set('availableSoon', 'true');
    return this.http.get<PoolEntry[]>(this.url('/api/profiles'), { params });
  }
  profileResumeUrl(profileId: string): Observable<ResumeLink> { return this.http.get<ResumeLink>(this.url(`/api/profiles/${profileId}/resume-url`)); }
  clients(): Observable<{ id: string; name: string; location: string | null }[]> { return this.http.get<{ id: string; name: string; location: string | null }[]>(this.url('/api/clients')); }
  team(period: '30d' | '90d' | '12m'): Observable<Team> { return this.http.get<Team>(this.url('/api/team'), { params: { period } }); }
  dashboard(period: '30d' | '90d' | '12m'): Observable<Dashboard> { return this.http.get<Dashboard>(this.url('/api/dashboard'), { params: { period } }); }

  // ---------------------------------------------------------------- phase 2: lifecycle, pipeline, interviews
  updateRequirement(id: string, body: CreateRequirement): Observable<CreateRequirementResult> { return this.http.put<CreateRequirementResult>(this.url(`/api/requirements/${id}`), body); }
  closeRequirement(id: string, reason: ClosedReason): Observable<{ released: number }> { return this.http.post<{ released: number }>(this.url(`/api/requirements/${id}/close`), { reason }); }
  reopenRequirement(id: string): Observable<void> { return this.http.post<void>(this.url(`/api/requirements/${id}/reopen`), {}); }
  pipeline(id: string): Observable<PipelineEntry[]> { return this.http.get<PipelineEntry[]>(this.url(`/api/requirements/${id}/pipeline`)); }
  moveStage(id: string, profileId: string, stage: Stage): Observable<void> { return this.http.put<void>(this.url(`/api/requirements/${id}/pipeline/${profileId}`), { stage }); }
  allocate(id: string, body: { profileId: string; startDate: string; hoursPerWeek: number; endDate?: string | null }): Observable<Allocation> {
    return this.http.post<Allocation>(this.url(`/api/requirements/${id}/allocate`), body);
  }
  clashes(profileIds: string[], startsAt: string, durationMinutes: number, ignoreInterviewId?: string): Observable<Clash[]> {
    const params: Record<string, string> = { profileIds: profileIds.join(','), startsAt, durationMinutes: String(durationMinutes) };
    if (ignoreInterviewId) params['ignoreInterviewId'] = ignoreInterviewId;
    return this.http.get<Clash[]>(this.url('/api/interviews/clashes'), { params });
  }
  feedbackDue(): Observable<FeedbackDue[]> { return this.http.get<FeedbackDue[]>(this.url('/api/interviews/feedback-due')); }
  respond(interviewId: string, response: Rsvp, reason?: RsvpReason | null): Observable<void> {
    return this.http.put<void>(this.url(`/api/me/interviews/${interviewId}/response`), { response, reason: reason ?? null });
  }
  calendarFile(interviewId: string): Observable<Blob> { return this.http.get(this.url(`/api/me/interviews/${interviewId}/calendar`), { responseType: 'blob' }); }

  // ---------------------------------------------------------------- portfolio, reports, exports
  myResumes(): Observable<ResumeListItem[]> { return this.http.get<ResumeListItem[]>(this.url('/api/me/resumes')); }
  /** `requirementId` null is the master resume. */
  myResume(requirementId: string | null): Observable<ResumeDoc> { return this.http.get<ResumeDoc>(this.url(`/api/me/resumes/${requirementId ?? 'master'}`)); }
  saveResume(requirementId: string | null, data: ResumeData): Observable<{ updatedAt: string }> {
    return this.http.put<{ updatedAt: string }>(this.url(`/api/me/resumes/${requirementId ?? 'master'}`), { data });
  }
  deleteResume(requirementId: string): Observable<void> { return this.http.delete<void>(this.url(`/api/me/resumes/${requirementId}`)); }
  candidateResume(requirementId: string, profileId: string): Observable<ResumeDoc> {
    return this.http.get<ResumeDoc>(this.url(`/api/requirements/${requirementId}/resumes/${profileId}`));
  }
  saveCandidateResume(requirementId: string, profileId: string, data: ResumeData): Observable<{ updatedAt: string }> {
    return this.http.put<{ updatedAt: string }>(this.url(`/api/requirements/${requirementId}/resumes/${profileId}`), { data });
  }
  aiStatus(): Observable<{ enabled: boolean }> { return this.http.get<{ enabled: boolean }>(this.url('/api/resume-ai/status')); }
  aiText(kind: 'bullet' | 'summary', requirementId: string, resume: ResumeData, text?: string): Observable<{ text: string }> {
    return this.http.post<{ text: string }>(this.url(`/api/resume-ai/${kind}`), { requirementId, resume, text });
  }
  aiReview(requirementId: string, resume: ResumeData): Observable<ResumeAiReview> {
    return this.http.post<ResumeAiReview>(this.url('/api/resume-ai/review'), { requirementId, resume });
  }
  requestResume(requirementId: string, profileId: string): Observable<void> {
    return this.http.post<void>(this.url(`/api/requirements/${requirementId}/resume-request`), { profileId });
  }
  myPortfolio(): Observable<Portfolio> { return this.http.get<Portfolio>(this.url('/api/me/portfolio')); }
  portfolio(profileId: string): Observable<Portfolio> { return this.http.get<Portfolio>(this.url(`/api/profiles/${profileId}/portfolio`)); }
  report(period: '30d' | '90d' | '12m'): Observable<Report> { return this.http.get<Report>(this.url('/api/reports'), { params: { period } }); }
  export(kind: 'pool' | 'pipeline' | 'interviews', period = '90d'): Observable<Blob> {
    return this.http.get(this.url(`/api/exports/${kind}.csv`), { params: { period }, responseType: 'blob' });
  }

  // ---------------------------------------------------------------- resource approvals
  approvals(box: 'inbox' | 'sent' | 'all', status = 'all'): Observable<Approval[]> { return this.http.get<Approval[]>(this.url('/api/approvals'), { params: { box, status } }); }
  approvalSummary(): Observable<ApprovalSummary> { return this.http.get<ApprovalSummary>(this.url('/api/approvals/summary')); }
  approvers(): Observable<Approver[]> { return this.http.get<Approver[]>(this.url('/api/approvals/approvers')); }
  askApproval(body: CreateApproval): Observable<Approval[]> { return this.http.post<Approval[]>(this.url('/api/approvals'), body); }
  decide(id: string, decision: 'approved' | 'declined', note?: string | null, via?: string | null): Observable<Approval> {
    return this.http.post<Approval>(this.url(`/api/approvals/${id}/decision`), { decision, note: note || null, via: via || null });
  }
  decideMany(ids: string[], decision: 'approved' | 'declined', note?: string | null): Observable<{ decided: number; skipped: number }> {
    return this.http.post<{ decided: number; skipped: number }>(this.url('/api/approvals/decisions'), { ids, decision, note: note || null });
  }
  remindApproval(id: string): Observable<void> { return this.http.post<void>(this.url(`/api/approvals/${id}/remind`), {}); }
  withdrawApproval(id: string): Observable<void> { return this.http.delete<void>(this.url(`/api/approvals/${id}`)); }
  /** One-tap links: no sign-in, the tokens say who is answering. */
  approvalLink(tokens: string): Observable<ApprovalLink[]> { return this.http.get<ApprovalLink[]>(this.url(`/api/approval-links/${tokens}`)); }
  answerLink(tokens: string, decision: 'approved' | 'declined', note?: string | null, via?: string | null): Observable<ApprovalLink[]> {
    return this.http.post<ApprovalLink[]>(this.url(`/api/approval-links/${tokens}`), { decision, note: note || null, via: via || null });
  }

  // ---------------------------------------------------------------- reporting lines and projects
  addResource(body: AddResource): Observable<Profile> { return this.http.post<Profile>(this.url('/api/team/resources'), body); }
  removeMember(id: string): Observable<void> { return this.http.delete<void>(this.url(`/api/team/members/${id}`)); }
  unassignedPeople(): Observable<UnassignedPerson[]> { return this.http.get<UnassignedPerson[]>(this.url('/api/team/members/unassigned')); }
  claimMember(id: string): Observable<Profile> { return this.http.post<Profile>(this.url(`/api/team/members/${id}/claim`), {}); }
  managers(): Observable<ManagerOption[]> { return this.http.get<ManagerOption[]>(this.url('/api/directory/managers')); }
  activeProjects(): Observable<ProjectInfo[]> { return this.http.get<ProjectInfo[]>(this.url('/api/directory/projects')); }
  teamProjects(): Observable<ProjectInfo[]> { return this.http.get<ProjectInfo[]>(this.url('/api/team/projects')); }
  createProject(body: SaveProject): Observable<ProjectInfo> { return this.http.post<ProjectInfo>(this.url('/api/team/projects'), body); }
  updateProject(id: string, body: SaveProject): Observable<ProjectInfo> { return this.http.put<ProjectInfo>(this.url(`/api/team/projects/${id}`), body); }
  editCandidate(id: string, body: EditCandidate): Observable<Profile> { return this.http.put<Profile>(this.url(`/api/team/members/${id}`), body); }

  // ---------------------------------------------------------------- admin
  adminUsers(q = ''): Observable<AdminUser[]> { return this.http.get<AdminUser[]>(this.url('/api/admin/users'), { params: { q } }); }
  adminUpdateUser(id: string, body: { role?: Role; active?: boolean }): Observable<void> { return this.http.put<void>(this.url(`/api/admin/users/${id}`), body); }
  adminClients(): Observable<AdminClient[]> { return this.http.get<AdminClient[]>(this.url('/api/admin/clients')); }
  adminRenameClient(id: string, name: string): Observable<void> { return this.http.put<void>(this.url(`/api/admin/clients/${id}`), { name }); }
  adminMergeClient(id: string, intoId: string): Observable<void> { return this.http.post<void>(this.url(`/api/admin/clients/${id}/merge`), { intoId }); }
  adminSkills(q = ''): Observable<AdminSkill[]> { return this.http.get<AdminSkill[]>(this.url('/api/admin/skills'), { params: { q } }); }
  adminSkillCategories(): Observable<string[]> { return this.http.get<string[]>(this.url('/api/admin/skill-categories')); }
  adminUpdateSkill(id: number, body: { name?: string; aliases?: string[]; category?: string }): Observable<void> { return this.http.put<void>(this.url(`/api/admin/skills/${id}`), body); }
  adminMergeSkill(id: number, intoId: number): Observable<{ people: number; requirements: number }> {
    return this.http.post<{ people: number; requirements: number }>(this.url(`/api/admin/skills/${id}/merge`), { intoId });
  }
}
