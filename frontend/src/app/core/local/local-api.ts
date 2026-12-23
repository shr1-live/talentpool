// Local data source: the whole TalentPool API, running in the browser.
//
// Used when the .NET API can't be reached (see data-source.ts), so the app is fully usable on a laptop
// with no backend or database: every change is saved in this browser (localStorage) and shared live
// between tabs. Behaviour mirrors backend/src/TalentPool.Api (Endpoints/*, Services/*); when you change
// an endpoint there, change the matching handler here.
import { asPeriod, periodWindow } from './periods';
import { HttpErrorResponse, HttpRequest, HttpResponse } from '@angular/common/http';
import { Subject } from 'rxjs';
import {
  Activity, AppNotification, CandidateOverview, Dashboard, DashboardDetail, DashboardItem, DashboardMetric, Interview, Match, Opportunities, Opportunity, Participant, PoolEntry, Profile, Requirement,
} from '../models';
import { emailError, nameError, passwordError } from '../password-policy';
import { buildCsv, buildIcs, overlaps } from './formats';
import { NO_MATCH, adminRoutes, team, isFail, portfolio, report, sinceFor } from './local-extra';
import { addScalePeople, removeScalePeople, scaleCount } from './local-scale';
import { findResume, resumeMeRoutes, resumeSalesRoutes, resumeTarget } from './local-resume';
import { applyLinks, projectRoutes } from './local-projects';
import { appearedOf, approvalLinkRoutes, approvalRoutes, latestApproval, upcomingOf } from './local-approvals';
import { coverage, normaliseResume } from '../../features/candidate/resume-tools';
import { CandidateInput, MATCHING, MatchResult, RequirementInput, SkillCatalog, extractYears, normalise, rank, score, selectForAutoNotify } from './engine';
import {
  DB_VERSION, Db, DbInterview, DbNotification, DbParticipant, DbProfile, DbRequirement, NotificationType, Stage, createSeed, ensureTestAccounts, migrateDb, newId,
} from './seed';

const DB_KEY = 'tp.local.db';
const RESUME_KEY = (profileId: string) => `tp.local.resume.${profileId}`;
const CHANNEL = 'tp.local';

// ------------------------------------------------------------------ live events (this tab and other tabs)

export type LocalEvent =
  | { kind: 'notification'; profileId: string; notification: AppNotification }
  | { kind: 'changed'; profileIds: string[] | 'all'; topic: string };

/** Events for RealtimeService: the local stand-in for the SignalR hub. */
export const localEvents = new Subject<LocalEvent>();

const channel: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
channel?.addEventListener('message', e => localEvents.next(e.data as LocalEvent));

function emit(e: LocalEvent) {
  localEvents.next(e);
  try { channel?.postMessage(e); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ storage

class HttpFail extends Error {
  constructor(readonly status: number, readonly body: unknown) { super(typeof body === 'object' && body && 'error' in body ? String((body as { error: string }).error) : 'Request failed'); }
}
const bad = (error: string) => new HttpFail(400, { error });
const invalid = (field: string, message: string) => new HttpFail(400, { title: 'Validation failed', errors: { [field]: [message] } });
const notFound = () => new HttpFail(404, { error: 'Not found.' });

function load(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Db;
      // Data from before version 3 has the old demo people, so it starts again from the new seed.
      if (stored.version >= 5 && stored.version <= DB_VERSION) {
        const db = migrateDb(stored);
        if (ensureTestAccounts(db) || stored.version !== DB_VERSION) save(db);
        runJobs(db);
        return db;
      }
    }
  } catch { /* corrupt or blocked: start again */ }
  const db = createSeed();
  save(db);
  return db;
}

function save(db: Db) {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch { /* storage full or blocked: changes last until reload */ }
}

/** Wipes local data and starts again from the demo seed. */
/** Adds or removes the 300 load-test people (browser data only). Returns how many test people there are now. */
export function setScalePeople(on: boolean): number {
  const db = load();
  if (on) addScalePeople(db); else removeScalePeople(db);
  save(db);
  emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
  return scaleCount(db);
}
export const scalePeopleCount = () => scaleCount(load());

export function resetLocalData() {
  try {
    for (const key of Object.keys(localStorage)) if (key === DB_KEY || key.startsWith('tp.local.resume.')) localStorage.removeItem(key);
  } catch { /* ignore */ }
  emit({ kind: 'changed', profileIds: 'all', topic: 'reset' });
}

// ------------------------------------------------------------------ helpers

const nowIso = () => new Date().toISOString();
const catalogOf = (db: Db) => new SkillCatalog(db.skills);
const names = (db: Db, ids: number[]) => { const c = catalogOf(db); return ids.map(id => c.name(id)); };
const freeHours = (p: DbProfile) => Math.max(40 - p.hoursBooked, 0);

const when = (iso: string) => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
  .format(new Date(iso));
const dayMonthYear = (date: string | null) => date
  ? new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date)) : 'soon';

