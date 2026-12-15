import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { Team } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, KpiComponent, LoadingComponent, PageHeaderComponent } from '../../shared/ui';

type Period = '30d' | '90d' | '12m';

/** Team lead and manager view: how each Sales person is doing, and how every candidate is moving through interviews. */
@Component({
  selector: 'tp-team',
  standalone: true,
  imports: [DatePipe, PageHeaderComponent, KpiComponent, LoadingComponent, EmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Team" subtitle="Who is posting, interviewing and closing, and how each candidate is doing.">
        <div class="seg" role="group" aria-label="Period">
          @for (p of periods; track p.key) {<button type="button" [attr.aria-pressed]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>}
        </div>
      </tp-page-header>

      @if (data(); as d) {
        <div class="grid grid--stretch kpis" style="--min: 180px; gap: 16px">
          <tp-kpi label="Team members" icon="users" [value]="d.totals.members" />
          <tp-kpi label="Open requirements" icon="briefcase" [value]="d.totals.openRequirements" />
          <tp-kpi label="Interviews held" icon="calendar" [value]="d.totals.interviewsInPeriod" />
          <tp-kpi label="Selected" icon="check-circle" [value]="d.totals.selections" [note]="d.totals.selectionRate === null ? '' : d.totals.selectionRate + '% of appeared'" tone="good" />
          <tp-kpi label="No-shows" icon="clock" [value]="d.totals.noShows" />
        </div>

        <section class="card">
          <div class="card__head"><h2 class="h2">Sales team</h2><span class="tiny">{{ periodLabel() }}</span></div>
          @if (d.members.length) {
            <div class="scroll-x" style="margin: 0 -24px -24px">
              <table class="table">
                <thead><tr><th>Person</th><th class="r">Requirements</th><th class="r">Open</th><th class="r">Shortlisted</th><th class="r">Interviews</th><th class="r">Selected</th><th class="r">Joined</th><th class="r">Days to shortlist</th><th>Last active</th></tr></thead>
                <tbody>
                  @for (m of d.members; track m.id) {
                    <tr>
                      <td><div class="strong">{{ m.fullName }}</div><div class="tiny">{{ m.title ?? '' }}{{ m.title ? ' · ' : '' }}{{ roleLabel(m.role) }}</div></td>
                      <td class="r num">{{ m.requirements }}</td><td class="r num">{{ m.openRequirements }}</td><td class="r num">{{ m.shortlisted }}</td>
                      <td class="r num">{{ m.interviews }}</td><td class="r num">{{ m.selected }}</td><td class="r num">{{ m.joined }}</td>
                      <td class="r num">{{ m.avgDaysToShortlist ?? '–' }}</td>
                      <td class="tiny">{{ m.lastActivity ? (m.lastActivity | date: 'd MMM') : 'No activity yet' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else { <tp-empty icon="users" title="No Sales people yet" /> }
        </section>

        <section class="card">
          <div class="card__head"><h2 class="h2">Candidate interview tracker</h2><span class="tiny">All time</span></div>
          @if (d.candidates.length) {
            <div class="scroll-x" style="margin: 0 -24px -24px">
              <table class="table">
                <thead><tr><th>Candidate</th><th class="r">Interviews</th><th class="r">Appeared</th><th class="r">No-show</th><th class="r">Selected</th><th class="r">Not selected</th><th class="r">In progress</th><th class="r">Furthest round</th><th class="r">Tech</th><th class="r">Comm.</th><th>Last interview</th></tr></thead>
                <tbody>
                  @for (c of d.candidates; track c.id) {
                    <tr>
                      <td><div class="strong">{{ c.fullName }}</div><div class="tiny">{{ c.title ?? '' }}</div></td>
                      <td class="r num">{{ c.interviews }}</td><td class="r num">{{ c.appeared }}</td><td class="r num">{{ c.noShows }}</td>
                      <td class="r num">{{ c.selected }}</td><td class="r num">{{ c.rejected }}</td><td class="r num">{{ c.inProgress }}</td>
                      <td class="r num">{{ c.rounds || '–' }}</td><td class="r num">{{ c.avgTech ?? '–' }}</td><td class="r num">{{ c.avgComm ?? '–' }}</td>
                      <td class="tiny">{{ c.lastInterview ? (c.lastInterview | date: 'd MMM y') : '–' }}@if (c.lastOutcome && c.lastOutcome !== 'pending') {<span> · {{ outcomeLabel(c.lastOutcome) }}</span>}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else { <tp-empty icon="calendar" title="No interviews yet" /> }
        </section>
      } @else {
        <tp-loading [height]="520" />
      }
    </div>
  `,
  styles: [`@media (max-width: 560px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px !important; } }`],
})
export class TeamComponent implements OnInit {
  private readonly live = onLiveChange('any', () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly periods: { key: Period; label: string }[] = [{ key: '30d', label: '30 days' }, { key: '90d', label: 'Quarter' }, { key: '12m', label: 'Year' }];
  readonly period = signal<Period>('90d');
  readonly data = signal<Team | null>(null);
  readonly periodLabel = computed(() => ({ '30d': 'Last 30 days', '90d': 'Last 90 days', '12m': 'Last 12 months' })[this.period()]);

  ngOnInit() { this.load(); }
  setPeriod(p: Period) { this.period.set(p); this.load(); }
  roleLabel(r: string) { return r === 'manager' ? 'Manager' : r === 'admin' ? 'Admin' : 'Sales'; }
  outcomeLabel(o: string) { return ({ selected: 'Selected', rejected: 'Not selected', on_hold: 'On hold', next_round: 'Next round' } as Record<string, string>)[o] ?? o; }
  load() { this.api.team(this.period()).subscribe({ next: d => this.data.set(d), error: e => this.ui.fail(this.ui.errorText(e)) }); }
}
