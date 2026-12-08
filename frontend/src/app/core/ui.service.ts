import { Injectable, signal } from '@angular/core';

export type ThemeName = 'ff55' | 'industry';
export interface Toast { text: string; tone: 'ok' | 'error' | 'info'; }

/** Theme switch (55 in-house / Industry) and toast messages. */
@Injectable({ providedIn: 'root' })
export class UiService {
  readonly theme = signal<ThemeName>(this.readTheme());
  readonly toast = signal<Toast | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.apply(this.theme());
  }

  setTheme(theme: ThemeName) {
    this.theme.set(theme);
    this.apply(theme);
    try { localStorage.setItem('tp.theme', theme); } catch { /* ignore */ }
  }

  /** Success / neutral message. */
  say(text: string, ms = 3200) { this.show({ text, tone: 'ok' }, ms); }
  /** Information that isn't a result of the user's action (e.g. a live notification). */
  info(text: string, ms = 4000) { this.show({ text, tone: 'info' }, ms); }
  /** Something went wrong. */
  fail(text: string, ms = 5000) { this.show({ text, tone: 'error' }, ms); }
  dismiss() { clearTimeout(this.timer); this.toast.set(null); }

  /** Pulls a readable message out of an API error (validation problem, { error }, or network failure). */
  errorText(err: unknown, fallback = 'Something went wrong. Try again.'): string {
    const e = err as { status?: number; error?: { error?: string; errors?: Record<string, string[]>; title?: string }; message?: string };
    if (e?.status === 0) return 'Can’t reach the server. Check that the API is running.';
    if (e?.status === 401) return 'Your session has ended. Sign in again.';
    if (e?.status === 403) return 'You don’t have access to that.';
    if (e?.error?.errors) return Object.values(e.error.errors).flat()[0] ?? fallback;
    return e?.error?.error ?? e?.error?.title ?? e?.message ?? fallback;
  }

  private show(t: Toast, ms: number) {
    clearTimeout(this.timer);
    this.toast.set(t);
    this.timer = setTimeout(() => this.toast.set(null), ms);
  }

  private apply(theme: ThemeName) {
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'ff55' ? '#000099' : '#f5f5f7');
  }

  private readTheme(): ThemeName {
    try { return (localStorage.getItem('tp.theme') as ThemeName) || 'ff55'; } catch { return 'ff55'; }
  }
}
