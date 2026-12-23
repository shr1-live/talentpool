// Pure helpers for the Atlas assistant (see assist.service.ts and docs/ASSIST.md).

/** Returns the Atlas base URL without a trailing slash, or null when it is not safe to load a script from it (https only; http only for localhost). */
export function safeAssistUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
    if (u.username || u.password) return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** When to ask for a new token: one minute before the old one ends, but never sooner than 30 seconds from now. */
export function refreshDelayMs(expiresAt: string | null | undefined, now = Date.now()): number {
  const end = expiresAt ? Date.parse(expiresAt) : NaN;
  if (Number.isNaN(end)) return 60_000;
  return Math.max(30_000, end - now - 60_000);
}

/** Waits (ms) before each try to load the widget script. A sleeping free-tier Atlas takes up to about 60 seconds to wake. */
export const LOAD_RETRY_MS: readonly number[] = [0, 8_000, 15_000, 25_000, 40_000];

/** Runs load(attempt) until it works, waiting between tries. Throws the last error when every try failed. Returns quietly when cancelled() is true. */
export async function loadWithRetry(
  load: (attempt: number) => Promise<void>,
  delays: readonly number[] = LOAD_RETRY_MS,
  sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms)),
  cancelled: () => boolean = () => false,
): Promise<void> {
  let last: unknown = new Error('no tries');
  for (let i = 0; i < delays.length; i++) {
    if (cancelled()) return;
    if (delays[i] > 0) await sleep(delays[i]);
    if (cancelled()) return;
    try { await load(i); return; } catch (e) { last = e; }
  }
  if (cancelled()) return; // signed out (or in as someone else) during the last try: not an error for the new session
  throw last;
}

/** What the Atlas widget expects from tokenProvider: the token and when it ends, in unix seconds. */
export function tokenReply(token: string, expiresAt: string | null | undefined, now = Date.now()): { token: string; expiresAt: number } {
  const end = expiresAt ? Date.parse(expiresAt) : NaN;
  return { token, expiresAt: Math.floor((Number.isNaN(end) ? now + 240_000 : end) / 1000) };
}

export const askAboutCandidate = (name: string) => `What are the strongest points in ${name}'s resume?`;

/** The question behind "Why this match" on a ranked card. Keeps to the data on the card, so it stays short. */
export function whyThisMatch(name: string, requirement: string, skills: readonly string[]): string {
  const needs = skills.length ? ` The role needs ${skills.slice(0, 8).join(', ')}.` : '';
  return `Why is ${name} a match for ${requirement}?${needs} Answer from the resume.`;
}

export const SUGGESTIONS = {
  candidate: ['What are my strongest skills?', 'What is missing from my resume?'],
  sales: ['Who has Kubernetes experience?', 'Who has led a team?'],
} as const;
