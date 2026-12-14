import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ago, availabilityBadge, initials, pct, splitList } from '../src/app/core/format';

const before = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY = 86_400_000;

test('ago reads naturally at every range', () => {
  assert.equal(ago(before(10_000)), 'just now');
  assert.equal(ago(before(5 * 60_000)), '5 min ago');
  assert.equal(ago(before(3 * 3_600_000)), '3 h ago');
  assert.equal(ago(before(1.2 * DAY)), 'yesterday');
  assert.equal(ago(before(4 * DAY)), '4 days ago');
  assert.equal(ago(before(9 * DAY)), '1 week ago');
  assert.equal(ago(before(20 * DAY)), '2 weeks ago');
  assert.match(ago(before(60 * DAY)), /\d{4}/);
});

test('pct is clamped and rounded', () => {
  assert.equal(pct(0.456), '46%');
  assert.equal(pct(-1), '0%');
  assert.equal(pct(3), '100%');
});

test('initials handle extra spaces and single names', () => {
  assert.equal(initials('  john   carter '), 'JC');
  assert.equal(initials('Sophie'), 'S');
  assert.equal(initials('Anna Maria de Souza'), 'AM');
});

test('splitList drops blanks', () => {
  assert.deepEqual(splitList(' a, ,b ,, c'), ['a', 'b', 'c']);
});

test('availability badge exists for a free person and none for a fully booked one without an end date', () => {
  assert.ok(availabilityBadge({ freeHours: 40, projectEndDate: null, availableSince: before(3 * DAY) }));
  assert.equal(availabilityBadge({ freeHours: 0, projectEndDate: null, availableSince: null }), null);
});