/** Unknown names are added to the taxonomy under "Other", so a new technology never blocks a save. */
function resolveOrCreate(db: Db, raw: string[]): number[] {
  const catalog = catalogOf(db);
  const ids: number[] = [];
  for (const text of raw.map(s => s.trim()).filter(Boolean)) {
    const found = catalog.resolve(text);
    if (found) { ids.push(found.id); continue; }
    const slug = normalise(text).replace(/[^a-z0-9+#.]+/g, '-');
    let s = db.skills.find(x => x.slug === slug);
    if (!s) {
      s = { id: Math.max(0, ...db.skills.map(x => x.id)) + 1, slug, name: text, category: 'Other', aliases: [normalise(text)] };
      db.skills.push(s);
    }
    ids.push(s.id);
  }
  return [...new Set(ids)];
}

function me(db: Db, req: HttpRequest<unknown>): DbProfile {
  const email = req.headers.get('X-Demo-Email');
  const p = email ? db.profiles.find(x => x.email.toLowerCase() === email.toLowerCase()) : undefined;
  if (!p) throw new HttpFail(401, { error: 'Sign in again.' });
  if (!p.active) throw new HttpFail(401, { error: 'This account is turned off.' });
  return p;
}
function requireAdmin(p: DbProfile) {
  if (p.role !== 'admin') throw new HttpFail(403, { error: 'Admins only.' });
}
function requireSales(p: DbProfile) {
  if (p.role !== 'sales' && p.role !== 'manager' && p.role !== 'admin') throw new HttpFail(403, { error: 'Sales only.' });
}

function profileDto(db: Db, p: DbProfile): Profile {
  return {
    id: p.id, email: p.email, fullName: p.fullName, role: p.role, title: p.title, yearsExperience: p.yearsExperience, location: p.location,
    currentProject: p.currentProject, projectRole: p.projectRole, hoursBooked: p.hoursBooked, freeHours: freeHours(p), openToWork: p.openToWork,
    notifyInApp: p.notifyInApp, notifyEmail: p.notifyEmail, resumeFileName: p.resumeFileName, resumeUpdatedAt: p.resumeUpdatedAt,
    avatarHue: p.avatarHue, skills: names(db, p.has), learning: names(db, p.learning), updatedAt: p.updatedAt,
    projectEndDate: p.projectEndDate, availableSince: p.availableSince, managerId: p.managerId ?? null, projectId: p.projectId ?? null, requestedRole: p.requestedRole ?? null,
  };
}
const noShowsOf = (db: Db, profileId: string) =>
  db.interviews.reduce((n, i) => n + i.participants.filter(x => x.profileId === profileId && x.attendance === 'no_show').length, 0);
/** Keeps availableSince in step with booked hours. */
function trackAvailability(p: DbProfile) {
  if (freeHours(p) === 0) p.availableSince = null;
  else p.availableSince ??= nowIso();
}
function poolDto(db: Db, p: DbProfile): PoolEntry {
  return {
    profileId: p.id, name: p.fullName, title: p.title, yearsExperience: p.yearsExperience, currentProject: p.currentProject, avatarHue: p.avatarHue,
    hoursBooked: p.hoursBooked, freeHours: freeHours(p), openToWork: p.openToWork, skills: names(db, p.has), learning: names(db, p.learning),
    updatedAt: p.updatedAt, hasResume: !!p.resumeFileName, projectEndDate: p.projectEndDate, availableSince: p.availableSince,
    noShows: noShowsOf(db, p.id), interviewsAppeared: appearedOf(db, p.id), upcomingInterviews: upcomingOf(db, p.id), approval: latestApproval(db, p.id),
  };
}
function notificationDto(db: Db, n: DbNotification): AppNotification {
  return {
    id: n.id, type: n.type, title: n.title, body: n.body, requirementId: n.requirementId, interviewId: n.interviewId,
    from: db.profiles.find(p => p.id === n.senderId)?.fullName ?? null, read: n.readAt !== null, createdAt: n.createdAt,
  };
}
function interviewDto(db: Db, i: DbInterview): Interview {
  const r = db.requirements.find(x => x.id === i.requirementId);
  return {
    id: i.id, requirementId: i.requirementId, title: i.title, requirementTitle: r?.title ?? '', client: clientName(db, r?.clientId ?? null),
    mode: i.mode, startsAt: i.startsAt, durationMinutes: i.durationMinutes, status: i.status, previousStartsAt: i.previousStartsAt, meetingUrl: i.meetingUrl,
    participants: i.participants.map(pt => participantDto(db, pt)), round: i.round,
  };
}
function participantDto(db: Db, pt: DbParticipant): Participant {
  const p = db.profiles.find(x => x.id === pt.profileId);
  return {
    profileId: pt.profileId, name: p?.fullName ?? '', avatarHue: p?.avatarHue ?? '#D4DBFF', attendance: pt.attendance, outcome: pt.outcome,
    rsvp: pt.rsvp, rsvpReason: pt.rsvpReason, techRating: pt.techRating, commRating: pt.commRating, outcomeReason: pt.outcomeReason, feedbackAt: pt.feedbackAt,
  };
}
/** What a candidate may see: their own result, never ratings or reasons; one-to-one interviews list only them. */
function forCandidate(dto: Interview, myId: string): Interview {
  return {
    ...dto,
    participants: dto.participants
      .filter(p => dto.mode !== 'individual' || p.profileId === myId)
      .map(p => ({
        ...p, techRating: null, commRating: null, outcomeReason: null,
        outcome: p.profileId === myId ? p.outcome : 'pending', rsvpReason: p.profileId === myId ? p.rsvpReason : null,
      })),
  };
}
const clientName = (db: Db, id: string | null) => (id ? db.clients.find(c => c.id === id)?.name ?? null : null);

function requirementDto(db: Db, r: DbRequirement, topScore: number | null): Requirement {
  return {
    id: r.id, title: r.title, shortTitle: r.shortTitle, client: clientName(db, r.clientId), description: r.description, minExperience: r.minExperience,
    hoursNeeded: r.hoursNeeded, startDate: r.startDate, status: r.status, autoNotify: r.autoNotify, learningCredit: r.learningCredit,
    must: names(db, r.must), nice: names(db, r.nice), fromJd: names(db, r.fromJd),
    postedBy: db.profiles.find(p => p.id === r.createdBy)?.fullName ?? null, createdAt: r.createdAt, topScore,
    notified: db.notifications.some(n => n.requirementId === r.id && n.type === 'match'),
    interviewsScheduled: db.interviews.some(i => i.requirementId === r.id && i.status !== 'cancelled'),
    shortlistCount: db.shortlists.filter(s => s.requirementId === r.id && (s.stage === 'shortlisted' || s.stage === 'interview')).length,
    closedReason: r.closedReason, closedAt: r.closedAt,
  };
}

const candidateInput = (p: DbProfile): CandidateInput => ({
  id: p.id, name: p.fullName, has: new Set(p.has), learning: new Set(p.learning), yearsExperience: p.yearsExperience,
  hoursBooked: p.hoursBooked, openToWork: p.openToWork,
});
const requirementInput = (r: DbRequirement, learningCredit?: boolean): RequirementInput => ({
  must: r.must, nice: r.nice, minExperience: r.minExperience, hoursNeeded: r.hoursNeeded, learningCredit: learningCredit ?? r.learningCredit,
});
const candidatesOf = (db: Db) => db.profiles.filter(p => p.role === 'candidate' && p.active);
const rankFor = (db: Db, r: DbRequirement, learningCredit?: boolean) => rank(candidatesOf(db).map(candidateInput), requirementInput(r, learningCredit));

function send(db: Db, to: string[], type: NotificationType, title: string, body: string, requirementId: string | null, interviewId: string | null,
  sender: DbProfile | null, live = true): number {
  let sent = 0;
  for (const profileId of [...new Set(to)]) {
    const target = db.profiles.find(p => p.id === profileId);
    if (!target || !target.active) continue;
    const n: DbNotification = { id: newId(), profileId, type, title, body, requirementId, interviewId, senderId: sender?.id ?? null, readAt: null, createdAt: nowIso() };
    db.notifications.push(n);
    sent++;
    if (live && target.notifyInApp) emit({ kind: 'notification', profileId, notification: notificationDto(db, n) });
  }
  return sent;
}
const log = (db: Db, actorId: string | null, requirementId: string | null, message: string) =>
  db.activity.push({ actorId, requirementId, message, createdAt: nowIso() });

function autoNotify(db: Db, r: DbRequirement, ranked: MatchResult[], sender: DbProfile | null, live = true): number {
  const already = new Set(db.notifications.filter(n => n.requirementId === r.id && n.type === 'match').map(n => n.profileId));
  const targets = selectForAutoNotify(ranked).map(m => m.profileId).filter(id => !already.has(id));
  if (targets.length === 0) return 0;
  const client = clientName(db, r.clientId);
  send(db, targets, 'match', 'You might want to check this',
    `${r.title}${client ? ` for ${client}` : ''} matches your skills and free hours. Starts ${dayMonthYear(r.startDate)}, ${r.hoursNeeded} h/week.`,
    r.id, null, sender, live);
  log(db, sender?.id ?? null, r.id, `Top ${targets.length} profiles auto-notified for ${r.title}`);
  return targets.length;
}

function matchDto(db: Db, m: MatchResult, r: DbRequirement): Match {
  const p = db.profiles.find(x => x.id === m.profileId)!;
  const o = MATCHING;
  return {
    rank: m.rank, profileId: p.id, name: p.fullName, title: p.title, yearsExperience: p.yearsExperience, currentProject: p.currentProject,
    avatarHue: p.avatarHue, total: m.total,
    params: [
      { label: 'Must-have skills', value: `${m.mustHit.length}/${r.must.length}`, ratio: m.mustRatio, points: m.mustScore, max: o.mustWeight },
      { label: 'Nice-to-have', value: `${m.niceHit.length}/${r.nice.length}`, ratio: m.niceRatio, points: m.niceScore, max: o.niceWeight },
      { label: 'Experience', value: `${p.yearsExperience} yrs`, ratio: m.experienceRatio, points: m.experienceScore, max: o.experienceWeight },
      { label: 'Bandwidth', value: `${m.freeHours} h free`, ratio: m.bandwidthRatio, points: m.bandwidthScore, max: o.bandwidthWeight },
    ],
    mustHit: names(db, m.mustHit), niceHit: names(db, m.niceHit), learning: names(db, m.learningHit), missing: names(db, m.missing),
    freeHours: m.freeHours,
    shortlisted: db.shortlists.some(s => s.requirementId === r.id && s.profileId === p.id && s.stage !== 'released'),
    notified: db.notifications.some(n => n.requirementId === r.id && n.profileId === p.id && (n.type === 'match' || n.type === 'note')),
    interested: db.interests.some(i => i.requirementId === r.id && i.profileId === p.id),
    projectEndDate: p.projectEndDate, availableSince: p.availableSince,
  };
}

// ------------------------------------------------------------------ phase 2: lifecycle, pipeline, allocation, reports, exports

function validateRequirement(b: Body) {
  const title = String(b['title'] ?? '').trim();
  const must = ((b['mustSkills'] as string[] | undefined) ?? []).filter(s => s?.trim());
  const hours = Number(b['hoursNeeded']);
  if (!title) throw invalid('title', 'Add a role title.');
  if (must.length === 0) throw invalid('mustSkills', 'Add at least one must-have skill.');
  if (!(hours >= 1 && hours <= 40)) throw invalid('hoursNeeded', 'Hours per week must be between 1 and 40.');
  return { title, must, hours };
}

function findOrCreateClient(db: Db, raw: unknown): string | null {
  const name = String(raw ?? '').trim();
  if (!name) return null;
  let c = db.clients.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!c) { c = { id: newId(), name, location: null }; db.clients.push(c); }
  return c.id;
}

/** Moves people to a pipeline stage, adding them to the shortlist if needed. Joined people stay joined. */
function moveStage(db: Db, requirementId: string, profileIds: string[], stage: Stage, actorId: string) {
  const now = nowIso();
  for (const id of new Set(profileIds)) {
    const row = db.shortlists.find(s => s.requirementId === requirementId && s.profileId === id);
    if (!row) db.shortlists.push({ requirementId, profileId: id, addedBy: actorId, createdAt: now, stage, stageChangedAt: now });
    else if (row.stage !== stage && row.stage !== 'joined') { row.stage = stage; row.stageChangedAt = now; }
  }
}

function findClashes(db: Db, profileIds: string[], startsAt: string, minutes: number, ignore: string | null) {
  const start = new Date(startsAt).getTime(), end = start + minutes * 60_000;
  return db.interviews
    .filter(i => i.status !== 'cancelled' && i.id !== ignore)
    .flatMap(i => i.participants.filter(p => profileIds.includes(p.profileId) && p.rsvp !== 'declined').map(p => ({ i, p })))
    .filter(({ i }) => overlaps(start, end, new Date(i.startsAt).getTime(), new Date(i.startsAt).getTime() + i.durationMinutes * 60_000))
    .map(({ i, p }) => ({
      profileId: p.profileId, name: db.profiles.find(x => x.id === p.profileId)?.fullName ?? '', interviewId: i.id, title: i.title,
      startsAt: i.startsAt, durationMinutes: i.durationMinutes,
    }));
}

/**
 * "Now available": after a candidate frees up hours, switches on "open to new projects" or adds skills, tell the owner
 * of each open requirement where they now rank in the top 3 (score 60+). Once a week per person per role; skips people
 * already in that pipeline. Mirrors AvailabilityService.
 */
function availabilityCheck(db: Db, person: DbProfile) {
  if (!person.openToWork || freeHours(person) === 0) return;
  const weekAgo = Date.now() - 7 * 86_400_000;
  for (const r of db.requirements.filter(x => x.status === 'open' && x.createdBy)) {
    if (db.shortlists.some(s => s.requirementId === r.id && s.profileId === person.id)) continue;
    const alert = db.availabilityAlerts.find(a => a.requirementId === r.id && a.profileId === person.id);
    if (alert && new Date(alert.alertedAt).getTime() > weekAgo) continue;
    const mine = rankFor(db, r).find(x => x.profileId === person.id);
    if (!mine || mine.rank > MATCHING.autoNotifyTopN || mine.total < MATCHING.autoNotifyMinScore) continue;
    if (alert) alert.alertedAt = nowIso();
    else db.availabilityAlerts.push({ requirementId: r.id, profileId: person.id, alertedAt: nowIso() });
    send(db, [r.createdBy!], 'available', `${person.fullName} is now a ${mine.total}% match`,
      `${r.title}: ${person.fullName} has ${mine.freeHours} h free and ranks #${mine.rank}.`, r.id, null, null);
  }
}

let lastJobsRun = 0;
/**
 * The ReminderWorker jobs, run at most once a minute whenever local data is read: interview reminders 24 h and 1 h
 * before, "feedback due" for Sales, and the 60-day profile nudge. (Email and the Monday summary need the API.)
 */
function runJobs(db: Db) {
  const now = Date.now();
  if (now - lastJobsRun < 60_000) return;
  lastJobsRun = now;
  let changed = false;
  for (const iv of db.interviews.filter(i => i.status === 'scheduled' || i.status === 'rescheduled')) {
    const start = new Date(iv.startsAt).getTime();
    const r = db.requirements.find(x => x.id === iv.requirementId);
    if (start > now && start <= now + 24 * 3_600_000 && (!iv.reminded24hAt || (!iv.reminded1hAt && start <= now + 3_600_000))) {
      const oneHour = start <= now + 3_600_000;
      const people = iv.participants.filter(p => p.rsvp !== 'declined').map(p => p.profileId);
      if (iv.createdBy) people.push(iv.createdBy);
      send(db, people, 'reminder', `${oneHour ? 'Interview in 1 hour' : 'Interview tomorrow'}: ${r?.title ?? iv.title}`,
        `${when(iv.startsAt)}, ${iv.durationMinutes} min, round ${iv.round}.`, iv.requirementId, iv.id, null);
      if (oneHour) { iv.reminded1hAt = nowIso(); iv.reminded24hAt ??= nowIso(); } else iv.reminded24hAt = nowIso();
      changed = true;
    }
    const pending = iv.participants.filter(p => p.outcome === 'pending' && p.attendance !== 'no_show' && p.rsvp !== 'declined');
    if (iv.createdBy && pending.length && start + (iv.durationMinutes + 30) * 60_000 < now
        && !db.notifications.some(n => n.interviewId === iv.id && n.type === 'reminder' && n.title.startsWith('Feedback due'))) {
      send(db, [iv.createdBy], 'reminder', `Feedback due: ${r?.title ?? iv.title}`,
        `Record attendance and the result for ${pending.length} ${pending.length === 1 ? 'person' : 'people'} (round ${iv.round}).`, iv.requirementId, iv.id, null);
      changed = true;
    }
  }
  for (const p of db.profiles.filter(x => x.role === 'candidate' && x.active && new Date(x.updatedAt).getTime() < now - 60 * 86_400_000
    && (!x.lastNudgedAt || new Date(x.lastNudgedAt).getTime() < now - 30 * 86_400_000))) {
    send(db, [p.id], 'nudge', 'Is your profile up to date?',
      "Your profile hasn't changed in 2 months. Check your skills, booked hours and project end date so Sales sees the right picture.", null, null, null);
    p.lastNudgedAt = nowIso();
    changed = true;
  }
  if (changed) save(db);
}

function salesRoutes(db: Db, req: HttpRequest<unknown>, path: string, self: DbProfile): unknown {
  const m = req.method;
  const b = (req.body ?? {}) as Body;
  const q = (k: string) => req.params.get(k);
  let seg: RegExpMatchArray | null;

  // Edit: same fields as posting. Re-ranks and notifies anyone newly in the top 3 (once per person).
  if ((seg = path.match(/^\/api\/requirements\/([^/]+)$/)) && m === 'PUT') {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    if (r.status === 'closed') throw bad('Reopen the requirement before editing it.');
    const { title, must, hours } = validateRequirement(b);
    r.title = title;
    r.shortTitle = String(b['shortTitle'] ?? '').trim() || (title.length <= 28 ? title : `${title.slice(0, 28).trimEnd()}…`);
    r.clientId = findOrCreateClient(db, b['clientName']);
    r.description = String(b['description'] ?? '').trim();
    r.minExperience = Number(b['minExperience'] ?? 0) || 0;
    r.hoursNeeded = Math.round(hours);
    r.startDate = (b['startDate'] as string | null) || null;
    r.autoNotify = b['autoNotify'] !== false;
    r.learningCredit = b['learningCredit'] !== false;
    const mustIds = resolveOrCreate(db, must);
    const niceIds = resolveOrCreate(db, (b['niceSkills'] as string[] | undefined) ?? []).filter(id => !mustIds.includes(id));
    const fromJd = catalogOf(db).extract(r.description).map(s => s.id).filter(id => !mustIds.includes(id) && !niceIds.includes(id));
    r.must = mustIds;
    r.nice = [...niceIds, ...fromJd];
    r.fromJd = fromJd;
    log(db, self.id, r.id, `Requirement edited: ${r.title}`);
    const ranked = rankFor(db, r);
    const notified = r.autoNotify && r.status === 'open' ? autoNotify(db, r, ranked, self) : 0;
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'requirements' });
    return { requirement: requirementDto(db, r, ranked[0]?.total ?? null), ranked: ranked.length, notified };
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/close$/)) && m === 'POST') {
    const reason = b['reason'];
    if (reason !== 'filled' && reason !== 'cancelled' && reason !== 'no_candidates') throw bad('Reason must be filled, cancelled or no_candidates.');
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    const now = nowIso();
    r.status = 'closed';
    r.closedReason = reason;
    r.closedAt = now;
    const release = db.shortlists.filter(s => s.requirementId === r.id && (s.stage === 'shortlisted' || s.stage === 'interview'));
    for (const s of release) { s.stage = 'released'; s.stageChangedAt = now; }
    for (const iv of db.interviews.filter(i => i.requirementId === r.id)) {
      for (const p of iv.participants.filter(x => x.outcome === 'pending')) { p.outcome = 'rejected'; p.outcomeReason = 'role_closed'; p.feedbackAt = now; }
      if (new Date(iv.startsAt).getTime() > Date.now() && iv.status !== 'cancelled') { iv.status = 'cancelled'; iv.icalSequence++; }
    }
    log(db, self.id, r.id, `Requirement closed (${reason.replace(/_/g, ' ')}): ${r.title}`);
    if (release.length) send(db, release.map(s => s.profileId), 'closed', `${r.title} is now closed`,
      "Thanks for your time on this one. You're back in the pool for new roles.", r.id, null, self);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'requirements' });
    return { released: release.length };
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/reopen$/)) && m === 'POST') {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    if (r.status !== 'closed') return undefined;
    r.status = 'open';
    r.closedReason = null;
    r.closedAt = null;
    log(db, self.id, r.id, `Requirement reopened: ${r.title}`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'requirements' });
    return undefined;
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/pipeline$/)) && m === 'GET') {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    const scores = new Map(rankFor(db, r).map(x => [x.profileId, x.total]));
    return db.shortlists.filter(s => s.requirementId === r.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(s => {
      const p = db.profiles.find(x => x.id === s.profileId)!;
      const last = db.interviews.filter(i => i.requirementId === r.id && i.status !== 'cancelled')
        .flatMap(i => i.participants.filter(x => x.profileId === s.profileId).map(x => ({ i, x })))
        .sort((a, b) => b.i.round - a.i.round || b.i.startsAt.localeCompare(a.i.startsAt))[0];
      return {
        profileId: p.id, name: p.fullName, title: p.title, avatarHue: p.avatarHue, stage: s.stage, stageChangedAt: s.stageChangedAt,
        score: scores.get(p.id) ?? null, freeHours: freeHours(p), rsvp: last?.x.rsvp ?? null, lastOutcome: last?.x.outcome ?? null,
        round: last?.i.round ?? null, techRating: last?.x.techRating ?? null, commRating: last?.x.commRating ?? null,
        hasResume: db.resumes.some(x => x.profileId === p.id && x.requirementId === r.id),
        resumeScore: (() => { const x = findResume(db, p.id, r.id); const t = x && resumeTarget(db, r.id); return x && t ? coverage(normaliseResume(x.data), t).score : null; })(),
      };
    });
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/pipeline\/([^/]+)$/)) && m === 'PUT') {
    const stage = b['stage'] as Stage;
    if (!['shortlisted', 'interview', 'selected', 'released'].includes(stage)) throw bad('Move to shortlisted, interview, selected or released. Use Allocate to mark someone as joined.');
    const s = db.shortlists.find(x => x.requirementId === seg![1] && x.profileId === seg![2]);
    if (!s) throw notFound();
    if (s.stage === stage) return undefined;
    s.stage = stage;
    s.stageChangedAt = nowIso();
    log(db, self.id, s.requirementId, `${db.profiles.find(p => p.id === s.profileId)?.fullName} moved to ${stage}`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'shortlist' });
    return undefined;
  }

  // Selected → joined: records the allocation, books the hours, sets the current project.
  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/allocate$/)) && m === 'POST') {
    const r = db.requirements.find(x => x.id === seg![1]);
    const person = db.profiles.find(x => x.id === b['profileId']);
    if (!r || !person) throw notFound();
    const hours = Number(b['hoursPerWeek']), start = String(b['startDate'] ?? ''), end = (b['endDate'] as string | null) || null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw invalid('startDate', 'Pick a start date.');
    if (!(hours >= 1 && hours <= 40)) throw invalid('hoursPerWeek', 'Hours per week must be between 1 and 40.');
    if (end && end < start) throw invalid('endDate', 'End date must be after the start date.');
    if (person.hoursBooked + hours > 40) throw invalid('hoursPerWeek', `${person.fullName} only has ${freeHours(person)} h free.`);
    const row = db.shortlists.find(s => s.requirementId === r.id && s.profileId === person.id);
    if (!row || row.stage !== 'selected') throw bad('Only selected people can be allocated.');
    const client = clientName(db, r.clientId);
    const project = client ? `${r.title} (${client})` : r.title;
    const now = nowIso();
    db.allocations.push({ id: newId(), profileId: person.id, requirementId: r.id, project, hoursPerWeek: hours, startDate: start, endDate: end, createdBy: self.id, createdAt: now });
    person.hoursBooked += hours;
    person.currentProject = project;
    person.projectRole = r.shortTitle;
    if (end) person.projectEndDate = end;
    trackAvailability(person);
    person.updatedAt = now;
    row.stage = 'joined';
    row.stageChangedAt = now;
    const fmt = (d: string) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d));
    send(db, [person.id], 'result', `You're allocated to ${r.title}`,
      `Starts ${fmt(start)}, ${hours} h/week${end ? `, until ${fmt(end)}` : ''}. Your booked hours are updated.`, r.id, null, self);
    log(db, self.id, r.id, `${person.fullName} joined from ${fmt(start)} (${hours} h/week)`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return { id: newId(), project, hoursPerWeek: hours, startDate: start, endDate: end, createdAt: now };
  }

  if (path === '/api/interviews/clashes' && m === 'GET') {
    const ids = (q('profileIds') ?? '').split(',').filter(Boolean);
    return findClashes(db, ids, q('startsAt') ?? '', Number(q('durationMinutes') ?? 45), q('ignoreInterviewId'));
  }

  if (path === '/api/interviews/feedback-due' && m === 'GET') {
    const now = Date.now();
    return db.interviews
      .filter(i => i.status !== 'cancelled' && new Date(i.startsAt).getTime() + i.durationMinutes * 60_000 < now
        && i.participants.some(p => p.outcome === 'pending' && p.rsvp !== 'declined'))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 50)
      .map(i => ({
        interviewId: i.id, requirementId: i.requirementId, requirementTitle: db.requirements.find(r => r.id === i.requirementId)?.title ?? '',
        startsAt: i.startsAt, round: i.round,
        pending: i.participants.filter(p => p.outcome === 'pending' && p.rsvp !== 'declined').map(p => participantDto(db, p)),
      }));
  }

  if ((seg = path.match(/^\/api\/profiles\/([^/]+)\/portfolio$/)) && m === 'GET') return portfolio(db, seg[1], true, { profileDto, noShowsOf });
  if (path === '/api/reports' && m === 'GET') return report(db, q('period') ?? '90d');

  if (path === '/api/exports/pool.csv' && m === 'GET') {
    const now = Date.now();
    const rows = candidatesOf(db).sort((a, b) => a.fullName.localeCompare(b.fullName)).map(p => [
      p.fullName, p.email, p.title, p.yearsExperience, p.location, names(db, p.has).sort().join('; '), names(db, p.learning).sort().join('; '),
      p.hoursBooked, freeHours(p), p.currentProject, p.projectEndDate,
      p.availableSince ? Math.floor((now - new Date(p.availableSince).getTime()) / 86_400_000) : null,
      p.openToWork ? 'Yes' : 'No', noShowsOf(db, p.id), p.resumeFileName ? 'Yes' : 'No', p.updatedAt,
    ]);
    return new Blob([buildCsv(['Name', 'Email', 'Title', 'Years', 'Location', 'Skills', 'Learning', 'Booked h/week', 'Free h/week', 'Current project',
      'Project ends', 'Available for (days)', 'Open to new projects', 'No-shows', 'Resume', 'Profile updated'], rows)], { type: 'text/csv' });
  }
  if (path === '/api/exports/pipeline.csv' && m === 'GET') {
    const rows = db.shortlists.map(s => {
      const r = db.requirements.find(x => x.id === s.requirementId), p = db.profiles.find(x => x.id === s.profileId);
      return [r?.title, clientName(db, r?.clientId ?? null), r?.status, p?.fullName, s.stage, s.stageChangedAt, s.createdAt];
    }).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[3]).localeCompare(String(b[3])));
    return new Blob([buildCsv(['Requirement', 'Client', 'Requirement status', 'Person', 'Stage', 'Stage since', 'Shortlisted on'], rows)], { type: 'text/csv' });
  }
  if (path === '/api/exports/interviews.csv' && m === 'GET') {
    const since = sinceFor(q('period') ?? '90d');
    const rows = db.interviews.filter(i => new Date(i.startsAt).getTime() >= since).sort((a, b) => b.startsAt.localeCompare(a.startsAt)).flatMap(i => {
      const r = db.requirements.find(x => x.id === i.requirementId);
      return i.participants.map(p => [i.startsAt, r?.title, clientName(db, r?.clientId ?? null), i.round, i.mode, i.status,
        db.profiles.find(x => x.id === p.profileId)?.fullName, p.rsvp, p.attendance, p.outcome, p.outcomeReason, p.techRating, p.commRating]);
    });
    return new Blob([buildCsv(['Date', 'Requirement', 'Client', 'Round', 'Mode', 'Interview status', 'Person', 'Response', 'Attendance', 'Outcome', 'Reason',
      'Technical (1-5)', 'Communication (1-5)'], rows)], { type: 'text/csv' });
  }
  return NO_MATCH;
}

