import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { NotificationType } from './local/seed';

/** Sales working preferences. Kept per person in this browser; they only change defaults on screens. */
export interface SalesPrefs {
  meetingUrl: string;
  durationMinutes: number;
  interviewMode: 'group' | 'individual';
  workdayStart: string;
  workdayEnd: string;
  timeZone: string;
  /** Notification types hidden from the bell (still stored, still emailed if email is on). */
  mutedTypes: NotificationType[];
  defaultHoursNeeded: number;
  autoNotifyByDefault: boolean;
}

const DEFAULTS: SalesPrefs = {
  meetingUrl: '', durationMinutes: 45, interviewMode: 'group', workdayStart: '09:00', workdayEnd: '18:00',
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, mutedTypes: [], defaultHoursNeeded: 40, autoNotifyByDefault: true,
};

@Injectable({ providedIn: 'root' })
export class PrefsService {
  private auth = inject(AuthService);
  readonly sales = signal<SalesPrefs>({ ...DEFAULTS });

  constructor() {
    effect(() => {
      const id = this.auth.profile()?.id;
      let saved: Partial<SalesPrefs> = {};
      try { saved = id ? JSON.parse(localStorage.getItem(this.key(id)) ?? '{}') : {}; } catch { /* storage blocked */ }
      this.sales.set({ ...DEFAULTS, ...saved });
    }, { allowSignalWrites: true });
  }

  private key(id: string) { return `tp.prefs.${id}`; }

  save(patch: Partial<SalesPrefs>) {
    const next = { ...this.sales(), ...patch };
    this.sales.set(next);
    const id = this.auth.profile()?.id;
    try { if (id) localStorage.setItem(this.key(id), JSON.stringify(next)); } catch { /* storage blocked */ }
  }
}
