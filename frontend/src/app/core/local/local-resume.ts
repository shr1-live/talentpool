// Resume builder for the local data source. Mirrors ResumeEndpoints in the .NET API.
// Helpers that live in local-api.ts are passed in to avoid a circular import.
import { HttpRequest } from '@angular/common/http';
import { ResumeData, ResumeDoc, ResumeKeyword, ResumeListItem, ResumePerson, ResumeTarget } from '../models';
import { practiceTermsIn } from '../resume-keywords';
import { SkillCatalog } from './engine';
import { NO_MATCH, failWith } from './local-extra';
import { Db, DbProfile, DbResume, NotificationType } from './seed';

interface ResumeDeps {
  save: (db: Db) => void;
  emit: (e: { kind: 'changed'; profileIds: string[] | 'all'; topic: string }) => void;
  send: (db: Db, to: string[], type: NotificationType, title: string, body: string, requirementId: string | null, interviewId: string | null, sender: DbProfile | null) => number;
}

const MAX_JSON = 60_000;

export function resumeTarget(db: Db, requirementId: string): ResumeTarget | null {
  const r = db.requirements.find(x => x.id === requirementId);
  if (!r) return null;
  const catalog = new SkillCatalog(db.skills);
  const keywords: ResumeKeyword[] = [];
  const seen = new Set<number>();
  const add = (ids: number[], kind: ResumeKeyword['kind']) => {
    for (const id of ids) {
      const s = catalog.get(id);
      if (!s || seen.has(id)) continue;
      seen.add(id);
      keywords.push({ term: s.name, kind, aliases: [...new Set([s.name, ...s.aliases].map(a => a.toLowerCase()))] });
    }
  };
  add(r.must, 'must');
  add(r.nice, 'nice');
  add(catalog.extract(r.description).map(s => s.id), 'jd');
  // A practice term that is also a skill keyword (Agile, say) is listed once, as the skill.
  const skillAliases = new Set(keywords.flatMap(k => k.aliases));
  keywords.push(...practiceTermsIn(r.description).filter(t => !t.aliases.some(a => skillAliases.has(a))));
  return { requirementId: r.id, title: r.title, client: db.clients.find(c => c.id === r.clientId)?.name ?? null, description: r.description, keywords };
}

function person(db: Db, p: DbProfile): ResumePerson {
  const catalog = new SkillCatalog(db.skills);
  return { profileId: p.id, fullName: p.fullName, email: p.email, location: p.location, title: p.title, yearsExperience: p.yearsExperience, skills: p.has.map(id => catalog.name(id)) };
}

export const findResume = (db: Db, profileId: string, requirementId: string | null) =>
  db.resumes.find(x => x.profileId === profileId && x.requirementId === requirementId);

function doc(db: Db, p: DbProfile, requirementId: string | null): ResumeDoc {
  const row = findResume(db, p.id, requirementId);
  return {
    resume: row?.data ?? null, updatedAt: row?.updatedAt ?? null,
    editedBy: row?.updatedBy ? db.profiles.find(x => x.id === row.updatedBy)?.fullName ?? null : null,
    target: requirementId ? resumeTarget(db, requirementId) : null,
    person: person(db, p),
    master: requirementId ? findResume(db, p.id, null)?.data ?? null : null,
  };
}

function validate(data: unknown): ResumeData {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw failWith(400, 'Send the resume as an object.');
  const d = data as ResumeData;
  if (JSON.stringify(d).length > MAX_JSON) throw failWith(400, 'The resume is too long. Keep it to about two pages.');
  for (const k of ['skills', 'experience', 'projects', 'education', 'certifications', 'links'] as const) {
    if (d[k] !== undefined && !Array.isArray(d[k])) throw failWith(400, `${k} must be a list.`);
  }
  return d;
}