// ------------------------------------------------------------------ resume text

/** Best-effort text from an uploaded file: plain text as is; PDF and DOCX by pulling readable runs out of the bytes. */
async function resumeText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.txt')) return file.text();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith('.docx')) return docxText(bytes);
  // PDF: uncompressed text runs. Compressed PDFs yield little; the real API parses them fully.
  const latin = new TextDecoder('latin1').decode(bytes);
  return [...latin.matchAll(/\(([^()]{2,200})\)\s*T[jJ]/g)].map(m => m[1]).join(' ') + ' ' + file.name.replace(/[_.-]+/g, ' ');
}

/** DOCX is a zip; word/document.xml is usually deflated, which the browser can inflate natively. */
async function docxText(bytes: Uint8Array): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i + 30 < bytes.length; i++) {
    if (view.getUint32(i, true) !== 0x04034b50) continue;
    const method = view.getUint16(i + 8, true);
    const size = view.getUint32(i + 18, true);
    const nameLen = view.getUint16(i + 26, true);
    const extraLen = view.getUint16(i + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(i + 30, i + 30 + nameLen));
    const start = i + 30 + nameLen + extraLen;
    if (name !== 'word/document.xml' || size === 0) continue;
    const data = bytes.subarray(start, start + size);
    try {
      const xml = method === 0 ? new TextDecoder().decode(data)
        : await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      return xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, ' ');
    } catch { return ''; }
  }
  return '';
}

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(fr.result as string);
  fr.onerror = () => reject(fr.error);
  fr.readAsDataURL(file);
});

