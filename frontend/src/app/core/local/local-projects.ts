// Local data mode: reporting lines and projects. Mirrors backend Endpoints/ProjectEndpoints.cs.
import { HttpRequest } from '@angular/common/http';
import { ManagerOption, Profile, ProjectInfo } from '../models';
import { NO_MATCH, failWith } from './local-extra';
import { Db, DbProfile, DbProject, NotificationType, newId } from './seed';

interface Deps {
  save: (db: Db) => void;
  emit: (e: { kind: 'changed'; profileIds: string[] | 'all'; topic: string }) => void;
  send: (db: Db, to: string[], type: NotificationType, title: string, body: string, requirementId: string | null, interviewId: string | null, sender: DbProfile | null) => number;
  profileDto: (db: Db, p: DbProfile) => Profile;
}

const isLead = (p: DbProfile | undefined) => !!p && p.active && (p.role === 'manager' || p.role === 'admin');

export function managers(db: Db): ManagerOption[] {
  return db.profiles.filter(p => p.active && p.role === 'manager').sort((a, b) => a.fullName.localeCompare(b.fullName))
    .map(p => ({ id: p.id, fullName: p.fullName, title: p.title, teamSize: db.profiles.filter(x => x.active && x.managerId === p.id).length }));
}

export function projectList(db: Db): ProjectInfo[] {
  return [...(db.projects ?? [])].sort((a, b) => a.status.localeCompare(b.status) || a.name.localeCompare(b.name)).map(p => {
    const people = db.profiles.filter(x => x.active && x.projectId === p.id);
    return {
      id: p.id, name: p.name, client: p.client, managerId: p.managerId, managerName: db.profiles.find(m => m.id === p.managerId)?.fullName ?? null,
      status: p.status, members: people.length, hoursBooked: people.reduce((n, x) => n + x.hoursBooked, 0),
    };
  });
}

function createProject(db: Db, rawName: unknown, client: unknown, managerId: string | null): DbProject | string {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || name.length > 120) return 'Give the project a name (at most 120 characters).';
  const existing = db.projects.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing;
  const p: DbProject = {
    id: newId(), name, client: typeof client === 'string' && client.trim() ? client.trim() : null,
    managerId: managerId && isLead(db.profiles.find(x => x.id === managerId)) ? managerId : null, status: 'active', createdAt: new Date().toISOString(),
  };
  db.projects.push(p);
  return p;
}

/** Sets manager and project from request values ('' clears, undefined leaves as is). Returns an error message or null. */
export function applyLinks(db: Db, person: DbProfile, managerId: unknown, projectId: unknown, newName: unknown, _actorId: string): string | null {
  if (typeof managerId === 'string') {
    if (!managerId) person.managerId = null;
    else if (managerId !== person.id && isLead(db.profiles.find(p => p.id === managerId))) person.managerId = managerId;
    else return 'Pick a manager or team lead from the list.';
  }
  let chosen: DbProject | undefined;
  if (typeof newName === 'string' && newName.trim()) {
    const made = createProject(db, newName, null, person.managerId ?? null);
    if (typeof made === 'string') return made;
    chosen = made;
  } else if (typeof projectId === 'string') {
    if (!projectId) { person.projectId = null; person.currentProject = null; return null; }
    chosen = db.projects.find(p => p.id === projectId && p.status === 'active');
    if (!chosen) return 'Pick a project from the list.';
  }
  if (chosen) {
    person.projectId = chosen.id;
    person.currentProject = chosen.name;
    if (!person.managerId && chosen.managerId && chosen.managerId !== person.id) person.managerId = chosen.managerId;
  }
  return null;
}

