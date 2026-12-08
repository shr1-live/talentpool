import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { ago, dateTime, initials, timeOnly } from '../../core/format';
import { AppNotification, Interview, Rsvp, RsvpReason, label } from '../../core/models';
import { AuthService } from '../../core/auth.service';
import { RealtimeService, onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent, saveBlob } from '../../shared/ui';

@Component({
  selector: 'tp-my-interviews',
  standalone: true,
  imports: [PageHeaderComponent, LoadingComponent, IconComponent, EmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Interviews" />
      <div class="split">
        <div class="stack" style="--gap: 16px">
          @if (list(); as items) {
            @for (v of items; track v.id) {
              <article class="card iv" [class.card--accent]="v.status === 'rescheduled'">
                <div class="iv__date"><span>{{ month(v.startsAt) }}</span><b>{{ day(v.startsAt) }}</b><span>{{ weekday(v.startsAt) }}</span></div>
                <div class="stack grow" style="--gap: 10px">
                  <div class="row" style="gap: 8px">
                    @if (v.status === 'cancelled') {<span class="chip chip--warn">Cancelled</span>}
                    @else if (!upcoming(v)) {<span class="chip">Done</span>}
                    @else {<span class="chip" [class.chip--warn]="v.status === 'rescheduled'" [class.chip--good]="v.status !== 'rescheduled'">{{ v.status === 'rescheduled' ? 'Rescheduled' : 'Scheduled' }}</span>}
                    <span class="chip">{{ v.mode === 'group' ? 'Group' : 'One-to-one' }}</span>
                    @if (v.round > 1) {<span class="chip">Round {{ v.round }}</span>}
                  </div>
                  <h2 class="h2">{{ v.requirementTitle }}</h2>
                  <div class="meta">
                    <span><tp-icon name="clock" [size]="14" />{{ timeOnly(v.startsAt) }} · {{ v.durationMinutes }} min</span>
                    @if (v.client) {<span><tp-icon name="building" [size]="14" />{{ v.client }}</span>}
                  </div>
                  @if (v.previousStartsAt) {<p class="notice notice--warn"><tp-icon name="clock" [size]="16" />Moved from {{ dateTime(v.previousStartsAt) }}</p>}
                  @if (v.mode === 'group' && v.participants.length > 1) {
                    <div class="row" style="gap: 10px">
                      <div class="faces">@for (p of v.participants; track p.profileId) {<span class="avatar avatar--sm" [style.background]="p.avatarHue" [title]="p.name">{{ initials(p.name) }}</span>}</div>
                      <span class="small">{{ v.participants.length }} candidates</span>
                    </div>
                  }
                </div>
                <div class="iv__cta">
                  @if (upcoming(v)) {
                    @if (v.meetingUrl && me(v)?.rsvp === 'accepted') {
                      <a class="btn btn--primary" [href]="v.meetingUrl" target="_blank" rel="noopener">Join</a>
                    }
                    <button type="button" class="btn btn--ghost btn--sm" (click)="addToCalendar(v)"><tp-icon name="calendar" [size]="15" />Add to calendar</button>
                  }
                </div>
                @if (me(v); as p) {
                  <div class="iv__foot">
                    @if (!upcoming(v)) {
                      <span class="small">Result</span>
                      @if (p.attendance === 'no_show') {<span class="chip chip--warn">Marked as not attended</span>}
                      @else if (p.outcome === 'pending') {<span class="chip">Waiting for feedback</span>}
                      @else {<span class="chip" [class.chip--good]="p.outcome === 'selected'" [class.chip--tint]="p.outcome === 'next_round' || p.outcome === 'on_hold'">{{ label(p.outcome) }}</span>}
                    } @else if (answering() === v.id) {
                      <label class="field" style="flex: 1 1 220px">Reason
                        <select class="select" [value]="reason() ?? ''" (change)="reason.set($any($event.target).value || null)">
                          <option value="" disabled>Pick a reason</option>
                          @for (r of reasons; track r) {<option [value]="r">{{ label(r) }}</option>}
                        </select>
                      </label>
                      <button type="button" class="btn btn--primary btn--sm" [disabled]="!reason() || busy()" (click)="send(v, pendingAnswer()!)">{{ pendingAnswer() === 'declined' ? 'Decline' : 'Ask for another time' }}</button>
                      <button type="button" class="btn btn--ghost btn--sm" (click)="answering.set(null)">Cancel</button>
                    } @else {
                      @if (p.rsvp === 'pending') {<span class="small">Can you make it?</span>}
                      @else {<span class="chip" [class.chip--good]="p.rsvp === 'accepted'" [class.chip--warn]="p.rsvp !== 'accepted'">{{ p.rsvp === 'accepted' ? 'You accepted' : label(p.rsvp) }}@if (p.rsvpReason) { · {{ label(p.rsvpReason) }}}</span>}
                      @if (p.rsvp !== 'accepted') {<button type="button" class="btn btn--primary btn--sm" [disabled]="busy()" (click)="send(v, 'accepted')">Accept</button>}
                      @if (p.rsvp !== 'reschedule_requested') {<button type="button" class="btn btn--secondary btn--sm" (click)="ask(v, 'reschedule_requested')">Ask for another time</button>}
                      @if (p.rsvp !== 'declined') {<button type="button" class="btn btn--ghost btn--sm" (click)="ask(v, 'declined')">Decline</button>}
                    }
                  </div>
                }
              </article>
            } @empty {
              <div class="card"><tp-empty icon="calendar" title="No interviews yet" text="When Sales shortlists you and sends an invite, it shows up here." /></div>
            }
          } @else { <tp-loading [height]="240" /> }
        </div>

        <section class="card">
          <h2 class="h2">Recent updates</h2>
          <ul class="timeline">
            @for (n of rt.notifications().slice(0, 8); track n.id) {
              <li>
                <span class="u-icon"><tp-icon [name]="icon(n)" [size]="15" /></span>
                <div><div class="strong" style="font-size:14px">{{ n.title }}</div><div class="tiny">{{ ago(n.createdAt) }}</div></div>
              </li>
            } @empty { <li class="small">Nothing yet.</li> }
          </ul>
        </section>
      </div>
    </div>
  `,
  styles: [`
    .iv { flex-direction: row; align-items: flex-start; gap: 20px; flex-wrap: wrap; }
    .iv__date { flex: 0 0 auto; width: 64px; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 10px 0; border-radius: var(--r-control); background: var(--tint); color: var(--link); }
    .iv__date span { font: 700 11px/1 var(--font-ui); text-transform: uppercase; letter-spacing: .08em; }
    .iv__date b { font: 700 28px/1 var(--font); }
    .iv__cta { flex: 0 0 auto; align-self: center; display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
    .iv__foot { flex: 1 0 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 14px; border-top: 1px solid var(--hair); }
    .meta { display: flex; flex-wrap: wrap; gap: 6px 18px; font: 500 13px/1.4 var(--font-ui); color: var(--muted); }
    .meta span { display: inline-flex; align-items: center; gap: 6px; }
    .faces { display: flex; } .faces .avatar { margin-left: -8px; border: 2px solid var(--surface); } .faces .avatar:first-child { margin-left: 0; }
    .u-icon { flex: 0 0 auto; width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--tint); color: var(--link); }
    :host-context([data-theme='ff55']) .u-icon { border-radius: 0; }
  `],
})
export class MyInterviewsComponent implements OnInit {
  private readonly live = onLiveChange(['interviews', 'invite', 'reschedule', 'system', 'result', 'closed'], () => this.load());
  private auth = inject(AuthService);
  readonly label = label;
  readonly reasons: RsvpReason[] = ['on_leave', 'time_clash', 'project_deadline', 'not_interested'];
  readonly answering = signal<string | null>(null);
  readonly pendingAnswer = signal<Rsvp | null>(null);
  readonly reason = signal<RsvpReason | null>(null);
  readonly busy = signal(false);
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly rt = inject(RealtimeService);
  readonly list = signal<Interview[] | null>(null);
  readonly dateTime = dateTime;
  readonly timeOnly = timeOnly;
  readonly ago = ago;
  readonly initials = initials;

  ngOnInit() {
    this.load();
  }

  load() { this.api.myInterviews().subscribe({ next: l => this.list.set(l), error: e => this.ui.fail(this.ui.errorText(e)) }); }

  me(v: Interview) { const id = this.auth.profile()?.id; return v.participants.find(p => p.profileId === id) ?? null; }
  upcoming(v: Interview) { return v.status !== 'cancelled' && v.status !== 'completed' && new Date(v.startsAt).getTime() + v.durationMinutes * 60_000 > Date.now(); }

  ask(v: Interview, answer: Rsvp) { this.pendingAnswer.set(answer); this.reason.set(null); this.answering.set(v.id); }

  send(v: Interview, answer: Rsvp) {
    this.busy.set(true);
    this.api.respond(v.id, answer, answer === 'accepted' ? null : this.reason()).subscribe({
      next: () => {
        this.busy.set(false); this.answering.set(null);
        this.ui.say(answer === 'accepted' ? 'Accepted. Sales can see it.' : answer === 'declined' ? 'Declined. Sales has been told.' : 'Sales has been asked for another time.');
        this.load();
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  addToCalendar(v: Interview) {
    this.api.calendarFile(v.id).subscribe({ next: b => saveBlob(b, 'interview.ics'), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  month(iso: string) { return new Date(iso).toLocaleDateString(undefined, { month: 'short' }); }
  day(iso: string) { return new Date(iso).getDate(); }
  weekday(iso: string) { return new Date(iso).toLocaleDateString(undefined, { weekday: 'short' }); }
  icon(n: AppNotification) {
    return ({ match: 'target', note: 'mail', invite: 'calendar', reschedule: 'clock', interest: 'sparkle', system: 'info', reminder: 'bell', result: 'check-circle', closed: 'briefcase', nudge: 'user', available: 'users', rsvp: 'send' } as Record<string, string>)[n.type] ?? 'info';
  }
}
