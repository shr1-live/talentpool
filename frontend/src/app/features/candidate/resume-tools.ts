import { ResumeData, ResumeKeyword, ResumePerson, ResumeTarget } from '../../core/models';

/** How much each kind of keyword counts towards the match score. */
const WEIGHT: Record<ResumeKeyword['kind'], number> = { must: 3, nice: 2, jd: 1.5, term: 1 };

export const emptyResume = (): ResumeData => ({
  headline: '', summary: '', phone: '', links: [], skills: [], experience: [], projects: [], education: [], certifications: [],
});

/** Fills gaps in data saved by an older version, so the editor can rely on every list being there. */
export function normaliseResume(d: Partial<ResumeData> | null | undefined): ResumeData {
  const e = emptyResume();
  if (!d) return e;
  return {
    ...e, ...d,
    links: d.links ?? [], skills: d.skills ?? [], certifications: d.certifications ?? [],
    experience: (d.experience ?? []).map(x => ({
      company: x.company ?? '', title: x.title ?? '', location: x.location ?? '', start: x.start ?? '', end: x.end ?? null, bullets: x.bullets ?? [],
      project: x.project ?? '', description: x.description ?? '', teamSize: x.teamSize ?? '', tech: x.tech ?? [],
    })),
    projects: (d.projects ?? []).map(x => ({ name: x.name ?? '', tech: x.tech ?? [], bullets: x.bullets ?? [] })),
    education: d.education ?? [],
  };
}

/** A first master resume from the profile, for someone who has never used the builder. */
export function draftFromProfile(p: ResumePerson): ResumeData {
  const top = p.skills.slice(0, 4);
  return {
    ...emptyResume(),
    headline: p.title ?? '',
    summary: p.title
      ? `${p.title} with ${p.yearsExperience} ${p.yearsExperience === 1 ? 'year' : 'years'} of experience${top.length ? ` in ${list(top)}` : ''}.`
      : '',
    skills: [...p.skills],
    experience: [{ company: '', title: p.title ?? '', location: p.location ?? '', start: '', end: null, bullets: [''] }],
  };
}

/** Everything a reader (or an applicant tracking system) would search, lower-cased. */
export function resumeText(d: ResumeData): string {
  return ' ' + [
    d.headline, d.summary, ...d.skills, ...d.certifications,
    ...d.experience.flatMap(x => [x.title, x.company, ...x.bullets]),
    ...d.projects.flatMap(x => [x.name, ...x.tech, ...x.bullets]),
  ].join(' \n ').toLowerCase() + ' ';
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word-ish match: "java" must not count inside "javascript", "c#" not inside "c#/.net" noise. */
const phraseRe = (alias: string) => new RegExp(`(?<![a-z0-9+#])${escapeRe(alias.toLowerCase())}(?![a-z0-9+#])`, 'i');
const hasPhrase = (text: string, alias: string) => alias.length > 0 && phraseRe(alias).test(text);

export const mentions = (text: string, k: ResumeKeyword) =>
  k.kind === 'term' ? k.aliases.some(a => text.includes(a)) : k.aliases.some(a => hasPhrase(text, a));

export interface Coverage { score: number; covered: ResumeKeyword[]; missing: ResumeKeyword[]; }

export function coverage(d: ResumeData, target: ResumeTarget | null): Coverage {
  if (!target || !target.keywords.length) return { score: 0, covered: [], missing: [] };
  const text = resumeText(d);
  const covered: ResumeKeyword[] = [], missing: ResumeKeyword[] = [];
  let got = 0, total = 0;
  for (const k of target.keywords) {
    total += WEIGHT[k.kind];
    if (mentions(text, k)) { covered.push(k); got += WEIGHT[k.kind]; } else missing.push(k);
  }
  return { score: Math.round((100 * got) / total), covered, missing };
}

/** Hits of the role's keywords in one piece of text. */
const hits = (text: string, keywords: ResumeKeyword[]) => { const t = ` ${text.toLowerCase()} `; return keywords.filter(k => mentions(t, k)).length; };

/**
 * A copy of the master resume pointed at one role: skills the role asks for come first, the bullets and projects that
 * mention its keywords move up, and the summary opens with the matching skills. Nothing is invented: only skills
 * already on the resume or the profile are used.
 */
export function tailor(master: ResumeData, target: ResumeTarget, person: ResumePerson): ResumeData {
  const d = structuredClone(normaliseResume(master));
  const kw = target.keywords;
  const order = (k: ResumeKeyword['kind']) => ({ must: 0, nice: 1, jd: 2, term: 3 })[k];
  const lower = (s: string) => s.toLowerCase();

  // Skills: role skills the person has (resume or profile) first, in the role's order; then the rest.
  const known = [...new Set([...d.skills, ...person.skills])];
  const forRole: string[] = [];
  for (const k of kw.filter(k => k.kind !== 'term').sort((a, b) => order(a.kind) - order(b.kind))) {
    const own = known.find(s => k.aliases.includes(lower(s)) || lower(s) === lower(k.term));
    if (own && !forRole.includes(own)) forRole.push(own);
  }
  d.skills = [...forRole, ...d.skills.filter(s => !forRole.includes(s))];

  // Bullets and projects: most relevant first (stable, so equal ones keep the candidate's order).
  for (const role of d.experience) {
    role.bullets = role.bullets.map((b, i) => ({ b, i, h: hits(b, kw) })).sort((a, b) => b.h - a.h || a.i - b.i).map(x => x.b);
  }
  d.projects = d.projects.map((p, i) => ({ p, i, h: hits([p.name, ...p.tech, ...p.bullets].join(' '), kw) }))
    .sort((a, b) => b.h - a.h || a.i - b.i).map(x => x.p);

  // Summary: lead with what this role needs, keep the rest of the candidate's own words.
  const lead = forRole.slice(0, 5);
  const terms = kw.filter(k => k.kind === 'term' && mentions(resumeText(d), k)).slice(0, 2).map(k => inSentence(k.term));
  if (lead.length) {
    const title = d.headline || person.title || 'Engineer';
    const first = `${title} with ${person.yearsExperience}+ years of hands-on ${list(lead)}${terms.length ? `, including ${list(terms)}` : ''}.`;
    const rest = d.summary.split(/(?<=\.)\s+/).slice(1).join(' ');
    d.summary = rest ? `${first} ${rest}` : first;
  }
  return d;
}

/** Splits text into plain and highlighted parts for the preview. */
export function marks(text: string, keywords: ResumeKeyword[]): { t: string; on: boolean }[] {
  const aliases = [...new Set(keywords.filter(k => k.kind !== 'term').flatMap(k => k.aliases).filter(a => a.length >= 2))]
    .sort((a, b) => b.length - a.length);
  if (!aliases.length || !text) return [{ t: text, on: false }];
  const re = new RegExp(`(?<![A-Za-z0-9+#])(${aliases.map(escapeRe).join('|')})(?![A-Za-z0-9+#])`, 'gi');
  const out: { t: string; on: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ t: text.slice(last, m.index), on: false });
    out.push({ t: m[0], on: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last), on: false });
  return out;
}

