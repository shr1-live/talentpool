// Local data mode: resource approvals. Mirrors backend Endpoints/ApprovalEndpoints.cs and Services/ApprovalService.cs.
import { HttpRequest } from '@angular/common/http';
import { Approval, ApprovalLink, ApprovalStatus } from '../models';
import { NO_MATCH, failWith } from './local-extra';
import { Db, DbApproval, DbProfile, NotificationType, newId } from './seed';

interface Deps {
  save: (db: Db) => void;
  emit: (e: { kind: 'changed'; profileIds: string[] | 'all'; topic: string }) => void;
  send: (db: Db, to: string[], type: NotificationType, title: string, body: string, requirementId: string | null, interviewId: string | null, sender: DbProfile | null) => number;
  log: (db: Db, actorId: string | null, requirementId: string | null, message: string) => void;
}

const LINK_DAYS = 14;
const MAX = 25;
const canDecide = (p: DbProfile) => p.role === 'manager' || p.role === 'admin';
const free = (p: DbProfile) => Math.max(40 - p.hoursBooked, 0);
const nowIso = () => new Date().toISOString();

function token(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** Interviews still ahead per person. */
export function upcomingOf(db: Db, profileId: string): number {
  const now = Date.now();
  return db.interviews.filter(i => i.status !== 'cancelled' && i.status !== 'completed' && +new Date(i.startsAt) > now && i.participants.some(p => p.profileId === profileId)).length;
}
export function nextInterviewOf(db: Db, profileId: string): string | null {
  const now = Date.now();
  const next = db.interviews.filter(i => i.status !== 'cancelled' && i.status !== 'completed' && +new Date(i.startsAt) > now && i.participants.some(p => p.profileId === profileId))
    .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt))[0];
  return next?.startsAt ?? null;
}
export function appearedOf(db: Db, profileId: string): number {
  return db.interviews.reduce((n, i) => n + i.participants.filter(p => p.profileId === profileId && p.attendance === 'appeared').length, 0);
}
/** "pending", or the latest answer from the last 30 days. */
export function latestApproval(db: Db, profileId: string): ApprovalStatus | null {
  const since = Date.now() - 30 * 86_400_000;
  const mine = (db.approvals ?? []).filter(a => a.profileId === profileId);
  if (mine.some(a => a.status === 'pending')) return 'pending';
  const last = mine.filter(a => (a.status === 'approved' || a.status === 'declined') && a.decidedAt && +new Date(a.decidedAt) >= since)
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))[0];
  return last?.status ?? null;
}

function approvers(db: Db, approverId: string | null): DbProfile[] {
  if (approverId) return db.profiles.filter(p => p.id === approverId && p.active && canDecide(p));
  const managers = db.profiles.filter(p => p.active && p.role === 'manager');
  return managers.length ? managers : db.profiles.filter(p => p.active && p.role === 'admin');
}

function dto(db: Db, a: DbApproval, viewer: DbProfile | null): Approval {
  const p = db.profiles.find(x => x.id === a.profileId)!;
  const r = a.requirementId ? db.requirements.find(x => x.id === a.requirementId) : undefined;
  const name = (id: string | null) => (id ? db.profiles.find(x => x.id === id)?.fullName ?? null : null);
  const lead = !!viewer && canDecide(viewer);
  const link = lead && a.status === 'pending'
    ? db.approvalLinks.filter(l => l.requestId === a.id && l.approverId === viewer!.id && +new Date(l.expiresAt) > Date.now()).sort((x, y) => y.expiresAt.localeCompare(x.expiresAt))[0]?.token ?? null
    : null;
  return {
    id: a.id, profileId: a.profileId, name: p.fullName, title: p.title, avatarHue: p.avatarHue, requirementId: a.requirementId, requirementTitle: r?.title ?? null,
    client: r?.clientId ? db.clients.find(c => c.id === r.clientId)?.name ?? null : null, requestedBy: name(a.requestedBy), approver: name(a.approverId),
    hoursPerWeek: a.hoursPerWeek, startDate: a.startDate, note: a.note, status: a.status, decisionNote: a.decisionNote, decidedBy: name(a.decidedBy),
    decidedVia: a.decidedVia, decidedAt: a.decidedAt, createdAt: a.createdAt, freeHours: free(p), hoursBooked: p.hoursBooked, currentProject: p.currentProject,
    projectEndDate: p.projectEndDate, upcomingInterviews: upcomingOf(db, p.id),
    otherPending: db.approvals.filter(x => x.profileId === p.id && x.status === 'pending' && x.id !== a.id).length,
    canDecide: lead && a.status === 'pending', myLink: link,
  };
}

