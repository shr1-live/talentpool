// Browser ports of the backend's matching code. Keep in step with:
//   backend/src/TalentPool.Api/Matching/MatchingEngine.cs
//   backend/src/TalentPool.Api/Matching/SkillCatalog.cs
// The numbers must match the C# engine, so the local data source ranks people exactly like the API.

export interface CatalogSkill { id: number; slug: string; name: string; category: string; aliases: string[]; }

// ------------------------------------------------------------------ skill catalog

export const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Short or symbol-heavy aliases need whole-word boundaries ("c#" must not match inside "c#/.net"). */
const patternFor = (alias: string) => new RegExp(`(?<![a-z0-9+#])${escapeRe(alias)}(?![a-z0-9+#])`);

export class SkillCatalog {
  private byKey = new Map<string, CatalogSkill>();
  private byId = new Map<number, CatalogSkill>();
  private patterns: { re: RegExp; skill: CatalogSkill }[] = [];

  constructor(readonly all: CatalogSkill[]) {
    for (const s of all) {
      this.byId.set(s.id, s);
      for (const key of [s.slug, s.name, ...s.aliases].map(normalise).filter(k => k.length > 0)) {
        if (!this.byKey.has(key)) this.byKey.set(key, s);
      }
      // Only aliases are used for free-text search; names like "Go" would match ordinary words.
      for (const alias of [...new Set(s.aliases.map(normalise).filter(a => a.length >= 2))]) {
        this.patterns.push({ re: patternFor(alias), skill: s });
      }
    }
  }

  get(id: number) { return this.byId.get(id); }
  name(id: number) { return this.byId.get(id)?.name ?? `#${id}`; }
  resolve(text: string) { const key = normalise(text); return key ? this.byKey.get(key) : undefined; }

  /**
   * Every taxonomy skill mentioned in free text (resume, job description).
   * A match that sits inside a longer match of another skill is ignored: "SQL Server" is SQL Server, not also SQL.
   */
  extract(text: string): CatalogSkill[] {
    if (!text.trim()) return [];
    const haystack = ` ${text.toLowerCase().replace(/[\r\n]/g, ' ')} `;
    const hits: { skill: CatalogSkill; start: number; end: number }[] = [];
    for (const p of this.patterns) {
      for (const m of haystack.matchAll(new RegExp(p.re.source, 'g'))) hits.push({ skill: p.skill, start: m.index!, end: m.index! + m[0].length });
    }
    const inside = (h: (typeof hits)[number]) =>
      hits.some(o => o.skill.id !== h.skill.id && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start);
    const out: CatalogSkill[] = [];
    for (const h of hits) if (!inside(h) && !out.includes(h.skill)) out.push(h.skill);
    return out;
  }
}

/** Rough years of experience from phrases like "8+ years" or "10 yrs". */
export function extractYears(text: string): number | null {
  const values = [...(text ?? '').matchAll(/(\d{1,2})(?:\.\d)?\s*\+?\s*(?:years|yrs|year)/gi)]
    .map(m => parseInt(m[1], 10)).filter(v => v > 0 && v < 45);
  return values.length ? Math.max(...values) : null;
}

// ------------------------------------------------------------------ matching engine

export const MATCHING = {
  mustWeight: 50, niceWeight: 10, experienceWeight: 15, bandwidthWeight: 25,
  learningMustCredit: 0.25, learningNiceCredit: 0.5,
  weeklyCapacityHours: 40, autoNotifyTopN: 3, autoNotifyMinScore: 60,
} as const;

export interface CandidateInput {
  id: string; name: string; has: Set<number>; learning: Set<number>; yearsExperience: number; hoursBooked: number; openToWork: boolean;
}
export interface RequirementInput { must: number[]; nice: number[]; minExperience: number; hoursNeeded: number; learningCredit: boolean; }

export interface MatchResult {
  profileId: string; rank: number; total: number;
  mustScore: number; niceScore: number; experienceScore: number; bandwidthScore: number;
  mustRatio: number; niceRatio: number; experienceRatio: number; bandwidthRatio: number;
  freeHours: number; mustHit: number[]; niceHit: number[]; learningHit: number[]; missing: number[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
/** C# MidpointRounding.AwayFromZero for non-negative numbers. */
const roundAway = (n: number) => Math.floor(n + 0.5);

export function score(c: CandidateInput, r: RequirementInput): MatchResult {
  const o = MATCHING;
  const has = (id: number) => c.has.has(id);
  const learns = (id: number) => r.learningCredit && c.learning.has(id);
  const ratio = (skills: number[], credit: number) =>
    skills.length === 0 ? 1 : skills.reduce((sum, id) => sum + (has(id) ? 1 : learns(id) ? credit : 0), 0) / skills.length;

  const mustRatio = ratio(r.must, o.learningMustCredit);
  const niceRatio = ratio(r.nice, o.learningNiceCredit);
  const experienceRatio = r.minExperience <= 0 ? 1 : Math.min(Math.max(c.yearsExperience, 0) / r.minExperience, 1);
  const freeHours = Math.max(o.weeklyCapacityHours - c.hoursBooked, 0);
  const bandwidthRatio = Math.min(freeHours / Math.max(r.hoursNeeded, 1), 1);

  const must = mustRatio * o.mustWeight;
  const nice = niceRatio * o.niceWeight;
  const exp = experienceRatio * o.experienceWeight;
  const bw = bandwidthRatio * o.bandwidthWeight;
  const all = [...new Set([...r.must, ...r.nice])];

  return {
    profileId: c.id, rank: 0, total: roundAway(must + nice + exp + bw),
    mustScore: round2(must), niceScore: round2(nice), experienceScore: round2(exp), bandwidthScore: round2(bw),
    mustRatio, niceRatio, experienceRatio, bandwidthRatio, freeHours,
    mustHit: r.must.filter(has), niceHit: r.nice.filter(has),
    learningHit: all.filter(id => !has(id) && learns(id)),
    missing: all.filter(id => !has(id) && !learns(id)),
  };
}

/** Open-to-work people only, best first; ties go to more free hours, then experience, then name. */
export function rank(candidates: CandidateInput[], r: RequirementInput): MatchResult[] {
  return candidates
    .filter(c => c.openToWork)
    .map(c => ({ c, m: score(c, r) }))
    .sort((a, b) => b.m.total - a.m.total || b.m.freeHours - a.m.freeHours || b.c.yearsExperience - a.c.yearsExperience
      || a.c.name.localeCompare(b.c.name, undefined, { sensitivity: 'base' }))
    .map((x, i) => ({ ...x.m, rank: i + 1 }));
}

export const selectForAutoNotify = (ranked: MatchResult[]) =>
  ranked.slice(0, MATCHING.autoNotifyTopN).filter(m => m.total >= MATCHING.autoNotifyMinScore);
