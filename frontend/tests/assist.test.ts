import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askAboutCandidate, refreshDelayMs, safeAssistUrl, tokenReply, whyThisMatch } from '../src/app/core/assist';

test('only https Atlas URLs (or http on localhost) are trusted for the widget script', () => {
  assert.equal(safeAssistUrl('https://atlas.onrender.com/'), 'https://atlas.onrender.com');
  assert.equal(safeAssistUrl('https://atlas.example.com/base//'), 'https://atlas.example.com/base');
  assert.equal(safeAssistUrl('http://localhost:8000'), 'http://localhost:8000');
  assert.equal(safeAssistUrl('http://atlas.example.com'), null);
  assert.equal(safeAssistUrl('javascript:alert(1)'), null);
  assert.equal(safeAssistUrl('https://user:pw@atlas.example.com'), null);
  assert.equal(safeAssistUrl('not a url'), null);
  assert.equal(safeAssistUrl(null), null);
});

test('the token is renewed a minute before it ends, and never in a tight loop', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  assert.equal(refreshDelayMs('2026-12-18T10:05:00Z', now), 4 * 60_000);
  assert.equal(refreshDelayMs('2026-12-18T10:00:40Z', now), 30_000);
  assert.equal(refreshDelayMs('2026-12-18T09:00:00Z', now), 30_000);
  assert.equal(refreshDelayMs(null, now), 60_000);
  assert.equal(refreshDelayMs('garbage', now), 60_000);
});

test('questions name the person and stay short, plain and free of exclamation marks', () => {
  const q = askAboutCandidate('Asha Rao');
  assert.match(q, /Asha Rao/);
  const why = whyThisMatch('Asha Rao', 'Senior Angular developer', ['Angular', 'RxJS', 'Docker']);
  assert.match(why, /Asha Rao/);
  assert.match(why, /Senior Angular developer/);
  assert.match(why, /Angular, RxJS, Docker/);
  assert.ok(why.length < 300 && !why.includes('!'));
  assert.ok(whyThisMatch('A', 'Role', Array.from({ length: 30 }, (_, i) => 's' + i)).length < 300);
  assert.doesNotMatch(whyThisMatch('A', 'Role', []), /needs/);
});

test('the widget gets the token together with its end time in unix seconds', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  assert.deepEqual(tokenReply('abc', '2026-12-18T10:05:00Z', now), { token: 'abc', expiresAt: Date.parse('2026-12-18T10:05:00Z') / 1000 });
  assert.equal(tokenReply('abc', null, now).expiresAt, Math.floor((now + 240_000) / 1000));
  assert.equal(tokenReply('abc', 'garbage', now).expiresAt, Math.floor((now + 240_000) / 1000));
});