export function projectRoutes(db: Db, req: HttpRequest<unknown>, path: string, self: DbProfile, deps: Deps): unknown {
  const m = req.method;
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (path === '/api/directory/managers' && m === 'GET') return managers(db);
  if (path === '/api/directory/projects' && m === 'GET') return projectList(db).filter(p => p.status === 'active');
  if (!path.startsWith('/api/team/')) return NO_MATCH;
  if (!isLead(self)) throw failWith(403, 'Managers only.');
  let seg: RegExpMatchArray | null;

  if (path === '/api/team/projects' && m === 'GET') return projectList(db);
  if (path === '/api/team/projects' && m === 'POST') {
    const made = createProject(db, b['name'], b['client'], (b['managerId'] as string | null) ?? self.id);
    if (typeof made === 'string') throw failWith(400, made);
    deps.save(db);
    return projectList(db).find(p => p.id === made.id);
  }
  if ((seg = path.match(/^\/api\/team\/projects\/([^/]+)$/)) && m === 'PUT') {
    const p = db.projects.find(x => x.id === seg![1]);
    if (!p) throw failWith(404, 'Not found.');
    const name = typeof b['name'] === 'string' ? (b['name'] as string).trim() : '';
    if (!name || name.length > 120) throw failWith(400, 'Give the project a name (at most 120 characters).');
    if (db.projects.some(x => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) throw failWith(400, 'Another project already has that name.');
    const mid = (b['managerId'] as string | null) ?? null;
    if (mid && !isLead(db.profiles.find(x => x.id === mid))) throw failWith(400, 'Pick a manager or team lead.');
    if (p.name !== name) for (const person of db.profiles.filter(x => x.projectId === p.id)) person.currentProject = name;
    p.name = name;
    p.client = typeof b['client'] === 'string' && (b['client'] as string).trim() ? (b['client'] as string).trim() : null;
    p.managerId = mid;
    if (b['status'] === 'active' || b['status'] === 'closed') p.status = b['status'];
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return projectList(db).find(x => x.id === p.id);
  }
  if (path === '/api/team/resources' && m === 'POST') {
    const name = typeof b['fullName'] === 'string' ? (b['fullName'] as string).trim() : '';
    if (!name || name.length > 120) throw failWith(400, 'Give the person a name (at most 120 characters).');
    const email = typeof b['email'] === 'string' && (b['email'] as string).trim() ? (b['email'] as string).trim().toLowerCase() : `resource-${Math.random().toString(36).slice(2)}@no-email.invalid`;
    if (db.profiles.some(p => p.email === email)) throw failWith(400, 'Someone with that email is already in TalentPool. Use Add people to find them.');
    const id = crypto.randomUUID();
    const made = { ...db.profiles.find(p => p.role === 'candidate')!, id, email, fullName: name, title: (b['title'] as string) || null, location: (b['location'] as string) || null,
      yearsExperience: Number(b['yearsExperience'] ?? 0), hoursBooked: Math.round(Number(b['hoursBooked'] ?? 0)), managerId: self.role === 'admin' ? null : self.id,
      projectId: null, currentProject: null, projectRole: null, projectEndDate: null, openToWork: true, skills: [], learning: [], updatedAt: new Date().toISOString() } as typeof db.profiles[number];
    db.profiles.push(made);
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return deps.profileDto(db, made);
  }
  if ((seg = path.match(/^\/api\/team\/members\/([^/]+)$/)) && m === 'DELETE') {
    const i = db.profiles.findIndex(p => p.id === seg![1] && p.role !== 'admin');
    if (i < 0) throw failWith(404, 'Not found.');
    if (db.profiles[i]!.id === self.id) throw failWith(400, 'You can\'t remove yourself.');
    db.profiles.splice(i, 1);
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return null;
  }
  if (path === '/api/team/members/unassigned' && m === 'GET')
    return db.profiles.filter(p => p.role !== 'admin' && !p.managerId && p.id !== self.id)
      .map(p => ({ id: p.id, fullName: p.fullName, role: p.role, title: p.title ?? null, email: p.email ?? null, location: p.location ?? null, yearsExperience: p.yearsExperience ?? 0 }));
  if ((seg = path.match(/^\/api\/team\/members\/([^/]+)\/claim$/)) && m === 'POST') {
    const c = db.profiles.find(p => p.id === seg![1] && p.role !== 'admin');
    if (!c) throw failWith(404, 'Not found.');
    if (c.managerId && c.managerId !== self.id) throw failWith(400, 'That person already has a manager. Ask them to change it, or ask an admin.');
    c.managerId = self.id;
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return deps.profileDto(db, c);
  }
  if ((seg = path.match(/^\/api\/team\/(?:candidates|members)\/([^/]+)$/)) && m === 'PUT') {
    const c = db.profiles.find(p => p.id === seg![1] && p.role !== 'admin');
    if (!c) throw failWith(404, 'Not found.');
    if (c.id === self.id) throw failWith(400, 'Edit your own details from your profile or account page.');
    if (typeof b['fullName'] === 'string' && (b['fullName'] as string).trim()) c.fullName = (b['fullName'] as string).trim();
    if (typeof b['location'] === 'string') c.location = (b['location'] as string).trim();
    if (typeof b['yearsExperience'] === 'number') c.yearsExperience = Math.min(50, Math.max(0, b['yearsExperience'] as number));
    const hours = b['hoursBooked'];
    if (typeof hours === 'number' && (hours < 0 || hours > 40)) throw failWith(400, 'Hours booked must be between 0 and 40.');
    const error = applyLinks(db, c, b['managerId'], b['projectId'], undefined, self.id);
    if (error) throw failWith(400, error);
    const end = b['projectEndDate'];
    if (typeof end === 'string') {
      if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw failWith(400, 'Use a valid end date.');
      c.projectEndDate = end || null;
    }
    if (typeof b['projectRole'] === 'string') c.projectRole = (b['projectRole'] as string).trim();
    if (typeof b['title'] === 'string') c.title = (b['title'] as string).trim();
    if (typeof b['openToWork'] === 'boolean') c.openToWork = b['openToWork'] as boolean;
    if (typeof hours === 'number') {
      c.hoursBooked = Math.round(hours);
      if (c.hoursBooked >= 40) c.availableSince = null; else c.availableSince ??= new Date().toISOString();
    }
    c.updatedAt = new Date().toISOString();
    deps.send(db, [c.id], 'system', `${self.fullName} updated your project details`,
      `Project: ${c.currentProject ?? 'none'} · ${c.hoursBooked} h/week booked. Check your profile if anything looks wrong.`, null, null, self);
    deps.save(db);
    deps.emit({ kind: 'changed', profileIds: 'all', topic: 'profiles' });
    return deps.profileDto(db, c);
  }
  return NO_MATCH;
}
