import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { PrefsService } from '../../core/prefs.service';
import { ApiService } from '../../core/api.service';
import { ago, dateOnly } from '../../core/format';
import { ClosedReason, Requirement, label } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, PageHeaderComponent, SkillEditorComponent, SwitchComponent, DialogComponent, busyFlag } from '../../shared/ui';
import { SalesState } from './sales-state.service';

@Component({
    selector: 'tp-requirements',
    imports: [FormsModule, PageHeaderComponent, SwitchComponent, SkillEditorComponent, IconComponent, EmptyComponent, DialogComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="Requirements">
        @if (!composing()) {<button type="button" class="btn btn--primary" (click)="compose()"><tp-icon name="plus" [size]="16" />New requirement</button>}
      </tp-page-header>

      @if (composing()) {
        <form class="card card--accent compose" (ngSubmit)="post()" novalidate>
          <div>
            <h2 class="h2">{{ editing() ? 'Edit requirement' : 'New requirement' }}</h2>
            <p class="help">{{ editing() ? 'Saving ranks everyone again. People already told are not told twice.' : 'Post it and everyone in the pool is ranked straight away.' }}</p>
          </div>
          <div class="grid" style="--min: 240px; gap: 14px">
            <label class="field">Role title<input class="input" name="title" [(ngModel)]="f.title" placeholder="e.g. Senior Angular Developer"></label>
            <label class="field">Client<input class="input" name="client" [(ngModel)]="f.client" placeholder="e.g. Insurance client" list="clients"></label>
          </div>
          <datalist id="clients">@for (c of clients(); track c) {<option [value]="c"></option>}</datalist>

          <div class="field"><span>Must-have skills</span>
            <tp-skill-editor [(skills)]="must" [suggestions]="catalog()" variant="plain" label="Must-have skills" placeholder="e.g. Angular, then Enter" />
          </div>
          <div class="field"><span>Nice to have <span class="field__hint">(optional)</span></span>
            <tp-skill-editor [(skills)]="nice" [suggestions]="catalog()" variant="plain" label="Nice-to-have skills" placeholder="e.g. Azure, then Enter" />
          </div>

          <div class="grid" style="--min: 150px; gap: 14px">
            <label class="field">Min. experience<span class="unit"><input class="input" type="number" min="0" max="30" name="minExp" [(ngModel)]="f.minExp"><span>yrs</span></span></label>
            <label class="field">Hours needed<span class="unit"><input class="input" type="number" min="1" max="40" name="need" [(ngModel)]="f.need"><span>h/wk</span></span></label>
            <label class="field">Start date<input class="input" type="date" name="start" [(ngModel)]="f.start"></label>
          </div>

          <label class="field"><span>Job description <span class="field__hint">(skills found here are added as nice to have)</span></span>
            <textarea class="textarea" name="jd" rows="4" [(ngModel)]="f.jd" placeholder="Paste the job description"></textarea>
          </label>

          <div class="opts">
            <tp-switch label="Notify top 3 automatically" [(checked)]="f.autoNotify" [compact]="true" />
            <tp-switch label="Credit skills people are learning" [(checked)]="f.learningCredit" [compact]="true" />
          </div>

          @if (error()) {<p class="field__error" role="alert"><tp-icon name="alert" [size]="15" />{{ error() }}</p>}
          <div class="card__foot">
            <button type="submit" class="btn btn--primary" [disabled]="flag.busy()"><tp-icon name="sparkle" [size]="16" />{{ flag.busy() ? 'Ranking profiles…' : editing() ? 'Save and re-rank' : 'Post and rank' }}</button>
            <button type="button" class="btn btn--ghost" (click)="clear()">Cancel</button>
          </div>
        </form>
      }

      <section class="card card--flush">
        <div class="bar">
          <div class="seg" role="tablist" aria-label="Requirement status">
            @for (t of tabs; track t.key) {<button type="button" role="tab" [attr.aria-selected]="tab() === t.key" (click)="setTab(t.key)">{{ t.label }}@if (tab() === t.key) { <span class="num">{{ list().length }}</span>}</button>}
          </div>
          <span class="input-icon find"><tp-icon name="search" [size]="17" /><input class="input" type="search" [ngModel]="q()" (ngModelChange)="q.set($event)" [ngModelOptions]="{ standalone: true }" placeholder="Search role, client or skill" aria-label="Search requirements"></span>
        </div>
        <ul class="reqs">
          @for (r of shown(); track r.id) {
            <li [class.is-on]="editing()?.id === r.id">
              <div class="reqs__t">
                @if (r.status === 'closed') {<strong>{{ r.title }}</strong>}
                @else {<button type="button" class="reqs__open" (click)="open(r)">{{ r.title }}</button>}
                <span class="small">{{ r.client ?? 'Internal' }}, {{ r.status === 'closed' && r.closedAt ? 'closed ' + ago(r.closedAt) : 'posted ' + ago(r.createdAt) }}@if (r.postedBy) { by {{ r.postedBy }}}</span>
                <ul class="chips" aria-label="Must-have skills">@for (k of r.must.slice(0, 5); track k) {<li class="chip">{{ k }}</li>}@if (r.must.length > 5) {<li class="tiny">+{{ r.must.length - 5 }}</li>}</ul>
              </div>
              <dl class="reqs__f">
                <div><dt>Needs</dt><dd>{{ r.hoursNeeded }} h a week</dd></div>
                <div><dt>Starts</dt><dd>{{ r.startDate ? dateOnly(r.startDate) : 'Not set' }}</dd></div>
                <div><dt>Shortlisted</dt><dd>{{ r.shortlistCount || 'Nobody' }}</dd></div>
              </dl>
              <div class="reqs__s">
                @if (r.status === 'closed') {<span class="chip" [class.chip--good]="r.closedReason === 'filled'">{{ label(r.closedReason) || 'Closed' }}</span>}
                @else {
                  <span class="best"><b>{{ r.topScore ?? '–' }}@if (r.topScore !== null) {%}</b> best match</span>
                  <span class="chip" [class.chip--warn]="r.status === 'on_hold' || !r.shortlistCount" [class.chip--good]="r.status !== 'on_hold' && r.interviewsScheduled" [class.chip--tint]="r.status !== 'on_hold' && r.shortlistCount && !r.interviewsScheduled">{{ stageOf(r) }}</span>
                }
              </div>
              <div class="reqs__a">
                @if (r.status === 'closed') {<button type="button" class="btn btn--secondary btn--sm" (click)="reopen(r)">Reopen</button>}
                @else {
                  <button type="button" class="btn btn--secondary btn--sm" (click)="open(r)">See people</button>
                  <button type="button" class="btn btn--ghost btn--sm" (click)="edit(r)" [attr.aria-label]="'Edit ' + r.title">Edit</button>
                  <button type="button" class="btn btn--ghost btn--sm" (click)="hold(r)" [attr.aria-label]="(r.status === 'on_hold' ? 'Resume ' : 'Put on hold ') + r.title">{{ r.status === 'on_hold' ? 'Resume' : 'Hold' }}</button>
                  <button type="button" class="btn btn--ghost btn--sm" (click)="closing.set(r); closeReason.set('filled')" [attr.aria-label]="'Close ' + r.title">Close</button>
                }
              </div>
            </li>
          } @empty {
            <li class="none">
              @if (q()) {<tp-empty icon="search" title="Nothing matches that search" />}
              @else {<tp-empty icon="briefcase" [title]="tab() === 'open' ? 'No open requirements' : tab() === 'on_hold' ? 'Nothing on hold' : 'Nothing closed yet'" [text]="tab() === 'open' ? 'Post one and the pool is ranked for it straight away.' : ''">@if (tab() === 'open' && !composing()) {<button type="button" class="btn btn--primary" (click)="compose()">New requirement</button>}</tp-empty>}
            </li>
          }
        </ul>
      </section>
    </div>

    <tp-dialog [heading]="'Close ' + (closing()?.title ?? '')" [open]="!!closing()" (closed)="closing.set(null)">
      @if (closing(); as c) {
        <div class="field"><span>Why is it closing?</span>
          <div class="seg seg--block" role="radiogroup" aria-label="Reason">
            @for (r of closeReasons; track r) {<button type="button" role="radio" [attr.aria-checked]="closeReason() === r" (click)="closeReason.set(r)">{{ label(r) }}</button>}
          </div>
        </div>
        <p class="help" style="margin:0">Everyone still in the pipeline is released, pending results are recorded as "role closed", and upcoming interviews are cancelled. People affected are told.</p>
        <div class="card__foot" style="margin-top: 4px">
          <button type="button" class="btn btn--danger" [disabled]="flag.busy()" (click)="close()">Close requirement</button>
          <button type="button" class="btn btn--ghost" (click)="closing.set(null)">Cancel</button>
        </div>
      }
    </tp-dialog>
  `,
    styles: [`
    .unit { position: relative; display: block; }
    .unit .input { padding-right: 52px; }
    .unit span { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); font: 500 13px var(--font-ui); color: var(--faint); }
    .opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0 24px; }
    .compose { max-width: 900px; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--hair); }
    .find { flex: 0 1 320px; } .find .input { min-height: 40px; }
    .reqs { list-style: none; margin: 0; padding: 0; container-type: inline-size; }
    .reqs > li { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1.15fr) 128px auto; align-items: center; gap: 8px 24px; padding: 18px 20px; border-top: 1px solid var(--hair); }
    .reqs > li:first-child { border-top: none; } .reqs > li.is-on { background: var(--tint); } .reqs > li.none { display: block; }
    .reqs__t { display: grid; justify-items: start; gap: 4px; min-width: 0; } .reqs__t .chips { margin-top: 5px; }
    .reqs__t strong, .reqs__open { font: 600 16px/1.35 var(--font); color: var(--ink); }
    .reqs__open { padding: 0; border: none; background: none; text-align: left; cursor: pointer; } .reqs__open:hover { color: var(--link); text-decoration: underline; text-underline-offset: 3px; }
    .reqs__f { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .reqs__f dt { font: 500 12.5px/1.4 var(--font-ui); color: var(--faint); } .reqs__f dd { margin: 1px 0 0; font: 600 13.5px/1.4 var(--font-ui); }
    .reqs__s { display: grid; justify-items: start; gap: 6px; } .best { font: 500 12.5px var(--font-ui); color: var(--muted); white-space: nowrap; } .best b { font: 700 18px var(--font); color: var(--ink); }
    .reqs__a { display: flex; flex-wrap: wrap; gap: 2px; justify-content: flex-end; } .reqs__a .btn--ghost { padding: 0 9px; }
    @container (max-width: 1040px) { .reqs > li { grid-template-columns: minmax(0, 1fr) 132px; } .reqs__t { grid-column: 1; } .reqs__s { grid-column: 2; grid-row: 1; } .reqs__f { grid-column: 1; } .reqs__a { grid-column: 1 / -1; justify-content: flex-start; } }
    @container (max-width: 520px) { .reqs > li { grid-template-columns: minmax(0, 1fr); padding: 16px; } .reqs__s { grid-column: 1; grid-row: auto; display: flex; align-items: center; justify-content: space-between; } }
  `]
})
export class RequirementsComponent implements OnInit {
  private api = inject(ApiService);
  private prefs = inject(PrefsService);
  private ui = inject(UiService);
  private router = inject(Router);
  readonly state = inject(SalesState);
  readonly flag = busyFlag();
  readonly error = signal<string | null>(null);
  readonly clients = signal<string[]>([]);
  readonly catalog = signal<string[]>([]);
  readonly ago = ago;
  readonly label = label;
  readonly tabs = [{ key: 'open', label: 'Open' }, { key: 'on_hold', label: 'On hold' }, { key: 'closed', label: 'Closed' }] as const;
  readonly tab = signal<'open' | 'on_hold' | 'closed'>('open');
  readonly other = signal<Requirement[]>([]);
  readonly list = computed(() => this.tab() === 'open' ? this.state.requirements() : this.other());
  readonly q = signal('');
  readonly shown = computed(() => {
    const t = this.q().trim().toLowerCase();
    return t ? this.list().filter(r => [r.title, r.client ?? '', ...r.must, ...r.nice].some(x => x.toLowerCase().includes(t))) : this.list();
  });
  readonly dateOnly = dateOnly;
  /** The form is open, for a new requirement or an edit. */
  readonly composing = signal(inject(ActivatedRoute).snapshot.queryParamMap.has('new'));
  compose() { this.clear(); this.composing.set(true); }
  stageOf(r: Requirement) { return r.status === 'on_hold' ? 'On hold' : r.interviewsScheduled ? 'Interviewing' : r.shortlistCount ? 'Shortlisting' : r.notified ? 'People told' : 'Not started'; }
  readonly editing = signal<Requirement | null>(null);
  readonly closing = signal<Requirement | null>(null);
  readonly closeReason = signal<ClosedReason>('filled');
  readonly closeReasons: ClosedReason[] = ['filled', 'cancelled', 'no_candidates'];
  private readonly live = onLiveChange(['requirements'], () => this.loadOther());
  f = this.blank();
  must: string[] = [];
  nice: string[] = [];

  ngOnInit() {
    this.state.refresh();
    this.api.clients().subscribe({ next: c => this.clients.set(c.map(x => x.name)), error: () => {} });
    this.api.skills().subscribe({ next: s => this.catalog.set(s.map(x => x.name)), error: () => {} });
  }

  blank() { const p = this.prefs.sales(); return { title: '', client: '', minExp: 3, need: p.defaultHoursNeeded, start: '', jd: '', autoNotify: p.autoNotifyByDefault, learningCredit: true }; }

  clear() { this.f = this.blank(); this.must = []; this.nice = []; this.error.set(null); this.editing.set(null); this.composing.set(false); }

  setTab(t: 'open' | 'on_hold' | 'closed') { this.tab.set(t); this.loadOther(); }

  loadOther() {
    const t = this.tab();
    if (t === 'open') return;
    this.api.requirements(t).subscribe({ next: l => this.other.set(l), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  edit(r: Requirement) {
    this.editing.set(r);
    this.composing.set(true);
    this.f = { title: r.title, client: r.client ?? '', minExp: r.minExperience, need: r.hoursNeeded, start: r.startDate ?? '', jd: r.description, autoNotify: r.autoNotify, learningCredit: r.learningCredit };
    this.must = [...r.must];
    this.nice = r.nice.filter(n => !r.fromJd.includes(n));
    this.error.set(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private after() { this.state.refresh(); this.loadOther(); }

  hold(r: Requirement) {
    const next = r.status === 'on_hold' ? 'open' : 'on_hold';
    this.api.setStatus(r.id, next).subscribe({
      next: () => { this.ui.say(next === 'on_hold' ? 'Put on hold.' : 'Back to open.'); this.after(); },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  async close() {
    const r = this.closing()!;
    await this.flag.run(async () => {
      try {
        const res = await firstValueFrom(this.api.closeRequirement(r.id, this.closeReason()));
        this.closing.set(null);
        if (this.editing()?.id === r.id) this.clear();
        this.ui.say(res.released ? `Closed. ${res.released} ${res.released === 1 ? 'person' : 'people'} released.` : 'Closed.');
        if (this.state.selectedId() === r.id) this.state.selectedId.set(null);
        this.after();
      } catch (e) { this.ui.fail(this.ui.errorText(e)); }
    });
  }

  reopen(r: Requirement) {
    this.api.reopenRequirement(r.id).subscribe({
      next: () => { this.ui.say('Reopened.'); this.tab.set('open'); this.state.refresh(r.id); },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  async post() {
    this.error.set(null);
    if (!this.f.title.trim()) return this.error.set('Add a role title.');
    if (!this.must.length) return this.error.set('Add at least one must-have skill.');
    await this.flag.run(async () => {
      try {
        const body = {
          title: this.f.title.trim(), clientName: this.f.client.trim() || undefined, description: this.f.jd,
          mustSkills: this.must, niceSkills: this.nice, minExperience: Number(this.f.minExp) || 0,
          hoursNeeded: Number(this.f.need) || 40, startDate: this.f.start || null, autoNotify: this.f.autoNotify, learningCredit: this.f.learningCredit,
        };
        const editing = this.editing();
        const res = await firstValueFrom(editing ? this.api.updateRequirement(editing.id, body) : this.api.createRequirement(body));
        const verb = editing ? 'Saved' : 'Posted';
        this.ui.say(res.notified ? `${verb}. ${res.ranked} profiles ranked, top ${res.notified} notified.` : `${verb}. ${res.ranked} profiles ranked.`);
        this.clear();
        this.state.refresh(res.requirement.id);
        await this.router.navigateByUrl('/sales/ranked');
      } catch (e) { this.error.set(this.ui.errorText(e)); }
    });
  }

  open(r: Requirement) {
    this.state.selectedId.set(r.id);
    this.router.navigateByUrl('/sales/ranked');
  }
}
