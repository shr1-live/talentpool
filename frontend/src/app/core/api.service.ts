import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  Activity, AppNotification, CandidateOverview, CreateRequirement, CreateRequirementResult, Dashboard, DemoAccount, Interview,
  Match, Opportunities, PoolEntry, Profile, Requirement, ResumeParseResult, ScheduleInterview, Skill, UpdateProfile,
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

  // me
  me(): Observable<Profile> { return this.http.get<Profile>(this.url('/api/me')); }
  updateProfile(body: UpdateProfile): Observable<Profile> { return this.http.put<Profile>(this.url('/api/me/profile'), body); }
  uploadResume(file: File): Observable<ResumeParseResult> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<ResumeParseResult>(this.url('/api/me/resume'), form);
  }
  myResumeUrl(): Observable<{ url: string }> { return this.http.get<{ url: string }>(this.url('/api/me/resume-url')); }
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
  setParticipant(interviewId: string, profileId: string, body: { attendance?: string; outcome?: string }): Observable<void> {
    return this.http.put<void>(this.url(`/api/interviews/${interviewId}/participants/${profileId}`), body);
  }
  cancelInterview(interviewId: string): Observable<void> { return this.http.delete<void>(this.url(`/api/interviews/${interviewId}`)); }
  activity(id?: string): Observable<Activity[]> { return this.http.get<Activity[]>(this.url(id ? `/api/requirements/${id}/activity` : '/api/activity')); }
  pool(filter: { q?: string; skill?: string; minFreeHours?: number }): Observable<PoolEntry[]> {
    let params = new HttpParams();
    if (filter.q) params = params.set('q', filter.q);
    if (filter.skill) params = params.set('skill', filter.skill);
    if (filter.minFreeHours) params = params.set('minFreeHours', String(filter.minFreeHours));
    return this.http.get<PoolEntry[]>(this.url('/api/profiles'), { params });
  }
  profileResumeUrl(profileId: string): Observable<{ url: string }> { return this.http.get<{ url: string }>(this.url(`/api/profiles/${profileId}/resume-url`)); }
  clients(): Observable<{ id: string; name: string; location: string | null }[]> { return this.http.get<{ id: string; name: string; location: string | null }[]>(this.url('/api/clients')); }
  dashboard(period: '30d' | '90d' | '12m'): Observable<Dashboard> { return this.http.get<Dashboard>(this.url('/api/dashboard'), { params: { period } }); }
}
