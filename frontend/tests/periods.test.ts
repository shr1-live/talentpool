import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodWindow } from '../src/app/core/local/periods';

test('bars cover the period with no gap or overlap', () => {
  for (const now of ['2026-12-23T10:31:00Z', '2028-02-29T00:00:00Z', '2027-03-31T23:59:59Z'].map(d => Date.parse(d)))
    for (const [p, n] of [['30d', 5], ['90d', 9], ['12m', 12]] as const) {
      const w = periodWindow(p, now);
      assert.equal(w.buckets.length, n);
      assert.equal(w.buckets[0]!.from, w.from);
      assert.equal(w.buckets.at(-1)!.to, now);
      w.buckets.slice(1).forEach((b, i) => assert.equal(b.from, w.buckets[i]!.to));
      assert.ok(w.prevFrom < w.from);
    }
});
