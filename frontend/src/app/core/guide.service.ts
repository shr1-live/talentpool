import { Injectable, signal } from '@angular/core';

const KEY = 'tp.guide';

/** The on/off switch for the in-page guide. On for first-time visitors; the choice is remembered in this browser. */
@Injectable({ providedIn: 'root' })
export class GuideService {
  readonly on = signal(read());
  toggle() { this.set(!this.on()); }
  set(v: boolean) { this.on.set(v); try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* private mode: keep it for this visit only */ } }
}

function read(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}
