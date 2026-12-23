import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ago, dateTime, initials } from '../../core/format';
import { Attention, Dashboard, DashboardDetail, DashboardItem, DashboardMetric } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { OutcomeChartComponent } from '../../shared/outcome-chart.component';
import { PipelineFlowComponent } from '../../shared/pipeline-flow.component';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent } from '../../shared/ui';
import { SalesState } from './sales-state.service';

type Period = '30d' | '90d' | '12m';
type CardKey = Exclude<DashboardMetric, 'upcoming'>;
interface Card { key: CardKey; label: string; value: number; note: string; share: number | null; color: string; }

const STATUS: Record<string, { text: string; tone: string }> = {
  selected: { text: 'Hired', tone: 'hired' }, rejected: { text: 'Not selected', tone: 'attended' }, next_round: { text: 'Next round', tone: 'attended' }, on_hold: { text: 'On hold', tone: 'attended' },
  appeared: { text: 'Attended', tone: 'attended' }, no_show: { text: 'Missed', tone: 'missed' }, pending: { text: 'Not recorded', tone: 'waiting' },
};
const RSVP: Record<string, { text: string; tone: string }> = {
  accepted: { text: 'Accepted', tone: 'attended' }, reschedule_requested: { text: 'Wants a new time', tone: 'missed' }, pending: { text: 'No answer yet', tone: 'waiting' },
};