// ------------------------------------------------------------------ accounts (used by AuthService in local mode)

export async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(`talentpool:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const HUES = ['#D4DBFF', '#E6E9FB', '#FFEDA9', '#F1EBFF'];

/** Changes a local account's password after checking the current one. */
export async function localChangePassword(email: string, current: string, next: string): Promise<void> {
  const db = load();
  const p = db.profiles.find(x => x.email.toLowerCase() === email.toLowerCase());
  if (!p || !p.passwordHash || p.passwordHash !== await hashPassword(current)) throw new Error('Your current password is not right.');
  const weak = passwordError(next, { email: p.email, name: p.fullName });
  if (weak) throw new Error(weak);
  p.passwordHash = await hashPassword(next);
  save(db);
}

export async function localRegister(input: { fullName: string; email: string; password: string; role: 'candidate' | 'sales' | 'manager'; skills: string[] }): Promise<void> {
  const email = input.email.trim().toLowerCase();
  const problem = nameError(input.fullName) ?? emailError(email) ?? passwordError(input.password, { email, name: input.fullName });
  if (problem) throw new Error(problem);
  const db = load();
  if (db.profiles.some(p => p.email.toLowerCase() === email)) throw new Error('An account with this email already exists. Sign in instead.');
  const at = nowIso();
  db.profiles.push({
    id: newId(), email, fullName: input.fullName.trim(), role: 'candidate', requestedRole: input.role === 'candidate' ? null : input.role, title: null, yearsExperience: 0, location: null,
    currentProject: null, projectRole: null, hoursBooked: 0, openToWork: true, notifyInApp: true, notifyEmail: false,
    resumeFileName: null, resumeUpdatedAt: null, avatarHue: HUES[db.profiles.length % HUES.length],
    has: input.role === 'candidate' ? resolveOrCreate(db, input.skills) : [], learning: [], createdAt: at, updatedAt: at,
    passwordHash: await hashPassword(input.password),
    projectEndDate: null, availableSince: at, active: true, lastNudgedAt: null,
  });
  save(db);
  emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
}

/** Every account needs its password; the demo people use TEST_PASSWORD. */
export async function localSignIn(email: string, password: string): Promise<void> {
  const db = load();
  const p = db.profiles.find(x => x.email.toLowerCase() === email.trim().toLowerCase());
  if (!p) {
    throw new Error('Wrong email or password.');
  }
  if (!p.passwordHash || p.passwordHash !== await hashPassword(password)) throw new Error('Wrong email or password.');
}

// ------------------------------------------------------------------ request handling

export async function handleLocal(req: HttpRequest<unknown>, path: string): Promise<HttpResponse<unknown>> {
  try {
    const body = await route(req, path);
    return new HttpResponse({ status: body === undefined ? 204 : 200, body: body ?? null, url: req.urlWithParams });
  } catch (e) {
    if (e instanceof HttpFail || isFail(e)) throw new HttpErrorResponse({ status: e.status, error: e.body, url: req.urlWithParams, statusText: 'Local' });
    throw new HttpErrorResponse({ status: 500, error: { error: (e as Error)?.message ?? 'Local data error.' }, url: req.urlWithParams });
  }
}

type Body = Record<string, unknown>;

async function route(req: HttpRequest<unknown>, path: string): Promise<unknown> {
  const db = load();
  const m = req.method;
  const b = (req.body ?? {}) as Body;
  const q = (k: string) => req.params.get(k);
  let seg: RegExpMatchArray | null;

  // ---------------------------------------------------------------- public
  if (m === 'GET' && path === '/health') return { status: 'ok', source: 'local' };
  if (m === 'GET' && path === '/api/skills') return [...db.skills].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
    .map(s => ({ id: s.id, slug: s.slug, name: s.name, category: s.category }));
  if (m === 'GET' && path === '/api/demo/accounts') return db.profiles.filter(p => p.email.endsWith('@demo.55'))
    .sort((a, b) => a.role.localeCompare(b.role) || a.fullName.localeCompare(b.fullName)).slice(0, 20)
    .map(p => ({ email: p.email, fullName: p.fullName, role: p.role, title: p.title }));

  // One-tap approval links work without signing in (the token says who is answering).
  if (path.startsWith('/api/approval-links/')) {
    const answered = approvalLinkRoutes(db, req, path, { save, emit, send, log });
    if (answered !== NO_MATCH) return answered;
  }

  const self = me(db, req);

  // ---------------------------------------------------------------- me
  if (path === '/api/me' && m === 'GET') return profileDto(db, self);

  if (path === '/api/me/profile' && m === 'PUT') {
    const freeBefore = freeHours(self), openBefore = self.openToWork, skillsBefore = new Set(self.has);
    const hours = b['hoursBooked'];
    if (typeof hours === 'number' && (hours < 0 || hours > 40)) throw invalid('hoursBooked', 'Must be between 0 and 40.');
    if (typeof b['fullName'] === 'string' && (b['fullName'] as string).trim().length > 100) throw invalid('fullName', 'Use at most 100 characters.');
    for (const k of ['title', 'location', 'currentProject', 'projectRole'])
      if (typeof b[k] === 'string' && (b[k] as string).trim().length > 200) throw invalid(k, 'Use at most 200 characters.');
    if ((Array.isArray(b['skills']) && (b['skills'] as unknown[]).length > 60) || (Array.isArray(b['learning']) && (b['learning'] as unknown[]).length > 60)) throw invalid('skills', 'Use at most 60 skills.');
    if (typeof b['yearsExperience'] === 'number' && ((b['yearsExperience'] as number) < 0 || (b['yearsExperience'] as number) > 50)) throw invalid('yearsExperience', 'Must be between 0 and 50.');
    const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : undefined);
    if (str('fullName')) self.fullName = str('fullName')!;
    if (str('title') !== undefined) self.title = str('title')!;
    if (typeof b['yearsExperience'] === 'number') self.yearsExperience = Math.min(Math.max(b['yearsExperience'] as number, 0), 50);
    if (str('location') !== undefined) self.location = str('location')!;
    if (str('currentProject') !== undefined) self.currentProject = str('currentProject')!;
    if (str('projectRole') !== undefined) self.projectRole = str('projectRole')!;
    if (typeof hours === 'number') self.hoursBooked = Math.round(hours);
    if (typeof b['openToWork'] === 'boolean') self.openToWork = b['openToWork'] as boolean;
    if (typeof b['notifyInApp'] === 'boolean') self.notifyInApp = b['notifyInApp'] as boolean;
    if (typeof b['notifyEmail'] === 'boolean') self.notifyEmail = b['notifyEmail'] as boolean;
    const end = b['projectEndDate'];
    if (typeof end === 'string') {
      if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw invalid('projectEndDate', 'Use a valid date.');
      self.projectEndDate = end || null;
    }
    const linkError = applyLinks(db, self, b['managerId'], b['projectId'], b['newProjectName'], self.id);
    if (linkError) throw invalid('projectId', linkError);
    if (Array.isArray(b['skills'])) self.has = resolveOrCreate(db, b['skills'] as string[]);
    if (Array.isArray(b['learning'])) self.learning = resolveOrCreate(db, b['learning'] as string[]);
    if (Array.isArray(b['skills']) || Array.isArray(b['learning'])) self.learning = self.learning.filter(id => !self.has.includes(id));
    self.updatedAt = nowIso();
    trackAvailability(self);
    // More free hours, back open to work, or new skills: tell Sales if this person now fits an open role.
    if (self.role === 'candidate' && (freeHours(self) > freeBefore || (self.openToWork && !openBefore) || self.has.some(id => !skillsBefore.has(id)))) {
      availabilityCheck(db, self);
    }
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return profileDto(db, self);
  }

  if (path === '/api/me/resume' && m === 'POST') {
    const file = (req.body as FormData | null)?.get?.('file');
    if (!(file instanceof File) || file.size === 0 || file.size > 5 * 1024 * 1024) throw bad('The file must be between 1 byte and 5 MB.');
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) throw bad('Upload a PDF, DOCX or TXT file.');
    const text = await resumeText(file);
    const found = catalogOf(db).extract(text);
    const years = extractYears(text);
    try { localStorage.setItem(RESUME_KEY(self.id), await readAsDataUrl(file)); } catch { /* too big to keep: the name is still saved */ }
    self.resumeFileName = file.name;
    self.resumeUpdatedAt = nowIso();
    if (years !== null && self.yearsExperience === 0) self.yearsExperience = years;
    const added = found.filter(f => !self.has.includes(f.id) && !self.learning.includes(f.id));
    self.has.push(...added.map(f => f.id));
    self.updatedAt = nowIso();
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return { fileName: file.name, skillsFound: found.map(f => f.name), skillsAdded: added.map(f => f.name), yearsDetected: years, profile: profileDto(db, self) };
  }

  // The Atlas assistant needs the API (it signs tokens with a server key), so local data mode reports it as off and the app hides every control.
  if (path === '/api/assist/token' && m === 'GET') return { enabled: false, token: null, expiresAt: null, apiUrl: null };
  if (path === '/api/me/resume-url' && m === 'GET') return resumeUrl(self.id);
  if (path === '/api/me/overview' && m === 'GET') return overview(db, self);
  if (path === '/api/me/opportunities' && m === 'GET') return opportunities(db, self);

  if ((seg = path.match(/^\/api\/me\/opportunities\/([^/]+)\/interest$/)) && m === 'POST') {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    if (db.interests.some(i => i.requirementId === r.id && i.profileId === self.id)) return undefined;
    db.interests.push({ requirementId: r.id, profileId: self.id, createdAt: nowIso() });
    if (r.createdBy) send(db, [r.createdBy], 'interest', `${self.fullName} is interested`, r.title, r.id, null, self);
    log(db, self.id, r.id, `${self.fullName} is interested in ${r.title}`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'matches' });
    return undefined;
  }

  if (path === '/api/me/interviews' && m === 'GET') {
    const since = Date.now() - 86_400_000;
    return db.interviews
      .filter(i => i.status !== 'cancelled' && i.participants.some(p => p.profileId === self.id) && new Date(i.startsAt).getTime() >= since)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map(i => forCandidate(interviewDto(db, i), self.id));
  }

  // Accept, decline (with a reason) or ask for another time. Sales is told.
  if ((seg = path.match(/^\/api\/me\/interviews\/([^/]+)\/response$/)) && m === 'PUT') {
    const response = b['response'], reason = (b['reason'] ?? null) as DbParticipant['rsvpReason'];
    if (response !== 'accepted' && response !== 'declined' && response !== 'reschedule_requested') throw bad('Answer accepted, declined or reschedule_requested.');
    if (response !== 'accepted' && !['on_leave', 'time_clash', 'project_deadline', 'not_interested'].includes(reason ?? '')) throw bad('Pick a reason.');
    const iv = db.interviews.find(i => i.id === seg![1]);
    const pt = iv?.participants.find(p => p.profileId === self.id);
    if (!iv || !pt) throw notFound();
    if (iv.status === 'cancelled') throw bad('This interview was cancelled.');
    if (new Date(iv.startsAt).getTime() < Date.now()) throw bad('This interview has already started.');
    pt.rsvp = response;
    pt.rsvpReason = response === 'accepted' ? null : reason;
    pt.rsvpAt = nowIso();
    const r = db.requirements.find(x => x.id === iv.requirementId);
    const why = (reason ?? '').replace(/_/g, ' ');
    const [title, text] = response === 'accepted' ? [`Accepted: ${self.fullName}`, `${r?.title}, ${when(iv.startsAt)}.`]
      : response === 'declined' ? [`Declined: ${self.fullName}`, `${r?.title}, ${when(iv.startsAt)}. Reason: ${why}.`]
      : [`New time requested: ${self.fullName}`, `${r?.title}, ${when(iv.startsAt)}. Reason: ${why}.`];
    if (iv.createdBy) send(db, [iv.createdBy], 'rsvp', title, text, iv.requirementId, iv.id, self);
    log(db, self.id, iv.requirementId, `${title} (${r?.title})`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'interviews' });
    return undefined;
  }

  if ((seg = path.match(/^\/api\/me\/interviews\/([^/]+)\/calendar$/)) && m === 'GET') {
    const iv = db.interviews.find(i => i.id === seg![1] && i.participants.some(p => p.profileId === self.id));
    if (!iv) throw notFound();
    const organiser = db.profiles.find(p => p.id === iv.createdBy)?.email ?? 'no-reply@talentpool.local';
    const r = db.requirements.find(x => x.id === iv.requirementId);
    return new Blob([buildIcs(iv, `Interview: ${r?.title ?? iv.title}`, organiser, [self.email], iv.status === 'cancelled')], { type: 'text/calendar' });
  }

  if (path === '/api/me/portfolio' && m === 'GET') return portfolio(db, self.id, false, { profileDto, noShowsOf });

  if (path.startsWith('/api/me/resumes') || path === '/api/resume-ai/status') {
    const result = resumeMeRoutes(db, req, path, self, { save, emit, send });
    if (result !== NO_MATCH) return result;
  }

  if (path === '/api/me/notifications' && m === 'GET') return db.notifications.filter(n => n.profileId === self.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50).map(n => notificationDto(db, n));
  if (path === '/api/me/notifications/read-all' && m === 'POST') {
    const at = nowIso();
    for (const n of db.notifications) if (n.profileId === self.id && !n.readAt) n.readAt = at;
    save(db);
    return undefined;
  }

  // Anyone signed in picks their own manager and project from these lists (ProjectEndpoints: /api/directory).
  if (path.startsWith('/api/directory/')) {
    const list = projectRoutes(db, req, path, self, { save, emit, send, profileDto });
    if (list !== NO_MATCH) return list;
  }

  // ---------------------------------------------------------------- sales
  requireSales(self);

  if (path === '/api/requirements' && m === 'GET') {
    const status = q('status') ?? 'open';
    return db.requirements.filter(r => r.status === status).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)
      .map(r => requirementDto(db, r, rankFor(db, r)[0]?.total ?? null));
  }

  if (path === '/api/requirements' && m === 'POST') {
    const title = String(b['title'] ?? '').trim();
    const must = ((b['mustSkills'] as string[] | undefined) ?? []).filter(s => s?.trim());
    const hours = Number(b['hoursNeeded']);
    if (!title) throw invalid('title', 'Add a role title.');
    if (must.length === 0) throw invalid('mustSkills', 'Add at least one must-have skill.');
    if (!(hours >= 1 && hours <= 40)) throw invalid('hoursNeeded', 'Hours per week must be between 1 and 40.');
    if (title.length > 200) throw invalid('title', 'Keep the title under 200 characters.');
    if (String(b['clientName'] ?? '').trim().length > 100) throw invalid('clientName', 'Keep the client name under 100 characters.');
    if (String(b['description'] ?? '').length > 20_000) throw invalid('description', 'The job description is too long (20,000 characters at most).');
    const allSkills = [...must, ...((b['niceSkills'] as string[] | undefined) ?? [])];
    if (allSkills.length > 30) throw invalid('mustSkills', 'Use at most 30 skills.');
    if (allSkills.some(x => String(x).trim().length > 60)) throw invalid('mustSkills', 'Keep each skill under 60 characters.');
    const minExp = Number(b['minExperience'] ?? 0);
    if (!(minExp >= 0 && minExp <= 50)) throw invalid('minExperience', 'Experience must be between 0 and 50 years.');

    let clientId: string | null = null;
    const cName = String(b['clientName'] ?? '').trim();
    if (cName) {
      let c = db.clients.find(x => x.name.toLowerCase() === cName.toLowerCase());
      if (!c) { c = { id: newId(), name: cName, location: null }; db.clients.push(c); }
      clientId = c.id;
    }
    const mustIds = resolveOrCreate(db, must);
    const niceIds = resolveOrCreate(db, (b['niceSkills'] as string[] | undefined) ?? []).filter(id => !mustIds.includes(id));
    const description = String(b['description'] ?? '').trim();
    const fromJd = catalogOf(db).extract(description).map(s => s.id).filter(id => !mustIds.includes(id) && !niceIds.includes(id));
    const shortTitle = String(b['shortTitle'] ?? '').trim() || (title.length <= 28 ? title : `${title.slice(0, 28).trimEnd()}…`);
    const r: DbRequirement = {
      id: newId(), title, shortTitle, clientId, description, minExperience: Number(b['minExperience'] ?? 0) || 0, hoursNeeded: Math.round(hours),
      startDate: (b['startDate'] as string | null) || null, status: 'open', autoNotify: b['autoNotify'] !== false, learningCredit: b['learningCredit'] !== false,
      must: mustIds, nice: [...niceIds, ...fromJd], fromJd, createdBy: self.id, createdAt: nowIso(),
      closedReason: null, closedAt: null,
    };
    db.requirements.push(r);
    log(db, self.id, r.id, `Requirement posted: ${r.title}`);
    const ranked = rankFor(db, r);
    const notified = r.autoNotify ? autoNotify(db, r, ranked, self) : 0;
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'requirements' });
    return { requirement: requirementDto(db, r, ranked[0]?.total ?? null), ranked: ranked.length, notified };
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/status$/)) && m === 'PUT') {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    const status = b['status'];
    if (status !== 'open' && status !== 'on_hold') throw bad('Use open or on_hold here; close a requirement with POST /close.');
    if (r.status === 'closed') throw notFound();
    r.status = status;
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'requirements' });
    return undefined;
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/matches$/)) && m === 'GET') {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    const lc = q('learningCredit');
    const ranked = rankFor(db, r, lc === null ? undefined : lc === 'true');
    return ranked.filter(x => q('hideBooked') !== 'true' || x.freeHours > 0).map(x => matchDto(db, x, r));
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/notify$/)) && m === 'POST') {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!r) throw notFound();
    const ids = (b['profileIds'] as string[] | undefined) ?? [];
    if (ids.length === 0) throw bad('Pick at least one person.');
    const message = String(b['message'] ?? '').trim();
    const text = message || `You're a strong match for ${r.title}. Have a look and tell us if you're interested.`;
    const sent = send(db, ids, 'note', `${self.fullName} thinks you'd fit ${r.title}`, text, r.id, null, self);
    log(db, self.id, r.id, `Tailored note sent to ${sent} for ${r.title}`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'matches' });
    return { sent };
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/shortlist$/)) && m === 'GET') {
    return db.shortlists.filter(s => s.requirementId === seg![1] && (s.stage === 'shortlisted' || s.stage === 'interview'))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(s => db.profiles.find(p => p.id === s.profileId)).filter((p): p is DbProfile => !!p).map(p => poolDto(db, p));
  }
  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/shortlist\/([^/]+)$/))) {
    const [, rid, pid] = seg;
    if (m === 'PUT') {
      const p = db.profiles.find(x => x.id === pid);
      if (!db.requirements.some(r => r.id === rid) || !p) throw notFound();
      if (p.role !== 'candidate') throw bad('Only candidates can be shortlisted.');
      const existing = db.shortlists.find(s => s.requirementId === rid && s.profileId === pid);
      if (existing?.stage === 'released') { existing.stage = 'shortlisted'; existing.stageChangedAt = nowIso(); }
      else if (!existing) {
        db.shortlists.push({ requirementId: rid, profileId: pid, addedBy: self.id, createdAt: nowIso(), stage: 'shortlisted', stageChangedAt: nowIso() });
        log(db, self.id, rid, `${p.fullName} shortlisted`);
      }
      save(db);
      emit({ kind: 'changed', profileIds: 'all', topic: 'shortlist' });
      return undefined;
    }
    if (m === 'DELETE') {
      // Someone who has been interviewed stays in the history as "released".
      const interviewed = db.interviews.some(i => i.requirementId === rid && i.participants.some(x => x.profileId === pid));
      if (interviewed) db.shortlists.filter(s => s.requirementId === rid && s.profileId === pid).forEach(s => { s.stage = 'released'; s.stageChangedAt = nowIso(); });
      else db.shortlists = db.shortlists.filter(s => !(s.requirementId === rid && s.profileId === pid));
      save(db);
      emit({ kind: 'changed', profileIds: 'all', topic: 'shortlist' });
      return undefined;
    }
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/interviews$/))) {
    const r = db.requirements.find(x => x.id === seg![1]);
    if (m === 'GET') return db.interviews.filter(i => i.requirementId === seg![1]).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(i => interviewDto(db, i));
    if (m === 'POST') {
      if (!r) throw notFound();
      const mode = b['mode'];
      if (mode !== 'group' && mode !== 'individual') throw bad('Mode must be group or individual.');
      const startsAt = new Date(String(b['startsAt']));
      if (isNaN(startsAt.getTime()) || startsAt.getTime() < Date.now() - 5 * 60_000) throw bad('Pick a time in the future.');
      if (startsAt.getTime() > Date.now() + 366 * 86_400_000) throw bad('Pick a time within the next year.');
      const link = String(b['meetingUrl'] ?? '').trim();
      if (link && (link.length > 2000 || !/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(link))) throw bad('The meeting link must be a full https:// address.');
      if (r.status === 'closed') throw bad('This requirement is closed.');
      const listed = (b['profileIds'] as string[] | undefined) ?? [];
      const people = listed.length ? [...new Set(listed)]
        : db.shortlists.filter(s => s.requirementId === r.id && (s.stage === 'shortlisted' || s.stage === 'interview'))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(s => s.profileId);
      if (people.length === 0) throw bad('Shortlist at least one person first.');
      const duration = Math.min(Math.max(Number(b['durationMinutes']) || 60, 15), 240);
      const span = mode === 'group' ? duration : duration * people.length;
      if (b['allowClash'] !== true) {
        const found = findClashes(db, people, startsAt.toISOString(), span, null);
        if (found.length) {
          const who = [...new Set(found.map(c => c.name))];
          throw new HttpFail(409, { error: `${who.join(', ')} already ${found.length === 1 ? 'has an interview' : 'have interviews'} at that time.`, clashes: found });
        }
      }
      // Round = one more than the latest round these people had for this role.
      const round = 1 + Math.max(0, ...db.interviews
        .filter(i => i.requirementId === r.id && i.status !== 'cancelled' && i.participants.some(p => people.includes(p.profileId)))
        .map(i => i.round));
      const make = (start: Date, who: string[]): DbInterview => ({
        id: newId(), requirementId: r.id, mode, round,
        title: (b['title'] as string) || `${r.title}: ${round === 1 ? 'technical round' : `round ${round}`}`, startsAt: start.toISOString(),
        durationMinutes: duration, status: 'scheduled', previousStartsAt: null, meetingUrl: (b['meetingUrl'] as string) || null,
        createdBy: self.id, createdAt: nowIso(), reminded24hAt: null, reminded1hAt: null, icalSequence: 0,
        participants: [...new Set(who)].map(profileId => ({
          profileId, attendance: 'pending', outcome: 'pending', rsvp: 'pending', rsvpReason: null, rsvpAt: null,
          techRating: null, commRating: null, outcomeReason: null, feedbackAt: null,
        })),
      });
      const created = mode === 'group' ? [make(startsAt, people)]
        : people.map((p, i) => make(new Date(startsAt.getTime() + i * duration * 60_000), [p]));
      db.interviews.push(...created);
      moveStage(db, r.id, people, 'interview', self.id);
      for (const iv of created) {
        send(db, iv.participants.map(p => p.profileId), 'invite', `Interview invite: ${r.title}${round > 1 ? ` (round ${round})` : ''}`,
          `${when(iv.startsAt)}, ${iv.durationMinutes} min, ${iv.mode === 'group' ? 'group interview' : 'one-to-one'}. Please accept or decline in TalentPool.`,
          r.id, iv.id, self);
      }
      log(db, self.id, r.id, `${mode === 'group' ? 'Group invite' : 'Individual invites'} sent to ${people.length} for ${r.title}`);
      save(db);
      emit({ kind: 'changed', profileIds: 'all', topic: 'interviews' });
      return created.map(i => interviewDto(db, i));
    }
  }

  if ((seg = path.match(/^\/api\/interviews\/([^/]+)\/reschedule$/)) && m === 'PUT') {
    const iv = db.interviews.find(x => x.id === seg![1]);
    if (!iv) throw notFound();
    const next = new Date(String(b['startsAt']));
    if (isNaN(next.getTime())) throw bad('Pick a valid time.');
    if (iv.status === 'cancelled' || iv.status === 'completed') throw bad(`This interview is ${iv.status}. Schedule a new one instead.`);
    if (next.getTime() < Date.now() - 5 * 60_000) throw bad('Pick a time in the future.');
    if (next.getTime() > Date.now() + 366 * 86_400_000) throw bad('Pick a time within the next year.');
    if (next.toISOString() === iv.startsAt) throw bad('Pick a different time to reschedule.');
    const was = iv.startsAt;
    iv.previousStartsAt = was;
    iv.startsAt = next.toISOString();
    iv.status = 'rescheduled';
    iv.icalSequence++;
    iv.reminded24hAt = null;
    iv.reminded1hAt = null;
    // A new time needs a new answer, except from people who already declined.
    for (const p of iv.participants) if (p.rsvp !== 'declined') { p.rsvp = 'pending'; p.rsvpReason = null; p.rsvpAt = null; }
    const r = db.requirements.find(x => x.id === iv.requirementId);
    const reason = String(b['reason'] ?? '').trim();
    send(db, iv.participants.map(p => p.profileId), 'reschedule', `Interview rescheduled: ${r?.title ?? iv.title}`,
      `Now ${when(iv.startsAt)} (was ${when(was)}).${reason ? ` Reason: ${reason}` : ''}`, iv.requirementId, iv.id, self);
    log(db, self.id, iv.requirementId, `Interview rescheduled for ${r?.title ?? iv.title}: now ${when(iv.startsAt)} (was ${when(was)})`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'interviews' });
    return interviewDto(db, iv);
  }

  // Feedback: attendance, ratings and the outcome. The candidate is told the result, never the ratings or reason.
  if ((seg = path.match(/^\/api\/interviews\/([^/]+)\/participants\/([^/]+)$/)) && m === 'PUT') {
    const iv = db.interviews.find(x => x.id === seg![1]);
    const p = iv?.participants.find(x => x.profileId === seg![2]);
    if (!iv || !p) throw notFound();
    const att = b['attendance'] as DbParticipant['attendance'] | undefined | null;
    const out = b['outcome'] as DbParticipant['outcome'] | undefined | null;
    const reason = b['outcomeReason'] as DbParticipant['outcomeReason'] | undefined;
    const tech = b['techRating'] as number | null | undefined, comm = b['commRating'] as number | null | undefined;
    if (att != null && !['pending', 'appeared', 'no_show'].includes(att)) throw bad('Unknown attendance value.');
    if (out != null && !['pending', 'selected', 'rejected', 'on_hold', 'next_round'].includes(out)) throw bad('Unknown outcome.');
    if (out === 'rejected' && !reason && !p.outcomeReason) throw invalid('outcomeReason', 'Pick a reason.');
    if (tech != null && (tech < 1 || tech > 5)) throw invalid('techRating', 'Rate from 1 to 5.');
    if (comm != null && (comm < 1 || comm > 5)) throw invalid('commRating', 'Rate from 1 to 5.');
    if (att === 'no_show' && out != null && out !== 'pending' && out !== 'rejected') throw invalid('outcome', "A no-show can't be selected.");

    const before = p.outcome;
    if (att != null) p.attendance = att;
    if (tech != null) p.techRating = tech;
    if (comm != null) p.commRating = comm;
    if (out != null) {
      p.outcome = out;
      p.outcomeReason = out === 'rejected' ? reason ?? p.outcomeReason : null;
      if (out !== 'pending' && p.attendance === 'pending') p.attendance = 'appeared';
    }
    p.feedbackAt = nowIso();
    if (new Date(iv.startsAt).getTime() <= Date.now() && iv.participants.every(x => x.outcome !== 'pending' || x.rsvp === 'declined')) iv.status = 'completed';
    const stage: Stage | null = p.outcome === 'selected' ? 'selected' : p.outcome === 'rejected' ? 'released'
      : p.outcome === 'next_round' || p.outcome === 'on_hold' ? 'interview' : null;
    if (stage) moveStage(db, iv.requirementId, [p.profileId], stage, self.id);

    if (p.outcome !== before) {
      const role = db.requirements.find(x => x.id === iv.requirementId)?.title ?? iv.title;
      const msg = p.outcome === 'selected' ? [`Selected: ${role}`, "Congratulations! You've been selected. Sales will confirm your start date and hours."]
        : p.outcome === 'rejected' && p.outcomeReason !== 'role_closed' ? [`Update on ${role}`, "You weren't selected this time. Thanks for your time; you're back in the pool for new roles."]
        : p.outcome === 'next_round' ? [`Next round: ${role}`, "You're through to the next round. Sales will send the invite."] : null;
      if (msg) send(db, [p.profileId], 'result', msg[0], msg[1], iv.requirementId, iv.id, self);
      const name = db.profiles.find(x => x.id === p.profileId)?.fullName ?? '';
      log(db, self.id, iv.requirementId, `${name}: ${p.outcome.replace(/_/g, ' ')} (round ${iv.round})${p.outcomeReason ? `, ${p.outcomeReason.replace(/_/g, ' ')}` : ''}`);
    }
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'interviews' });
    return undefined;
  }

  if ((seg = path.match(/^\/api\/interviews\/([^/]+)$/)) && m === 'DELETE') {
    const iv = db.interviews.find(x => x.id === seg![1]);
    if (!iv) throw notFound();
    iv.status = 'cancelled';
    iv.icalSequence++;
    const r = db.requirements.find(x => x.id === iv.requirementId);
    send(db, iv.participants.map(p => p.profileId), 'system', `Interview cancelled: ${r?.title ?? iv.title}`,
      `The interview on ${when(iv.startsAt)} is cancelled.`, iv.requirementId, iv.id, self);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'interviews' });
    return undefined;
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/activity$/)) && m === 'GET') return activity(db, seg[1]);
  if (path === '/api/activity' && m === 'GET') return activity(db, null);

  if (path === '/api/profiles' && m === 'GET') {
    const minFree = Number(q('minFreeHours') ?? 0);
    const skill = q('skill') ? catalogOf(db).resolve(q('skill')!) : undefined;
    const term = (q('q') ?? '').trim().toLowerCase();
    const soonLimit = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    return candidatesOf(db)
      .filter(p => !minFree || freeHours(p) >= minFree)
      .filter(p => q('availableSoon') !== 'true' || (!!p.projectEndDate && p.projectEndDate <= soonLimit))
      .filter(p => !q('skill') || (skill !== undefined && p.has.includes(skill.id)))
      .filter(p => !term || p.fullName.toLowerCase().includes(term) || (p.title ?? '').toLowerCase().includes(term)
        || names(db, p.has).some(n => n.toLowerCase().includes(term)))
      .sort((a, b) => a.hoursBooked - b.hoursBooked || a.fullName.localeCompare(b.fullName))
      .map(p => poolDto(db, p));
  }
  if ((seg = path.match(/^\/api\/profiles\/([^/]+)\/resume-url$/)) && m === 'GET') return resumeUrl(seg[1]);
  if (path === '/api/clients' && m === 'GET') return [...db.clients].sort((a, b) => a.name.localeCompare(b.name));
  if (path === '/api/team' && m === 'GET') {
    if (self.role !== 'manager' && self.role !== 'admin') throw new HttpFail(403, { error: 'Managers only.' });
    return team(db, self, q('period') ?? '30d');
  }
  if (path === '/api/dashboard' && m === 'GET') return dashboard(db, q('period') ?? '30d');
  if (path === '/api/dashboard/details' && m === 'GET') return dashboardDetails(db, q('metric') ?? '', q('period') ?? '30d');

  // Requirements are posted and changed by Sales only (SalesPostsRequirements in the API).
  if (self.role === 'manager' && ((path === '/api/requirements' && m === 'POST')
    || (/^\/api\/requirements\/[^/]+(\/(status|close|reopen))?$/.test(path) && (m === 'PUT' || m === 'POST'))))
    throw new HttpFail(403, { error: 'Requirements are posted by Sales. Ask a Sales colleague to post or change it.' });

  const projects = projectRoutes(db, req, path, self, { save, emit, send, profileDto });
  if (projects !== NO_MATCH) return projects;

  const approvals = approvalRoutes(db, req, path, self, { save, emit, send, log });
  if (approvals !== NO_MATCH) return approvals;

  const extra = salesRoutes(db, req, path, self);
  if (extra !== NO_MATCH) return extra;
  const resumes = resumeSalesRoutes(db, req, path, self, { save, emit, send });
  if (resumes !== NO_MATCH) return resumes;
  if (path.startsWith('/api/admin/')) {
    requireAdmin(self);
    const result = adminRoutes(db, req, path, self, { save, emit, log });
    if (result !== NO_MATCH) return result;
  }

  throw notFound();
}

