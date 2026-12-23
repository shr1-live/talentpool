// Portfolio, reports and admin for the local data source. Mirrors ReportService, MeEndpoints.PortfolioAsync
// and AdminEndpoints in the .NET API. Helpers that live in local-api.ts are passed in to avoid a circular import.
import { HttpRequest } from '@angular/common/http';
import { latestApproval, nextInterviewOf, upcomingOf } from './local-approvals';
import { AdminClient, AdminSkill, AdminUser, CandidateTrack, CountRow, Portfolio, Profile, Report, Team, TeamMember } from '../models';
import { normalise as normaliseText } from './engine';
import { Db, DbProfile } from './seed';

/** Returned by a router when the path isn't one of its own. */
export const NO_MATCH = Symbol('no-match');

class Fail extends Error {
  constructor(readonly status: number, readonly body: unknown) { super('Request failed'); }
}
/** local-api.ts turns these into HTTP errors. */
export const isFail = (e: unknown): e is Fail => e instanceof Fail;
const bad = (error: string) => new Fail(400, { error });
export const failWith = (status: number, error: string) => new Fail(status, { error });
const conflict = (error: string) => new Fail(409, { error });
const notFound = () => new Fail(404, { error: 'Not found.' });

const freeHours = (p: DbProfile) => Math.max(40 - p.hoursBooked, 0);
const day = 86_400_000;

// ---------------------------------------------------------------- portfolio

