import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { PrefsService } from '../../core/prefs.service';
import { ApiService } from '../../core/api.service';
import { ago, dateTime, initials, timeOnly, toLocalInput } from '../../core/format';
import { Activity, Clash, Feedback, FeedbackDue, Interview, Outcome, OutcomeReason, Participant, PipelineEntry, PoolEntry, Stage, label } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { DialogComponent, EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent, RatingComponent } from '../../shared/ui';
import { RequirementPickerComponent } from './requirement-picker.component';
import { SalesState } from './sales-state.service';

@Component({
    selector: 'tp-invites',
    imports: [FormsModule, RouterLink, PageHeaderComponent, RequirementPickerComponent, IconComponent, EmptyComponent, LoadingComponent, DialogComponent, RatingComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="Interviews" />

      @if (due().length) {
        <section class="card due" aria-label="Feedback due">
          <div class="row row--between"><h2 class="h2">{{ dueCount() === 1 ? '1 result' : dueCount() + ' results' }} to record</h2></div>
          <ul class="due__list">
            @for (d of due(); track d.interviewId) {
              <li>
                <div class="grow"><div class="strong">{{ d.requirementTitle }}</div><div class="tiny">{{ dateTime(d.startsAt) }} · round {{ d.round }}</div></div>
                <div class="row" style="gap: 6px">
                  @for (p of d.pending; track p.profileId) {
                    <button type="button" class="btn btn--secondary btn--sm" (click)="openFeedback(d.interviewId, d.requirementId, p)">{{ p.name }}</button>
                  }
                </div>
              </li>
            }
          </ul>
        </section>
      }

      @if (state.requirements().length) {
        <tp-requirement-picker />

        <div class="two">
          <section class="card" aria-label="Interview sessions">
            <div class="card__head"><h2 class="h2">Sessions</h2><span class="small">{{ upcoming().length ? upcoming().length + ' coming up' : 'Nothing booked' }}</span></div>
            @for (iv of shownSessions(); track iv.id) {
              <article class="ses" [class.ses--off]="iv.status === 'cancelled'" [class.ses--on]="moving()?.id === iv.id">
                <header>
                  <span class="cal" aria-hidden="true"><b>{{ dayOf(iv) }}</b>{{ monthOf(iv) }}</span>
                  <div class="grow"><strong>{{ timeOf(iv) }}, {{ iv.durationMinutes }} min</strong>
                    <span class="small">Round {{ iv.round }}, {{ iv.mode === 'group' ? 'group' : 'one-to-one' }}@if (iv.status === 'cancelled') {, cancelled} @else if (iv.status === 'rescheduled') {, moved from {{ dateTime(iv.previousStartsAt) }}}</span></div>
                  @if (canMove(iv)) {
                    @if (iv.meetingUrl) {<a class="btn btn--secondary btn--sm" [href]="iv.meetingUrl" target="_blank" rel="noopener">Join</a>}
                    <button type="button" class="btn btn--secondary btn--sm" (click)="startMove(iv)" [attr.aria-pressed]="moving()?.id === iv.id">Move</button>
                    <button type="button" class="btn btn--danger btn--sm" (click)="cancel(iv)">Cancel</button>
                  }
                </header>
                <ul>
                  @for (p of iv.participants; track p.profileId) {
                    <li>
                      <span class="avatar avatar--sm" [style.background]="p.avatarHue" aria-hidden="true">{{ initials(p.name) }}</span>
                      <span class="grow strong">{{ p.name }}</span>
                      <span class="res">
                        @if (isPast(iv)) {
                          <span class="mark"><i [attr.data-o]="tone(p)"></i>{{ resultText(p) }}</span>
                          @if (p.techRating || p.commRating) {<span class="tiny">Technical {{ p.techRating ?? '–' }}, communication {{ p.commRating ?? '–' }} of 5</span>}
                          @if (p.outcomeReason) {<span class="tiny">{{ label(p.outcomeReason) }}</span>}
                        } @else {
                          <span class="mark"><i [attr.data-o]="p.rsvp === 'accepted' ? 'attended' : p.rsvp === 'pending' ? 'waiting' : 'missed'"></i>{{ p.rsvp === 'pending' ? 'No answer yet' : label(p.rsvp) }}</span>
                          @if (p.rsvpReason) {<span class="tiny">{{ label(p.rsvpReason) }}</span>}
                        }
                      </span>
                      @if (iv.status !== 'cancelled' && isPast(iv)) {<button type="button" class="btn btn--sm" [class.btn--primary]="!p.feedbackAt" [class.btn--secondary]="p.feedbackAt" (click)="openFeedback(iv.id, iv.requirementId, p)">{{ p.feedbackAt ? 'Edit result' : 'Record result' }}</button>}
                    </li>
                  }
                </ul>
              </article>
            } @empty {<tp-empty icon="calendar" title="No interviews for this role yet" text="Pick people and a time, then send the invite." />}
            @if (sessions().length > 4) {<button type="button" class="btn btn--plain btn--sm more" (click)="allSessions.set(!allSessions())">{{ allSessions() ? 'Show fewer' : 'Show all ' + sessions().length }}</button>}
          </section>

          <section class="card" id="book" [class.card--accent]="moving()">
            <h2 class="h2">{{ moving() ? 'Move an interview' : 'Book an interview' }}</h2>
            @if (moving(); as c) {
              <p class="help" style="margin:-8px 0 0">Now {{ dateTime(c.startsAt) }}. Everyone on it is asked to accept the new time.</p>
            } @else {
              <fieldset class="who"><legend>Who</legend>
                @for (p of invitees(); track p.profileId) {
                  <label class="check"><input type="checkbox" [checked]="picked().has(p.profileId)" (change)="pick(p.profileId)"><span>{{ p.name }}@if (bookedAt(p.profileId); as t) {<small>already booked, {{ t }}</small>}</span></label>
                } @empty {<p class="help">Nobody is shortlisted. <a routerLink="/sales/ranked">Pick people from Ranked</a>.</p>}
              </fieldset>
              @if (picked().size > 1) {
                <div class="seg seg--block" role="radiogroup" aria-label="Invite type">
                  <button type="button" role="radio" [attr.aria-checked]="mode() === 'group'" (click)="mode.set('group'); checkClashes()">One group session</button>
                  <button type="button" role="radio" [attr.aria-checked]="mode() === 'individual'" (click)="mode.set('individual'); checkClashes()">One-to-one, back to back</button>
                </div>
              }
            }
            <div class="grid" style="--min: 240px; gap: 14px">
              <label class="field">Date and time<input class="input" type="datetime-local" [min]="soonest" [(ngModel)]="when" (ngModelChange)="checkClashes()" name="when"></label>
              <label class="field">Length
                <select class="select" [(ngModel)]="duration" (ngModelChange)="checkClashes()" name="duration" [disabled]="!!moving()">@for (d of durations; track d) {<option [ngValue]="d">{{ d }} minutes</option>}</select>
              </label>
            </div>
            @if (moving()) {
              <label class="field"><span>Reason <span class="field__hint">(optional, shared with candidates)</span></span><input class="input" [(ngModel)]="reason" name="reason" placeholder="e.g. Client panel moved"></label>
            } @else {
              <label class="field"><span>Meeting link <span class="field__hint">(optional, goes into the calendar invite)</span></span><input class="input" type="url" [(ngModel)]="meetingUrl" name="url" placeholder="https://teams.microsoft.com/…"></label>
            }
            @if (clashes().length) {<p class="notice notice--warn" role="alert"><tp-icon name="alert" [size]="16" /><span>{{ clashText() }}</span></p>}
            <div class="card__foot">
              <button type="button" class="btn btn--primary" [disabled]="busy() || (!moving() && !picked().size)" (click)="moving() ? reschedule() : send()"><tp-icon [name]="moving() ? 'clock' : 'send'" [size]="16" />{{ sendLabel() }}</button>
              @if (moving()) {<button type="button" class="btn btn--ghost" (click)="stopMove()">Keep the old time</button>}
            </div>
          </section>
        </div>

        <section class="card">
          <h2 class="h2">People on this role</h2>
          <div class="board">
            @for (s of stageOrder; track s) {
              <section class="stage" [attr.aria-label]="label(s)">
                <h3>{{ stageName(s) }}<span>{{ count(s) }}</span></h3>
                @for (p of inStage(s); track p.profileId) {
                  <article class="pc">
                    <strong>{{ p.name }}</strong>
                    <span class="small">@if (p.score !== null) {{{ p.score }}% match, }{{ p.freeHours }} h free</span>
                    <a class="small" [routerLink]="['/sales/resume', state.selected()!.id, p.profileId]">{{ p.hasResume ? 'Open resume' : 'Build resume' }}@if (p.resumeScore != null) { ({{ p.resumeScore }}% of keywords)}</a>
                    @if (!p.hasResume && (p.stage === 'shortlisted' || p.stage === 'interview')) {<button type="button" class="btn btn--plain btn--sm" (click)="askResume(p)">Ask them for one</button>}
                    @if (p.stage === 'selected') {<button type="button" class="btn btn--primary btn--sm" (click)="openAllocate(p)">Allocate</button>}
                    @if (p.stage === 'shortlisted' || p.stage === 'interview') {<button type="button" class="icon-btn icon-btn--sm pc__x" [attr.aria-label]="'Remove ' + p.name + ' from this role'" (click)="remove(p)"><tp-icon name="x" [size]="15" /></button>}
                  </article>
                } @empty {<p class="tiny">Nobody</p>}
              </section>
            }
          </div>
          @if (released().length) {<p class="small" style="margin:0">Released: {{ releasedNames() }}</p>}
        </section>

        <section class="card">
          <h2 class="h2">What happened</h2>
          <ul class="log">
            @for (a of activity().slice(0, allLog() ? 50 : 5); track $index) {<li><span>{{ a.message }}</span><span class="tiny">{{ ago(a.at) }}</span></li>}
            @empty {<li class="small">Nothing yet.</li>}
          </ul>
          @if (activity().length > 5) {<button type="button" class="btn btn--plain btn--sm more" (click)="allLog.set(!allLog())">{{ allLog() ? 'Show fewer' : 'Show all' }}</button>}
        </section>
      } @else if (state.loaded()) {
        <div class="card"><tp-empty icon="calendar" title="No requirements yet" text="Post a requirement, shortlist people, then invite them here."><a class="btn btn--primary" routerLink="/sales/requirements">Post a requirement</a></tp-empty></div>
      } @else { <tp-loading /> }
    </div>

    <tp-dialog [heading]="'Feedback: ' + (fb()?.p?.name ?? '')" [open]="!!fb()" (closed)="fb.set(null)">
      @if (fb(); as f) {
        <div class="field"><span>Attendance</span>
          <div class="seg seg--block" role="radiogroup" aria-label="Attendance">
            <button type="button" role="radio" [attr.aria-checked]="fAttendance() === 'appeared'" (click)="fAttendance.set('appeared')">Attended</button>
            <button type="button" role="radio" [attr.aria-checked]="fAttendance() === 'no_show'" (click)="fAttendance.set('no_show'); fOutcome.set('pending')">No-show</button>
          </div>
        </div>
        @if (fAttendance() === 'appeared') {
          <div class="field"><span>Technical</span><tp-rating label="Technical rating" [(value)]="fTech" /></div>
          <div class="field"><span>Communication</span><tp-rating label="Communication rating" [(value)]="fComm" /></div>
          <div class="field"><span>Result</span>
            <div class="seg seg--block" role="radiogroup" aria-label="Result">
              @for (o of outcomes; track o) {<button type="button" role="radio" [attr.aria-checked]="fOutcome() === o" (click)="fOutcome.set(o)">{{ label(o) }}</button>}
            </div>
          </div>
          @if (fOutcome() === 'rejected') {
            <label class="field">Reason
              <select class="select" [ngModel]="fReason()" (ngModelChange)="fReason.set($event)" name="reason">
                <option [ngValue]="null" disabled>Pick a reason</option>
                @for (r of reasons; track r) {<option [ngValue]="r">{{ label(r) }}</option>}
              </select>
            </label>
          }
          @if (fOutcome() === 'selected') {<p class="tiny" style="margin:0">They'll be told they're selected. Allocate them from the pipeline when the start date is confirmed.</p>}
        }
        <div class="card__foot" style="margin-top: 4px">
          <button type="button" class="btn btn--primary" [disabled]="busy() || !canSaveFeedback()" (click)="saveFeedback()">Save</button>
          <button type="button" class="btn btn--ghost" (click)="fb.set(null)">Cancel</button>
        </div>
      }
    </tp-dialog>

    <tp-dialog [heading]="'Allocate ' + (alloc()?.name ?? '')" [open]="!!alloc()" (closed)="alloc.set(null)">
      @if (alloc(); as a) {
        <p class="help" style="margin:0">Books their hours on {{ state.selected()?.title }} and sets it as their current project.</p>
        <div class="grid" style="--min: 150px; gap: 14px">
          <label class="field">Start date<input class="input" type="date" [(ngModel)]="aStart" name="aStart"></label>
          <label class="field">Hours per week<input class="input" type="number" min="1" [max]="a.freeHours" [(ngModel)]="aHours" name="aHours"></label>
        </div>
        <label class="field">End date <span class="field__hint">(optional)</span><input class="input" type="date" [(ngModel)]="aEnd" name="aEnd"></label>
        <div class="card__foot" style="margin-top: 4px">
          <button type="button" class="btn btn--primary" [disabled]="busy() || !aStart" (click)="saveAllocation()">Allocate</button>
          <button type="button" class="btn btn--ghost" (click)="alloc.set(null)">Cancel</button>
        </div>
      }
    </tp-dialog>
  `,
    styles: [`
    .two { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(320px, 1fr); gap: 20px; align-items: start; }
    .ses { padding: 14px 0; border-top: 1px solid var(--hair); }
    .ses--on { background: var(--tint); margin: 0 -12px; padding: 14px 12px; border-radius: var(--r-control); }
    .ses--off { opacity: .6; }
    .ses header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
    .ses header .grow { display: grid; gap: 1px; flex-basis: 160px; } .ses header strong { font: 600 15px/1.35 var(--font); }
    .cal { flex: 0 0 auto; width: 48px; padding: 6px 0 7px; display: grid; justify-items: center; background: var(--tint); color: var(--link); border-radius: var(--r-control); font: 600 12px/1.1 var(--font-ui); }
    .cal b { font: 700 19px/1.1 var(--font); }
    .ses ul { list-style: none; margin: 6px 0 0; padding: 0 0 0 60px; }
    .ses li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-height: 46px; padding: 5px 0; }
    .ses li .grow { flex-basis: 110px; }
    .res { display: grid; justify-items: end; gap: 1px; text-align: right; }
    .mark { display: inline-flex; align-items: center; gap: 7px; font: 600 13px/1.3 var(--font-ui); }
    .mark i { width: 9px; height: 9px; border-radius: 2px; background: var(--o-waiting); }
    .mark i[data-o='hired'] { background: var(--o-hired); } .mark i[data-o='attended'] { background: var(--o-attended); } .mark i[data-o='missed'] { background: var(--o-missed); }
    .who { margin: 0; padding: 0; border: none; display: grid; gap: 2px; } .who legend { padding: 0; font: 600 13px/1.4 var(--font-ui); margin-bottom: 4px; }
    .who span { display: grid; } .who small { font: 500 12.5px/1.3 var(--font-ui); color: var(--muted); }
    .board { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
    .stage { display: grid; align-content: start; gap: 8px; padding: 12px; background: var(--surface-2); border-radius: var(--r-control); min-width: 0; }
    .stage h3 { margin: 0; display: flex; justify-content: space-between; font: 600 13.5px/1.4 var(--font-ui); color: var(--muted); } .stage h3 span { color: var(--ink); }
    .pc { position: relative; display: grid; justify-items: start; gap: 3px; padding: 12px; background: var(--surface); border: 1px solid var(--hair); border-radius: var(--r-control); }
    .pc strong { font: 600 14.5px/1.3 var(--font); padding-right: 26px; } .pc .btn--primary { margin-top: 6px; } .pc__x { position: absolute; top: 5px; right: 5px; }
    .log { list-style: none; margin: 0; padding: 0; } .log li { display: flex; justify-content: space-between; gap: 16px; padding: 9px 0; border-top: 1px solid var(--hair); font-size: 14px; } .log li:first-child { border-top: none; } .log .tiny { flex: 0 0 auto; }
    .more { align-self: flex-start; }
    .due__list { list-style: none; margin: 0; padding: 0; }
    .due { background: var(--warn-bg); border-color: transparent; }
    .due__list li { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 0; }
    @media (max-width: 1180px) { .two { grid-template-columns: minmax(0, 1fr); } }
    @media (max-width: 860px) { .board { grid-template-columns: 1fr 1fr; } }
    @media (max-width: 520px) { .board { grid-template-columns: 1fr; } .ses ul { padding-left: 0; } }
  `]
})
export class InvitesComponent {
  private readonly live = onLiveChange(['shortlist', 'interviews', 'profiles', 'rsvp', 'reminder', 'resumes'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly state = inject(SalesState);
  readonly invitees = signal<PoolEntry[]>([]);
  readonly pipeline = signal<PipelineEntry[]>([]);
  readonly interviews = signal<Interview[]>([]);
  readonly activity = signal<Activity[]>([]);
  readonly due = signal<FeedbackDue[]>([]);
  readonly clashes = signal<Clash[]>([]);
  private prefs = inject(PrefsService).sales();
  readonly mode = signal<'group' | 'individual'>(this.prefs.interviewMode);
  readonly busy = signal(false);
  readonly durations = [30, 45, 60, 90];
  readonly stageOrder: Stage[] = ['shortlisted', 'interview', 'selected', 'joined'];
  readonly outcomes: Outcome[] = ['selected', 'next_round', 'on_hold', 'rejected'];
  readonly reasons: OutcomeReason[] = ['technical', 'communication', 'experience', 'availability'];
  readonly canMove = (iv: Interview) => iv.status !== 'cancelled' && iv.status !== 'completed' && new Date(iv.startsAt).getTime() > Date.now();
  /** Coming up first (soonest at the top), then what is over, newest first. */
  readonly upcoming = computed(() => this.interviews().filter(this.canMove).sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
  readonly sessions = computed(() => [...this.upcoming(), ...this.interviews().filter(i => !this.canMove(i)).sort((a, b) => b.startsAt.localeCompare(a.startsAt))]);
  readonly allSessions = signal(false);
  readonly shownSessions = computed(() => this.allSessions() ? this.sessions() : this.sessions().slice(0, 4));
  readonly allLog = signal(false);
  /** The interview being moved; null while booking a new one. */
  readonly moving = signal<Interview | null>(null);
  readonly picked = signal<Set<string>>(new Set());
  private loadedFor: string | null = null;
  readonly soonest = toLocalInput(new Date());
  readonly released = computed(() => this.pipeline().filter(p => p.stage === 'released'));
  readonly releasedNames = computed(() => this.released().map(p => p.name).join(', '));
  readonly dueCount = computed(() => this.due().reduce((n, d) => n + d.pending.length, 0));
  readonly clashText = computed(() => {
    const c = this.clashes();
    const names = [...new Set(c.map(x => x.name))];
    return `${names.join(', ')} already ${c.length === 1 ? 'has an interview' : 'have interviews'} then (${c.map(x => `${x.title}, ${timeOnly(x.startsAt)}`).join('; ')}).`;
  });
  readonly sendLabel = computed(() => {
    if (this.moving()) return this.clashes().length ? 'Move anyway' : 'Move and tell everyone';
    if (this.clashes().length) return 'Send anyway';
    const n = this.picked().size;
    return n < 2 ? 'Send invite' : this.mode() === 'group' ? `Invite ${n} people` : `Send ${n} invites`;
  });
  readonly dateTime = dateTime;
  readonly ago = ago;
  readonly initials = initials;
  readonly label = label;
  when = toLocalInput(this.nextSlot());
  duration = this.prefs.durationMinutes;
  meetingUrl = this.prefs.meetingUrl;
  reason = '';

  // feedback dialog
  readonly fb = signal<{ interviewId: string; requirementId: string; p: Participant } | null>(null);
  readonly fAttendance = signal<'appeared' | 'no_show'>('appeared');
  readonly fTech = signal<number | null>(null);
  readonly fComm = signal<number | null>(null);
  readonly fOutcome = signal<Outcome>('pending');
  readonly fReason = signal<OutcomeReason | null>(null);
  readonly canSaveFeedback = computed(() => this.fAttendance() === 'no_show'
    || (this.fOutcome() !== 'pending' && (this.fOutcome() !== 'rejected' || !!this.fReason())));

  // allocate dialog
  readonly alloc = signal<PipelineEntry | null>(null);
  aStart = '';
  aHours = 40;
  aEnd = '';

  constructor() {
    this.state.ensureLoaded();
    effect(() => {
      const id = this.state.selected()?.id;
      untracked(() => { if (id) this.load(id); });
    });
  }

  private nextSlot() { const d = new Date(Date.now() + 2 * 86400_000); d.setHours(11, 0, 0, 0); return d; }

  bookedAt(id: string) { const iv = this.upcoming().find(i => i.participants.some(p => p.profileId === id && p.rsvp !== 'declined')); return iv ? dateTime(iv.startsAt) : null; }
  pick(id: string) { this.picked.update(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }); this.checkClashes(); }
  startMove(iv: Interview) {
    this.moving.set(iv); this.when = toLocalInput(new Date(iv.startsAt)); this.duration = iv.durationMinutes; this.reason = ''; this.checkClashes();
    setTimeout(() => document.getElementById('book')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  stopMove() { this.moving.set(null); this.when = toLocalInput(this.nextSlot()); this.duration = this.prefs.durationMinutes; this.checkClashes(); }
  dayOf(iv: Interview) { return new Date(iv.startsAt).getDate(); }
  monthOf(iv: Interview) { return new Date(iv.startsAt).toLocaleDateString(undefined, { month: 'short' }); }
  timeOf(iv: Interview) { return new Date(iv.startsAt).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' }); }
  inStage(s: Stage) { return this.pipeline().filter(p => p.stage === s); }
  stageName(s: Stage) { return s === 'interview' ? 'Interviewing' : this.label(s); }
  resultText(p: Participant) { return p.attendance === 'no_show' ? 'Missed' : p.outcome !== 'pending' ? this.label(p.outcome) : p.attendance === 'appeared' ? 'Attended, no result' : 'Not recorded'; }
  tone(p: Participant) { return p.attendance === 'no_show' ? 'missed' : p.outcome === 'selected' ? 'hired' : p.attendance === 'appeared' ? 'attended' : 'waiting'; }

  count(stage: Stage) { return this.pipeline().filter(p => p.stage === stage).length; }
  isPast(iv: Interview) { return new Date(iv.startsAt).getTime() <= Date.now(); }

  load(id = this.state.selected()?.id) {
    this.api.feedbackDue().subscribe({ next: d => this.due.set(d), error: () => {} });
    if (!id) return;
    forkJoin({ s: this.api.shortlist(id), p: this.api.pipeline(id), i: this.api.interviews(id), a: this.api.activity(id) }).subscribe({
      next: ({ s, p, i, a }) => {
        this.invitees.set(s); this.pipeline.set(p); this.interviews.set(i); this.activity.set(a);
        // A live update must not undo what someone is choosing; only a different role starts the form again.
        if (this.loadedFor !== id) {
          this.loadedFor = id;
          this.picked.set(new Set(s.map(x => x.profileId).filter(x => !this.bookedAt(x))));
          this.allSessions.set(false);
          this.stopMove();
        } else {
          const still = new Set(s.map(x => x.profileId));
          this.picked.update(set => new Set([...set].filter(x => still.has(x))));
          const m = this.moving();
          if (m && !this.upcoming().some(x => x.id === m.id)) this.stopMove();
        }
        this.checkClashes();
      },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  /** Warns before sending when someone already has an interview at that time. */
  checkClashes() {
    const c = this.moving();
    const people = c ? c.participants.map(p => p.profileId) : [...this.picked()];
    const start = new Date(this.when);
    if (!people.length || isNaN(start.getTime())) { this.clashes.set([]); return; }
    const span = c || this.mode() === 'group' ? this.duration : this.duration * people.length;
    this.api.clashes(people, start.toISOString(), span, c?.id).subscribe({ next: x => this.clashes.set(x), error: () => this.clashes.set([]) });
  }

  remove(p: PipelineEntry) {
    this.api.removeFromShortlist(this.state.selected()!.id, p.profileId).subscribe({ next: () => this.load(), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  send() {
    const id = this.state.selected()!.id;
    this.busy.set(true);
    this.api.schedule(id, {
      profileIds: [...this.picked()], mode: this.picked().size > 1 ? this.mode() : 'individual', startsAt: new Date(this.when).toISOString(), durationMinutes: this.duration, meetingUrl: this.meetingUrl || undefined,
      allowClash: this.clashes().length > 0,
    }).subscribe({
      next: list => {
        this.busy.set(false);
        const n = list.reduce((sum, i) => sum + i.participants.length, 0);
        this.ui.say(`Invite sent to ${n} ${n === 1 ? 'person' : 'people'}.`);
        this.picked.set(new Set());
        this.load();
        this.state.refresh(id);
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); this.checkClashes(); },
    });
  }

  reschedule() {
    const c = this.moving()!;
    const startsAt = new Date(this.when).toISOString();
    if (new Date(startsAt).getTime() === new Date(c.startsAt).getTime()) { this.ui.fail('Pick a new date or time first.'); return; }
    this.busy.set(true);
    this.api.reschedule(c.id, startsAt, this.reason || undefined).subscribe({
      next: () => { this.busy.set(false); this.stopMove(); this.ui.say(`Moved. ${c.participants.length} ${c.participants.length === 1 ? 'person' : 'people'} notified.`); this.load(); },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  cancel(c: Interview) {
    if (!confirm(`Cancel the interview on ${dateTime(c.startsAt)}? Everyone on it will be told.`)) return;
    this.api.cancelInterview(c.id).subscribe({ next: () => { this.ui.say('Interview cancelled.'); this.load(); }, error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  openFeedback(interviewId: string, requirementId: string, p: Participant) {
    if (requirementId !== this.state.selected()?.id && this.state.requirements().some(r => r.id === requirementId)) this.state.selectedId.set(requirementId);
    this.fAttendance.set(p.attendance === 'no_show' ? 'no_show' : 'appeared');
    this.fTech.set(p.techRating);
    this.fComm.set(p.commRating);
    this.fOutcome.set(p.outcome);
    this.fReason.set(p.outcomeReason && p.outcomeReason !== 'role_closed' ? p.outcomeReason : null);
    this.fb.set({ interviewId, requirementId, p });
  }

  saveFeedback() {
    const f = this.fb()!;
    const noShow = this.fAttendance() === 'no_show';
    const body: Feedback = noShow
      ? { attendance: 'no_show', outcome: 'rejected', outcomeReason: 'availability' }
      : { attendance: 'appeared', outcome: this.fOutcome(), outcomeReason: this.fOutcome() === 'rejected' ? this.fReason() : null, techRating: this.fTech(), commRating: this.fComm() };
    this.busy.set(true);
    this.api.setParticipant(f.interviewId, f.p.profileId, body).subscribe({
      next: () => {
        this.busy.set(false);
        this.fb.set(null);
        this.ui.say(noShow ? 'Recorded as a no-show.' : this.fOutcome() === 'selected' ? `${f.p.name} selected and told.` : 'Feedback saved.');
        this.load();
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  askResume(p: PipelineEntry) {
    this.api.requestResume(this.state.selected()!.id, p.profileId).subscribe({
      next: () => this.ui.say(`${p.name} has been asked for a tailored resume.`),
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  openAllocate(p: PipelineEntry) {
    const r = this.state.selected();
    const today = new Date().toISOString().slice(0, 10);
    this.aStart = r?.startDate && r.startDate > today ? r.startDate : today;
    this.aHours = Math.min(r?.hoursNeeded ?? 40, p.freeHours || 40);
    this.aEnd = '';
    this.alloc.set(p);
  }

  saveAllocation() {
    const p = this.alloc()!;
    this.busy.set(true);
    this.api.allocate(this.state.selected()!.id, { profileId: p.profileId, startDate: this.aStart, hoursPerWeek: Number(this.aHours), endDate: this.aEnd || null }).subscribe({
      next: () => { this.busy.set(false); this.alloc.set(null); this.ui.say(`${p.name} allocated. Their hours and project are updated.`); this.load(); },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
