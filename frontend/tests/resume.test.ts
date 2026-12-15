import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverage, draftFromProfile, emptyResume, fileSafe, normaliseResume, tailor } from '../src/app/features/candidate/resume-tools';
import { ResumeData, ResumePerson, ResumeTarget } from '../src/app/core/models';

const person: ResumePerson = { profileId: 'p1', fullName: 'John Carter', email: 'john@demo.55', location: 'Pune', title: '.NET Lead', yearsExperience: 8, skills: ['Angular', '.NET Core', 'SQL Server', 'Azure'] };
const target: ResumeTarget = {
  requirementId: 'r1', title: 'Senior Full-Stack', client: 'Retail', description: '',
  keywords: [
    { term: 'Angular', kind: 'must', aliases: ['angular'] }, { term: '.NET Core', kind: 'must', aliases: ['.net core', '.net'] },
    { term: 'Java', kind: 'nice', aliases: ['java'] }, { term: 'Kafka', kind: 'jd', aliases: ['kafka'] },
  ],
};
const master = (): ResumeData => ({
  ...emptyResume(), headline: '.NET Lead', summary: 'I build things.', skills: ['SQL Server', 'Azure', 'Angular', '.NET Core', 'JavaScript'],
  experience: [{ company: 'Acme', title: 'Lead', location: '', start: '2020-01', end: null, bullets: ['Wrote reports', 'Moved the Angular app to .NET Core APIs'] }],
});

test('coverage is 0 without a target and 100 when everything is there', () => {
  assert.equal(coverage(master(), null).score, 0);
  const full = master(); full.skills.push('Java', 'Kafka');
  assert.equal(coverage(full, target).score, 100);
});

test('"java" is not found inside "javascript"', () => {
  const c = coverage(master(), target);
  assert.ok(c.missing.some(k => k.term === 'Java'));
  assert.ok(c.covered.some(k => k.term === 'Angular'));
});

test('tailor never invents skills and never loses any', () => {
  const m = master();
  const t = tailor(m, target, person);
  assert.deepEqual([...t.skills].sort(), [...m.skills].sort());
  assert.ok(!t.skills.includes('Java') && !t.skills.includes('Kafka'));
  assert.equal(t.skills[0], 'Angular', 'asked-for skills come first');
  assert.equal(t.experience[0]!.bullets[0], 'Moved the Angular app to .NET Core APIs');
  assert.ok(coverage(t, target).score >= coverage(m, target).score);
});

test('tailor does not change the master it was given', () => {
  const m = master(); const before = JSON.stringify(m);
  tailor(m, target, person);
  assert.equal(JSON.stringify(m), before);
});

test('old or partial saved data is filled in', () => {
  const d = normaliseResume({ headline: 'x', experience: [{ title: 'Dev' } as never] });
  assert.deepEqual(d.links, []);
  assert.deepEqual(d.experience[0]!.bullets, []);
  assert.equal(normaliseResume(null).headline, '');
});

test('draft from profile uses only profile facts', () => {
  const d = draftFromProfile(person);
  assert.deepEqual(d.skills, person.skills);
  assert.match(d.summary, /8 years/);
  assert.equal(draftFromProfile({ ...person, yearsExperience: 1 }).summary.includes('1 year '), true);
});

test('file names are safe', () => {
  assert.equal(fileSafe('../John Carter: CV?'), 'John_Carter_CV');
});

// ---------------------------------------------------------------- client resume format
import { enhanceLine, skillRows, titleLine } from '../src/app/features/candidate/resume-format';

test('enhanceLine starts with a strong verb, fixes tech casing and ends with a full stop', () => {
  assert.equal(enhanceLine('responsible for building rest apis in .net core and angular'), 'Owned building REST APIs in .NET Core and Angular.');
  assert.equal(enhanceLine('- developing power bi reports', ['Power BI']), 'Developed Power BI reports.');
  assert.equal(enhanceLine('Led a team of 5.'), 'Led a team of 5.');
});

test('skillRows sorts skills into the client rows and keeps "Label: items" rows', () => {
  const rows = skillRows(['C#', 'Angular', 'SQL Server', 'Azure Functions', 'Tools: Postman, Swagger']);
  assert.deepEqual(rows.map(r => r.name), ['Languages', 'Azure & Messaging', 'Databases & Caching', 'Frontend', 'Tools']);
  assert.deepEqual(rows.find(r => r.name === 'Tools')!.items, ['Postman', 'Swagger']);
});

test('titleLine adds years of experience once', () => {
  const p = { profileId: '1', fullName: 'A', email: '', location: null, title: 'Engineer', yearsExperience: 4.5, skills: [] };
  const d = { headline: 'Software Engineer | C#/.NET', summary: '', phone: '', links: [], skills: [], experience: [], projects: [], education: [], certifications: [] };
  assert.equal(titleLine(d, p), 'Software Engineer | C#/.NET | 4+ Years of Experience');
  assert.equal(titleLine({ ...d, headline: 'Dev | 5+ Years of Experience' }, p), 'Dev | 5+ Years of Experience');
});
