import { AuthService } from '../../core/auth.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Dashboard } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import {
  BarChartComponent, ChartSeries, DonutComponent, DonutSlice, EmptyComponent, FunnelComponent, IconComponent, KpiComponent,
  LoadingComponent, PageHeaderComponent,
} from '../../shared/ui';

type Period = '30d' | '90d' | '12m';

@Component({
  selector: 'tp-sales-dashboard',
  standalone: true,
  imports: [RouterLink, PageHeaderComponent, KpiComponent, LoadingComponent, IconComponent, EmptyComponent, BarChartComponent, DonutComponent, FunnelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Overview">
        <div class="seg" role="group" aria-label="Period">
          @for (p of periods; track p.key) {<button type="button" [attr.aria-pressed]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>}
        </div>
        @if (auth.role() === 'manager') {<a class="btn btn--primary" routerLink="/sales/team"><tp-icon name="users" [size]="16" />Team and candidates</a>}
        @else {<a class="btn btn--primary" routerLink="/sales/requirements"><tp-icon name="plus" [size]="16" />New requirement</a>}
      </tp-page-header>

      @if (data(); as d) {
        <div class="grid grid--stretch kpis" style="--min: 200px; gap: 16px">
          <tp-kpi label="Interviews" icon="calendar" [value]="d.kpis.interviewsScheduled" [spark]="seriesOf('scheduled')" sparkColor="var(--c4)" [delta]="deltaOf('scheduled')" deltaHint="second half of the period against the first half" [note]="periodLabel()" />
          <tp-kpi label="Attended" icon="check-circle" [value]="d.kpis.interviewsAppeared" [progress]="d.kpis.showRate" [delta]="deltaOf('appeared')" deltaHint="second half of the period against the first half" [note]="d.kpis.showRate + '% show rate'" [tone]="d.kpis.showRate >= 70 ? 'good' : 'warn'" />
          <tp-kpi label="Hired" icon="sparkle" [value]="d.kpis.selected" [progress]="d.kpis.selectionRate" [delta]="deltaOf('selected')" deltaHint="second half of the period against the first half" [note]="d.kpis.selectionRate + '% of those who attended'" tone="good" />
          <tp-kpi label="Open requirements" icon="briefcase" [value]="d.kpis.openRequirements" [note]="d.kpis.openRequirements ? 'About ' + d.kpis.avgDaysToShortlist + ' days to first shortlist' : 'Nothing open right now'" [tone]="d.kpis.avgDaysToShortlist > 5 ? 'warn' : ''" />
          <tp-kpi label="Available now" icon="users" [value]="d.kpis.availableProfiles" [progress]="d.kpis.registeredProfiles ? round(100 * d.kpis.availableProfiles / d.kpis.registeredProfiles) : 0" [note]="'of ' + d.kpis.registeredProfiles + ' profiles, free full-time'" />
        </div>

        <div class="split">
          <section class="card">
            <div class="card__head"><h2 class="h2">Interviews</h2><span class="tiny">{{ periodLabel() }}</span></div>
            @if (d.trend.length) {
              <div class="sums" aria-label="Totals for the period">
                <span><i style="background: var(--c4)"></i><b class="num">{{ total('scheduled') }}</b> scheduled</span>
                <span><i style="background: var(--c1)"></i><b class="num">{{ total('appeared') }}</b> attended</span>
                <span><i style="background: var(--c2)"></i><b class="num">{{ total('selected') }}</b> hired</span>
              </div>
              <!-- Weekly bars: interviews are a handful a week, and a smoothed line over mostly-zero weeks suggests trends that aren't there. -->
              <tp-bar-chart [labels]="trendLabels()" [series]="trendSeries()" [height]="240" [legend]="false" />
            } @else { <tp-empty icon="chart" title="No interviews in this period" /> }
          </section>
          <section class="card">
            <div class="card__head"><h2 class="h2">Hiring funnel</h2><span class="tiny">{{ periodLabel() }}</span></div>
            <tp-funnel [steps]="d.funnel" />
          </section>
        </div>

        <section class="card">
          <div class="card__head">
            <h2 class="h2">Tech stack</h2>
            <div class="seg seg--sm" role="group" aria-label="Tech stack view">
              <button type="button" [attr.aria-pressed]="techView() === 'chart'" (click)="techView.set('chart')">Chart</button>
              <button type="button" [attr.aria-pressed]="techView() === 'table'" (click)="techView.set('table')">Table</button>
            </div>
          </div>
          @if (!d.techStack.length) {
            <tp-empty icon="layers" title="No requirements yet" />
          } @else if (techView() === 'chart') {
            <p class="tiny" style="margin: -4px 0 12px">Open asks against people who have the skill. A short bar for profiles means you will struggle to fill it.</p>
            <div class="legend" aria-hidden="true"><span><i style="background: var(--c1)"></i>Open asks</span><span><i style="background: var(--c4)"></i>Profiles with the skill</span></div>
            <ul class="gap">
              @for (t of techTop(); track t.skill) {
                <li>
                  <div class="gap__name"><b>{{ t.skill }}</b><span class="tiny">{{ t.demand }} ask{{ t.demand === 1 ? '' : 's' }} · {{ t.supply }} {{ t.supply === 1 ? 'person' : 'people' }}@if (t.selected) { · {{ t.selected }} hired}</span></div>
                  <div class="gap__bars" role="img" [attr.aria-label]="t.skill + ': ' + t.demand + ' open asks, ' + t.supply + ' people'">
                    <span class="gap__bar" style="background: var(--c1)" [style.width.%]="techPct(t.demand)"></span>
                    <span class="gap__bar" style="background: var(--c4)" [style.width.%]="techPct(t.supply)"></span>
                  </div>
                  <span class="chip" [class.chip--brand]="t.status === 'Most hired'" [class.chip--warn]="t.status === 'Short supply'" [class.chip--good]="t.status === 'Balanced'">{{ t.status }}</span>
                </li>
              }
            </ul>
          } @else {
            <div class="scroll-x" style="margin: 0 -24px -24px">
              <table class="table">
                <thead><tr><th>Skill</th><th class="r">Open asks</th><th class="r">Profiles</th><th class="r">Interviews</th><th class="r">Hired</th><th>Status</th></tr></thead>
                <tbody>
                  @for (t of d.techStack; track t.skill) {
                    <tr>
                      <td><div class="strong">{{ t.skill }}</div><div class="tiny">{{ t.category }}</div></td>
                      <td class="r">{{ t.demand }}</td><td class="r">{{ t.supply }}</td><td class="r">{{ t.interviews }}</td><td class="r">{{ t.selected }}</td>
                      <td><span class="chip" [class.chip--brand]="t.status === 'Most hired'" [class.chip--warn]="t.status === 'Short supply'" [class.chip--good]="t.status === 'Balanced'">{{ t.status }}</span></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>

        <div class="split">
          <section class="card">
            <div class="card__head"><h2 class="h2">Clients</h2><span class="tiny">Interviews and hires</span></div>
            @if (d.clients.length) {
              <ul class="clients">
                @for (c of d.clients.slice(0, 6); track c.client; let first = $first) {
                  <li>
                    <span class="logo" aria-hidden="true">{{ c.client.charAt(0) }}</span>
                    <div class="grow">
                      <div class="row row--between"><span class="strong">{{ c.client }}@if (first && c.selected > 0) { <span class="chip chip--sm">Most hires</span>}</span><span class="num tiny nowrap">{{ c.interviews }} interview{{ c.interviews === 1 ? '' : 's' }} · <b>{{ c.selected }} hired</b> · {{ c.conversion }}%</span></div>
                      <div class="cbar" role="img" [attr.aria-label]="c.interviews + ' interviews, ' + c.selected + ' hired'"><span class="cbar__i" [style.width.%]="clientPct(c.interviews)"><span class="cbar__h" [style.width.%]="c.interviews ? 100 * c.selected / c.interviews : 0"></span></span></div>
                      <div class="tiny">{{ c.topStack || '–' }}</div>
                    </div>
                  </li>
                }
              </ul>
            } @else { <tp-empty icon="building" title="No client activity in this period" /> }
          </section>
          <section class="card">
            <div class="card__head"><h2 class="h2">Availability</h2><span class="tiny">Free hours / week</span></div>
            <tp-donut [slices]="availabilitySlices()" centerLabel="profiles" [size]="160" />
          </section>
        </div>
      } @else {
        <tp-loading [height]="520" />
      }
    </div>
  `,
  styles: [`
    @media (max-width: 560px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px !important; } }
    .sums { display: flex; flex-wrap: wrap; gap: 6px 20px; margin: 0 0 8px; font: 500 13px var(--font-ui); color: var(--muted); }
    .sums span, .legend span { display: inline-flex; align-items: center; gap: 7px; }
    .sums i, .legend i { width: 10px; height: 10px; border-radius: 3px; }
    .sums b { color: var(--head); font-size: 15px; }
    .legend { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-bottom: 10px; font: 500 12px var(--font-ui); color: var(--muted); }
    .gap { list-style: none; margin: 0; padding: 0; }
    .gap li { display: grid; grid-template-columns: minmax(130px, 0.9fr) minmax(0, 2fr) 104px; align-items: center; gap: 14px; padding: 10px 0; border-top: 1px solid var(--hair); }
    .gap__name { display: grid; line-height: 1.3; min-width: 0; }
    .gap__bars { display: grid; gap: 4px; }
    .gap__bar { display: block; height: 8px; border-radius: 4px; min-width: 3px; }
    .gap li .chip { justify-self: end; white-space: nowrap; }
    @media (max-width: 640px) { .gap li { grid-template-columns: minmax(0, 1fr) auto; } .gap__bars { grid-column: 1 / -1; order: 3; } }
    .cbar { height: 8px; border-radius: 4px; background: var(--surface-3); margin: 6px 0 4px; overflow: hidden; }
    .cbar__i { display: block; height: 100%; background: var(--c1); border-radius: 4px; opacity: 0.55; }
    .cbar__h { display: block; height: 100%; background: var(--c2); border-radius: 4px; }
    .clients { list-style: none; margin: 0; padding: 0; }
    .clients li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--hair); }
    .logo { flex: 0 0 auto; width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; border-radius: 8px; background: var(--surface-3); font: 700 13px var(--font-ui); color: var(--head); }
    :host-context([data-theme='ff55']) .logo { border-radius: 0; }
  `],
})
export class SalesDashboardComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly live = onLiveChange('any', () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly periods: { key: Period; label: string }[] = [{ key: '30d', label: '30 days' }, { key: '90d', label: 'Quarter' }, { key: '12m', label: 'Year' }];
  readonly period = signal<Period>('30d');
  readonly techView = signal<'chart' | 'table'>('chart');
  readonly data = signal<Dashboard | null>(null);

  readonly periodLabel = computed(() => ({ '30d': 'Last 30 days', '90d': 'Last 90 days', '12m': 'Last 12 months' })[this.period()]);
  readonly trendLabels = computed(() => this.data()?.trend.map(t => t.label) ?? []);
  readonly trendSeries = computed<ChartSeries[]>(() => [
    { name: 'Scheduled', color: 'var(--c4)', values: this.seriesOf('scheduled') },
    { name: 'Appeared', color: 'var(--c1)', values: this.seriesOf('appeared') },
    { name: 'Hired', color: 'var(--c2)', values: this.seriesOf('selected') },
  ]);
  readonly techTop = computed(() => (this.data()?.techStack ?? []).slice(0, 8));
  readonly availabilitySlices = computed<DonutSlice[]>(() => {
    const colors = ['var(--c4)', 'var(--c3)', 'var(--c1)', 'var(--c2)'];
    return (this.data()?.availability ?? []).map((b, i) => ({ label: b.label, value: b.count, color: colors[i % colors.length]! }));
  });

  ngOnInit() { this.load(); }

  setPeriod(p: Period) { this.period.set(p); this.load(); }

  readonly round = Math.round;
  total(key: 'scheduled' | 'appeared' | 'selected') { return this.seriesOf(key).reduce((a, b) => a + b, 0); }
  private readonly techMax = computed(() => Math.max(1, ...this.techTop().flatMap(t => [t.demand, t.supply])));
  techPct(n: number) { return Math.max(n ? 4 : 0, Math.round(100 * n / this.techMax())); }
  private readonly clientMax = computed(() => Math.max(1, ...(this.data()?.clients ?? []).map(c => c.interviews)));
  clientPct(n: number) { return Math.max(n ? 6 : 0, Math.round(100 * n / this.clientMax())); }

  seriesOf(key: 'scheduled' | 'appeared' | 'selected') { return this.data()?.trend.map(t => t[key]) ?? []; }

  /** Second half of the period against the first half. The latest week is only part-way through, so it is never compared on its own. */
  deltaOf(key: 'scheduled' | 'appeared' | 'selected'): number | null {
    const v = this.seriesOf(key);
    if (v.length < 4) return null;
    const mid = Math.floor(v.length / 2);
    const first = v.slice(0, mid).reduce((a, b) => a + b, 0);
    const second = v.slice(mid).reduce((a, b) => a + b, 0);
    // A change from 1 to 2 is "+100%" but means nothing; only show it once there is something to compare.
    return first < 3 ? null : Math.round(((second - first) / first) * 100);
  }

  load() {
    this.data.set(null);
    this.api.dashboard(this.period()).subscribe({ next: d => this.data.set(d), error: e => this.ui.fail(this.ui.errorText(e)) });
  }
}