function decide(db: Db, id: string, decision: unknown, note: unknown, via: unknown, decider: DbProfile, deps: Deps): { row: DbApproval | null; error: string | null } {
  if (decision !== 'approved' && decision !== 'declined') return { row: null, error: 'Answer approved or declined.' };
  if (typeof note === 'string' && note.length > 500) return { row: null, error: 'Keep the note under 500 characters.' };
  const row = db.approvals.find(a => a.id === id);
  if (!row) return { row: null, error: 'Not found.' };
  if (row.status !== 'pending') {
    if (row.status === 'cancelled') return { row, error: 'Sales withdrew this request.' };
    const by = db.profiles.find(p => p.id === row.decidedBy)?.fullName;
    return { row, error: `Already ${row.status}${by ? ' by ' + by : ''}.` };
  }
  const now = nowIso();
  row.status = decision;
  row.decisionNote = typeof note === 'string' && note.trim() ? note.trim() : null;
  row.decidedBy = decider.id;
  row.decidedVia = via === 'email' || via === 'teams' || via === 'mobile' ? via : 'app';
  row.decidedAt = now;
  if (decision === 'approved' && row.requirementId) {
    const sl = db.shortlists.find(s => s.requirementId === row.requirementId && s.profileId === row.profileId);
    if (!sl) db.shortlists.push({ requirementId: row.requirementId, profileId: row.profileId, addedBy: row.requestedBy ?? decider.id, createdAt: now, stage: 'shortlisted', stageChangedAt: now });
    else if (sl.stage === 'released') { sl.stage = 'shortlisted'; sl.stageChangedAt = now; }
  }
  const person = db.profiles.find(p => p.id === row.profileId)?.fullName ?? 'This person';
  const target = db.requirements.find(r => r.id === row.requirementId)?.title ?? 'general availability';
  const verb = decision === 'approved' ? 'Approved' : 'Declined';
  const text = `${decider.fullName} ${verb.toLowerCase()} the request${row.decisionNote ? ': ' + row.decisionNote : '.'}${decision === 'approved' && row.requirementId ? ' They are on the shortlist now.' : ''}`;
  if (row.requestedBy) deps.send(db, [row.requestedBy], 'approval', `${verb}: ${person} for ${target}`, text, row.requirementId, null, decider);
  deps.log(db, decider.id, row.requirementId, `${verb} ${person} (${row.decidedVia})`);
  return { row, error: null };
}