export const monthLabel = (ym: string | null) => {
  if (!ym) return 'Present';
  const [y, m] = ym.split('-').map(Number);
  return m ? new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : String(y);
};

/** "Microservices" reads as "microservices" mid-sentence; acronyms like "REST APIs" and "CI/CD" stay as they are. */
const inSentence = (term: string) => /^[A-Z][A-Z]/.test(term) ? term : term.charAt(0).toLowerCase() + term.slice(1);

/** File-name-safe version of a role title. */
export const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function list(items: string[]) {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** A Word-compatible .doc (HTML that Word opens), for people who want to edit the file further. */
export function wordFile(d: ResumeData, name: string, email: string, location: string | null): Blob {
  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const contact = [location, email, d.phone, ...d.links].filter(Boolean).map(x => esc(x!)).join(' · ');
  const section = (title: string, body: string) => body ? `<h2>${title}</h2>${body}` : '';
  const html = `<html><head><meta charset="utf-8"><style>
    body{font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#111} h1{font-size:20pt;margin:0} h2{font-size:11pt;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #999;margin:14pt 0 4pt}
    .sub{color:#444} .role{margin:6pt 0 0} .muted{color:#555} ul{margin:2pt 0 0 14pt;padding:0}
  </style></head><body>
    <h1>${esc(name)}</h1><div class="sub">${esc(d.headline)}</div><div class="muted">${contact}</div>
    ${section('Summary', d.summary ? `<p>${esc(d.summary)}</p>` : '')}
    ${section('Skills', d.skills.length ? `<p>${d.skills.map(esc).join(' · ')}</p>` : '')}
    ${section('Experience', d.experience.map(x => `<div class="role"><b>${esc(x.title)}</b>, ${esc(x.company)}${x.location ? ` · ${esc(x.location)}` : ''}
      <span class="muted"> (${monthLabel(x.start)} – ${monthLabel(x.end)})</span><ul>${x.bullets.filter(Boolean).map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`).join(''))}
    ${section('Projects', d.projects.map(x => `<div class="role"><b>${esc(x.name)}</b>${x.tech.length ? ` <span class="muted">(${x.tech.map(esc).join(', ')})</span>` : ''}
      <ul>${x.bullets.filter(Boolean).map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`).join(''))}
    ${section('Education', d.education.map(x => `<div>${esc(x.degree)}, ${esc(x.school)} ${esc(x.year)}</div>`).join(''))}
    ${section('Certifications', d.certifications.map(c => `<div>${esc(c)}</div>`).join(''))}
  </body></html>`;
  return new Blob(['﻿', html], { type: 'application/msword' });
}
