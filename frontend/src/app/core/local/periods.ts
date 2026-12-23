/** Dashboard periods. Mirrors DashboardService.Window in the API: the bars cover the period exactly, so they add up to the card. */
export type Period = '30d' | '90d' | '12m';
export interface PeriodBucket { label: string; from: number; to: number; }

const DAY = 86_400_000;

export const asPeriod = (p: string | null | undefined): Period => (p === '90d' || p === '12m' ? p : '30d');

export function periodWindow(period: Period, now: number): { from: number; prevFrom: number; buckets: PeriodBucket[] } {
  if (period === '12m') {
    const d = new Date(now);
    const month = (i: number) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11 + i, 1);
    const buckets = Array.from({ length: 12 }, (_, i) => ({
      label: new Date(month(i)).toLocaleString('en', { month: 'short', timeZone: 'UTC' }), from: month(i), to: Math.min(month(i + 1), now),
    }));
    return { from: month(0), prevFrom: Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth() - 11, 1), buckets };
  }
  const [days, step] = period === '90d' ? [90, 10] : [30, 6];
  const from = now - days * DAY;
  const buckets = Array.from({ length: days / step }, (_, i) => {
    const start = from + i * step * DAY;
    return { label: new Date(start).toLocaleString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), from: start, to: start + step * DAY };
  });
  return { from, prevFrom: from - days * DAY, buckets };
}
