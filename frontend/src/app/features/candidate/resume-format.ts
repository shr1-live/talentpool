// The client resume format: the layout resumes are sent to the business in.
// Logo, name, one title line, PROFILE SUMMARY, TECHNICAL SKILLS as "Label: items" bullets, and MAJOR PROJECTS as
// tables with Project, Description, Team Size, Responsibilities and Tech-stack. No contact details.
import { ResumeData, ResumePerson, ResumeRole } from '../../core/models';

/** Company logo at the top left. Replace public/resume-logo.svg with the official logo (any format; change the name here). */
export const RESUME_LOGO = 'resume-logo.svg';

/** Skill rows in the order the client format uses. Anything unmatched goes under Other. */
const RULES: [string, RegExp][] = [
  ['Languages', /^(java|python|c#|c\+\+|c|go|golang|rust|kotlin|swift|typescript|javascript|php|ruby|scala|sql|bash|powershell)$/i],
  ['.NET Backend', /(\.net|asp|dotnet|web api|mvc|linq|entity framework|ef core|maui|dependency injection|async|rest|microservice|grpc|graphql|node|express|spring|django|flask|fastapi|nestjs)/i],
  ['Azure & Messaging', /(azure|service bus|event hub|event grid|key vault|app insights|application insights|logic app|rabbitmq|kafka)/i],
  ['AWS', /(\baws\b|lambda|\bs3\b|ec2|dynamo|cloudwatch|sqs|sns)/i],
  ['AI', /(\b(ai|ml|nlp|llm|ocr|rag)\b|semantic kernel|agent|machine learning|prompt|openai|generative|function calling)/i],
  ['Databases & Caching', /(sql server|mysql|postgres|mongodb|redis|oracle|sqlite|cosmos|elasticsearch|database|nosql|indexing|query optimi)/i],
  ['Data & Reporting', /(power bi|dax|ssis|etl|tableau|looker|airflow|dbt|data warehouse|reporting|spark|databricks)/i],
  ['DevOps & CI/CD', /(\bgit\b|github|gitlab|jenkins|devops|docker|kubernetes|ci\/cd|terraform|sonar|pipeline|helm)/i],
  ['Architecture & Design', /(architecture|solid|design pattern|event-driven|distributed|clean|ddd|\boops?\b|domain-driven)/i],
  ['Testing', /(selenium|jest|karate|testng|cucumber|bdd|junit|xunit|nunit|cypress|playwright|tdd|testing|api test)/i],
  ['Frontend', /(react|angular|vue|svelte|html|css|sass|bootstrap|tailwind|next\.?js|redux|rxjs|jquery|typescript)/i],
  ['Tools', /(visual studio|vs code|intellij|ssms|postman|swagger|rally|jira|compass|confluence)/i],
  ['Engineering Practices', /(code review|agile|scrum|kanban|mentor|sprint|grooming|root cause|monitoring)/i],
];

/**
 * Skills as rows. A skill written "Label: a, b, c" is its own row, so people can shape the rows themselves;
 * everything else is sorted into the standard rows.
 */
export function skillRows(skills: string[]): { name: string; items: string[] }[] {
  const out = new Map<string, string[]>();
  const add = (name: string, item: string) => (out.get(name) ?? out.set(name, []).get(name)!).push(item);
  for (const raw of skills) {
    const s = raw.trim();
    if (!s) continue;
    const colon = s.indexOf(':');
    if (colon > 0 && colon < 40) { for (const x of s.slice(colon + 1).split(',').map(v => v.trim()).filter(Boolean)) add(s.slice(0, colon).trim(), x); continue; }
    add(RULES.find(([, re]) => re.test(s))?.[0] ?? 'Other', s);
  }
  const order = [...RULES.map(r => r[0]), 'Other'];
  const keys = [...out.keys()].sort((a, b) => (order.indexOf(a) + 1 || 50) - (order.indexOf(b) + 1 || 50));
  return keys.map(name => ({ name, items: [...new Set(out.get(name)!)] }));
}

/** "Software Engineer | C#/.NET | Angular | Azure | 4+ Years of Experience" */
export function titleLine(d: ResumeData, p: ResumePerson): string {
  const head = (d.headline || p.title || '').trim();
  if (/years? of experience/i.test(head) || !p.yearsExperience) return head;
  return `${head}${head ? ' | ' : ''}${Math.floor(p.yearsExperience)}+ Years of Experience`;
}

/** Roles that have something to show (a draft can carry an empty role). */
export const projectsOf = (d: ResumeData) => d.experience.filter(x => (x.project || x.company || '').trim() || x.bullets.some(b => b.trim()));
export const projectName = (x: ResumeRole) => (x.project || '').trim() || [x.title, x.company].filter(Boolean).join(', ');

// ------------------------------------------------------------------ enhancing responsibilities

const WEAK: [RegExp, string][] = [
  [/^(i was |was )?responsible for (the )?/i, 'Owned '],
  [/^(i )?worked on /i, 'Delivered '],
  [/^(i )?worked (with|alongside) /i, 'Collaborated with '],
  [/^(i )?(was )?involved in /i, 'Contributed to '],
  [/^(i )?(was )?part of /i, 'Contributed to '],
  [/^(i )?participated in /i, 'Contributed to '],
  [/^(i )?(helped|assisted)( in| with| to)? /i, 'Supported '],
  [/^(i )?handled /i, 'Managed '],
  [/^(i )?did /i, 'Performed '],
  [/^(i )?made /i, 'Built '],
  [/^(i )?took care of /i, 'Managed '],
  [/^(i )?/i, ''],
];
const VERBS: Record<string, string> = {
  develop: 'Developed', build: 'Built', design: 'Designed', implement: 'Implemented', create: 'Created', maintain: 'Maintained', manage: 'Managed',
  lead: 'Led', write: 'Wrote', test: 'Tested', migrate: 'Migrated', optimize: 'Optimised', optimise: 'Optimised', automate: 'Automated',
  integrate: 'Integrated', deploy: 'Deployed', configure: 'Configured', monitor: 'Monitored', review: 'Reviewed', mentor: 'Mentored',
  coordinate: 'Coordinated', collaborate: 'Collaborated', analyze: 'Analysed', analyse: 'Analysed', fix: 'Fixed', resolve: 'Resolved',
  support: 'Supported', own: 'Owned', deliver: 'Delivered', improve: 'Improved', reduce: 'Reduced', refactor: 'Refactored', document: 'Documented',
};
const CASING: [RegExp, string][] = [
  [/\.net core\b/gi, '.NET Core'], [/\basp\.net\b/gi, 'ASP.NET'], [/(^|[^a-z])\.net\b/gi, '$1.NET'], [/\bc#/gi, 'C#'], [/\bsql server\b/gi, 'SQL Server'],
  [/\bpower ?bi\b/gi, 'Power BI'], [/\bci\/cd\b/gi, 'CI/CD'], [/\bapis\b/gi, 'APIs'], [/\bapi\b/gi, 'API'], [/\brest\b/g, 'REST'], [/\betl\b/gi, 'ETL'],
  [/\bssis\b/gi, 'SSIS'], [/\bangular\b/g, 'Angular'], [/\breact\b/g, 'React'], [/\bazure\b/g, 'Azure'], [/\baws\b/g, 'AWS'], [/\bjavascript\b/gi, 'JavaScript'],
  [/\btypescript\b/gi, 'TypeScript'], [/\bpython\b/g, 'Python'], [/\bdocker\b/g, 'Docker'], [/\bkubernetes\b/g, 'Kubernetes'], [/\bjenkins\b/g, 'Jenkins'],
  [/\bgithub\b/gi, 'GitHub'], [/\bui\b/g, 'UI'], [/\bsla(s)?\b/gi, 'SLA$1'], [/\bbdd\b/gi, 'BDD'], [/\bmongodb\b/gi, 'MongoDB'], [/\bpostgres(ql)?\b/gi, 'PostgreSQL'],
];

/**
 * Polishes one responsibility without inventing anything: starts with a strong past-tense verb, fixes the casing of
 * technology names (including the project's own tech stack), and ends with a full stop.
 */
export function enhanceLine(text: string, tech: string[] = []): string {
  let s = text.replace(/^[\s•\-*–·]+/, '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  for (const [re, to] of WEAK) if (re.test(s)) { s = s.replace(re, to); break; }
  const first = s.split(' ')[0];
  const base = first.toLowerCase().replace(/(ing|s)$/, '').replace(/(ed)$/, '');
  const verb = VERBS[first.toLowerCase()] ?? VERBS[base] ?? VERBS[base + 'e'];
  if (verb && !/ed$/i.test(first) && !/^(led|built|wrote|owned)$/i.test(first)) s = verb + s.slice(first.length);
  for (const [re, to] of CASING) s = s.replace(re, to);
  for (const t of tech.filter(t => t.length > 2)) s = s.replace(new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), t);
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?]$/.test(s) ? s : s + '.';
}

/** Enhances every responsibility of every project. Returns how many lines changed. */
export function enhanceAll(d: ResumeData): number {
  let n = 0;
  for (const r of d.experience) r.bullets = r.bullets.map(b => { const e = b.trim() ? enhanceLine(b, r.tech ?? []) : b; if (e !== b) n++; return e; });
  return n;
}

// ------------------------------------------------------------------ Word file in the same format

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A Word-compatible .doc in the client format. The logo is drawn by Word from the app's address. */
export function clientWordFile(d: ResumeData, p: ResumePerson, logoUrl: string): Blob {
  const row = (k: string, v: string) => v ? `<tr><td class="k">${k}</td><td>${v}</td></tr>` : '';
  const projects = projectsOf(d).map(x => `<table class="proj">
      ${row('Project', `<b>${esc(projectName(x))}</b>`)}
      ${row('Description', esc(x.description ?? ''))}
      ${row('Team Size', esc(x.teamSize ?? ''))}
      ${row('Responsibilities', `<ul>${x.bullets.filter(b => b.trim()).map(b => `<li>${esc(b)}</li>`).join('')}</ul>`)}
      ${row('Tech-stack', esc((x.tech ?? []).join(', ')))}
    </table><p></p>`).join('');
  const others = d.projects.filter(x => x.name.trim()).map(x => `<table class="proj">
      ${row('Project', `<b>${esc(x.name)}</b>`)}
      ${row('Responsibilities', `<ul>${x.bullets.filter(b => b.trim()).map(b => `<li>${esc(b)}</li>`).join('')}</ul>`)}
      ${row('Tech-stack', esc(x.tech.join(', ')))}
    </table><p></p>`).join('');
  const html = `<html><head><meta charset="utf-8"><style>
    body{font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#111}
    h1{font-size:14pt;color:#1f5f9f;margin:6pt 0 2pt} .title{font-weight:bold;font-size:11.5pt;margin:0 0 10pt}
    h2{font-size:11pt;color:#1f5f9f;text-transform:uppercase;border-bottom:1.5pt solid #1f5f9f;margin:14pt 0 6pt;padding-bottom:2pt}
    p{margin:0;text-align:justify} ul{margin:0 0 0 14pt;padding:0} li{margin:1pt 0;text-align:justify}
    table.proj{width:100%;border-collapse:collapse} table.proj td{border:1px solid #000;padding:4pt 6pt;vertical-align:top}
    td.k{width:110pt;font-weight:bold}
  </style></head><body>
    <img src="${esc(logoUrl)}" width="80" height="56" alt="">
    <h1>${esc(p.fullName)}</h1><div class="title">${esc(titleLine(d, p))}</div>
    ${d.summary ? `<h2>Profile Summary</h2><p>${esc(d.summary)}</p>` : ''}
    ${d.skills.length ? `<h2>Technical Skills</h2><ul>${skillRows(d.skills).map(g => `<li><b>${esc(g.name)}:</b> ${g.items.map(esc).join(', ')}</li>`).join('')}</ul>` : ''}
    ${projects ? `<h2>Major Projects</h2>${projects}` : ''}
    ${others ? `<h2>Other Projects</h2>${others}` : ''}
    ${d.certifications.length ? `<h2>Certifications &amp; Awards</h2><ul>${d.certifications.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    ${d.education.length ? `<h2>Education</h2>${d.education.map(e => `<p>${esc(e.degree)}, ${esc(e.school)}${e.year ? ' · ' + esc(e.year) : ''}</p>`).join('')}` : ''}
  </body></html>`;
  return new Blob(['﻿', html], { type: 'application/msword' });
}
