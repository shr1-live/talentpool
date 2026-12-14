import { test } from 'node:test';
import assert from 'node:assert/strict';
import { niceScale } from '../src/app/shared/chart-math';

test('ticks are whole numbers for every max from 1 to 500', () => {
  for (let max = 1; max <= 500; max++) {
    const s = niceScale(max);
    assert.ok(s.max >= max, `max ${max} -> top ${s.max}`);
    for (const t of s.ticks) assert.ok(Number.isInteger(t), `max ${max} gave tick ${t}`);
    assert.equal(s.ticks[0], 0);
    assert.equal(s.ticks.at(-1), s.max);
    assert.ok(s.ticks.length <= 11, `max ${max} gave ${s.ticks.length} ticks`);
  }
});

test('small counts are not stretched', () => {
  assert.deepEqual(niceScale(1).ticks, [0, 1]);
  assert.deepEqual(niceScale(3).ticks, [0, 1, 2, 3]);
  assert.deepEqual(niceScale(9).ticks, [0, 5, 10]);
});

test('empty, zero, negative and NaN data still give a usable axis', () => {
  for (const v of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) {
    const s = niceScale(v);
    assert.equal(s.ticks[0], 0);
    assert.ok(s.max > 0);
  }
});
