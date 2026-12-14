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
