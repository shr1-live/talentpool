import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { ago, dateTime, initials, toLocalInput } from '../../core/format';
import { Activity, Interview, PoolEntry } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent } from '../../shared/ui';
import { RequirementPickerComponent } from './requirement-picker.component';
import { SalesState } from './sales-state.service';

@Component({
  selector: 'tp-invites',
  standalone: true,
  imports: [FormsModule, RouterLink, PageHeaderComponent, RequirementPickerComponent, IconComponent, EmptyComponent, LoadingComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Interviews" />

      @if (state.requirements().length) {
        <tp-requirement-picker />

        <div class="split">
          <section class="card">
            <div class="card__head">
              <div><h2 class="h2">{{ current() ? 'Reschedule' : 'Schedule' }}</h2>
                @if (current(); as c) {<p class="help">Currently {{ dateTime(c.startsAt) }} · {{ c.mode === 'group' ? 'group' : 'one-to-one' }}</p>}
              </div>
              @if (current(); as c) {<span class="chip" [class.chip--warn]="c.status === 'rescheduled'" [class.chip--good]="c.status !== 'rescheduled'">{{ c.status === 'rescheduled' ? 'Rescheduled' : 'Scheduled' }}</span>}
            </div>

            @if (!current()) {
              <div class="modes" role="radiogroup" aria-label="Invite type">
                <button type="button" role="radio" class="mode" [attr.aria-checked]="mode() === 'group'" (click)="mode.set('group')">
                  <tp-icon name="users" [size]="20" /><b>Group invite</b><span>One session, everyone sees who's in it</span>
                </button>
                <button type="button" role="radio" class="mode" [attr.aria-checked]="mode() === 'individual'" (click)="mode.set('individual')">
                  <tp-icon name="user" [size]="20" /><b>Individual</b><span>Back-to-back one-to-one slots</span>
                </button>
              </div>
            }

            <div class="grid" style="--min: 180px; gap: 14px">
              <label class="field">Date and time<input class="input" type="datetime-local" [(ngModel)]="when" name="when"></label>
              <label class="field">Length
                <select class="select" [(ngModel)]="duration" name="duration">@for (d of durations; track d) {<option [ngValue]="d">{{ d }} minutes</option>}</select>
              </label>
            </div>
            @if (!current()) {
              <label class="field">Meeting link <span class="field__hint">(optional)</span><input class="input" type="url" [(ngModel)]="meetingUrl" name="url" placeholder="https://teams.microsoft.com/…"></label>
            } @else {
              <label class="field">Reason <span class="field__hint">(optional, shared with candidates)</span><input class="input" [(ngModel)]="reason" name="reason" placeholder="e.g. Client panel moved"></label>
            }

            <div class="card__foot">
              <button type="button" class="btn btn--primary" [disabled]="busy() || !shortlist().length" (click)="current() ? reschedule() : send()">
                <tp-icon [name]="current() ? 'clock' : 'send'" [size]="16" />
                {{ current() ? 'Reschedule and notify' : mode() === 'group' ? 'Send group invite' : 'Send ' + shortlist().length + ' invites' }}
              </button>
              @if (current()) {<button type="button" class="btn btn--danger" (click)="cancel()">Cancel interview</button>}
              @if (!shortlist().length) {<span class="small">Shortlist someone first.</span>}
            </div>
          </section>

          <section class="card">
            <div class="card__head"><h2 class="h2">Shortlist</h2><span class="chip num">{{ shortlist().length }}</span></div>
            <ul class="people">
              @for (p of shortlist(); track p.profileId) {
                <li>
                  <span class="avatar avatar--sm" [style.background]="p.avatarHue">{{ initials(p.name) }}</span>
                  <div class="grow"><div class="strong">{{ p.name }}</div><div class="tiny">{{ p.title ?? 'Candidate' }} · {{ p.freeHours }} h free</div></div>
                  <button type="button" class="icon-btn icon-btn--sm" [attr.aria-label]="'Remove ' + p.name" (click)="remove(p)"><tp-icon name="x" [size]="15" /></button>
                </li>
              } @empty {
                <li class="help" style="display:block">No one yet. Shortlist from <a routerLink="/sales/ranked">Ranked profiles</a>.</li>
              }
            </ul>
          </section>
        </div>

        @if (interviews().length) {
          <section class="card card--flush">
            <div style="padding: 20px 24px 14px"><h2 class="h2">Attendance and outcomes</h2></div>
            <div class="scroll-x">
              <table class="table">
                <thead><tr><th>Candidate</th><th>When</th><th>Attendance</th><th>Outcome</th></tr></thead>
                <tbody>
                  @for (iv of interviews(); track iv.id) {
                    @for (p of iv.participants; track p.profileId) {
                      <tr>
                        <td><div class="row row--nowrap" style="gap: 10px"><span class="avatar avatar--sm" [style.background]="p.avatarHue">{{ initials(p.name) }}</span><span class="strong">{{ p.name }}</span></div></td>
                        <td><div>{{ dateTime(iv.startsAt) }}</div><div class="tiny">{{ iv.mode === 'group' ? 'Group' : 'One-to-one' }} · {{ iv.status }}</div></td>
                        <td><select class="select sel" [ngModel]="p.attendance" (ngModelChange)="setP(iv, p.profileId, { attendance: $event })" [attr.aria-label]="'Attendance for ' + p.name">
                          <option value="pending">Pending</option><option value="appeared">Appeared</option><option value="no_show">No show</option></select></td>
                        <td><select class="select sel" [ngModel]="p.outcome" (ngModelChange)="setP(iv, p.profileId, { outcome: $event })" [attr.aria-label]="'Outcome for ' + p.name">
                          <option value="pending">Pending</option><option value="selected">Selected</option><option value="rejected">Not selected</option></select></td>
                      </tr>
                    }
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        <section class="card">
          <h2 class="h2">Activity</h2>
          <ul class="timeline">
            @for (a of activity(); track $index) {<li><span class="dot" style="color: var(--primary); margin-top: 7px"></span><div><div style="font-size:14px">{{ a.message }}</div><div class="tiny">{{ ago(a.at) }}</div></div></li>}
            @empty {<li class="small">No activity yet.</li>}
          </ul>
        </section>
      } @else if (state.loaded()) {
        <div class="card"><tp-empty icon="calendar" title="No requirements yet" text="Post a requirement, shortlist people, then invite them here."><a class="btn btn--primary" routerLink="/sales/requirements">Post a requirement</a></tp-empty></div>
      } @else { <tp-loading /> }
    </div>
  `,
  styles: [`
    .modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .mode { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 14px 16px; border: 1px solid var(--hair); border-radius: var(--r-control); background: var(--surface); text-align: left; cursor: pointer; color: var(--muted); }
    .mode b { font: 600 15px/1.3 var(--font-ui); color: var(--ink); margin-top: 4px; }
    .mode span { font: 400 13px/1.4 var(--font-ui); }
    .mode[aria-checked='true'] { border: 2px solid var(--primary); padding: 13px 15px; background: var(--tint); color: var(--link); }
    .people { list-style: none; margin: 0; padding: 0; }
    .people li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--hair); }
    .people li:first-child { border-top: none; padding-top: 0; }
    .sel { min-height: 36px; min-width: 140px; font-size: 14px; }
    @media (max-width: 480px) { .modes { grid-template-columns: 1fr; } }
  `],
})
export class InvitesComponent {
  private readonly live = onLiveChange(['shortlist', 'interviews', 'profiles'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly state = inject(SalesState);
  readonly shortlist = signal<PoolEntry[]>([]);
  readonly interviews = signal<Interview[]>([]);
  readonly activity = signal<Activity[]>([]);
  readonly mode = signal<'group' | 'individual'>('group');
  readonly busy = signal(false);
  readonly durations = [30, 45, 60, 90];
  /** The latest live interview for this requirement, which "Reschedule" moves. */
  readonly current = computed(() => this.interviews().filter(i => i.status !== 'cancelled' && i.status !== 'completed' && new Date(i.startsAt) > new Date(Date.now() - 3600_000)).at(-1) ?? null);
  readonly dateTime = dateTime;
  readonly ago = ago;
  readonly initials = initials;
  when = toLocalInput(this.nextSlot());
  duration = 45;
  meetingUrl = '';
  reason = '';

  constructor() {
    this.state.ensureLoaded();
    effect(() => {
      const id = this.state.selected()?.id;
      untracked(() => { if (id) this.load(id); });
    });
  }

  private nextSlot() { const d = new Date(Date.now() + 2 * 86400_000); d.setHours(11, 0, 0, 0); return d; }

  load(id = this.state.selected()?.id) {
    if (!id) return;
    forkJoin({ s: this.api.shortlist(id), i: this.api.interviews(id), a: this.api.activity(id) }).subscribe({
      next: ({ s, i, a }) => {
        this.shortlist.set(s); this.interviews.set(i); this.activity.set(a);
        const c = this.current();
        if (c) { this.when = toLocalInput(new Date(c.startsAt)); this.duration = c.durationMinutes; }
      },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  remove(p: PoolEntry) {
    this.api.removeFromShortlist(this.state.selected()!.id, p.profileId).subscribe({ next: () => this.load(), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  send() {
    const id = this.state.selected()!.id;
    this.busy.set(true);
    this.api.schedule(id, { mode: this.mode(), startsAt: new Date(this.when).toISOString(), durationMinutes: this.duration, meetingUrl: this.meetingUrl || undefined }).subscribe({
      next: list => {
        this.busy.set(false);
        const n = list.reduce((sum, i) => sum + i.participants.length, 0);
        this.ui.say(`Invite sent to ${n} ${n === 1 ? 'person' : 'people'}.`);
        this.load();
        this.state.refresh(id);
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  reschedule() {
    const c = this.current()!;
    const startsAt = new Date(this.when).toISOString();
    if (new Date(startsAt).getTime() === new Date(c.startsAt).getTime()) { this.ui.fail('Pick a new date or time first.'); return; }
    this.busy.set(true);
    this.api.reschedule(c.id, startsAt, this.reason || undefined).subscribe({
      next: () => { this.busy.set(false); this.reason = ''; this.ui.say(`Rescheduled. ${c.participants.length} ${c.participants.length === 1 ? 'person' : 'people'} notified.`); this.load(); },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  cancel() {
    const c = this.current()!;
    if (!confirm('Cancel this interview? Everyone on it will be told.')) return;
    this.api.cancelInterview(c.id).subscribe({ next: () => { this.ui.say('Interview cancelled.'); this.load(); }, error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  setP(iv: Interview, profileId: string, body: { attendance?: string; outcome?: string }) {
    this.api.setParticipant(iv.id, profileId, body).subscribe({ next: () => this.ui.say('Saved.'), error: e => this.ui.fail(this.ui.errorText(e)) });
  }
}