/** /api/me/resumes… for the signed-in person. */
export function resumeMeRoutes(db: Db, req: HttpRequest<unknown>, path: string, self: DbProfile, deps: ResumeDeps): unknown {
  const m = req.method;
  let seg: RegExpMatchArray | null;

  // Browser-only mode has no AI key, so AI help is off and the rule-based check is used.
  if (path === '/api/resume-ai/status' && m === 'GET') return { enabled: false };

  if (path === '/api/me/resumes' && m === 'GET') {
    return db.resumes.filter(x => x.profileId === self.id)
      .sort((a, b) => (a.requirementId === null ? -1 : b.requirementId === null ? 1 : b.updatedAt.localeCompare(a.updatedAt)))
      .map((x): ResumeListItem => {
        const r = x.requirementId ? db.requirements.find(q => q.id === x.requirementId) : null;
        return { requirementId: x.requirementId, title: r?.title ?? 'Master resume', client: db.clients.find(c => c.id === r?.clientId)?.name ?? null, updatedAt: x.updatedAt };
      });
  }

  if ((seg = path.match(/^\/api\/me\/resumes\/([^/]+)$/))) {
    const requirementId = seg[1] === 'master' ? null : seg[1];
    if (requirementId && !db.requirements.some(r => r.id === requirementId)) throw failWith(404, 'That requirement no longer exists.');
    if (m === 'GET') return doc(db, self, requirementId);
    if (m === 'PUT') {
      const data = validate(((req.body ?? {}) as { data?: unknown }).data);
      const at = new Date().toISOString();
      const row = findResume(db, self.id, requirementId);
      if (row) { row.data = data; row.updatedAt = at; row.updatedBy = null; }
      else db.resumes.push({ profileId: self.id, requirementId, data, createdAt: at, updatedAt: at, updatedBy: null } satisfies DbResume);
      deps.save(db);
      deps.emit({ kind: 'changed', profileIds: 'all', topic: 'resumes' });
      return { updatedAt: at };
    }
    if (m === 'DELETE' && requirementId) {
      db.resumes = db.resumes.filter(x => !(x.profileId === self.id && x.requirementId === requirementId));
      deps.save(db);
      deps.emit({ kind: 'changed', profileIds: 'all', topic: 'resumes' });
      return undefined;
    }
  }
  return NO_MATCH;
}

/** Sales: read a candidate's tailored resume and ask for one. */
export function resumeSalesRoutes(db: Db, req: HttpRequest<unknown>, path: string, self: DbProfile, deps: ResumeDeps): unknown {
  const m = req.method;
  let seg: RegExpMatchArray | null;

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/resumes\/([^/]+)$/))) {
    const p = db.profiles.find(x => x.id === seg![2]);
    const r = db.requirements.find(x => x.id === seg![1]);
    if (!p || !r) throw failWith(404, 'Not found.');
    // GET returns resume null when nothing is saved: the builder drafts one from their master resume or profile.
    if (m === 'GET') return doc(db, p, r.id);
    if (m === 'PUT') {
      const data = validate(((req.body ?? {}) as { data?: unknown }).data);
      const at = new Date().toISOString();
      const row = findResume(db, p.id, r.id);
      if (row) { row.data = data; row.updatedAt = at; row.updatedBy = self.id; }
      else db.resumes.push({ profileId: p.id, requirementId: r.id, data, createdAt: at, updatedAt: at, updatedBy: self.id });
      deps.send(db, [p.id], 'system', `Resume prepared for ${r.title}`,
        `${self.fullName} prepared a resume for this role from your profile. Open Resume to check it and change anything that isn't right.`, r.id, null, self);
      deps.save(db);
      deps.emit({ kind: 'changed', profileIds: 'all', topic: 'resumes' });
      return { updatedAt: at };
    }
  }

  if ((seg = path.match(/^\/api\/requirements\/([^/]+)\/resume-request$/)) && m === 'POST') {
    const r = db.requirements.find(x => x.id === seg![1]);
    const profileId = ((req.body ?? {}) as { profileId?: string }).profileId;
    const p = db.profiles.find(x => x.id === profileId);
    if (!r || !p) throw failWith(404, 'Not found.');
    deps.send(db, [p.id], 'system', `Tailor your resume for ${r.title}`,
      `${self.fullName} asked for a resume tailored to this role. Open the resume builder from Opportunities, check the keywords, and save.`, r.id, null, self);
    deps.save(db);
    return undefined;
  }
  return NO_MATCH;
}
