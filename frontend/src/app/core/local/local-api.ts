// Local data source: the whole TalentPool API, running in the browser.
//
// Used when the .NET API can't be reached (see data-source.ts), so the app is fully usable on a laptop
// with no backend or database: every change is saved in this browser (localStorage) and shared live
// between tabs. Behaviour mirrors backend/src/TalentPool.Api (Endpoints/*, Services/*); when you change
// an endpoint there, change the matching handler here.
import { HttpErrorResponse, HttpRequest, HttpResponse } from '@angular/common/http';
import { Subject } from 'rxjs';
import {
  Activity, AppNotification, CandidateOverview, Dashboard, Interview, Match, Opportunities, Opportunity, PoolEntry, Profile, Requirement,
} from '../models';
import { CandidateInput, MATCHING, MatchResult, RequirementInput, SkillCatalog, extractYears, normalise, rank, score, selectForAutoNotify } from './engine';
import { DB_VERSION, Db, DbInterview, DbNotification, DbProfile, DbRequirement, NotificationType, createSeed, ensureTestAccounts, newId } from './seed';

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
      const db = JSON.parse(raw) as Db;
      if (db.version === DB_VERSION) {
        if (ensureTestAccounts(db)) save(db);
        return db;
      }
    }
  } catch { /* corrupt or blocked: start again */ }
  const db = createSeed();
  ensureTestAccounts(db);
  seedNotifications(db);
  save(db);
  return db;
}

function save(db: Db) {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch { /* storage full or blocked: changes last until reload */ }
}

/** Wipes local data and starts again from the demo seed. */
export function resetLocalData() {
  try {
    for (const key of Object.keys(localStorage)) if (key === DB_KEY || key.startsWith('tp.local.resume.')) localStorage.removeItem(key);
  } catch { /* ignore */ }
  emit({ kind: 'changed', profileIds: 'all', topic: 'reset' });
}

/** The seed's open requirements were "auto-notified" (see its activity log); create those notifications. */
function seedNotifications(db: Db) {
  for (const r of db.requirements.filter(x => x.status === 'open')) {
    const sender = db.profiles.find(p => p.id === r.createdBy) ?? null;
    autoNotify(db, r, rankFor(db, r), sender, false);
  }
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
  return p;
}
function requireSales(p: DbProfile) {
  if (p.role !== 'sales' && p.role !== 'admin') throw new HttpFail(403, { error: 'Sales only.' });
}

function profileDto(db: Db, p: DbProfile): Profile {
  return {
    id: p.id, email: p.email, fullName: p.fullName, role: p.role, title: p.title, yearsExperience: p.yearsExperience, location: p.location,
    currentProject: p.currentProject, projectRole: p.projectRole, hoursBooked: p.hoursBooked, freeHours: freeHours(p), openToWork: p.openToWork,
    notifyInApp: p.notifyInApp, notifyEmail: p.notifyEmail, resumeFileName: p.resumeFileName, resumeUpdatedAt: p.resumeUpdatedAt,
    avatarHue: p.avatarHue, skills: names(db, p.has), learning: names(db, p.learning), updatedAt: p.updatedAt,
  };
}
function poolDto(db: Db, p: DbProfile): PoolEntry {
  return {
    profileId: p.id, name: p.fullName, title: p.title, yearsExperience: p.yearsExperience, currentProject: p.currentProject, avatarHue: p.avatarHue,
    hoursBooked: p.hoursBooked, freeHours: freeHours(p), openToWork: p.openToWork, skills: names(db, p.has), learning: names(db, p.learning),
    updatedAt: p.updatedAt, hasResume: !!p.resumeFileName,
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
    participants: i.participants.map(pt => {
      const p = db.profiles.find(x => x.id === pt.profileId);
      return { profileId: pt.profileId, name: p?.fullName ?? '', avatarHue: p?.avatarHue ?? '#D4DBFF', attendance: pt.attendance, outcome: pt.outcome };
    }),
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
    shortlistCount: db.shortlists.filter(s => s.requirementId === r.id).length,
  };
}

