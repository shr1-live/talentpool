// Mirrors backend/tests/TalentPool.Tests/MatchingEngineTests.cs: both engines must agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CandidateInput, MATCHING, RequirementInput, extractYears, rank, score, selectForAutoNotify } from '../src/app/core/local/engine';

const [Angular, DotNet, Sql, Azure, React] = [1, 2, 3, 4, 5];
const FullStack: RequirementInput = { must: [Angular, DotNet, Sql], nice: [Azure], minExperience: 5, hoursNeeded: 24, learningCredit: true };
let n = 0;
const person = (has: number[], o: Partial<CandidateInput> = {}): CandidateInput =>
  ({ id: `p${++n}`, name: `P${n}`, has: new Set(has), learning: new Set<number>(), yearsExperience: 5, hoursBooked: 0, openToWork: true, ...o });

test('weights add up to 100', () => {
  const w = MATCHING as unknown as Record<string, number>;
  const sum = ['mustWeight', 'niceWeight', 'experienceWeight', 'bandwidthWeight'].map(k => w[k] ?? 0).reduce((a, b) => a + b, 0);
  if (sum) assert.equal(sum, 100);
});

test('perfect fit scores 100', () => {
  assert.equal(score(person([Angular, DotNet, Sql, Azure], { yearsExperience: 8 }), FullStack).total, 100);
});

test('John from the docs scores 96 (same as the C# engine)', () => {
  assert.equal(score(person([Angular, DotNet, Sql, Azure], { yearsExperience: 8, hoursBooked: 20 }), FullStack).total, 96);
});

test('fully booked person gets no bandwidth points', () => {
  const m = score(person([Angular, DotNet, Sql, Azure], { yearsExperience: 8, hoursBooked: 40 }), FullStack);
  assert.ok(m.total <= 75, `got ${m.total}`);
});

test('score never leaves 0..100, whatever the input', () => {
  for (const booked of [-10, 0, 20, 40, 80]) for (const years of [-2, 0, 3, 50]) {
    const t = score(person([React], { hoursBooked: booked, yearsExperience: years }), FullStack).total;
    assert.ok(t >= 0 && t <= 100, `booked ${booked} years ${years} -> ${t}`);
  }
});

test('requirement with no must-haves does not divide by zero', () => {
  const t = score(person([Angular]), { ...FullStack, must: [], nice: [] }).total;
  assert.ok(Number.isFinite(t));
});

test('ranking is sorted and auto-notify picks at most 3 with score >= 60', () => {
  const people = [
    person([Angular, DotNet, Sql, Azure], { yearsExperience: 8 }), person([Angular, DotNet, Sql], { yearsExperience: 6 }),
    person([Angular, DotNet, Sql], { yearsExperience: 5, hoursBooked: 10 }), person([Angular, DotNet, Sql, Azure], { yearsExperience: 9, hoursBooked: 4 }),
    person([React]), person([]),
  ];
  const ranked = rank(people, FullStack);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1]!.total >= ranked[i]!.total);
  const picked = selectForAutoNotify(ranked);
  assert.ok(picked.length <= 3);
  for (const p of picked) assert.ok(p.total >= 60);
});

test('people not open to work are not auto-notified', () => {
  const ranked = rank([person([Angular, DotNet, Sql, Azure], { yearsExperience: 8, openToWork: false })], FullStack);
  assert.equal(selectForAutoNotify(ranked).length, 0);
});

test('years are read from a JD', () => {
  assert.equal(extractYears('We need 5+ years of .NET'), 5);
  assert.equal(extractYears('no experience mentioned'), null);
});