/** Browsers block opening data: URLs in a new tab, so the stored file is handed back as a blob: URL. */
function resumeUrl(profileId: string) {
  let dataUrl: string | null = null;
  try { dataUrl = localStorage.getItem(RESUME_KEY(profileId)); } catch { /* ignore */ }
  if (!dataUrl) throw new HttpFail(404, { error: 'No resume file stored in this browser.' });
  const [head, b64] = dataUrl.split(',', 2);
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { url: URL.createObjectURL(new Blob([bytes], { type })), fileName: null, contentType: type };
}

function activity(db: Db, requirementId: string | null): Activity[] {
  return db.activity.filter(a => requirementId === null || a.requirementId === requirementId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, requirementId ? 50 : 30)
    .map(a => ({ message: a.message, at: a.createdAt }));
}

// ------------------------------------------------------------------ candidate pages

function opportunities(db: Db, self: DbProfile): Opportunities {
  const reqs = db.requirements.filter(r => r.status === 'open').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
  const notes = db.notifications.filter(n => n.profileId === self.id && n.requirementId && (n.type === 'match' || n.type === 'note'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const matched: Opportunity[] = [];
  const others: Opportunity[] = [];
  for (const r of reqs) {
    const mine = rankFor(db, r).find(x => x.profileId === self.id) ?? { ...score(candidateInput(self), requirementInput(r)), rank: 0 };
    const reqNotes = notes.filter(n => n.requirementId === r.id);
    const personal = reqNotes.find(n => n.type === 'note');
    const dto: Opportunity = {
      requirementId: r.id, title: r.title, client: clientName(db, r.clientId), startDate: r.startDate, hoursNeeded: r.hoursNeeded,
      postedBy: db.profiles.find(p => p.id === r.createdBy)?.fullName ?? null, score: mine.total, rank: mine.rank,
      mustHit: names(db, mine.mustHit), niceHit: names(db, mine.niceHit), learning: names(db, mine.learningHit), missing: names(db, mine.missing),
      freeHours: mine.freeHours, note: personal?.body ?? null, noteFrom: db.profiles.find(p => p.id === personal?.senderId)?.fullName ?? null,
      interested: db.interests.some(i => i.requirementId === r.id && i.profileId === self.id), postedAt: r.createdAt,
    };
    (reqNotes.length ? matched : others).push(dto);
  }
  return { matched, others: others.sort((a, b) => b.score - a.score) };
}

function overview(db: Db, self: DbProfile): CandidateOverview {
  const now = Date.now();
  const mine = db.interviews.filter(i => i.status !== 'cancelled').flatMap(i => i.participants.filter(p => p.profileId === self.id).map(p => ({ i, p })));
  const next = db.interviews.filter(i => i.status !== 'cancelled' && new Date(i.startsAt).getTime() >= now && i.participants.some(p => p.profileId === self.id))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const openReqs = db.requirements.filter(r => r.status === 'open');
  const skillDemand = self.has.map(id => ({ skill: catalogOf(db).name(id), openRequirements: openReqs.filter(r => r.must.includes(id) || r.nice.includes(id)).length }))
    .sort((a, b) => b.openRequirements - a.openRequirements);
  const d = new Date();
  const sixMonths = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 5, 1));
  const matchDates = db.notifications.filter(n => n.profileId === self.id && (n.type === 'match' || n.type === 'note') && new Date(n.createdAt) >= sixMonths)
    .map(n => new Date(n.createdAt).getTime());
  const matchesPerMonth = Array.from({ length: 6 }, (_, i) => {
    const start = new Date(Date.UTC(sixMonths.getUTCFullYear(), sixMonths.getUTCMonth() + i, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    return { label: start.toLocaleString('en', { month: 'short', timeZone: 'UTC' }), count: matchDates.filter(t => t >= start.getTime() && t < end.getTime()).length };
  });
  const past = mine.filter(x => new Date(x.i.startsAt).getTime() < now).sort((a, b) => b.i.startsAt.localeCompare(a.i.startsAt));
  const strength = Math.min(100, 40 + Math.min(self.has.length, 6) * 5 + (self.learning.length ? 5 : 0) + (self.resumeFileName ? 15 : 0)
    + (self.currentProject?.trim() ? 5 : 0) + (self.title?.trim() ? 5 : 0));
  return {
    profileStrength: strength,
    matchesLast30Days: matchDates.filter(t => t >= now - 30 * 86_400_000).length,
    interviewsAppeared: past.filter(x => x.p.attendance === 'appeared').length,
    selected: past.filter(x => x.p.outcome === 'selected').length,
    freeHours: freeHours(self), openToWork: self.openToWork,
    nextInterview: next ? interviewDto(db, next) : null,
    skillDemand, matchesPerMonth,
    history: past.slice(0, 12).map(x => {
      const r = db.requirements.find(rr => rr.id === x.i.requirementId);
      return { date: x.i.startsAt, role: r?.title ?? x.i.title, client: clientName(db, r?.clientId ?? null), attendance: x.p.attendance, outcome: x.p.outcome };
    }),
  };
}

// ------------------------------------------------------------------ sales dashboard (DashboardService.BuildAsync)

/** One person in one interview that has started. Cards, chart and drill-down all read this, so they cannot disagree. */
function heldInterviews(db: Db, from: number, to: number) {
  return db.interviews.filter(i => i.status !== 'cancelled' && new Date(i.startsAt).getTime() >= from && new Date(i.startsAt).getTime() <= to)
    .flatMap(i => i.participants.map(p => ({ t: new Date(i.startsAt).getTime(), startsAt: i.startsAt, requirementId: i.requirementId, clientId: db.requirements.find(x => x.id === i.requirementId)?.clientId ?? null, ...p })));
}
const upcomingInterviews = (db: Db, now: number) => heldInterviews(db, now + 1, Infinity).filter(p => p.rsvp !== 'declined');

function dashboard(db: Db, periodIn: string): Dashboard {
  const period = asPeriod(periodIn);
  const nowT = Date.now();
  const { from: sinceT, prevFrom, buckets } = periodWindow(period, nowT);
  const all = heldInterviews(db, prevFrom, nowT);
  const past = all.filter(f => f.t >= sinceT);
  const before = all.filter(f => f.t < sinceT);
  const candidates = candidatesOf(db);
  const openReqs = db.requirements.filter(r => r.status === 'open');
  const shortlists = db.shortlists.filter(s => new Date(s.createdAt).getTime() >= sinceT).map(s => ({
    ...s, reqCreated: db.requirements.find(r => r.id === s.requirementId)?.createdAt ?? s.createdAt,
  }));
  const countAppeared = (f: typeof all) => f.filter(x => x.attendance === 'appeared').length;
  const countSelected = (f: typeof all) => f.filter(x => x.outcome === 'selected').length;
  const appeared = countAppeared(past);
  const selected = countSelected(past);
  const noShows = past.filter(f => f.attendance === 'no_show').length;
  const known = appeared + noShows;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const upcoming = upcomingInterviews(db, nowT);

  const trend = buckets.map((b, i) => {
    const slice = past.filter(f => f.t >= b.from && (f.t < b.to || i === buckets.length - 1));
    return {
      label: b.label, scheduled: slice.length, appeared: countAppeared(slice), selected: countSelected(slice),
      noShow: slice.filter(f => f.attendance === 'no_show').length, waiting: slice.filter(f => f.attendance === 'pending').length,
    };
  });

  const attention = ([
    { kind: 'result_due', count: heldInterviews(db, 0, nowT - 3_600_000).filter(p => p.outcome === 'pending' && p.attendance !== 'no_show' && p.rsvp !== 'declined').length },
    { kind: 'new_time', count: upcoming.filter(p => p.rsvp === 'reschedule_requested').length },
    { kind: 'no_shortlist', count: openReqs.filter(r => !db.shortlists.some(s => s.requirementId === r.id)).length },
  ] as const).filter(a => a.count > 0);

  const reqsInPeriod = db.requirements.filter(r => new Date(r.createdAt).getTime() >= sinceT);
  const inScope = new Set(reqsInPeriod.map(r => r.id));
  const funnel = [
    { label: 'Matched automatically', value: reqsInPeriod.reduce((n, r) => n + rankFor(db, r).filter(m => m.total >= 50).length, 0) },
    { label: 'Notified', value: db.notifications.filter(n => new Date(n.createdAt).getTime() >= sinceT && n.requirementId && inScope.has(n.requirementId) && (n.type === 'match' || n.type === 'note')).length },
    { label: 'Interested', value: db.interests.filter(i => new Date(i.createdAt).getTime() >= sinceT && inScope.has(i.requirementId)).length },
    { label: 'Shortlisted', value: shortlists.length },
    { label: 'Appeared for interview', value: appeared },
    { label: 'Selected', value: selected },
  ];

  // tech stack: demand (open reqs needing it), supply (people who have it), interviews and selections on reqs that need it
  const catalog = catalogOf(db);
  const mustPairs = db.requirements.flatMap(r => r.must.map(skillId => ({ requirementId: r.id, skillId })));
  const openIds = new Set(openReqs.map(r => r.id));
  const bySkill = new Map<number, Set<string>>();
  for (const x of mustPairs) bySkill.set(x.skillId, (bySkill.get(x.skillId) ?? new Set()).add(x.requirementId));
  const tech = [...bySkill.entries()].map(([skillId, reqIds]) => {
    const f = past.filter(x => reqIds.has(x.requirementId));
    return {
      skill: catalog.name(skillId), category: catalog.get(skillId)?.category ?? 'Other',
      demand: [...reqIds].filter(id => openIds.has(id)).length,
      supply: candidates.filter(p => p.has.includes(skillId)).length,
      interviews: f.length, selected: f.filter(x => x.outcome === 'selected').length,
    };
  }).filter(x => x.demand > 0 || x.interviews > 0)
    .sort((a, b) => b.selected - a.selected || b.demand - a.demand).slice(0, 12)
    .map((x, i) => ({
      ...x,
      status: i === 0 && x.selected > 0 ? 'Most hired'
        : x.supply === 0 || x.demand / x.supply >= 0.5 ? 'Short supply'
        : x.demand / x.supply <= 0.25 ? 'Oversupplied' : 'Balanced',
    }));

  const clients = db.clients.map(c => {
    const f = past.filter(x => x.clientId === c.id);
    const app = f.filter(x => x.attendance === 'appeared').length;
    const sel = f.filter(x => x.outcome === 'selected').length;
    const reqIds = new Set([...f.map(x => x.requirementId), ...openReqs.filter(r => r.clientId === c.id).map(r => r.id)]);
    const counts = new Map<number, number>();
    for (const x of mustPairs) if (reqIds.has(x.requirementId)) counts.set(x.skillId, (counts.get(x.skillId) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => catalog.name(id));
    return {
      client: c.name, topStack: top.join(', '), openRequirements: openReqs.filter(r => r.clientId === c.id).length,
      interviews: f.length, appeared: app, selected: sel, conversion: app === 0 ? 0 : round1((100 * sel) / app),
    };
  }).filter(c => c.interviews > 0 || c.openRequirements > 0).sort((a, b) => b.selected - a.selected || b.interviews - a.interviews);

  return {
    period,
    kpis: {
      registeredProfiles: candidates.length,
      availableProfiles: candidates.filter(p => freeHours(p) >= 32).length,
      openRequirements: openReqs.length,
      interviewsScheduled: past.length,
      interviewsAppeared: appeared,
      selected,
      showRate: known === 0 ? 0 : round1((100 * appeared) / known),
      selectionRate: appeared === 0 ? 0 : round1((100 * selected) / appeared),
      avgDaysToShortlist: shortlists.length === 0 ? 0
        : round1(shortlists.reduce((n, s) => n + (new Date(s.createdAt).getTime() - new Date(s.reqCreated).getTime()) / 86_400_000, 0) / shortlists.length),
      upcomingInterviews: upcoming.length, noShows, awaitingResult: past.length - known,
      prevInterviews: before.length, prevAppeared: countAppeared(before), prevSelected: countSelected(before),
    },
    attention: [...attention], trend, funnel, techStack: tech, clients,
    availability: [
      { label: 'Fully booked', count: candidates.filter(p => p.hoursBooked >= 40).length },
      { label: '1–15 h free', count: candidates.filter(p => freeHours(p) >= 1 && freeHours(p) <= 15).length },
      { label: '16–31 h free', count: candidates.filter(p => freeHours(p) >= 16 && freeHours(p) <= 31).length },
      { label: '32 h+ free', count: candidates.filter(p => freeHours(p) >= 32).length },
    ],
  };
}

/** The rows behind one card (DashboardService.DetailsAsync). */
function dashboardDetails(db: Db, metric: string, periodIn: string): DashboardDetail {
  const period = asPeriod(periodIn);
  const now = Date.now();
  const done = (all: DashboardItem[]): DashboardDetail => ({ metric: metric as DashboardMetric, period, total: all.length, items: all.slice(0, 50) });
  if (metric === 'interviews' || metric === 'attended' || metric === 'hired' || metric === 'upcoming') {
    let rows = metric === 'upcoming' ? upcomingInterviews(db, now) : heldInterviews(db, periodWindow(period, now).from, now);
    if (metric === 'attended') rows = rows.filter(r => r.attendance === 'appeared');
    if (metric === 'hired') rows = rows.filter(r => r.outcome === 'selected');
    rows.sort((a, b) => metric === 'upcoming' ? a.t - b.t : b.t - a.t);
    return done(rows.map(r => {
      const req = db.requirements.find(x => x.id === r.requirementId);
      const client = clientName(db, req?.clientId ?? null);
      return {
        title: db.profiles.find(p => p.id === r.profileId)?.fullName ?? '', subtitle: client ? `${req?.title} · ${client}` : req?.title ?? '',
        status: metric === 'upcoming' ? r.rsvp : r.outcome !== 'pending' ? r.outcome : r.attendance, at: r.startsAt, requirementId: r.requirementId, profileId: r.profileId, value: null,
      };
    }));
  }
  if (metric === 'open')
    return done(db.requirements.filter(r => r.status === 'open').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(r => ({
      title: r.title, subtitle: clientName(db, r.clientId), status: null, at: r.createdAt, requirementId: r.id, profileId: null, value: db.shortlists.filter(s => s.requirementId === r.id).length,
    })));
  if (metric === 'available')
    return done(candidatesOf(db).filter(p => freeHours(p) >= 32).sort((a, b) => (a.availableSince ?? '9').localeCompare(b.availableSince ?? '9') || a.fullName.localeCompare(b.fullName)).map(p => ({
      title: p.fullName, subtitle: p.title, status: null, at: p.availableSince, requirementId: null, profileId: p.id, value: freeHours(p),
    })));
  throw bad('Metric must be interviews, attended, hired, open or available.');
}
