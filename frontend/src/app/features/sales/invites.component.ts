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
  standalone: true,
  imports: [FormsModule, RouterLink, PageHeaderComponent, RequirementPickerComponent, IconComponent, EmptyComponent, LoadingComponent, DialogComponent, RatingComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Interviews" />

      @if (due().length) {
        <section class="card due" aria-label="Feedback due">
          <div class="row row--between"><h2 class="h2">Feedback due</h2><span class="chip chip--warn num">{{ dueCount() }}</span></div>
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

        <div class="split">
          <section class="card">
            <div class="card__head">
              <div><h2 class="h2">{{ current() ? 'Reschedule' : 'Schedule' }}</h2>
                @if (current(); as c) {<p class="help">Round {{ c.round }} · {{ dateTime(c.startsAt) }} · {{ c.mode === 'group' ? 'group' : 'one-to-one' }}</p>}
              </div>
              @if (current(); as c) {<span class="chip" [class.chip--warn]="c.status === 'rescheduled'" [class.chip--good]="c.status !== 'rescheduled'">{{ c.status === 'rescheduled' ? 'Rescheduled' : 'Scheduled' }}</span>}
            </div>

            @if (!current()) {
              <div class="modes" role="radiogroup" aria-label="Invite type">
                <button type="button" role="radio" class="mode" [attr.aria-checked]="mode() === 'group'" (click)="mode.set('group'); checkClashes()">
                  <tp-icon name="users" [size]="20" /><b>Group invite</b><span>One session, everyone sees who's in it</span>
                </button>
                <button type="button" role="radio" class="mode" [attr.aria-checked]="mode() === 'individual'" (click)="mode.set('individual'); checkClashes()">
                  <tp-icon name="user" [size]="20" /><b>Individual</b><span>Back-to-back one-to-one slots</span>
                </button>
              </div>
            }

            <div class="grid" style="--min: 180px; gap: 14px">
              <label class="field">Date and time<input class="input" type="datetime-local" [(ngModel)]="when" (ngModelChange)="checkClashes()" name="when"></label>
              <label class="field">Length
                <select class="select" [(ngModel)]="duration" (ngModelChange)="checkClashes()" name="duration">@for (d of durations; track d) {<option [ngValue]="d">{{ d }} minutes</option>}</select>
              </label>
            </div>
            @if (!current()) {
              <label class="field">Meeting link <span class="field__hint">(optional, goes into the calendar invite)</span><input class="input" type="url" [(ngModel)]="meetingUrl" name="url" placeholder="https://teams.microsoft.com/…"></label>
            } @else {
              <label class="field">Reason <span class="field__hint">(optional, shared with candidates)</span><input class="input" [(ngModel)]="reason" name="reason" placeholder="e.g. Client panel moved"></label>
            }

            @if (clashes().length) {
              <p class="notice notice--warn" role="alert"><tp-icon name="alert" [size]="16" />
                <span>{{ clashText() }}</span></p>
            }

            <div class="card__foot">
              <button type="button" class="btn btn--primary" [disabled]="busy() || !invitees().length" (click)="current() ? reschedule() : send()">
                <tp-icon [name]="current() ? 'clock' : 'send'" [size]="16" />
                {{ sendLabel() }}
              </button>
              @if (current()) {<button type="button" class="btn btn--danger" (click)="cancel()">Cancel interview</button>}
              @if (!invitees().length && !current()) {<span class="small">Shortlist someone first.</span>}
            </div>
          </section>

          <section class="card">
            <div class="card__head"><h2 class="h2">Pipeline</h2></div>
            <div class="stages" aria-label="People by stage">
              @for (s of stageOrder; track s) {<span class="stage" [class.stage--on]="count(s) > 0"><b class="num">{{ count(s) }}</b>{{ label(s) }}</span>}
            </div>
            <ul class="people">
              @for (p of activePipeline(); track p.profileId) {
                <li>
                  <span class="avatar avatar--sm" [style.background]="p.avatarHue">{{ initials(p.name) }}</span>
                  <div class="grow">
                    <div class="strong">{{ p.name }}</div>
                    <div class="tiny">{{ label(p.stage) }}@if (p.stage === 'interview' && p.rsvp) { · {{ label(p.rsvp) }}}@if (p.round) { · round {{ p.round }}} · {{ p.freeHours }} h free</div>
                  </div>
                  <a class="btn btn--ghost btn--sm" [routerLink]="['/sales/resume', state.selected()!.id, p.profileId]" [attr.aria-label]="(p.hasResume ? 'Resume for ' : 'Build resume for ') + p.name"
                    [title]="p.hasResume ? 'Open and edit the tailored resume' : 'Build a resume for this role from their profile'">
                    <tp-icon name="file" [size]="14" />{{ p.hasResume ? 'Resume' : 'Build resume' }}@if (p.resumeScore != null) {<span class="num tiny"> {{ p.resumeScore }}%</span>}</a>
                  @if (!p.hasResume && (p.stage === 'shortlisted' || p.stage === 'interview')) {
                    <button type="button" class="btn btn--plain btn--sm" (click)="askResume(p)" [title]="'Ask ' + p.name + ' for a resume tailored to this role'">Ask</button>
                  }
                  @if (p.stage === 'selected') {
                    <button type="button" class="btn btn--primary btn--sm" (click)="openAllocate(p)">Allocate</button>
                  } @else if (p.stage === 'joined') {
                    <span class="chip chip--good">Joined</span>
                  } @else {
                    <button type="button" class="icon-btn icon-btn--sm" [attr.aria-label]="'Remove ' + p.name" (click)="remove(p)"><tp-icon name="x" [size]="15" /></button>
                  }
                </li>
              } @empty {
                <li class="help" style="display:block">No one yet. Shortlist from <a routerLink="/sales/ranked">Ranked profiles</a>.</li>
              }
            </ul>
            @if (released().length) {<p class="tiny" style="margin: 10px 0 0">{{ released().length }} released: {{ releasedNames() }}</p>}
          </section>
        </div>

        @if (interviews().length) {
          <section class="card card--flush">
            <div style="padding: 20px 24px 14px"><h2 class="h2">Interviews</h2></div>
            <div class="scroll-x">
              <table class="table">
                <thead><tr><th>Candidate</th><th>When</th><th>Response</th><th>Result</th><th><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  @for (iv of interviews(); track iv.id) {
                    @for (p of iv.participants; track p.profileId) {
                      <tr [class.muted-row]="iv.status === 'cancelled'">
                        <td><div class="row row--nowrap" style="gap: 10px"><span class="avatar avatar--sm" [style.background]="p.avatarHue">{{ initials(p.name) }}</span><span class="strong">{{ p.name }}</span></div></td>
                        <td><div>{{ dateTime(iv.startsAt) }}</div><div class="tiny">Round {{ iv.round }} · {{ iv.mode === 'group' ? 'group' : 'one-to-one' }}@if (iv.status === 'cancelled') { · cancelled}</div></td>
                        <td><span class="chip" [class.chip--good]="p.rsvp === 'accepted'" [class.chip--warn]="p.rsvp === 'declined' || p.rsvp === 'reschedule_requested'">{{ label(p.rsvp) }}</span>
                          @if (p.rsvpReason) {<div class="tiny">{{ label(p.rsvpReason) }}</div>}</td>
                        <td>
                          @if (p.outcome === 'pending' && p.attendance !== 'no_show') {<span class="tiny">Not recorded</span>}
                          @else {
                            <span class="chip" [class.chip--good]="p.outcome === 'selected'" [class.chip--tint]="p.outcome === 'next_round' || p.outcome === 'on_hold'">{{ p.attendance === 'no_show' ? 'No-show' : label(p.outcome) }}</span>
                            @if (p.techRating || p.commRating) {<div class="tiny">Tech {{ p.techRating ?? '–' }}/5 · Comm {{ p.commRating ?? '–' }}/5</div>}
                            @if (p.outcomeReason) {<div class="tiny">{{ label(p.outcomeReason) }}</div>}
                          }
                        </td>
                        <td class="num" style="text-align:right">
                          @if (iv.status !== 'cancelled' && isPast(iv)) {
                            <button type="button" class="btn btn--ghost btn--sm" (click)="openFeedback(iv.id, iv.requirementId, p)">{{ p.feedbackAt ? 'Edit' : 'Feedback' }}</button>
                          }
                        </td>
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
    .modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .mode { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 14px 16px; border: 1px solid var(--hair); border-radius: var(--r-control); background: var(--surface); text-align: left; cursor: pointer; color: var(--muted); }
    .mode b { font: 600 15px/1.3 var(--font-ui); color: var(--ink); margin-top: 4px; }
    .mode span { font: 400 13px/1.4 var(--font-ui); }
    .mode[aria-checked='true'] { border: 2px solid var(--primary); padding: 13px 15px; background: var(--tint); color: var(--link); }
    .people { list-style: none; margin: 0; padding: 0; }
    .people li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--hair); }
    .people li:first-child { border-top: none; padding-top: 0; }
    .stages { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: -4px 0 14px; }
    .stage { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: var(--r-control); background: var(--surface-2); font: 500 12px var(--font-ui); color: var(--faint); }
    .stage b { font: 700 18px var(--font); color: var(--muted); }
    .stage--on b { color: var(--ink); }
    .due { border-left: 3px solid var(--warn); }
    .due__list { list-style: none; margin: 8px 0 0; padding: 0; }
    .due__list li { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--hair); }
    .due__list li:first-child { border-top: none; }
    .muted-row td { opacity: 0.55; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    @media (max-width: 480px) { .modes { grid-template-columns: 1fr; } .stages { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `],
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
  /** The latest live interview for this requirement, which "Reschedule" moves. */
  readonly current = computed(() => this.interviews().filter(i => i.status !== 'cancelled' && i.status !== 'completed' && new Date(i.startsAt) > new Date(Date.now() - 3600_000)).at(-1) ?? null);
  readonly activePipeline = computed(() => this.pipeline().filter(p => p.stage !== 'released'));
  readonly released = computed(() => this.pipeline().filter(p => p.stage === 'released'));
  readonly releasedNames = computed(() => this.released().map(p => p.name).join(', '));
  readonly dueCount = computed(() => this.due().reduce((n, d) => n + d.pending.length, 0));
  readonly clashText = computed(() => {
    const c = this.clashes();
    const names = [...new Set(c.map(x => x.name))];
    return `${names.join(', ')} already ${c.length === 1 ? 'has an interview' : 'have interviews'} then (${c.map(x => `${x.title}, ${timeOnly(x.startsAt)}`).join('; ')}).`;
  });
  readonly sendLabel = computed(() => {
    if (this.current()) return this.clashes().length ? 'Reschedule anyway' : 'Reschedule and notify';
    if (this.clashes().length) return 'Send anyway';
    return this.mode() === 'group' ? 'Send group invite' : `Send ${this.invitees().length} invites`;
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

  count(stage: Stage) { return this.pipeline().filter(p => p.stage === stage).length; }
  isPast(iv: Interview) { return new Date(iv.startsAt).getTime() <= Date.now(); }

  load(id = this.state.selected()?.id) {
    this.api.feedbackDue().subscribe({ next: d => this.due.set(d), error: () => {} });
    if (!id) return;
    forkJoin({ s: this.api.shortlist(id), p: this.api.pipeline(id), i: this.api.interviews(id), a: this.api.activity(id) }).subscribe({
      next: ({ s, p, i, a }) => {
        this.invitees.set(s); this.pipeline.set(p); this.interviews.set(i); this.activity.set(a);
        const c = this.current();
        if (c) { this.when = toLocalInput(new Date(c.startsAt)); this.duration = c.durationMinutes; }
        this.checkClashes();
      },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  /** Warns before sending when someone already has an interview at that time. */
  checkClashes() {
    const c = this.current();
    const people = c ? c.participants.map(p => p.profileId) : this.invitees().map(p => p.profileId);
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
      mode: this.mode(), startsAt: new Date(this.when).toISOString(), durationMinutes: this.duration, meetingUrl: this.meetingUrl || undefined,
      allowClash: this.clashes().length > 0,
    }).subscribe({
      next: list => {
        this.busy.set(false);
        const n = list.reduce((sum, i) => sum + i.participants.length, 0);
        this.ui.say(`Invite sent to ${n} ${n === 1 ? 'person' : 'people'}.`);
        this.load();
        this.state.refresh(id);
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); this.checkClashes(); },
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