/** Signed-in routes under /api/approvals (Sales, managers, admins). */
export function approvalRoutes(db: Db, req: HttpRequest<unknown>, path: string, self: DbProfile, deps: Deps): unknown {
  if (!path.startsWith('/api/approvals')) return NO_MATCH;
  if (self.role !== 'sales' && self.role !== 'manager' && self.role !== 'admin') throw failWith(403, 'Sales only.');
  const m = req.method;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const q = (k: string) => req.params.get(k);
  const inbox = (a: DbApproval) => canDecide(self) && a.status === 'pending' && (!a.approverId || a.approverId === self.id || self.role === 'admin');
  let seg: RegExpMatchArray | null;

  if (path === '/api/approvals' && m === 'GET') {
    const box = q('box'), status = q('status');
    return db.approvals
      .filter(a => box === 'inbox' ? inbox(a) : box === 'sent' ? a.requestedBy === self.id : true)
      .filter(a => !status || status === 'all' || a.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 500).map(a => dto(db, a, self));
  }
  if (path === '/api/approvals/summary' && m === 'GET')
    return { toDecide: db.approvals.filter(inbox).length, waiting: db.approvals.filter(a => a.status === 'pending' && a.requestedBy === self.id).length };
  if (path === '/api/approvals/approvers' && m === 'GET')
    return db.profiles.filter(p => p.active && canDecide(p)).sort((a, b) => Number(a.role === 'admin') - Number(b.role === 'admin') || a.fullName.localeCompare(b.fullName))
      .map(p => ({ id: p.id, fullName: p.fullName, title: p.title, pending: db.approvals.filter(a => a.status === 'pending' && a.approverId === p.id).length }));

  if (path === '/api/approvals' && m === 'POST') {
    const ids = [...new Set((Array.isArray(b['profileIds']) ? b['profileIds'] : []) as string[])];
    if (!ids.length) throw failWith(400, 'Pick at least one person.');
    if (ids.length > MAX) throw failWith(400, `Ask about at most ${MAX} people at a time.`);
    const note = typeof b['note'] === 'string' ? (b['note'] as string).trim() : '';
    if (note.length > 500) throw failWith(400, 'Keep the note under 500 characters.');
    const hours = typeof b['hoursPerWeek'] === 'number' ? b['hoursPerWeek'] as number : null;
    if (hours !== null && (hours < 1 || hours > 40)) throw failWith(400, 'Hours per week must be between 1 and 40.');
    const requirementId = (b['requirementId'] as string | null) ?? null;
    const r = requirementId ? db.requirements.find(x => x.id === requirementId) : undefined;
    if (requirementId && !r) throw failWith(400, 'That requirement no longer exists.');
    const approverId = (b['approverId'] as string | null) ?? null;
    const leads = approvers(db, approverId);
    if (!leads.length) throw failWith(400, approverId ? "That person can't approve requests." : 'There is no team lead to ask yet. An admin can make someone a manager.');
    const people = db.profiles.filter(p => ids.includes(p.id) && p.active && p.role === 'candidate');
    if (!people.length) throw failWith(400, 'Only active candidates can be requested.');
    const existing = db.approvals.filter(a => ids.includes(a.profileId) && a.requirementId === requirementId && a.status === 'pending');
    const now = nowIso();
    const created: DbApproval[] = people.filter(p => !existing.some(e => e.profileId === p.id)).map(p => ({
      id: newId(), profileId: p.id, requirementId, requestedBy: self.id, approverId, hoursPerWeek: Math.round(hours ?? r?.hoursNeeded ?? 40),
      startDate: (b['startDate'] as string | null) ?? r?.startDate ?? null, note: note || null, status: 'pending', decisionNote: null,
      decidedBy: null, decidedVia: null, decidedAt: null, remindedAt: null, createdAt: now,
    }));
    db.approvals.push(...created);
    const expiresAt = new Date(Date.now() + LINK_DAYS * 86_400_000).toISOString();
    for (const a of created) for (const l of leads) db.approvalLinks.push({ token: token(), requestId: a.id, approverId: l.id, expiresAt });
    if (created.length) {
      const first = people.find(p => p.id === created[0].profileId)!;
      const title = created.length === 1 ? `Is ${first.fullName} free? ${self.fullName} is asking` : `${self.fullName} is asking about ${created.length} people`;
      const body = `For ${r?.title ?? 'general availability'}. Needs ${created[0].hoursPerWeek} h/week.${note ? ' Note: ' + note : ''}`;
      deps.send(db, leads.map(l => l.id), 'approval', title, body, requirementId, null, self);
      deps.log(db, self.id, requirementId, created.length === 1 ? `Asked a lead to confirm ${first.fullName}` : `Asked a lead to confirm ${created.length} people`);
    }
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'approvals' });
    return [...created, ...existing].map(a => dto(db, a, self));
  }

  if ((seg = path.match(/^\/api\/approvals\/([^/]+)\/decision$/)) && m === 'POST') {
    if (!canDecide(self)) throw failWith(403, 'Only team leads and managers can answer.');
    const { row, error } = decide(db, seg[1], b['decision'], b['note'], b['via'], self, deps);
    if (!row) throw failWith(error === 'Not found.' ? 404 : 400, error!);
    if (error) throw failWith(409, error);
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'approvals' });
    return dto(db, row, self);
  }
  if (path === '/api/approvals/decisions' && m === 'POST') {
    if (!canDecide(self)) throw failWith(403, 'Only team leads and managers can answer.');
    const ids = [...new Set((Array.isArray(b['ids']) ? b['ids'] : []) as string[])].slice(0, 100);
    let decided = 0;
    for (const id of ids) if (!decide(db, id, b['decision'], b['note'], 'app', self, deps).error) decided++;
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'approvals' });
    return { decided, skipped: ids.length - decided };
  }
  if ((seg = path.match(/^\/api\/approvals\/([^/]+)\/remind$/)) && m === 'POST') {
    const row = db.approvals.find(a => a.id === seg![1]);
    if (!row) throw failWith(404, 'Not found.');
    if (row.status !== 'pending') throw failWith(400, 'This request is already answered.');
    if (row.remindedAt && +new Date(row.remindedAt) > Date.now() - 2 * 3_600_000) throw failWith(400, 'A reminder went out less than two hours ago.');
    row.remindedAt = nowIso();
    const person = db.profiles.find(p => p.id === row.profileId)!;
    deps.send(db, approvers(db, row.approverId).map(l => l.id), 'approval', `Reminder: is ${person.fullName} free? ${self.fullName} is asking`,
      `For ${db.requirements.find(r => r.id === row.requirementId)?.title ?? 'general availability'}. Needs ${row.hoursPerWeek} h/week.`, row.requirementId, null, self);
    deps.save(db);
    return undefined;
  }
  if ((seg = path.match(/^\/api\/approvals\/([^/]+)$/)) && m === 'DELETE') {
    const row = db.approvals.find(a => a.id === seg![1]);
    if (!row) throw failWith(404, 'Not found.');
    if (row.requestedBy !== self.id && !canDecide(self)) throw failWith(403, 'Only the person who asked can withdraw it.');
    if (row.status !== 'pending') throw failWith(409, 'This request is already answered.');
    row.status = 'cancelled';
    row.decidedAt = nowIso();
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'approvals' });
    return undefined;
  }
  return NO_MATCH;
}

