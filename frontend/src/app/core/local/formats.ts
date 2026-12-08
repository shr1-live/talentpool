// Browser ports of backend/src/TalentPool.Api/Services/Formats.cs (calendar files, CSV, overlap check).
// Keep the output identical so files downloaded with or without the API look the same.
import { DbInterview } from './seed';

const utc = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r/g, '').replace(/\n/g, '\\n');

/** Lines longer than 75 octets are folded with CRLF + space, as RFC 5545 requires. */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  let out = '', count = 0;
  for (const ch of line) {
    const size = enc.encode(ch).length;
    if (count + size > 75) { out += '\r\n '; count = 1; }
    out += ch;
    count += size;
  }
  return out;
}

/** Same UID with a higher SEQUENCE updates or cancels the event in Outlook and Google Calendar. */
export function buildIcs(iv: DbInterview, summary: string, organiser: string, attendees: string[], cancel = false): string {
  const end = new Date(new Date(iv.startsAt).getTime() + iv.durationMinutes * 60_000).toISOString();
  const lines = [
    'BEGIN:VCALENDAR', 'PRODID:-//TalentPool//Interviews//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', cancel ? 'METHOD:CANCEL' : 'METHOD:REQUEST',
    'BEGIN:VEVENT', `UID:${iv.id}@talentpool`, `SEQUENCE:${iv.icalSequence}`, `DTSTAMP:${utc(new Date().toISOString())}`,
    `DTSTART:${utc(new Date(iv.startsAt).toISOString())}`, `DTEND:${utc(end)}`, `SUMMARY:${esc(summary)}`,
    ...(iv.meetingUrl ? [`LOCATION:${esc(iv.meetingUrl)}`, `URL:${esc(iv.meetingUrl)}`] : []),
    `ORGANIZER:mailto:${organiser}`,
    ...[...new Set(attendees)].map(a => `ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:${a}`),
    `STATUS:${cancel ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** RFC 4180 CSV with a UTF-8 BOM so Excel shows names correctly; leading = + - @ can't run as formulas. */
export function buildCsv(header: string[], rows: unknown[][]): string {
  const cell = (v: unknown): string => {
    let s = v === null || v === undefined ? '' : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 16).replace('T', ' ') : String(v);
    if (s.length > 0 && '=+-@'.includes(s[0])) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** True when two time ranges overlap (touching ends don't count). */
export const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;
