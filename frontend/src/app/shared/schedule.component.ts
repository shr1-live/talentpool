import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Requirement } from '../core/models';
import { UiService } from '../core/ui.service';
import { DialogComponent } from './ui';

export interface SchedulePerson { profileId: string; name: string; }

/**
 * Schedule a one-to-one interview for one person from anywhere (Team, Talent pool). Shortlists them for the
 * requirement first, then books the slot; the candidate gets the invite and a calendar file.
 */
@Component({
  selector: 'tp-schedule',
  standalone: true,
  imports: [FormsModule, DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tp-dialog [heading]="'Schedule ' + (person()?.name ?? '')" [open]="!!person()" (closed)="closed.emit()">
      @if (person()) {
        @if (reqs().length) {
          <label class="field">Requirement
            <select class="select" [(ngModel)]="reqId" name="req">
              @for (r of reqs(); track r.id) {<option [ngValue]="r.id">{{ r.shortTitle || r.title }}{{ r.client ? ' · ' + r.client : '' }}</option>}
            </select>
          </label>
          <div class="grid" style="--min: 140px; gap: 14px">
            <label class="field">Date<input class="input" type="date" [(ngModel)]="date" name="date" [min]="minDate"></label>
            <label class="field">Time<input class="input" type="time" [(ngModel)]="time" name="time" step="900"></label>
            <label class="field">Length
              <select class="select" [(ngModel)]="minutes" name="len">
                @for (m of lengths; track m) {<option [ngValue]="m">{{ m }} min</option>}
              </select>
            </label>
          </div>
          <label class="field">Meeting link <span class="field__hint">(optional, https://)</span><input class="input" type="url" [(ngModel)]="link" name="link" placeholder="https://teams.microsoft.com/…"></label>
          @if (clash()) {<div class="notice notice--warn" role="alert">{{ clash() }}</div>}
          <div class="card__foot" style="margin-top: 4px">
            <button type="button" class="btn btn--primary" [disabled]="busy() || !reqId || !date || !time" (click)="send(!!clash())">{{ busy() ? 'Sending…' : clash() ? 'Schedule anyway' : 'Send invite' }}</button>
            <button type="button" class="btn btn--ghost" (click)="closed.emit()">Cancel</button>
          </div>
        } @else {
          <p class="help" style="margin:0">There is no open requirement to interview for. Post one first.</p>
        }
      }
    </tp-dialog>
  `,
})
export class ScheduleComponent {
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly person = input<SchedulePerson | null>(null);
  readonly requirementId = input<string | null>(null);
  readonly closed = output<void>();
  readonly done = output<void>();

  readonly reqs = signal<Requirement[]>([]);
  readonly busy = signal(false);
  readonly clash = signal('');
  readonly lengths = [30, 45, 60, 90];
  readonly minDate = new Date().toISOString().slice(0, 10);
  reqId: string | null = null;
  date = '';
  time = '11:00';
  minutes = 45;
  link = '';

  constructor() {
    effect(() => {
      if (!this.person()) return;
      const preset = this.requirementId();
      untracked(() => {
        this.clash.set('');
        const tomorrow = new Date(Date.now() + 86_400_000);
        if (tomorrow.getDay() === 6) tomorrow.setDate(tomorrow.getDate() + 2);
        if (tomorrow.getDay() === 0) tomorrow.setDate(tomorrow.getDate() + 1);
        this.date = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
        this.api.requirements('open').subscribe({
          next: list => { this.reqs.set(list); this.reqId = preset && list.some(r => r.id === preset) ? preset : list[0]?.id ?? null; },
          error: e => this.ui.fail(this.ui.errorText(e)),
        });
      });
    });
  }

  send(allowClash: boolean) {
    const p = this.person();
    if (!p || !this.reqId || !this.date || !this.time) { this.ui.fail('Pick a requirement, a date and a time.'); return; }
    const startsAt = new Date(`${this.date}T${this.time}`).toISOString();
    const reqId = this.reqId;
    this.busy.set(true);
    this.api.addToShortlist(reqId, p.profileId).subscribe({
      next: () => this.api.schedule(reqId, {
        mode: 'individual', startsAt, durationMinutes: this.minutes, meetingUrl: this.link.trim() || undefined, profileIds: [p.profileId], allowClash,
      }).subscribe({
        next: () => { this.busy.set(false); this.ui.say(`Invite sent to ${p.name}.`); this.done.emit(); this.closed.emit(); },
        error: e => {
          this.busy.set(false);
          if (e?.status === 409) this.clash.set(this.ui.errorText(e)); else this.ui.fail(this.ui.errorText(e));
        },
      }),
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
