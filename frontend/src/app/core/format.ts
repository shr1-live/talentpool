/** Small display helpers shared by pages. */

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';

export const dateOnly = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export const timeOnly = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';

export const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  if (d < 30) return `${Math.floor(d / 7)} ${d < 14 ? 'week' : 'weeks'} ago`;
  return dateOnly(iso);
};

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('');

export const pct = (ratio: number) => `${Math.max(0, Math.min(100, Math.round(ratio * 100)))}%`;

export const scoreTone = (score: number) => (score >= 80 ? 'var(--good)' : score >= 60 ? 'var(--link)' : 'var(--muted)');

export const availability = (free: number, open = true) =>
  !open ? 'Not open to new work' : free >= 32 ? 'Available full-time' : free >= 16 ? 'Available part-time' : free > 0 ? 'Limited availability' : 'Fully booked';

/** Value for <input type="datetime-local"> from a Date. */
export const toLocalInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const splitList = (text: string) => text.split(',').map(s => s.trim()).filter(Boolean);

/** Short availability badge: "Free in 9 days" for a project ending soon, "Available 23 days" for someone not on a project. */
export function availabilityBadge(p: { freeHours: number; projectEndDate: string | null; availableSince: string | null }): { text: string; tone: 'good' | 'tint' | 'warn' } | null {
  const day = 86400_000;
  if (p.projectEndDate) {
    const left = Math.ceil((new Date(p.projectEndDate + 'T00:00:00').getTime() - Date.now()) / day);
    if (left >= 0 && left <= 30) return { text: left === 0 ? 'Free today' : `Free in ${left} ${left === 1 ? 'day' : 'days'}`, tone: 'tint' };
  }
  if (p.availableSince && p.freeHours >= 20) {
    const days = Math.max(0, Math.floor((Date.now() - new Date(p.availableSince).getTime()) / day));
    return { text: days < 1 ? 'Available today' : `Available ${days} ${days === 1 ? 'day' : 'days'}`, tone: days >= 30 ? 'warn' : 'good' };
  }
  return null;
}

/** Local date as yyyy-mm-dd, for file names. */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