const candidateInput = (p: DbProfile): CandidateInput => ({
  id: p.id, name: p.fullName, has: new Set(p.has), learning: new Set(p.learning), yearsExperience: p.yearsExperience,
  hoursBooked: p.hoursBooked, openToWork: p.openToWork,
});
const requirementInput = (r: DbRequirement, learningCredit?: boolean): RequirementInput => ({
  must: r.must, nice: r.nice, minExperience: r.minExperience, hoursNeeded: r.hoursNeeded, learningCredit: learningCredit ?? r.learningCredit,
});
const candidatesOf = (db: Db) => db.profiles.filter(p => p.role === 'candidate');
const rankFor = (db: Db, r: DbRequirement, learningCredit?: boolean) => rank(candidatesOf(db).map(candidateInput), requirementInput(r, learningCredit));

function send(db: Db, to: string[], type: NotificationType, title: string, body: string, requirementId: string | null, interviewId: string | null,
  sender: DbProfile | null, live = true): number {
  let sent = 0;
  for (const profileId of [...new Set(to)]) {
    const target = db.profiles.find(p => p.id === profileId);
    if (!target) continue;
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
    shortlisted: db.shortlists.some(s => s.requirementId === r.id && s.profileId === p.id),
    notified: db.notifications.some(n => n.requirementId === r.id && n.profileId === p.id && (n.type === 'match' || n.type === 'note')),
    interested: db.interests.some(i => i.requirementId === r.id && i.profileId === p.id),
  };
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
        : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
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

const HUES = ['#D4DBFF', '#E3FFF0', '#FFEDA9', '#F1EBFF'];

export async function localRegister(input: { fullName: string; email: string; password: string; role: 'candidate' | 'sales'; skills: string[] }): Promise<void> {
  const email = input.email.trim().toLowerCase();
  if (!input.fullName.trim()) throw new Error('Add your name.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email address.');
  if (input.password.length < 8) throw new Error('Use at least 8 characters for the password.');
  const db = load();
  if (db.profiles.some(p => p.email.toLowerCase() === email)) throw new Error('An account with this email already exists. Sign in instead.');
  const at = nowIso();
  db.profiles.push({
    id: newId(), email, fullName: input.fullName.trim(), role: input.role, title: null, yearsExperience: 0, location: null,
    currentProject: null, projectRole: null, hoursBooked: 0, openToWork: true, notifyInApp: true, notifyEmail: false,
    resumeFileName: null, resumeUpdatedAt: null, avatarHue: HUES[db.profiles.length % HUES.length],
    has: input.role === 'candidate' ? resolveOrCreate(db, input.skills) : [], learning: [], createdAt: at, updatedAt: at,
    passwordHash: await hashPassword(input.password),
  });
  save(db);
  emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
}

/** Demo accounts have no password: any password works for them, like the one-click buttons. */
export async function localSignIn(email: string, password: string): Promise<void> {
  const db = load();
  const p = db.profiles.find(x => x.email.toLowerCase() === email.trim().toLowerCase());
  if (!p) {
    throw new Error('No account with that email in this browser. Try test.candidate@talentpool.local with Test@1234, or create an account.');
  }
  if (p.passwordHash && p.passwordHash !== await hashPassword(password)) throw new Error('Wrong email or password.');
}

// ------------------------------------------------------------------ request handling

export async function handleLocal(req: HttpRequest<unknown>, path: string): Promise<HttpResponse<unknown>> {
  try {
    const body = await route(req, path);
    return new HttpResponse({ status: body === undefined ? 204 : 200, body: body ?? null, url: req.urlWithParams });
  } catch (e) {
    if (e instanceof HttpFail) throw new HttpErrorResponse({ status: e.status, error: e.body, url: req.urlWithParams, statusText: 'Local' });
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
  if (m === 'GET' && path === '/api/demo/accounts') return db.profiles.filter(p => !p.passwordHash)
    .sort((a, b) => a.role.localeCompare(b.role) || a.fullName.localeCompare(b.fullName)).slice(0, 20)
    .map(p => ({ email: p.email, fullName: p.fullName, role: p.role, title: p.title }));

  const self = me(db, req);

  // ---------------------------------------------------------------- me
  if (path === '/api/me' && m === 'GET') return profileDto(db, self);

  if (path === '/api/me/profile' && m === 'PUT') {
    const hours = b['hoursBooked'];
    if (typeof hours === 'number' && (hours < 0 || hours > 40)) throw invalid('hoursBooked', 'Must be between 0 and 40.');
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
    if (Array.isArray(b['skills'])) self.has = resolveOrCreate(db, b['skills'] as string[]);
    if (Array.isArray(b['learning'])) self.learning = resolveOrCreate(db, b['learning'] as string[]);
    if (Array.isArray(b['skills']) || Array.isArray(b['learning'])) self.learning = self.learning.filter(id => !self.has.includes(id));
    self.updatedAt = nowIso();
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
      .map(i => {
        const dto = interviewDto(db, i);
        return i.mode === 'individual' ? { ...dto, participants: dto.participants.filter(p => p.profileId === self.id) } : dto;
      });
  }
  if (path === '/api/me/notifications' && m === 'GET') return db.notifications.filter(n => n.profileId === self.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50).map(n => notificationDto(db, n));
  if (path === '/api/me/notifications/read-all' && m === 'POST') {
    const at = nowIso();
    for (const n of db.notifications) if (n.profileId === self.id && !n.readAt) n.readAt = at;
    save(db);
    return undefined;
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
    if (status !== 'open' && status !== 'on_hold' && status !== 'closed') throw bad('Status must be open, on_hold or closed.');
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
    return db.shortlists.filter(s => s.requirementId === seg![1]).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(s => db.profiles.find(p => p.id === s.profileId)).filter((p): p is DbProfile => !!p).map(p => poolDto(db, p));
  }
  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/shortlist\/([^/]+)$/))) {
    const [, rid, pid] = seg;
    if (m === 'PUT') {
      const p = db.profiles.find(x => x.id === pid);
      if (!db.requirements.some(r => r.id === rid) || !p) throw notFound();
      if (!db.shortlists.some(s => s.requirementId === rid && s.profileId === pid)) {
        db.shortlists.push({ requirementId: rid, profileId: pid, addedBy: self.id, createdAt: nowIso() });
        log(db, self.id, rid, `${p.fullName} shortlisted`);
        save(db);
        emit({ kind: 'changed', profileIds: 'all', topic: 'shortlist' });
      }
      return undefined;
    }
    if (m === 'DELETE') {
      db.shortlists = db.shortlists.filter(s => !(s.requirementId === rid && s.profileId === pid));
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
      const listed = (b['profileIds'] as string[] | undefined) ?? [];
      const people = listed.length ? listed : db.shortlists.filter(s => s.requirementId === r.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(s => s.profileId);
      if (people.length === 0) throw bad('Shortlist at least one person first.');
      const duration = Math.min(Math.max(Number(b['durationMinutes']) || 60, 15), 240);
      const make = (start: Date, who: string[]): DbInterview => ({
        id: newId(), requirementId: r.id, mode, title: (b['title'] as string) || `${r.title}: technical round`, startsAt: start.toISOString(),
        durationMinutes: duration, status: 'scheduled', previousStartsAt: null, meetingUrl: (b['meetingUrl'] as string) || null,
        createdBy: self.id, createdAt: nowIso(), participants: [...new Set(who)].map(profileId => ({ profileId, attendance: 'pending', outcome: 'pending' })),
      });
      const created = mode === 'group' ? [make(startsAt, people)]
        : people.map((p, i) => make(new Date(startsAt.getTime() + i * duration * 60_000), [p]));
      db.interviews.push(...created);
      for (const iv of created) {
        send(db, iv.participants.map(p => p.profileId), 'invite', `Interview invite: ${r.title}`,
          `${when(iv.startsAt)}, ${iv.durationMinutes} min, ${iv.mode === 'group' ? 'group interview' : 'one-to-one'}.`, r.id, iv.id, self);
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
    if (next.toISOString() === iv.startsAt) throw bad('Pick a different time to reschedule.');
    const was = iv.startsAt;
    iv.previousStartsAt = was;
    iv.startsAt = next.toISOString();
    iv.status = 'rescheduled';
    const r = db.requirements.find(x => x.id === iv.requirementId);
    const reason = String(b['reason'] ?? '').trim();
    const ids = iv.participants.map(p => p.profileId);
    send(db, ids, 'reschedule', `Interview rescheduled: ${r?.title ?? iv.title}`,
      `Now ${when(iv.startsAt)} (was ${when(was)}).${reason ? ` Reason: ${reason}` : ''}`, iv.requirementId, iv.id, self);
    log(db, self.id, iv.requirementId, `Interview rescheduled for ${r?.title ?? iv.title}: now ${when(iv.startsAt)} (was ${when(was)})`);
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'interviews' });
    return interviewDto(db, iv);
  }

  if ((seg = path.match(/^\/api\/interviews\/([^/]+)\/participants\/([^/]+)$/)) && m === 'PUT') {
    const iv = db.interviews.find(x => x.id === seg![1]);
    const p = iv?.participants.find(x => x.profileId === seg![2]);
    if (!iv || !p) throw notFound();
    const att = b['attendance'], out = b['outcome'];
    if (att !== undefined && att !== null) {
      if (att !== 'pending' && att !== 'appeared' && att !== 'no_show') throw bad('Unknown attendance value.');
      p.attendance = att;
    }
    if (out !== undefined && out !== null) {
      if (out !== 'pending' && out !== 'selected' && out !== 'rejected') throw bad('Unknown outcome value.');
      p.outcome = out;
      if (out !== 'pending') p.attendance = 'appeared';
    }
    if (iv.participants.every(x => x.outcome !== 'pending') && new Date(iv.startsAt).getTime() <= Date.now()) iv.status = 'completed';
    save(db);
    emit({ kind: 'changed', profileIds: 'all', topic: 'interviews' });
    return undefined;
  }

  if ((seg = path.match(/^\/api\/interviews\/([^/]+)$/)) && m === 'DELETE') {
    const iv = db.interviews.find(x => x.id === seg![1]);
    if (!iv) throw notFound();
    iv.status = 'cancelled';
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
    return candidatesOf(db)
      .filter(p => !minFree || freeHours(p) >= minFree)
      .filter(p => !q('skill') || (skill !== undefined && p.has.includes(skill.id)))
      .filter(p => !term || p.fullName.toLowerCase().includes(term) || (p.title ?? '').toLowerCase().includes(term)
        || names(db, p.has).some(n => n.toLowerCase().includes(term)))
      .sort((a, b) => a.hoursBooked - b.hoursBooked || a.fullName.localeCompare(b.fullName))
      .map(p => poolDto(db, p));
  }
  if ((seg = path.match(/^\/api\/profiles\/([^/]+)\/resume-url$/)) && m === 'GET') return resumeUrl(seg[1]);
  if (path === '/api/clients' && m === 'GET') return [...db.clients].sort((a, b) => a.name.localeCompare(b.name));
  if (path === '/api/dashboard' && m === 'GET') return dashboard(db, q('period') ?? '30d');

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
  return { url: URL.createObjectURL(new Blob([bytes], { type })) };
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

function dashboard(db: Db, periodIn: string): Dashboard {
  const period = periodIn === '90d' || periodIn === '12m' ? periodIn : '30d';
  const now = new Date();
  const nowT = now.getTime();
  const since = period === '30d' ? new Date(nowT - 30 * 86_400_000)
    : period === '90d' ? new Date(nowT - 90 * 86_400_000)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, now.getUTCDate(), now.getUTCHours(), now.getUTCMinutes()));
  const sinceT = since.getTime();

  const facts = db.interviews.filter(i => i.status !== 'cancelled' && new Date(i.startsAt).getTime() >= sinceT && new Date(i.startsAt).getTime() <= nowT + 60 * 86_400_000)
    .flatMap(i => {
      const r = db.requirements.find(x => x.id === i.requirementId);
      return i.participants.map(p => ({ t: new Date(i.startsAt).getTime(), requirementId: i.requirementId, clientId: r?.clientId ?? null, ...p }));
    });
  const past = facts.filter(f => f.t <= nowT);
  const candidates = candidatesOf(db);
  const openReqs = db.requirements.filter(r => r.status === 'open');
  const shortlists = db.shortlists.filter(s => new Date(s.createdAt).getTime() >= sinceT).map(s => ({
    ...s, reqCreated: db.requirements.find(r => r.id === s.requirementId)?.createdAt ?? s.createdAt,
  }));
  const appeared = past.filter(f => f.attendance === 'appeared').length;
  const selected = past.filter(f => f.outcome === 'selected').length;
  const round1 = (n: number) => Math.round(n * 10) / 10;

  const point = (label: string, slice: typeof facts) => ({
    label, scheduled: slice.length, appeared: slice.filter(f => f.attendance === 'appeared').length, selected: slice.filter(f => f.outcome === 'selected').length,
  });
  const trend = [];
  if (period === '30d') {
    for (let start = sinceT; start < nowT; start += 7 * 86_400_000) {
      trend.push(point(new Date(start).toLocaleString('en', { day: 'numeric', month: 'short' }), facts.filter(f => f.t >= start && f.t < start + 7 * 86_400_000)));
    }
  } else {
    for (let m = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + 1, 1)); m.getTime() <= nowT; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) {
      const end = Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1);
      trend.push(point(m.toLocaleString('en', { month: 'short', timeZone: 'UTC' }), facts.filter(f => f.t >= m.getTime() && f.t < end)));
    }
  }

  const reqsInPeriod = db.requirements.filter(r => new Date(r.createdAt).getTime() >= sinceT);
  const funnel = [
    { label: 'Matched automatically', value: reqsInPeriod.reduce((n, r) => n + rankFor(db, r).filter(m => m.total >= 50).length, 0) },
    { label: 'Notified', value: db.notifications.filter(n => new Date(n.createdAt).getTime() >= sinceT && (n.type === 'match' || n.type === 'note')).length },
    { label: 'Interested', value: db.interests.filter(i => new Date(i.createdAt).getTime() >= sinceT).length },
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
      interviewsScheduled: facts.length,
      interviewsAppeared: appeared,
      selected,
      showRate: past.length === 0 ? 0 : round1((100 * appeared) / past.length),
      selectionRate: appeared === 0 ? 0 : round1((100 * selected) / appeared),
      avgDaysToShortlist: shortlists.length === 0 ? 0
        : round1(shortlists.reduce((n, s) => n + (new Date(s.createdAt).getTime() - new Date(s.reqCreated).getTime()) / 86_400_000, 0) / shortlists.length),
    },
    trend, funnel, techStack: tech, clients,
    availability: [
      { label: 'Fully booked', count: candidates.filter(p => p.hoursBooked >= 40).length },
      { label: '1–15 h free', count: candidates.filter(p => freeHours(p) >= 1 && freeHours(p) <= 15).length },
      { label: '16–31 h free', count: candidates.filter(p => freeHours(p) >= 16 && freeHours(p) <= 31).length },
      { label: '32 h+ free', count: candidates.filter(p => freeHours(p) >= 32).length },
    ],
  };
}
