import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { initials, today } from '../../core/format';
import { CountRow, Report, label } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, KpiComponent, LoadingComponent, PageHeaderComponent, saveBlob } from '../../shared/ui';

type Period = '30d' | '90d' | '12m';
type Kind = 'pool' | 'pipeline' | 'interviews';

/** Operational numbers that don't belong on the dashboard: reasons, time without a project, no-shows, exports. */
@Component({
    selector: 'tp-reports',
    imports: [RouterLink, PageHeaderComponent, KpiComponent, LoadingComponent, IconComponent, EmptyComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="Reports">
        <div class="seg" role="group" aria-label="Period">
          @for (p of periods; track p.key) {<button type="button" [attr.aria-pressed]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>}
        </div>
      </tp-page-header>

      @if (data(); as d) {
        <div class="grid grid--stretch" style="--min: 150px; gap: 16px">
          <tp-kpi label="Attended" [value]="d.appeared" [progress]="100 - d.noShowRate" [note]="(100 - d.noShowRate) + '% turned up'" />
          <tp-kpi label="Selected" [value]="d.selected" tone="good" [note]="d.appeared ? pct(d.selected, d.appeared) + '% of those who attended' : ''" [progress]="pct(d.selected, d.appeared)" />
          <tp-kpi label="No-shows" [value]="d.noShows" [tone]="d.noShowRate >= 15 ? 'warn' : ''" [note]="d.noShowRate + '% of interviews'" />
          <tp-kpi label="Days to select" [value]="d.avgDaysToSelect" note="Posted to selected, average" />
        </div>

        <div class="grid grid--stretch" style="--min: 420px; gap: 16px">
          @for (b of breakdowns(d); track b.title) {
            <section class="card">
              <div class="card__head"><h2 class="h2">{{ b.title }}</h2><span class="tiny num">{{ sum(b.rows) }}</span></div>
              @if (b.rows.length) {
                <ul class="bars">
                  @for (r of b.rows; track r.label) {
                    <li><span class="bars__l">{{ label(r.label) }}</span><span class="bars__t"><span [style.width.%]="r.count / max(b.rows) * 100"></span></span><b class="num">{{ r.count }}</b></li>
                  }
                </ul>
              } @else { <p class="small" style="margin:0">{{ b.empty }}</p> }
            </section>
          }
        </div>

        <div class="split">
          <section class="card">
            <div class="card__head"><h2 class="h2">Longest available</h2><a class="btn btn--plain btn--sm" routerLink="/sales/pool">Talent pool</a></div>
            <ul class="people">
              @for (p of d.longestAvailable; track p.profileId) {
                <li><span class="avatar avatar--sm" style="background: var(--tint)">{{ initials(p.name) }}</span>
                  <div class="grow"><div class="strong">{{ p.name }}</div><div class="tiny">{{ p.title ?? 'Candidate' }} · {{ p.freeHours }} h free</div></div>
                  <span class="chip num" [class.chip--warn]="p.days >= 30">{{ p.days }} days</span></li>
              } @empty { <li class="small">Everyone is on a project.</li> }
            </ul>
          </section>
          <section class="card">
            <div class="card__head"><h2 class="h2">Free within 30 days</h2></div>
            <ul class="people">
              @for (p of d.availableSoon; track p.profileId) {
                <li><span class="avatar avatar--sm" style="background: var(--tint)">{{ initials(p.name) }}</span>
                  <div class="grow"><div class="strong">{{ p.name }}</div><div class="tiny">{{ p.currentProject ?? p.title ?? 'Candidate' }} · ends {{ p.endDate }}</div></div>
                  <span class="chip chip--tint num">{{ p.daysLeft }} days</span></li>
              } @empty { <li class="small">No project end dates in the next 30 days.</li> }
            </ul>
          </section>
        </div>

        <section class="card">
          <div class="card__head"><h2 class="h2">Exports</h2><span class="tiny">Opens in Excel</span></div>
          <div class="exports">
            @for (x of exports; track x.kind) {
              <button type="button" class="export" [disabled]="busy() === x.kind" (click)="download(x.kind)">
                <tp-icon name="download" [size]="18" /><b>{{ x.title }}</b><span>{{ x.text }}</span>
              </button>
            }
          </div>
        </section>
      } @else if (failed()) {
        <div class="card"><tp-empty icon="chart" title="Couldn't load reports" text="Try again in a moment." /></div>
      } @else { <tp-loading [height]="360" /> }
    </div>
  `,
    styles: [`
    .bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .bars li { display: grid; grid-template-columns: minmax(110px, 40%) 1fr 32px; align-items: center; gap: 10px; font: 500 13px var(--font-ui); }
    .bars__l { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bars__t { height: 8px; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
    .bars__t span { display: block; height: 100%; background: var(--c1); border-radius: inherit; }
    .bars b { text-align: right; color: var(--ink); }
    .people { list-style: none; margin: 0; padding: 0; }
    .people li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--hair); }
    .people li:first-child { border-top: none; padding-top: 0; }
    .exports { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .export { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 14px 16px; border: 1px solid var(--hair); border-radius: var(--r-control); background: var(--surface); text-align: left; cursor: pointer; color: var(--link); }
    .export:hover { background: var(--surface-2); }
    .export b { font: 600 15px/1.3 var(--font-ui); color: var(--ink); margin-top: 4px; }
    .export span { font: 400 13px/1.4 var(--font-ui); color: var(--muted); }
  `]
})
export class ReportsComponent implements OnInit {
  private readonly live = onLiveChange(['interviews', 'requirements', 'profiles'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly periods: { key: Period; label: string }[] = [{ key: '30d', label: '30 days' }, { key: '90d', label: '90 days' }, { key: '12m', label: '12 months' }];
  readonly period = signal<Period>('90d');
  readonly data = signal<Report | null>(null);
  readonly failed = signal(false);
  readonly busy = signal<Kind | null>(null);
  readonly label = label;
  readonly initials = initials;
  readonly exports: { kind: Kind; title: string; text: string }[] = [
    { kind: 'pool', title: 'Talent pool', text: 'Everyone active: skills, hours, project, availability' },
    { kind: 'pipeline', title: 'Pipeline', text: 'Each person on each requirement and their stage' },
    { kind: 'interviews', title: 'Interviews', text: 'Every interview in the period with attendance and result' },
  ];

  ngOnInit() { this.load(); }

  setPeriod(p: Period) { this.period.set(p); this.data.set(null); this.load(); }

  load() {
    this.failed.set(false);
    this.api.report(this.period()).subscribe({ next: d => this.data.set(d), error: e => { this.failed.set(true); this.ui.fail(this.ui.errorText(e)); } });
  }

  breakdowns(d: Report) {
    return [
      { title: 'Why people weren\'t selected', rows: d.rejectionReasons, empty: 'No rejections in this period.' },
      { title: 'Why invites were declined', rows: d.declineReasons, empty: 'No declined invites.' },
      { title: 'How requirements closed', rows: d.closedReasons, empty: 'Nothing closed in this period.' },
      { title: 'Repeat no-shows', rows: d.repeatNoShows, empty: 'Nobody has missed more than one interview.' },
    ];
  }

  download(kind: Kind) {
    this.busy.set(kind);
    this.api.export(kind, this.period()).subscribe({
      next: b => { this.busy.set(null); saveBlob(b, `${kind}-${today()}.csv`); },
      error: e => { this.busy.set(null); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  sum(rows: CountRow[]) { return rows.reduce((n, r) => n + r.count, 0); }
  max(rows: CountRow[]) { return Math.max(1, ...rows.map(r => r.count)); }
  pct(a: number, b: number) { return Math.round((100 * a) / Math.max(1, b)); }
}
