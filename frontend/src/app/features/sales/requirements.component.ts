import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { ago } from '../../core/format';
import { Requirement } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, PageHeaderComponent, SkillEditorComponent, SwitchComponent, busyFlag } from '../../shared/ui';
import { SalesState } from './sales-state.service';

@Component({
  selector: 'tp-requirements',
  standalone: true,
  imports: [FormsModule, PageHeaderComponent, SwitchComponent, SkillEditorComponent, IconComponent, EmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Requirements" />

      <div class="split">
        <form class="card" (ngSubmit)="post()" novalidate>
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
            <button type="submit" class="btn btn--primary" [disabled]="flag.busy()"><tp-icon name="sparkle" [size]="16" />{{ flag.busy() ? 'Ranking profiles…' : 'Post and rank' }}</button>
            <button type="button" class="btn btn--ghost" (click)="clear()">Clear</button>
          </div>
        </form>

        <section class="card card--flush">
          <div class="card__head" style="padding: 20px 20px 12px"><h2 class="h2">Open requirements</h2><span class="chip num">{{ state.requirements().length }}</span></div>
          <ul class="feed">
            @for (r of state.requirements(); track r.id) {
              <li>
                <button type="button" class="feed__item" [class.is-on]="r.id === state.selected()?.id" (click)="open(r)">
                  <div class="row row--between row--nowrap" style="align-items:flex-start">
                    <span class="strong">{{ r.title }}</span>
                    @if (r.topScore !== null) {<span class="score num">{{ r.topScore }}%</span>}
                  </div>
                  <span class="small">{{ r.client ?? 'Client' }} · {{ r.hoursNeeded }} h/wk · {{ ago(r.createdAt) }}</span>
                  <div class="row" style="gap: 6px">
                    <span class="chip" [class.chip--good]="r.interviewsScheduled" [class.chip--tint]="!r.interviewsScheduled && r.notified">{{ r.interviewsScheduled ? 'Interviewing' : r.notified ? 'Top 3 notified' : 'Not notified' }}</span>
                    @if (r.shortlistCount) {<span class="chip">{{ r.shortlistCount }} shortlisted</span>}
                  </div>
                </button>
              </li>
            } @empty {
              <li><tp-empty icon="briefcase" title="No open requirements" text="Post the first one on the left." /></li>
            }
          </ul>
        </section>
      </div>
    </div>
  `,
  styles: [`
    .unit { position: relative; display: block; }
    .unit .input { padding-right: 52px; }
    .unit span { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); font: 500 13px var(--font-ui); color: var(--faint); }
    .opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0 24px; }
    .feed { list-style: none; margin: 0; padding: 0 8px 8px; }
    .feed__item { width: 100%; display: flex; flex-direction: column; gap: 6px; padding: 14px 12px; text-align: left; background: none; border: none; border-top: 1px solid var(--hair); cursor: pointer; border-radius: 0; }
    .feed li:first-child .feed__item { border-top: none; }
    .feed__item:hover { background: var(--surface-2); }
    .feed__item.is-on { background: var(--tint); border-radius: var(--r-control); }
    .score { font: 700 15px var(--font-ui); color: var(--good); }
  `],
})
export class RequirementsComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private router = inject(Router);
  readonly state = inject(SalesState);
  readonly flag = busyFlag();
  readonly error = signal<string | null>(null);
  readonly clients = signal<string[]>([]);
  readonly catalog = signal<string[]>([]);
  readonly ago = ago;
  f = this.blank();
  must: string[] = [];
  nice: string[] = [];

  ngOnInit() {
    this.state.refresh();
    this.api.clients().subscribe({ next: c => this.clients.set(c.map(x => x.name)), error: () => {} });
    this.api.skills().subscribe({ next: s => this.catalog.set(s.map(x => x.name)), error: () => {} });
  }

  blank() { return { title: '', client: '', minExp: 3, need: 40, start: '', jd: '', autoNotify: true, learningCredit: true }; }

  clear() { this.f = this.blank(); this.must = []; this.nice = []; this.error.set(null); }

  async post() {
    this.error.set(null);
    if (!this.f.title.trim()) return this.error.set('Add a role title.');
    if (!this.must.length) return this.error.set('Add at least one must-have skill.');
    await this.flag.run(async () => {
      try {
        const res = await firstValueFrom(this.api.createRequirement({
          title: this.f.title.trim(), clientName: this.f.client.trim() || undefined, description: this.f.jd,
          mustSkills: this.must, niceSkills: this.nice, minExperience: Number(this.f.minExp) || 0,
          hoursNeeded: Number(this.f.need) || 40, startDate: this.f.start || null, autoNotify: this.f.autoNotify, learningCredit: this.f.learningCredit,
        }));
        this.ui.say(res.notified ? `Posted. ${res.ranked} profiles ranked, top ${res.notified} notified.` : `Posted. ${res.ranked} profiles ranked.`);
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
