import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOAD_RETRY_MS, askAboutCandidate, loadWithRetry, refreshDelayMs, safeAssistUrl, tokenReply, whyThisMatch } from '../src/app/core/assist';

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

test('the widget script is tried again while a sleeping Atlas wakes up', async () => {
  let calls = 0;
  const waits: number[] = [];
  await loadWithRetry(async () => { if (++calls < 3) throw new Error('502'); }, LOAD_RETRY_MS, async ms => { waits.push(ms); });
  assert.equal(calls, 3);
  assert.deepEqual(waits, [8_000, 15_000]);
});

test('loading gives up after the last try with the last error, and stops quietly when cancelled', async () => {
  let calls = 0;
  await assert.rejects(loadWithRetry(async () => { calls++; throw new Error('still asleep'); }, LOAD_RETRY_MS, async () => undefined), /still asleep/);
  assert.equal(calls, LOAD_RETRY_MS.length);

  let more = 0;
  await loadWithRetry(async () => { more++; throw new Error('x'); }, LOAD_RETRY_MS, async () => undefined, () => more >= 1); // signed out after the first try
  assert.equal(more, 1);
  assert.ok(LOAD_RETRY_MS.reduce((a, b) => a + b, 0) >= 60_000); // covers a free-tier wake-up
});

test('each try gets its attempt number; a cancelled run ends quietly; a real failure still throws', async () => {
  const seen: number[] = [];
  await loadWithRetry(async n => { seen.push(n); if (n < 2) throw new Error('502'); }, LOAD_RETRY_MS, async () => undefined);
  assert.deepEqual(seen, [0, 1, 2]);

  let signedOut = false;
  await loadWithRetry(async () => { signedOut = true; throw new Error('late failure'); }, [0], async () => undefined, () => signedOut); // no throw
  await assert.rejects(loadWithRetry(async () => { throw new Error('real failure'); }, [0], async () => undefined), /real failure/);
});

test('no waiting when Atlas is awake, and no sleep after sign-out', async () => {
  let slept = 0;
  await loadWithRetry(async () => undefined, LOAD_RETRY_MS, async () => { slept++; });
  assert.equal(slept, 0);

  let calls = 0;
  await loadWithRetry(async () => { calls++; }, LOAD_RETRY_MS, async () => { slept++; }, () => true); // already cancelled
  assert.equal(calls, 0);
  assert.equal(slept, 0);
});
