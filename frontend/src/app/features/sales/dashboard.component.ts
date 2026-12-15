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
          <tp-kpi label="Interviews" icon="calendar" [value]="d.kpis.interviewsScheduled" [spark]="seriesOf('scheduled')" sparkColor="var(--c4)" [delta]="deltaOf('scheduled')" />
          <tp-kpi label="Appeared" icon="check-circle" [value]="d.kpis.interviewsAppeared" [spark]="seriesOf('appeared')" [delta]="deltaOf('appeared')" [note]="d.kpis.showRate + '% show rate'" tone="good" />
          <tp-kpi label="Hired" icon="sparkle" [value]="d.kpis.selected" [spark]="seriesOf('selected')" sparkColor="var(--c2)" [delta]="deltaOf('selected')" [note]="d.kpis.selectionRate + '% of appeared'" tone="good" />
          <tp-kpi label="Open requirements" icon="briefcase" [value]="d.kpis.openRequirements" [note]="d.kpis.avgDaysToShortlist + ' days to shortlist'" />
          <tp-kpi label="Profiles" icon="users" [value]="d.kpis.registeredProfiles" [note]="d.kpis.availableProfiles + ' available full-time'" />
        </div>

        <div class="split">
          <section class="card">
            <div class="card__head"><h2 class="h2">Interviews</h2><span class="tiny">{{ periodLabel() }}</span></div>
            @if (d.trend.length) {
              <!-- Weekly bars: interviews are a handful a week, and a smoothed line over mostly-zero weeks suggests trends that aren't there. -->
              <tp-bar-chart [labels]="trendLabels()" [series]="trendSeries()" [height]="280" />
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
            <tp-bar-chart [labels]="techLabels()" [series]="techSeries()" [height]="260" />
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
              @if (d.clients.length >= 4) {<tp-bar-chart [labels]="clientLabels()" [series]="clientSeries()" [height]="250" />}
              <ul class="clients">
                @for (c of d.clients.slice(0, 4); track c.client; let first = $first) {
                  <li>
                    <span class="logo" aria-hidden="true">{{ c.client.charAt(0) }}</span>
                    <div class="grow"><div class="strong">{{ c.client }}</div><div class="tiny">{{ c.topStack || '–' }}</div></div>
                    @if (first && c.selected > 0) {<span class="chip">Most hires</span>}
                    <span class="num strong" style="white-space:nowrap">{{ c.selected }} hired</span>
                    <span class="num tiny" style="width: 44px; text-align: right">{{ c.conversion }}%</span>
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
  readonly techLabels = computed(() => this.techTop().map(t => t.skill));
  readonly techSeries = computed<ChartSeries[]>(() => [
    { name: 'Open asks', color: 'var(--c1)', values: this.techTop().map(t => t.demand) },
    { name: 'Profiles', color: 'var(--c4)', values: this.techTop().map(t => t.supply) },
    { name: 'Hired', color: 'var(--c2)', values: this.techTop().map(t => t.selected) },
  ]);
  readonly clientTop = computed(() => (this.data()?.clients ?? []).slice(0, 6));
  readonly clientLabels = computed(() => this.clientTop().map(c => c.client.split(/[ ,]/)[0]!));
  readonly clientSeries = computed<ChartSeries[]>(() => [
    { name: 'Interviews', color: 'var(--c1)', values: this.clientTop().map(c => c.interviews) },
    { name: 'Hired', color: 'var(--c2)', values: this.clientTop().map(c => c.selected) },
  ]);
  readonly availabilitySlices = computed<DonutSlice[]>(() => {
    const colors = ['var(--c4)', 'var(--c3)', 'var(--c1)', 'var(--c2)'];
    return (this.data()?.availability ?? []).map((b, i) => ({ label: b.label, value: b.count, color: colors[i % colors.length]! }));
  });

  ngOnInit() { this.load(); }

  setPeriod(p: Period) { this.period.set(p); this.load(); }

  seriesOf(key: 'scheduled' | 'appeared' | 'selected') { return this.data()?.trend.map(t => t[key]) ?? []; }

  /** Change of the last bucket against the one before it. */
  deltaOf(key: 'scheduled' | 'appeared' | 'selected'): number | null {
    const v = this.seriesOf(key);
    // A change from 1 to 2 is "+100%" but means nothing; only show it once there is something to compare.
    if (v.length < 2 || (v[v.length - 2] ?? 0) < 3) return null;
    return Math.round(((v[v.length - 1]! - v[v.length - 2]!) / v[v.length - 2]!) * 100);
  }

  load() {
    this.data.set(null);
    this.api.dashboard(this.period()).subscribe({ next: d => this.data.set(d), error: e => this.ui.fail(this.ui.errorText(e)) });
  }
}