export function portfolio(db: Db, profileId: string, internalView: boolean,
  deps: { profileDto: (db: Db, p: DbProfile) => Profile; noShowsOf: (db: Db, id: string) => number }): Portfolio {
  const p = db.profiles.find(x => x.id === profileId);
  if (!p) throw notFound();
  const interviews = db.interviews
    .filter(i => i.status !== 'cancelled' && new Date(i.startsAt).getTime() < Date.now())
    .flatMap(i => i.participants.filter(x => x.profileId === profileId).map(x => ({ i, x })))
    .sort((a, b) => b.i.startsAt.localeCompare(a.i.startsAt)).slice(0, 30)
    .map(({ i, x }) => {
      const r = db.requirements.find(rr => rr.id === i.requirementId);
      return {
        date: i.startsAt, role: r?.title ?? i.title, client: r?.clientId ? db.clients.find(c => c.id === r.clientId)?.name ?? null : null,
        round: i.round, attendance: x.attendance, outcome: x.outcome,
        techRating: internalView ? x.techRating : null, commRating: internalView ? x.commRating : null, outcomeReason: internalView ? x.outcomeReason : null,
      };
    });
  return {
    profile: deps.profileDto(db, p),
    allocations: db.allocations.filter(a => a.profileId === profileId).sort((a, b) => b.startDate.localeCompare(a.startDate))
      .map(a => ({ id: a.id, project: a.project, hoursPerWeek: a.hoursPerWeek, startDate: a.startDate, endDate: a.endDate, createdAt: a.createdAt })),
    interviews, noShows: interviews.filter(i => i.attendance === 'no_show').length, generatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------- reports

const count = (labels: string[]): CountRow[] => {
  const m = new Map<string, number>();
  for (const l of labels) m.set(l, (m.get(l) ?? 0) + 1);
  return [...m.entries()].map(([label, c]) => ({ label, count: c })).sort((a, b) => b.count - a.count);
};

export function sinceFor(period: string, now = Date.now()): number {
  if (period === '30d') return now - 30 * day;
  if (period === '12m') { const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - 12); return d.getTime(); }
  return now - 90 * day;
}

export function report(db: Db, periodIn: string): Report {
  const period = periodIn === '30d' || periodIn === '12m' ? periodIn : '90d';
  const now = Date.now();
  const since = sinceFor(period, now);
  const facts = db.interviews
    .filter(i => i.status !== 'cancelled' && new Date(i.startsAt).getTime() >= since && new Date(i.startsAt).getTime() <= now)
    .flatMap(i => i.participants.map(p => ({ ...p, startsAt: new Date(i.startsAt).getTime(), requirementId: i.requirementId })));
  const appeared = facts.filter(f => f.attendance === 'appeared').length;
  const selected = facts.filter(f => f.outcome === 'selected').length;
  const noShows = facts.filter(f => f.attendance === 'no_show').length;

  const firstSelection = new Map<string, number>();
  for (const f of facts.filter(x => x.outcome === 'selected')) {
    firstSelection.set(f.requirementId, Math.min(firstSelection.get(f.requirementId) ?? Infinity, f.startsAt));
  }
  const days = [...firstSelection.entries()].map(([id, at]) => {
    const r = db.requirements.find(x => x.id === id);
    return r ? (at - new Date(r.createdAt).getTime()) / day : null;
  }).filter((d): d is number => d !== null);

  const today = new Date().toISOString().slice(0, 10);
  const in30 = new Date(now + 30 * day).toISOString().slice(0, 10);
  const people = db.profiles.filter(p => p.role === 'candidate' && p.active);
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const names = new Map(people.map(p => [p.id, p.fullName]));

  return {
    period, appeared, selected, noShows,
    noShowRate: appeared + noShows === 0 ? 0 : round1((100 * noShows) / (appeared + noShows)),
    avgDaysToSelect: days.length ? round1(days.reduce((a, b) => a + b, 0) / days.length) : 0,
    rejectionReasons: count(facts.filter(f => f.attendance === 'appeared' && f.outcome === 'rejected').map(f => f.outcomeReason ?? 'not given')),
    closedReasons: count(db.requirements.filter(r => r.status === 'closed' && r.closedReason && r.closedAt && new Date(r.closedAt).getTime() >= since).map(r => r.closedReason!)),
    declineReasons: count(facts.filter(f => f.rsvp === 'declined').map(f => f.rsvpReason ?? 'not given')),
    longestAvailable: people.filter(p => p.availableSince && freeHours(p) > 0)
      .map(p => ({ profileId: p.id, name: p.fullName, title: p.title, days: Math.floor((now - new Date(p.availableSince!).getTime()) / day), freeHours: freeHours(p) }))
      .sort((a, b) => b.days - a.days).slice(0, 10),
    availableSoon: people.filter(p => p.projectEndDate && p.projectEndDate >= today && p.projectEndDate <= in30)
      .map(p => ({
        profileId: p.id, name: p.fullName, title: p.title, endDate: p.projectEndDate!, currentProject: p.currentProject,
        daysLeft: Math.round((new Date(p.projectEndDate!).getTime() - new Date(today).getTime()) / day),
      }))
      .sort((a, b) => a.daysLeft - b.daysLeft),
    repeatNoShows: count(facts.filter(f => f.attendance === 'no_show').map(f => names.get(f.profileId) ?? 'Former user')).filter(c => c.count >= 2).slice(0, 10),
  };
}

// ---------------------------------------------------------------- admin

interface AdminDeps {
  save: (db: Db) => void;
  emit: (e: { kind: 'changed'; profileIds: 'all'; topic: string }) => void;
  log: (db: Db, actorId: string | null, requirementId: string | null, message: string) => void;
}

export function adminRoutes(db: Db, req: HttpRequest<unknown>, path: string, self: DbProfile, deps: AdminDeps): unknown {
  const m = req.method;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const q = (req.params.get('q') ?? '').trim().toLowerCase();
  let seg: RegExpMatchArray | null;
  const done = (topic: string) => { deps.save(db); deps.emit({ kind: 'changed', profileIds: 'all', topic }); return undefined; };

  if (path === '/api/admin/users' && m === 'GET') {
    return db.profiles
      .filter(p => !q || p.fullName.toLowerCase().includes(q) || p.email.toLowerCase().includes(q))
      .sort((a, b) => Number(!!b.requestedRole) - Number(!!a.requestedRole) || a.role.localeCompare(b.role) || a.fullName.localeCompare(b.fullName))
      .map((p): AdminUser => ({ id: p.id, name: p.fullName, email: p.email, role: p.role, active: p.active, title: p.title, updatedAt: p.updatedAt, linked: !!p.passwordHash, requestedRole: p.requestedRole ?? null }));
  }
  if ((seg = path.match(/^\/api\/admin\/users\/([^/]+)$/)) && m === 'PUT') {
    if (seg[1] === self.id) throw bad("You can't change your own role or turn off your own account.");
    const p = db.profiles.find(x => x.id === seg![1]);
    if (!p) throw notFound();
    const role = b['role'], active = b['active'];
    if (role !== undefined && role !== 'candidate' && role !== 'sales' && role !== 'manager' && role !== 'admin') throw bad('Role must be candidate, sales, manager or admin.');
    const changes: string[] = [];
    if (role && role !== p.role) { changes.push(`role ${p.role} → ${role}`); p.role = role as DbProfile['role']; }
    if (role && p.requestedRole) { if (!changes.length) changes.push(`request for ${p.requestedRole} access declined`); p.requestedRole = null; }
    if (typeof active === 'boolean' && active !== p.active) { changes.push(active ? 'turned on' : 'turned off'); p.active = active; }
    if (changes.length === 0) return undefined;
    p.updatedAt = new Date().toISOString();
    deps.log(db, self.id, null, `Admin: ${p.fullName} ${changes.join(', ')}`);
    return done('profiles');
  }

  if (path === '/api/admin/clients' && m === 'GET') {
    return [...db.clients].sort((a, b) => a.name.localeCompare(b.name))
      .map((c): AdminClient => ({ id: c.id, name: c.name, location: c.location, requirements: db.requirements.filter(r => r.clientId === c.id).length }));
  }
  if ((seg = path.match(/^\/api\/admin\/clients\/([^/]+)$/)) && m === 'PUT') {
    const name = String(b['name'] ?? '').trim();
    if (!name) throw bad('Add a name.');
    const c = db.clients.find(x => x.id === seg![1]);
    if (!c) throw notFound();
    if (db.clients.some(x => x.id !== c.id && x.name.toLowerCase() === name.toLowerCase())) throw conflict('Another client already has that name. Merge them instead.');
    c.name = name;
    return done('requirements');
  }
  if ((seg = path.match(/^\/api\/admin\/clients\/([^/]+)\/merge$/)) && m === 'POST') {
    const intoId = String(b['intoId'] ?? '');
    if (intoId === seg[1]) throw bad('Pick a different client to merge into.');
    const from = db.clients.find(x => x.id === seg![1]), into = db.clients.find(x => x.id === intoId);
    if (!from || !into) throw notFound();
    for (const r of db.requirements) if (r.clientId === from.id) r.clientId = into.id;
    db.clients = db.clients.filter(x => x.id !== from.id);
    deps.log(db, self.id, null, `Admin: client ${from.name} merged into ${into.name}`);
    return done('requirements');
  }

  if (path === '/api/admin/skill-categories' && m === 'GET') return [...new Set(db.skills.map(s => s.category))];
  if (path === '/api/admin/skills' && m === 'GET') {
    return db.skills.filter(s => !q || s.name.toLowerCase().includes(q) || s.slug.includes(q))
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
      .map((s): AdminSkill => ({
        id: s.id, slug: s.slug, name: s.name, category: s.category, aliases: s.aliases,
        people: db.profiles.filter(p => p.has.includes(s.id) || p.learning.includes(s.id)).length,
        requirements: db.requirements.filter(r => r.must.includes(s.id) || r.nice.includes(s.id)).length,
      }));
  }
  if ((seg = path.match(/^\/api\/admin\/skills\/(\d+)$/)) && m === 'PUT') {
    const s = db.skills.find(x => x.id === Number(seg![1]));
    if (!s) throw notFound();
    if (typeof b['name'] === 'string') {
      const name = b['name'].trim();
      if (!name) throw bad('Add a name.');
      if (db.skills.some(x => x.id !== s.id && x.name.toLowerCase() === name.toLowerCase())) throw conflict('Another skill already has that name. Merge them instead.');
      s.name = name;
    }
    if (Array.isArray(b['aliases'])) s.aliases = [...new Set((b['aliases'] as string[]).map(normaliseText).filter(Boolean))];
    if (typeof b['category'] === 'string' && b['category']) {
      if (!db.skills.some(x => x.category === b['category'])) throw bad('Unknown category.');
      s.category = b['category'];
    }
    return done('profiles');
  }
  if ((seg = path.match(/^\/api\/admin\/skills\/(\d+)\/merge$/)) && m === 'POST') {
    const fromId = Number(seg[1]), intoId = Number(b['intoId']);
    if (fromId === intoId) throw bad('Pick a different skill to merge into.');
    const from = db.skills.find(x => x.id === fromId), into = db.skills.find(x => x.id === intoId);
    if (!from || !into) throw notFound();
    let people = 0, requirements = 0;
    for (const p of db.profiles) {
      const had = p.has.includes(fromId), learnt = p.learning.includes(fromId);
      if (!had && !learnt) continue;
      people++;
      p.has = p.has.filter(id => id !== fromId);
      p.learning = p.learning.filter(id => id !== fromId);
      if (had && !p.has.includes(intoId)) p.has.push(intoId);
      if (had) p.learning = p.learning.filter(id => id !== intoId); // "has" wins over "learning"
      else if (!p.has.includes(intoId) && !p.learning.includes(intoId)) p.learning.push(intoId);
    }
    for (const r of db.requirements) {
      const must = r.must.includes(fromId), nice = r.nice.includes(fromId);
      if (!must && !nice) continue;
      requirements++;
      r.must = r.must.filter(id => id !== fromId);
      r.nice = r.nice.filter(id => id !== fromId);
      r.fromJd = r.fromJd.filter(id => id !== fromId);
      if (must && !r.must.includes(intoId)) { r.must.push(intoId); r.nice = r.nice.filter(id => id !== intoId); }
      else if (nice && !r.must.includes(intoId) && !r.nice.includes(intoId)) r.nice.push(intoId);
    }
    into.aliases = [...new Set([...into.aliases, ...from.aliases, normaliseText(from.name)])];
    db.skills = db.skills.filter(x => x.id !== fromId);
    deps.log(db, self.id, null, `Admin: skill ${from.name} merged into ${into.name}`);
    done('profiles');
    return { people, requirements };
  }
  if (path === '/api/admin/recompute' && m === 'POST') {
    return { requirements: db.requirements.filter(r => r.status === 'open').length, candidates: db.profiles.filter(p => p.role === 'candidate').length };
  }
  return NO_MATCH;
}


// ---------------------------------------------------------------- team (mirrors TeamEndpoints)

/** A manager sees themselves and everyone below them (TeamScope in the API); an admin sees everyone (null). */
function teamScope(db: Db, me: DbProfile): Set<string> | null {
  if (me.role === 'admin') return null;
  const seen = new Set([me.id]);
  for (const id of seen) for (const p of db.profiles) if (p.active && p.managerId === id) seen.add(p.id); // a Set grows while it is walked
  return seen;
}

export function team(db: Db, me: DbProfile, periodIn: string): Team {
  const scope = teamScope(db, me);
  const inScope = (id: string | null | undefined) => scope === null || (!!id && scope.has(id));
  const period = periodIn === '90d' || periodIn === '12m' ? periodIn : '30d';
  const now = Date.now();
  const since = period === '30d' ? now - 30 * day : sinceFor(period, now);
  const live = db.interviews.filter(i => i.status !== 'cancelled');
  const reqOwner = new Map(db.requirements.filter(r => r.createdBy).map(r => [r.id, r.createdBy!]));
  const lastLog = new Map<string, number>();
  for (const a of db.activity) if (a.actorId) lastLog.set(a.actorId, Math.max(lastLog.get(a.actorId) ?? 0, +new Date(a.createdAt)));

  const facts = live.flatMap(i => i.participants.map(p => ({ ...p, at: +new Date(i.startsAt), round: i.round, requirementId: i.requirementId, interviewId: i.id })));
  const inPeriod = facts.filter(f => f.at >= since && f.at <= now + 60 * day && (inScope(f.profileId) || inScope(reqOwner.get(f.requirementId))));
  const ivInPeriod = live.filter(i => +new Date(i.startsAt) >= since);

  const members: TeamMember[] = db.profiles.filter(p => p.active && p.role !== 'candidate' && inScope(p.id)).map(o => {
    const mine = db.requirements.filter(r => r.createdBy === o.id);
    const ids = new Set(mine.map(r => r.id));
    const sl = db.shortlists.filter(s => ids.has(s.requirementId));
    const days = mine.flatMap(r => {
      const first = db.shortlists.filter(s => s.requirementId === r.id).map(s => +new Date(s.createdAt));
      return first.length ? [Math.max(0, (Math.min(...first) - +new Date(r.createdAt)) / day)] : [];
    });
    return {
      id: o.id, fullName: o.fullName, role: o.role, title: o.title, requirements: mine.length, openRequirements: mine.filter(r => r.status === 'open').length,
      shortlisted: sl.length, interviews: ivInPeriod.filter(i => i.createdBy === o.id).length,
      selected: inPeriod.filter(f => reqOwner.get(f.requirementId) === o.id && f.outcome === 'selected').length,
      joined: sl.filter(s => s.stage === 'joined').length,
      avgDaysToShortlist: days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length * 10) / 10 : null,
      managerId: o.managerId ?? null, managerName: db.profiles.find(m => m.id === o.managerId)?.fullName ?? null, location: o.location, yearsExperience: o.yearsExperience, email: o.email,
      lastActivity: lastLog.has(o.id) ? new Date(lastLog.get(o.id)!).toISOString() : null,
    };
  }).sort((a, b) => b.requirements - a.requirements || a.fullName.localeCompare(b.fullName));

  const avg = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null;
  const candidates: CandidateTrack[] = db.profiles.filter(p => p.role === 'candidate' && p.active && inScope(p.id)).map(c => {
    const mine = facts.filter(f => f.profileId === c.id && f.at <= now).sort((a, b) => b.at - a.at);
    const last = mine[0];
    return {
      id: c.id, fullName: c.fullName, title: c.title, interviews: mine.length, appeared: mine.filter(f => f.attendance === 'appeared').length,
      noShows: mine.filter(f => f.attendance === 'no_show').length, selected: mine.filter(f => f.outcome === 'selected').length,
      rejected: mine.filter(f => f.outcome === 'rejected').length, inProgress: mine.filter(f => f.outcome === 'next_round' || f.outcome === 'on_hold').length,
      rounds: mine.length ? Math.max(...mine.map(f => f.round)) : 0, lastInterview: last ? new Date(last.at).toISOString() : null, lastOutcome: last?.outcome ?? null,
      avgTech: avg(mine.filter(f => f.techRating != null).map(f => f.techRating!)), avgComm: avg(mine.filter(f => f.commRating != null).map(f => f.commRating!)),
      allocations: db.allocations.filter(a => a.profileId === c.id).length,
      upcoming: upcomingOf(db, c.id), nextInterview: nextInterviewOf(db, c.id), freeHours: Math.max(40 - c.hoursBooked, 0),
      currentProject: c.currentProject, projectEndDate: c.projectEndDate, approval: latestApproval(db, c.id),
      hoursBooked: c.hoursBooked, projectRole: c.projectRole, yearsExperience: c.yearsExperience, location: c.location, openToWork: c.openToWork,
      skills: c.has.map(id => db.skills.find(s => s.id === id)?.name ?? '').filter(Boolean), availableSince: c.availableSince, email: c.email,
      managerId: c.managerId ?? null, managerName: db.profiles.find(m => m.id === c.managerId)?.fullName ?? null, projectId: c.projectId ?? null,
    };
  }).sort((a, b) => b.interviews - a.interviews || a.fullName.localeCompare(b.fullName));

  const past = inPeriod.filter(f => f.at <= now);
  const appeared = past.filter(f => f.attendance === 'appeared').length;
  const selected = past.filter(f => f.outcome === 'selected').length;
  return {
    period,
    totals: {
      members: members.length, openRequirements: db.requirements.filter(r => r.status === 'open' && inScope(r.createdBy)).length, interviewsInPeriod: past.length,
      selections: selected, joined: db.shortlists.filter(s => s.stage === 'joined' && (inScope(s.profileId) || inScope(reqOwner.get(s.requirementId)))).length, noShows: past.filter(f => f.attendance === 'no_show').length,
      selectionRate: appeared ? Math.round(100 * selected / appeared) : null,
    },
    members, candidates, pendingApprovals: (db.approvals ?? []).filter(a => a.status === 'pending').length,
  };
}
