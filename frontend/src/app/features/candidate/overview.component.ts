import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { availability, dateOnly, dateTime } from '../../core/format';
import { CandidateOverview } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { BarChartComponent, BarRowComponent, ChartSeries, EmptyComponent, IconComponent, KpiComponent, LoadingComponent, PageHeaderComponent, SwitchComponent } from '../../shared/ui';

@Component({
  selector: 'tp-candidate-overview',
  standalone: true,
  imports: [RouterLink, BarChartComponent, PageHeaderComponent, KpiComponent, BarRowComponent, SwitchComponent, LoadingComponent, IconComponent, EmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header [title]="'Hi, ' + firstName()">
        <a class="btn btn--primary" routerLink="/candidate/profile"><tp-icon name="user" [size]="16" />Update profile</a>
      </tp-page-header>

      @if (data(); as d) {
        <div class="grid grid--stretch kpis" style="--min: 190px; gap: 16px">
          <tp-kpi label="Profile strength" icon="sparkle" [value]="d.profileStrength + '%'" [note]="strengthTip()" [tone]="d.profileStrength >= 90 ? 'good' : 'warn'" />
          <tp-kpi label="Matches, 30 days" icon="target" [value]="d.matchesLast30Days" note="Ranked in the top 3" />
          <tp-kpi label="Interviews appeared" icon="calendar" [value]="d.interviewsAppeared" note="All time" />
          <tp-kpi label="Selected" icon="check-circle" [value]="d.selected" [note]="d.interviewsAppeared ? round(100 * d.selected / d.interviewsAppeared) + '% success rate' : 'No interviews yet'" tone="good" />
          <tp-kpi label="Free hours / week" icon="hours" [value]="d.freeHours + ' h'" [note]="availability(d.freeHours, d.openToWork)" [tone]="d.freeHours >= 16 ? 'good' : 'warn'" />
        </div>

        <div class="split">
          <div class="stack" style="--gap: 20px">
            <section class="card">
              <div class="card__head"><h2 class="h2">Matches</h2><span class="tiny">Last 6 months</span></div>
              <tp-bar-chart [labels]="monthLabels()" [series]="monthSeries()" [height]="220" [legend]="false" />
            </section>

            <section class="card">
              <div class="card__head"><h2 class="h2">Your interview journey</h2><span class="tiny">All time</span></div>
              <div class="journey">
                @for (j of journey(); track j.label) {<div class="journey__cell"><b class="num">{{ j.value }}</b><span>{{ j.label }}</span></div>}
              </div>
            </section>

            <section class="card card--flush">
              <div class="card__head" style="padding: 20px 24px 12px"><h2 class="h2">Interview history</h2></div>
              @if (d.history.length) {
                <div class="scroll-x">
                  <table class="table">
                    <thead><tr><th>Date</th><th>Role</th><th>Client</th><th>Outcome</th></tr></thead>
                    <tbody>
                      @for (h of d.history; track $index) {
                        <tr><td class="num">{{ dateOnly(h.date) }}</td><td class="strong">{{ h.role }}</td><td>{{ h.client ?? '–' }}</td>
                          <td><span class="chip" [class.chip--good]="h.outcome === 'selected'" [class.chip--warn]="h.attendance === 'no_show'">{{ outcomeText(h.attendance, h.outcome) }}</span></td></tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <tp-empty icon="calendar" title="No interviews yet" text="Your past interviews and outcomes will show here." />
              }
            </section>
          </div>

          <div class="stack" style="--gap: 20px">
            <section class="card">
              <div class="card__head"><h2 class="h2">Next interview</h2><a class="btn btn--plain btn--sm" routerLink="/candidate/interviews">All<tp-icon name="chevron-right" [size]="14" /></a></div>
              @if (d.nextInterview; as v) {
                <div class="next">
                  <div class="next__date"><span>{{ month(v.startsAt) }}</span><b>{{ day(v.startsAt) }}</b></div>
                  <div class="stack" style="--gap: 4px; min-width: 0">
                    <span class="strong">{{ v.requirementTitle }}</span>
                    <span class="small">{{ dateTime(v.startsAt) }} · {{ v.mode === 'group' ? 'Group' : 'One-to-one' }}</span>
                    <span class="chip" style="align-self: flex-start" [class.chip--warn]="v.status === 'rescheduled'" [class.chip--good]="v.status !== 'rescheduled'">{{ v.status === 'rescheduled' ? 'Rescheduled' : 'Confirmed' }}</span>
                  </div>
                </div>
                @if (v.previousStartsAt) {<p class="notice notice--warn"><tp-icon name="clock" [size]="16" />Moved from {{ dateTime(v.previousStartsAt) }}</p>}
              } @else {
                <p class="help">Nothing scheduled yet.</p>
              }
            </section>

            <section class="card">
              <h2 class="h2">Bandwidth</h2>
              <div class="bw"><span class="bw__num">{{ d.freeHours }}<small> h free</small></span><span class="small">of 40 h / week</span></div>
              <div class="track track--lg" style="background: var(--good-bg)" aria-hidden="true"><span [style.width.%]="(40 - d.freeHours) / 40 * 100"></span></div>
              <tp-switch label="Open to new projects" help="Turn off to pause matching" [checked]="d.openToWork" (changed)="setOpen($event)" />
            </section>

            <section class="card">
              <div class="card__head"><h2 class="h2">Skill demand</h2><span class="tiny">Open requirements</span></div>
              @for (s of demand(); track s.skill) {
                <tp-bar-row [label]="s.skill" [value]="s.openRequirements" [ratio]="s.openRequirements / maxDemand()" />
              } @empty { <p class="help">None of your skills are asked for in open requirements right now. Adding skills you're learning helps.</p> }
            </section>
          </div>
        </div>
      } @else {
        <tp-loading [height]="420" />
      }
    </div>
  `,
  styles: [`
    .journey { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 12px; }
    .journey__cell { border: 1px solid var(--hair); border-radius: var(--radius-sm, 8px); padding: 12px; display: flex; flex-direction: column; gap: 2px; }
    .journey__cell b { font: 700 22px var(--font); color: var(--text); }
    .journey__cell span { font-size: 12px; color: var(--text-2); }
    @media (max-width: 560px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px !important; } }
    .next { display: flex; gap: 14px; align-items: flex-start; }
    .next__date { flex: 0 0 auto; width: 56px; display: flex; flex-direction: column; align-items: center; padding: 8px 0; border-radius: var(--r-control); background: var(--tint); color: var(--link); }
    .next__date span { font: 700 11px/1 var(--font-ui); text-transform: uppercase; letter-spacing: .08em; }
    .next__date b { font: 700 24px/1.1 var(--font); }
    .bw { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .bw__num { font: 600 28px/1 var(--font); color: var(--head); letter-spacing: -0.02em; }
    .bw__num small { font: 500 14px var(--font-ui); color: var(--muted); letter-spacing: 0; }
  `],
})
export class CandidateOverviewComponent implements OnInit {
  private readonly live = onLiveChange('any', () => this.load());
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private ui = inject(UiService);
  readonly data = signal<CandidateOverview | null>(null);
  readonly firstName = computed(() => (this.auth.profile()?.fullName ?? '').split(' ')[0]);
  /** Says what is actually missing instead of a generic hint. */
  readonly strengthTip = computed(() => {
    const p = this.auth.profile(), d = this.data();
    if (!p || !d || d.profileStrength >= 90) return 'Looks complete';
    if (!p.resumeFileName) return 'Upload your resume file';
    if (p.skills.length < 5) return 'Add more skills';
    if (!p.currentProject && p.hoursBooked > 0) return 'Add your current project';
    return 'Check your profile details';
  });
  /** Only skills that open requirements actually ask for; zeros are noise. */
  readonly demand = computed(() => (this.data()?.skillDemand ?? []).filter(s => s.openRequirements > 0));
  readonly maxDemand = computed(() => Math.max(1, ...(this.data()?.skillDemand.map(s => s.openRequirements) ?? [1])));
  readonly maxMonth = computed(() => Math.max(1, ...(this.data()?.matchesPerMonth.map(m => m.count) ?? [1])));
  readonly monthLabels = computed(() => this.data()?.matchesPerMonth.map(m => m.label) ?? []);
  readonly monthSeries = computed<ChartSeries[]>(() => [{ name: 'Matches', color: 'var(--c1)', values: this.data()?.matchesPerMonth.map(m => m.count) ?? [] }]);
  readonly trendLabel = computed(() => (this.data()?.matchesPerMonth ?? []).map(m => `${m.label}: ${m.count}`).join(', '));
  readonly dateTime = dateTime;
  readonly dateOnly = dateOnly;
  readonly availability = availability;
  readonly round = Math.round;

  /** Counts from the interview history: how many interviews, how they went, what is still open. */
  readonly journey = computed(() => {
    const h = this.data()?.history ?? [];
    const n = (f: (x: (typeof h)[number]) => boolean) => h.filter(f).length;
    return [
      { label: 'Interviews', value: h.length },
      { label: 'Appeared', value: n(x => x.attendance === 'appeared') },
      { label: 'Missed', value: n(x => x.attendance === 'no_show') },
      { label: 'Selected', value: n(x => x.outcome === 'selected') },
      { label: 'Not selected', value: n(x => x.outcome === 'rejected') },
      { label: 'In progress', value: n(x => x.outcome === 'next_round' || x.outcome === 'on_hold') },
    ];
  });

  ngOnInit() { this.load(); }

  load() { this.api.overview().subscribe({ next: d => this.data.set(d), error: e => this.ui.fail(this.ui.errorText(e)) }); }

  month(iso: string) { return new Date(iso).toLocaleDateString(undefined, { month: 'short' }); }
  day(iso: string) { return new Date(iso).getDate(); }

  setOpen(open: boolean) {
    this.api.updateProfile({ openToWork: open }).subscribe({
      next: p => { this.auth.profile.set(p); this.ui.say(open ? 'You’ll be matched to new roles again.' : 'Matching paused.'); this.load(); },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }

  outcomeText(attendance: string, outcome: string) {
    if (outcome === 'selected') return 'Selected';
    if (outcome === 'rejected') return 'Not selected';
    if (attendance === 'no_show') return 'Missed';
    if (attendance === 'appeared') return 'Awaiting feedback';
    return 'Upcoming';
  }
}
