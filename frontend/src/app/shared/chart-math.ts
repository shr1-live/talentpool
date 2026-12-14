/** Pure chart maths, kept free of Angular so it can be unit-tested. */

/**
 * A rounded maximum and evenly spaced y-axis ticks. Everything charted in TalentPool is a count
 * (people, interviews, hours), so the step is always a whole number: 1, 2, 5, 10, 20, 50...
 */
export function niceScale(max: number, count = 4): { max: number; ticks: number[] } {
  if (!Number.isFinite(max) || max <= 0) return { max: count, ticks: Array.from({ length: count + 1 }, (_, i) => i) };
  const raw = max / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.max(1, [1, 2, 5, 10].map(m => m * pow).find(s => s >= raw) ?? 10 * pow);
  const top = Math.ceil(max / step) * step;
  return { max: top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}