/** The one-tap page: /api/approval-links/{tokens}. No sign-in; the tokens say who is answering. */
export function approvalLinkRoutes(db: Db, req: HttpRequest<unknown>, path: string, deps: Deps): unknown {
  const seg = path.match(/^\/api\/approval-links\/([^/]+)$/);
  if (!seg) return NO_MATCH;
  const tokens = [...new Set(decodeURIComponent(seg[1]).split(',').map(t => t.trim()).filter(t => t.length >= 32 && t.length <= 100))].slice(0, MAX);
  const found = (db.approvalLinks ?? []).filter(l => tokens.includes(l.token) && +new Date(l.expiresAt) > Date.now());
  if (!found.length) throw failWith(404, 'This link has expired. Open TalentPool to answer.');
  const out = (): ApprovalLink[] => found.flatMap(l => {
    const a = db.approvals.find(x => x.id === l.requestId);
    const lead = db.profiles.find(p => p.id === l.approverId);
    return a && lead ? [{ request: { ...dto(db, a, null), canDecide: a.status === 'pending' }, approverName: lead.fullName, token: l.token }] : [];
  });
  if (req.method === 'GET') return out();
  if (req.method === 'POST') {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const via = b['via'] === 'mobile' || b['via'] === 'teams' ? b['via'] : 'email';
    for (const l of found) {
      const lead = db.profiles.find(p => p.id === l.approverId);
      if (!lead || !lead.active || !canDecide(lead)) continue;
      const { error } = decide(db, l.requestId, b['decision'], b['note'], via, lead, deps);
      if (error && error !== 'Not found.' && !error.startsWith('Already') && !error.startsWith('Sales withdrew')) throw failWith(400, error);
    }
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'approvals' });
    return out();
  }
  return NO_MATCH;
}