/** Overview: what needs doing, five numbers, and the people behind whichever number is picked. */
@Component({
  selector: 'tp-sales-dashboard',
  imports: [RouterLink, PageHeaderComponent, LoadingComponent, IconComponent, EmptyComponent, OutcomeChartComponent, PipelineFlowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Overview">
        <div class="seg" role="group" aria-label="Period">
          @for (p of periods; track p.key) {<button type="button" [attr.aria-pressed]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>}
        </div>
        @if (auth.role() === 'manager') {<a class="btn btn--primary" routerLink="/sales/team"><tp-icon name="team" [size]="16" />Team</a>}
        @else {<a class="btn btn--primary" routerLink="/sales/requirements" [queryParams]="{ new: 1 }"><tp-icon name="plus" [size]="16" />New requirement</a>}
      </tp-page-header>

      @if (data(); as d) {
        @if (d.attention.length) {
          <ul class="todo" aria-label="Waiting for you">
            @for (a of d.attention; track a.kind) {
              <li><button type="button" (click)="act(a)"><b>{{ a.count }}</b><span>{{ todo(a) }}</span><tp-icon name="chevron-right" [size]="16" /></button></li>
            }
          </ul>
        }

        <div class="board" [attr.aria-busy]="refreshing()">
          <div class="cards" role="tablist" aria-label="Numbers" (keydown)="arrow($event)">
            @for (c of cards(); track c.key) {
              <button type="button" role="tab" class="stat" [id]="'stat-' + c.key" aria-controls="stat-panel" [attr.aria-selected]="metric() === c.key" [tabindex]="metric() === c.key ? 0 : -1" (click)="pick(c.key)">
                <span class="stat__l">{{ c.label }}</span>
                <span class="stat__v">{{ c.value }}</span>
                @if (c.share !== null) {<span class="stat__bar" aria-hidden="true"><i [style.width.%]="c.share" [style.background]="c.color"></i></span>}
                <span class="stat__n">{{ c.note }}</span>
              </button>
            }
          </div>

          <section class="panel" id="stat-panel" role="tabpanel" [attr.aria-labelledby]="'stat-' + metric()" data-guide="stat-panel">
            <div class="panel__side">
              <h2 class="h2">{{ panelTitle() }}</h2>
              @switch (metric()) {
                @case ('open') {
                  <dl class="facts">
                    <div><dt>Days to first shortlist</dt><dd>{{ d.kpis.avgDaysToShortlist || '–' }}</dd></div>
                    <div><dt>With nobody shortlisted</dt><dd>{{ noShortlist() }}</dd></div>
                  </dl>
                }
                @case ('available') {
                  <p class="help">Free hours a week, everyone in the pool.</p>
                  <ul class="hours">
                    @for (b of hours(); track b.label) {<li><span>{{ b.label }}</span><span class="hours__t"><i [style.width.%]="b.pct" [class.on]="b.on"></i></span><b>{{ b.count }}</b></li>}
                  </ul>
                }
                @default {
                  @if (d.kpis.interviewsScheduled) {<tp-outcome-chart [points]="d.trend" [focus]="focus()" [step]="stepText()" />}
                  @else {<tp-empty icon="calendar" title="No interviews in this period" text="Pick a longer period, or schedule one from Interviews." />}
                }
              }
            </div>

            <div class="panel__list">
              <div class="panel__head">
                @if (metric() === 'interviews') {
                  <div class="seg seg--sm" role="group" aria-label="Which interviews">
                    <button type="button" [attr.aria-pressed]="!ahead()" (click)="setAhead(false)">Held {{ d.kpis.interviewsScheduled }}</button>
                    <button type="button" [attr.aria-pressed]="ahead()" (click)="setAhead(true)">Coming up {{ d.kpis.upcomingInterviews }}</button>
                  </div>
                } @else {<span class="small">{{ listTitle() }}</span>}
                <a class="btn btn--plain btn--sm" [routerLink]="listLink().path">{{ listLink().label }}</a>
              </div>
              @if (detailFailed()) {
                <tp-empty icon="alert" title="This list did not load"><button type="button" class="btn btn--secondary btn--sm" (click)="loadDetail()">Try again</button></tp-empty>
              } @else if (detail(); as x) {
                <ul class="rows">
                  @for (r of x.items; track $index) {
                    <li>
                      <button type="button" (click)="open(r)">
                        @if (r.profileId) {<span class="avatar avatar--sm" aria-hidden="true">{{ initials(r.title) }}</span>}
                        <span class="rows__m"><strong>{{ r.title }}</strong><span>{{ r.subtitle }}</span></span>
                        <span class="rows__e">
                          @if (tag(r); as t) {<span class="tag"><i [attr.data-o]="t.tone"></i>{{ t.text }}</span>}
                          <span class="tiny">{{ when(r) }}</span>
                        </span>
                      </button>
                    </li>
                  } @empty {<li class="rows__none">{{ emptyText() }}</li>}
                </ul>
                @if (x.total > x.items.length) {<p class="tiny">Showing the first {{ x.items.length }} of {{ x.total }}.</p>}
              } @else {<tp-loading [height]="220" />}
            </div>
          </section>
        </div>

        <section class="card">
          <div class="card__head"><h2 class="h2">From match to hire</h2><span class="small">{{ periodLabel() }}</span></div>
          <tp-pipeline-flow [steps]="flow()" />
        </section>

        <div class="split">
          <section class="card">
            <div><h2 class="h2">Skills asked for, and who has them</h2><p class="help">Hardest to fill first.</p></div>
            @if (skills().length) {
              <ul class="skills">
                @for (t of shownSkills(); track t.skill) {
                  <li>
                    <button type="button" (click)="findSkill(t.skill)" [attr.aria-label]="t.skill + ': ' + people(t.supply) + ' for ' + roles(t.demand) + '. Find them in the talent pool.'">
                      <strong>{{ t.skill }}</strong>
                      <span class="pips" aria-hidden="true">@for (p of pips(t.supply); track $index) {<i></i>}@if (t.supply > 12) {<em>+{{ t.supply - 12 }}</em>} @if (!t.supply) {<em>Nobody</em>}</span>
                      <span class="skills__n">{{ people(t.supply) }}, {{ roles(t.demand) }}</span>
                      @if (scarce(t)) {<span class="chip chip--warn">Hard to fill</span>}
                    </button>
                  </li>
                }
              </ul>
              @if (skills().length > 6) {<button type="button" class="btn btn--plain btn--sm more" (click)="allSkills.set(!allSkills())">{{ allSkills() ? 'Show fewer' : 'Show all ' + skills().length }}</button>}
            } @else {<tp-empty icon="layers" title="No open requirements" text="Post one to see which skills you need." />}
          </section>

          <section class="card">
            <h2 class="h2">Clients</h2>
            @if (d.clients.length) {
              <ul class="clients">
                @for (c of d.clients.slice(0, 6); track c.client) {
                  <li>
                    <strong>{{ c.client }}</strong><span class="small">{{ c.topStack || 'No skills listed' }}</span>
                    <span class="clients__n"><span><b>{{ c.openRequirements }}</b> open</span><span><b>{{ c.interviews }}</b> {{ c.interviews === 1 ? 'interview' : 'interviews' }}</span><span><b>{{ c.selected }}</b> hired</span></span>
                  </li>
                }
              </ul>
            } @else {<tp-empty icon="building" title="No client activity in this period" />}
          </section>
        </div>
      } @else if (failed()) {
        <div class="card"><tp-empty icon="alert" title="The overview did not load" [text]="failed()!"><button type="button" class="btn btn--primary" (click)="load()">Try again</button></tp-empty></div>
      } @else {<tp-loading [height]="520" />}
    </div>
  `,
  styles: [`
    .todo { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
    .todo button { display: inline-flex; align-items: center; gap: 9px; min-height: 44px; padding: 0 12px 0 14px; border: none; border-radius: var(--r-control); background: var(--warn-bg); color: var(--warn); font: 600 14px/1.3 var(--font-ui); text-align: left; cursor: pointer; }
    .todo b { font-size: 17px; }
    .todo button:hover span { text-decoration: underline; text-underline-offset: 3px; }

    /* Cards and panel are one object: the picked card opens into the panel. */
    .board { container-type: inline-size; background: var(--surface); border: 1px solid var(--card-border); border-radius: var(--r-card); box-shadow: var(--shadow-card); overflow: hidden; transition: opacity 160ms ease; }
    .board[aria-busy='true'] { opacity: .6; }
    .cards { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); background: var(--surface-2); }
    .stat { position: relative; display: flex; flex-direction: column; gap: 5px; min-width: 0; padding: 18px 18px 16px; border: none; border-right: 1px solid var(--hair); border-bottom: 1px solid var(--hair); background: none; color: inherit; text-align: left; cursor: pointer; }
    .stat:last-child { border-right: none; }
    .stat:hover { background: color-mix(in srgb, var(--surface) 60%, transparent); }
    .stat[aria-selected='true'] { background: var(--surface); border-bottom-color: transparent; box-shadow: inset 0 3px 0 var(--primary); }
    .stat:focus-visible { outline: 2px solid var(--primary); outline-offset: -4px; }
    .stat__l { font: 600 13.5px/1.3 var(--font-ui); color: var(--muted); }
    .stat[aria-selected='true'] .stat__l { color: var(--link); }
    .stat__v { font: 600 clamp(28px, 3.4cqi, 38px)/1.05 var(--font); letter-spacing: -0.03em; color: var(--ink); font-variant-numeric: tabular-nums; }
    .stat__bar { height: 5px; margin: 3px 0 1px; background: var(--track); overflow: hidden; border-radius: var(--chart-r); }
    .stat__bar i { display: block; height: 100%; transition: width 260ms ease; }
    .stat__n { font: 500 12.5px/1.4 var(--font-ui); color: var(--faint); }

    .panel { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
    .panel__side { display: flex; flex-direction: column; gap: 14px; padding: 22px 24px 24px; min-width: 0; }
    .panel__list { padding: 18px 20px 18px 24px; border-left: 1px solid var(--hair); min-width: 0; }
    .panel__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; margin-bottom: 6px; }
    .rows { list-style: none; margin: 0 -8px; padding: 0; max-height: 296px; overflow-y: auto; }
    .rows button { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 54px; padding: 7px 8px; border: none; background: none; color: inherit; text-align: left; cursor: pointer; border-radius: var(--r-control); }
    .rows button:hover { background: var(--surface-2); }
    .rows .avatar { background: var(--tint); color: var(--link); }
    .rows__m { flex: 1; min-width: 0; display: grid; gap: 1px; font: 500 13px/1.35 var(--font-ui); color: var(--muted); }
    .rows__m strong { font: 600 14.5px/1.35 var(--font); color: var(--ink); }
    .rows__m > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rows__e { flex: 0 0 auto; display: grid; justify-items: end; gap: 2px; }
    .rows__none { padding: 28px 8px; font: 500 14px/1.5 var(--font-ui); color: var(--muted); }
    .tag { display: inline-flex; align-items: center; gap: 7px; font: 600 12.5px/1.3 var(--font-ui); color: var(--ink); white-space: nowrap; }
    .tag i { width: 9px; height: 9px; border-radius: 2px; background: var(--o-waiting); }
    .tag i[data-o='hired'] { background: var(--o-hired); } .tag i[data-o='attended'] { background: var(--o-attended); } .tag i[data-o='missed'] { background: var(--o-missed); }

    .facts { margin: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .facts div { padding-top: 12px; border-top: 1px solid var(--hair); }
    .facts dt { font: 500 13px/1.4 var(--font-ui); color: var(--muted); } .facts dd { margin: 4px 0 0; font: 600 26px/1.1 var(--font); color: var(--ink); }
    .hours { list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; }
    .hours li { display: grid; grid-template-columns: 96px 1fr 28px; align-items: center; gap: 12px; font: 500 13.5px var(--font-ui); color: var(--muted); }
    .hours__t { height: 14px; background: var(--track); border-radius: var(--chart-r); overflow: hidden; }
    .hours i { display: block; height: 100%; background: var(--o-waiting); } .hours i.on { background: var(--o-hired); }
    .hours b { text-align: right; color: var(--ink); }

    .skills, .clients { list-style: none; margin: 0; padding: 0; }
    .skills li + li, .clients li { border-top: 1px solid var(--hair); }
    .skills button { display: grid; grid-template-columns: minmax(96px, 1fr) minmax(90px, 1.3fr) auto 98px; align-items: center; gap: 14px; width: 100%; min-height: 50px; padding: 6px 0; border: none; background: none; color: inherit; text-align: left; cursor: pointer; }
    .skills button:hover strong { color: var(--link); text-decoration: underline; text-underline-offset: 3px; }
    .skills strong { font: 600 14.5px/1.3 var(--font); }
    .skills__n { font: 500 13px/1.35 var(--font-ui); color: var(--muted); }
    .skills .chip { justify-self: end; }
    .pips { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; }
    .pips i { width: 9px; height: 16px; background: var(--o-hired); border-radius: 1px; }
    .pips em { font: 600 12.5px var(--font-ui); color: var(--warn); }
    .more { align-self: flex-start; }
    .clients li { display: grid; gap: 3px; padding: 13px 0; } .clients li:first-child { border-top: none; padding-top: 0; }
    .clients strong { font: 600 15px/1.35 var(--font); }
    .clients__n { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 3px; font: 500 13px var(--font-ui); color: var(--muted); }
    .clients__n b { color: var(--ink); font-variant-numeric: tabular-nums; }

    /* The board answers to its own width, not the window's: it works beside the rail, on a tablet and on a phone. */
    @container (max-width: 860px) {
      .cards { grid-template-columns: repeat(6, minmax(0, 1fr)); }
      .stat { grid-column: span 2; } .stat:nth-child(n+4) { grid-column: span 3; } .stat:nth-child(3) { border-right: none; }
      .panel { grid-template-columns: minmax(0, 1fr); } .panel__list { border-left: none; border-top: 1px solid var(--hair); padding-left: 20px; }
    }
    @container (max-width: 480px) {
      .cards { grid-template-columns: 1fr 1fr; }
      .stat, .stat:nth-child(n+4) { grid-column: auto; padding: 14px; } .stat:nth-child(3) { border-right: 1px solid var(--hair); } .stat:nth-child(even) { border-right: none; }
      .stat:last-child { grid-column: 1 / -1; }
      .panel__side { padding: 18px 16px; } .panel__list { padding: 14px 16px; }
    }
    @media (max-width: 560px) {
      .todo li, .todo button { width: 100%; } .todo tp-icon { margin-left: auto; }
      .skills button { grid-template-columns: 1fr auto; gap: 4px 12px; padding: 10px 0; } .pips { grid-row: 2; } .skills__n { grid-row: 2; }
    }
  `],
})
export class SalesDashboardComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly live = onLiveChange('any', () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  private router = inject(Router);
  private state = inject(SalesState);
  readonly initials = initials;
  readonly periods: { key: Period; label: string }[] = [{ key: '30d', label: '30 days' }, { key: '90d', label: '90 days' }, { key: '12m', label: '12 months' }];
  readonly period = signal<Period>('30d');
  readonly data = signal<Dashboard | null>(null);
  readonly failed = signal<string | null>(null);
  readonly refreshing = signal(false);
  readonly metric = signal<CardKey>('interviews');
  readonly ahead = signal(false);
  readonly detail = signal<DashboardDetail | null>(null);
  readonly detailFailed = signal(false);
  readonly allSkills = signal(false);

  readonly periodLabel = computed(() => ({ '30d': 'Last 30 days', '90d': 'Last 90 days', '12m': 'Last 12 months' })[this.period()]);
  readonly stepText = computed(() => ({ '30d': ', 6 days', '90d': ', 10 days', '12m': '' })[this.period()]);
  readonly focus = computed(() => { const m = this.metric(); return m === 'attended' || m === 'hired' ? m : 'interviews'; });

  readonly cards = computed<Card[]>(() => {
    const k = this.data()?.kpis;
    if (!k) return [];
    const pct = (n: number) => `${Math.round(n)}%`;
    return [
      { key: 'interviews', label: 'Interviews held', value: k.interviewsScheduled, share: null, color: '', note: this.versus(k.interviewsScheduled, k.prevInterviews) + (k.upcomingInterviews ? `. ${k.upcomingInterviews} coming up` : '') },
      { key: 'attended', label: 'Attended', value: k.interviewsAppeared, share: k.showRate, color: 'var(--o-attended)', note: k.interviewsAppeared + k.noShows ? `${pct(k.showRate)} turned up` + (k.awaitingResult ? `, ${k.awaitingResult} not recorded` : '') : 'No attendance recorded' },
      { key: 'hired', label: 'Hired', value: k.selected, share: k.selectionRate, color: 'var(--o-hired)', note: k.interviewsAppeared ? `${pct(k.selectionRate)} of those who attended` : this.versus(k.selected, k.prevSelected) },
      { key: 'open', label: 'Open requirements', value: k.openRequirements, share: null, color: '', note: this.noShortlist() ? `${this.noShortlist()} with nobody shortlisted` : k.openRequirements ? 'All have people shortlisted' : 'Nothing open' },
      { key: 'available', label: 'Available full-time', value: k.availableProfiles, share: k.registeredProfiles ? 100 * k.availableProfiles / k.registeredProfiles : 0, color: 'var(--o-hired)', note: `of ${k.registeredProfiles} ${k.registeredProfiles === 1 ? 'person' : 'people'} in the pool` },
    ];
  });
  readonly noShortlist = computed(() => this.data()?.attention.find(a => a.kind === 'no_shortlist')?.count ?? 0);
  readonly panelTitle = computed(() => ({ interviews: 'How interviews turned out', attended: 'Who turned up', hired: 'Hires', open: 'Roles to fill', available: 'Who is free' })[this.metric()]);
  readonly listTitle = computed(() => ({ interviews: '', attended: this.periodLabel(), hired: this.periodLabel(), open: 'Newest first', available: 'Waiting longest first' })[this.metric()]);
  readonly listLink = computed(() => ({
    interviews: { path: '/sales/invites', label: 'All interviews' }, attended: { path: '/sales/reports', label: 'Reports' }, hired: { path: '/sales/reports', label: 'Reports' },
    open: { path: '/sales/ranked', label: 'Ranked people' }, available: { path: '/sales/pool', label: 'Talent pool' },
  })[this.metric()]);
  readonly emptyText = computed(() => ({
    interviews: this.ahead() ? 'Nothing is booked yet.' : 'No interviews were held in this period.', attended: 'Nobody is marked as attended in this period.',
    hired: 'No hires in this period yet.', open: 'Nothing is open. Post a requirement to start matching.', available: 'Nobody has a full week free right now.',
  })[this.metric()]);

  readonly hours = computed(() => {
    const rows = this.data()?.availability ?? [], max = Math.max(1, ...rows.map(r => r.count));
    return rows.map((r, i) => ({ ...r, pct: (100 * r.count) / max, on: i === rows.length - 1 }));
  });
  private readonly words: Record<string, string> = { 'Matched automatically': 'Good matches', Notified: 'Told about the role', Interested: 'Said yes', 'Appeared for interview': 'Interviewed', Selected: 'Hired' };
  readonly flow = computed(() => (this.data()?.funnel ?? []).map(f => ({ label: this.words[f.label] ?? f.label, value: f.value })));
  readonly skills = computed(() => (this.data()?.techStack ?? []).filter(t => t.demand > 0).sort((a, b) => a.supply / a.demand - b.supply / b.demand || b.demand - a.demand));
  readonly shownSkills = computed(() => this.allSkills() ? this.skills() : this.skills().slice(0, 6));

  ngOnInit() { this.load(); }

  setPeriod(p: Period) { if (p !== this.period()) { this.period.set(p); this.load(); } }
  pick(k: CardKey) {
    if (k === this.metric()) return;
    this.metric.set(k); this.ahead.set(false); this.detail.set(null); this.loadDetail();
  }
  setAhead(v: boolean) { this.ahead.set(v); this.detail.set(null); this.loadDetail(); }
  arrow(e: KeyboardEvent) {
    const keys = this.cards().map(c => c.key), i = keys.indexOf(this.metric());
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? keys.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const k = keys[(to + keys.length) % keys.length]!;
    this.pick(k);
    document.getElementById('stat-' + k)?.focus();
  }

  private sub?: Subscription;
  private detailSub?: Subscription;
  /** What is on screen stays until the new numbers arrive; a slower, older answer never replaces a newer one. */
  load() {
    this.sub?.unsubscribe();
    this.failed.set(null);
    this.refreshing.set(!!this.data());
    this.sub = this.api.dashboard(this.period()).subscribe({
      next: d => { this.data.set(d); this.refreshing.set(false); },
      error: e => { this.refreshing.set(false); const t = this.ui.errorText(e); if (this.data()) this.ui.fail(t); else this.failed.set(t); },
    });
    this.loadDetail();
  }
  loadDetail() {
    this.detailSub?.unsubscribe();
    this.detailFailed.set(false);
    const m: DashboardMetric = this.metric() === 'interviews' && this.ahead() ? 'upcoming' : this.metric();
    this.detailSub = this.api.dashboardDetails(m, this.period()).subscribe({ next: x => this.detail.set(x), error: () => this.detailFailed.set(true) });
  }

  private versus(now: number, before: number): string {
    const span = { '30d': '30 days', '90d': '90 days', '12m': 'year' }[this.period()];
    const diff = now - before;
    return diff === 0 ? `Same as the ${span} before` : `${Math.abs(diff)} ${diff > 0 ? 'more' : 'fewer'} than the ${span} before`;
  }
  todo(a: Attention) {
    const one = a.count === 1;
    return a.kind === 'result_due' ? `${one ? 'interview result' : 'interview results'} to record` : a.kind === 'new_time' ? `${one ? 'person wants' : 'people want'} a new interview time` : `open ${one ? 'role has' : 'roles have'} nobody shortlisted`;
  }
  act(a: Attention) {
    if (a.kind === 'no_shortlist') { this.pick('open'); document.getElementById('stat-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    if (a.kind === 'new_time') { this.metric.set('interviews'); this.setAhead(true); document.getElementById('stat-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    // Straight to the interview that has waited longest.
    this.api.feedbackDue().subscribe({ next: list => { if (list[0]) this.state.selectedId.set(list[0].requirementId); void this.router.navigateByUrl('/sales/invites'); }, error: () => void this.router.navigateByUrl('/sales/invites') });
  }
  tag(r: DashboardItem) {
    if (this.metric() === 'open') return { text: r.value ? `${r.value} shortlisted` : 'Nobody shortlisted', tone: r.value ? 'attended' : 'missed' };
    if (this.metric() === 'available') return { text: `${r.value} h free`, tone: 'hired' };
    return (this.detail()?.metric === 'upcoming' ? RSVP : STATUS)[r.status ?? ''] ?? null;
  }
  when(r: DashboardItem) {
    if (!r.at) return '';
    if (this.metric() === 'open') return 'Posted ' + ago(r.at);
    if (this.metric() === 'available') { const d = Math.floor((Date.now() - new Date(r.at).getTime()) / 86_400_000); return d < 1 ? 'Since today' : `For ${d} ${d === 1 ? 'day' : 'days'}`; }
    return dateTime(r.at);
  }
  /** A row leads to where the work on it happens, with the right role or person already picked. */
  open(r: DashboardItem) {
    if (r.requirementId) this.state.selectedId.set(r.requirementId);
    if (this.metric() === 'available') void this.router.navigate(['/sales/pool'], { queryParams: { q: r.title } });
    else void this.router.navigateByUrl(this.metric() === 'open' ? '/sales/ranked' : '/sales/invites');
  }
  findSkill(q: string) { void this.router.navigate(['/sales/pool'], { queryParams: { q } }); }
  scarce(t: { demand: number; supply: number }) { return t.supply < 2 * t.demand; }
  pips(n: number) { return Array.from({ length: Math.min(n, 12) }); }
  people(n: number) { return n === 1 ? '1 person' : `${n} people`; }
  roles(n: number) { return n === 1 ? '1 role' : `${n} roles`; }
}
