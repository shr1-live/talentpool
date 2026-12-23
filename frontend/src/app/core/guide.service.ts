import { Injectable, computed, signal } from '@angular/core';

const KEY = 'tp.guide';
const TOUR_KEY = 'tp.guide.tour';
const MIN_KEY = 'tp.guide.min';

/** Saved place in one role's tour. `step === length` is not stored: `done` marks a finished tour. */
export interface TourProgress { step: number; done: boolean; }

/** The Guide on/off switch, plus where each role is in its tour. Everything is remembered in this browser. */
@Injectable({ providedIn: 'root' })
export class GuideService {
  readonly on = signal(read());
  /** The coach panel is put away. It starts away: Guide in the side rail opens it, so it never covers the page uninvited. */
  readonly collapsed = signal(readFlag(MIN_KEY));
  private readonly progress = signal<Record<string, TourProgress>>(readProgress());

  readonly showing = computed(() => this.on() && !this.collapsed());
  /** The Guide button: opens the panel where you left off, or closes it. */
  toggle() { const open = !this.showing(); if (open) this.set(true); this.setCollapsed(!open); }
  set(v: boolean) { this.on.set(v); save(KEY, v ? '1' : '0'); }

  setCollapsed(v: boolean) { this.collapsed.set(v); save(MIN_KEY, v ? '1' : '0'); }

  of(tour: string): TourProgress { return this.progress()[tour] ?? { step: 0, done: false }; }

  setStep(tour: string, step: number) { this.put(tour, { step: Math.max(0, step), done: false }); }
  finish(tour: string) { this.put(tour, { step: 0, done: true }); }
  /** Starts the tour again from the first step and shows the panel. */
  restart(tour: string) { this.put(tour, { step: 0, done: false }); this.setCollapsed(false); this.set(true); }

  private put(tour: string, p: TourProgress) {
    const cur = this.progress()[tour];
    if (cur && cur.step === p.step && cur.done === p.done) return;
    const next = { ...this.progress(), [tour]: p };
    this.progress.set(next);
    save(TOUR_KEY, JSON.stringify(next));
  }
}

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* private mode: keep it for this visit only */ }
}
function read(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}
function readFlag(key: string): boolean {
  try { return localStorage.getItem(key) !== '0'; } catch { return true; }
}
function readProgress(): Record<string, TourProgress> {
  try {
    const v = JSON.parse(localStorage.getItem(TOUR_KEY) ?? '{}') as unknown;
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, TourProgress> = {};
    for (const [k, p] of Object.entries(v as Record<string, Partial<TourProgress>>)) {
      if (p && Number.isInteger(p.step) && (p.step as number) >= 0) out[k] = { step: p.step as number, done: p.done === true };
    }
    return out;
  } catch { return {}; }
}
