/**
 * One password policy for sign-up, password change and the local data API.
 * Follows NIST SP 800-63B: a minimum length, a generous maximum, no forced symbols,
 * and a check against common and guessable passwords. A letter and a number are
 * also required, as most company IT policies ask for that.
 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** The most used passwords (and their obvious variants are caught by the normalised check below). */
const COMMON = new Set([
  'password', 'password1', 'password123', 'passw0rd', 'p@ssw0rd', 'p@ssword', '12345678', '123456789', '1234567890',
  'qwerty123', 'qwertyuiop', 'abc12345', 'abcd1234', 'iloveyou', 'welcome1', 'welcome123', 'admin123', 'letmein1',
  'football1', 'monkey123', 'sunshine1', 'princess1', '11111111', '00000000', 'trustno1', 'changeme', 'changeme1',
  'test1234', 'test@123', 'test@1234', 'india123', 'india@123', 'talentpool', 'talentpool1', 'fiftyfive', 'fiftyfive55',
]);

export interface PasswordRule { id: string; label: string; ok: boolean; }

export interface PasswordContext { email?: string | null; name?: string | null; }

const norm = (s: string) => s.toLowerCase().replace(/[@]/g, 'a').replace(/0/g, 'o').replace(/[1!]/g, 'i').replace(/3/g, 'e').replace(/\$/g, 's');

/** Every rule with whether the password meets it, for a live checklist. */
export function passwordRules(pw: string, ctx: PasswordContext = {}): PasswordRule[] {
  const lower = pw.toLowerCase();
  const local = (ctx.email ?? '').split('@')[0]?.toLowerCase() ?? '';
  const nameParts = (ctx.name ?? '').toLowerCase().split(/\s+/).filter(p => p.length >= 3);
  const personal = (local.length >= 3 && lower.includes(local)) || nameParts.some(p => lower.includes(p));
  const common = COMMON.has(lower) || COMMON.has(norm(pw)) || /^(.)\1+$/.test(pw) || /^(0123456789|123456789|abcdefgh)/.test(lower);
  return [
    { id: 'length', label: `${PASSWORD_MIN} to ${PASSWORD_MAX} characters`, ok: pw.length >= PASSWORD_MIN && pw.length <= PASSWORD_MAX },
    { id: 'mix', label: 'A letter and a number', ok: /\p{L}/u.test(pw) && /\d/.test(pw) },
    { id: 'personal', label: 'Not your name or email', ok: pw.length > 0 && !personal },
    { id: 'common', label: 'Not a common password', ok: pw.length > 0 && !common },
  ];
}

/** The first problem in plain words, or null when the password is fine. */
export function passwordError(pw: string, ctx: PasswordContext = {}): string | null {
  if (pw.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters for the password.`;
  if (pw.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters for the password.`;
  const failed = passwordRules(pw, ctx).find(r => !r.ok);
  if (!failed) return null;
  return {
    mix: 'Use at least one letter and one number.',
    personal: 'Don’t use your name or email in the password.',
    common: 'That password is too common. Pick something harder to guess.',
  }[failed.id] ?? 'Pick a stronger password.';
}

/** 1–4 for the strength meter. */
export function passwordLevel(pw: string, ctx: PasswordContext = {}): 1 | 2 | 3 | 4 {
  if (passwordError(pw, ctx)) return 1;
  let n = 2;
  if (pw.length >= 12) n++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[^A-Za-z0-9]/.test(pw)) n++;
  return Math.min(4, n) as 2 | 3 | 4;
}

/** A pragmatic email check: one @, a dot in the domain, no spaces, sensible length. */
export function emailError(email: string): string | null {
  const e = email.trim();
  if (!e) return 'Enter your work email.';
  if (e.length > 254 || !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e) || /\.\./.test(e)) return 'Enter a valid work email.';
  return null;
}

/** Names: required, at most 100 characters, no markup characters. */
export function nameError(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Enter your full name.';
  if (n.length > 100) return 'Use at most 100 characters for your name.';
  if (/[<>{}]/.test(n)) return 'Your name can’t contain < > { or }.';
  return null;
}
