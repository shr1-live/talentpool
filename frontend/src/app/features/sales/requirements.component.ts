import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { PrefsService } from '../../core/prefs.service';
import { ApiService } from '../../core/api.service';
import { ago } from '../../core/format';
import { ClosedReason, Requirement, label } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, PageHeaderComponent, SkillEditorComponent, SwitchComponent, DialogComponent, busyFlag } from '../../shared/ui';
import { SalesState } from './sales-state.service';

@Component({
  selector: 'tp-requirements',
  standalone: true,
  imports: [FormsModule, PageHeaderComponent, SwitchComponent, SkillEditorComponent, IconComponent, EmptyComponent, DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Requirements" />

      <div class="split">
        <form class="card" (ngSubmit)="post()" novalidate>
          @if (editing(); as e) {
            <div class="row row--between"><h2 class="h2">Edit requirement</h2><button type="button" class="btn btn--ghost btn--sm" (click)="clear()">Stop editing</button></div>
            <p class="help" style="margin:-6px 0 0">Saving re-ranks everyone. {{ e.notified ? 'People already notified are not notified again.' : '' }}</p>
          }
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

          <label class="field">Job description <span class="field__hint">Skills found here are added as nice-to-have.</span>
            <textarea class="textarea" name="jd" rows="4" [(ngModel)]="f.jd" placeholder="Paste the JD"></textarea>
          </label>

          <div class="opts">
            <tp-switch label="Notify top 3 automatically" [(checked)]="f.autoNotify" [compact]="true" />
            <tp-switch label="Credit skills people are learning" [(checked)]="f.learningCredit" [compact]="true" />
          </div>

          @if (error()) {<p class="field__error" role="alert"><tp-icon name="alert" [size]="15" />{{ error() }}</p>}
          <div class="card__foot">
            <button type="submit" class="btn btn--primary" [disabled]="flag.busy()"><tp-icon name="sparkle" [size]="16" />{{ flag.busy() ? 'Ranking profiles…' : editing() ? 'Save and re-rank' : 'Post and rank' }}</button>
            <button type="button" class="btn btn--ghost" (click)="clear()">{{ editing() ? 'Cancel' : 'Clear' }}</button>
          </div>
        </form>

        <section class="card card--flush">
          <div class="card__head" style="padding: 20px 20px 12px; flex-wrap: wrap; gap: 10px">
            <div class="seg seg--sm" role="tablist" aria-label="Requirement status">
              @for (t of tabs; track t.key) {
                <button type="button" role="tab" [attr.aria-selected]="tab() === t.key" (click)="setTab(t.key)">{{ t.label }}@if (tab() === t.key) { <span class="num">· {{ list().length }}</span>}</button>
              }
            </div>
          </div>
          <ul class="feed">
            @for (r of list(); track r.id) {
              <li>
                <div class="feed__item" [class.is-on]="r.id === state.selected()?.id">
                  <button type="button" class="feed__main" (click)="open(r)" [disabled]="r.status === 'closed'">
                    <div class="row row--between row--nowrap" style="align-items:flex-start">
                      <span class="strong">{{ r.title }}</span>
                      @if (r.topScore !== null && r.status !== 'closed') {<span class="score num">{{ r.topScore }}%</span>}
                    </div>
                    <span class="small">{{ r.client ?? 'Internal' }} · {{ r.hoursNeeded }} h/wk · {{ r.status === 'closed' && r.closedAt ? 'closed ' + ago(r.closedAt) : ago(r.createdAt) }}</span>
                  </button>
                  <div class="row row--between" style="gap: 6px">
                    <div class="row" style="gap: 6px">
                      @if (r.status === 'closed') {
                        <span class="chip" [class.chip--good]="r.closedReason === 'filled'">{{ label(r.closedReason) || 'Closed' }}</span>
                      } @else {
                        @if (r.status === 'on_hold') {<span class="chip chip--warn">On hold</span>}
                        <span class="chip" [class.chip--good]="r.interviewsScheduled" [class.chip--tint]="!r.interviewsScheduled && r.notified">{{ r.interviewsScheduled ? 'Interviewing' : r.notified ? 'Top 3 notified' : 'Not notified' }}</span>
                        @if (r.shortlistCount) {<span class="chip">{{ r.shortlistCount }} shortlisted</span>}
                      }
                    </div>
                    <div class="row acts" style="gap: 2px">
                      @if (r.status === 'closed') {
                        <button type="button" class="btn btn--ghost btn--sm" (click)="reopen(r)">Reopen</button>
                      } @else {
                        <button type="button" class="btn btn--ghost btn--sm" (click)="edit(r)">Edit</button>
                        <button type="button" class="btn btn--ghost btn--sm" (click)="hold(r)">{{ r.status === 'on_hold' ? 'Resume' : 'Hold' }}</button>
                        <button type="button" class="btn btn--ghost btn--sm" (click)="closing.set(r); closeReason.set('filled')">Close</button>
                      }
                    </div>
                  </div>
                </div>
              </li>
            } @empty {
              <li><tp-empty icon="briefcase" [title]="tab() === 'open' ? 'No open requirements' : tab() === 'on_hold' ? 'Nothing on hold' : 'Nothing closed yet'" [text]="tab() === 'open' ? 'Post the first one on the left.' : ''" /></li>
            }
          </ul>
        </section>
      </div>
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
    .feed { list-style: none; margin: 0; padding: 0 8px 8px; }
    .feed__item { width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 14px 12px; border-top: 1px solid var(--hair); }
    .feed li:first-child .feed__item { border-top: none; }
    .feed__item:hover { background: var(--surface-2); }
    .feed__main { display: flex; flex-direction: column; gap: 6px; padding: 0; text-align: left; background: none; border: none; cursor: pointer; color: inherit; width: 100%; }
    .feed__main:disabled { cursor: default; }
    .acts .btn { padding-inline: 8px; }
    .feed__item.is-on { background: var(--tint); border-radius: var(--r-control); }
    .score { font: 700 15px var(--font-ui); color: var(--good); }
  `],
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

  clear() { this.f = this.blank(); this.must = []; this.nice = []; this.error.set(null); this.editing.set(null); }

  setTab(t: 'open' | 'on_hold' | 'closed') { this.tab.set(t); this.loadOther(); }

  loadOther() {
    const t = this.tab();
    if (t === 'open') return;
    this.api.requirements(t).subscribe({ next: l => this.other.set(l), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  edit(r: Requirement) {
    this.editing.set(r);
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
