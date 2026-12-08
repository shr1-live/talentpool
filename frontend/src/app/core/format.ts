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
