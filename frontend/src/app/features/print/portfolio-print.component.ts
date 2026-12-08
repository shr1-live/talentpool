import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Portfolio, label } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { IconComponent, LoadingComponent } from '../../shared/ui';
import { PRINT_STYLES } from './print';

/** One-page candidate portfolio. "Save as PDF" uses the browser's print dialog, so no PDF library is needed. */
@Component({
  selector: 'tp-portfolio-print',
  standalone: true,
  imports: [IconComponent, LoadingComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <button type="button" class="btn btn--ghost" (click)="back()"><tp-icon name="chevron-right" [size]="16" style="transform: rotate(180deg)" />Back</button>
      <button type="button" class="btn btn--primary" [disabled]="!data()" (click)="print()"><tp-icon name="download" [size]="16" />Save as PDF</button>
    </div>
    @if (data(); as d) {
      <article class="sheet">
        <h1>{{ d.profile.fullName }}</h1>
        <div class="sub">{{ d.profile.title ?? 'Consultant' }} · {{ d.profile.yearsExperience }} years</div>
        <div class="meta">
          @if (d.profile.location) {<span>{{ d.profile.location }}</span>}
          <span>{{ d.profile.email }}</span>
          <span>{{ availability() }}</span>
        </div>

        <div class="facts" style="margin-top: 20px">
          <div><b>{{ d.profile.freeHours }} h</b><span>free per week</span></div>
          <div><b>{{ d.allocations.length }}</b><span>projects allocated</span></div>
          <div><b>{{ attended() }}</b><span>interviews attended</span></div>
          <div><b>{{ selected() }}</b><span>times selected</span></div>
        </div>

        <h2>Skills</h2>
        <div class="tags">
          @for (s of d.profile.skills; track s) {<span class="tag">{{ s }}</span>}
          @for (s of d.profile.learning; track s) {<span class="tag tag--learn">Learning {{ s }}</span>}
        </div>

        <h2>Current project</h2>
        @if (d.profile.currentProject) {
          <div><b>{{ d.profile.currentProject }}</b>@if (d.profile.projectRole) { · {{ d.profile.projectRole }}}</div>
          <div class="sub">{{ d.profile.hoursBooked }} h per week@if (d.profile.projectEndDate) { · ends {{ fmt(d.profile.projectEndDate) }}}</div>
        } @else { <div class="sub">Not on a project.</div> }

        @if (d.allocations.length) {
          <h2>Allocations</h2>
          <table>
            <thead><tr><th>Project</th><th>Hours</th><th>From</th><th>To</th></tr></thead>
            <tbody>@for (a of d.allocations; track a.id) {<tr><td>{{ a.project }}</td><td>{{ a.hoursPerWeek }} h/wk</td><td>{{ fmt(a.startDate) }}</td><td>{{ a.endDate ? fmt(a.endDate) : 'Ongoing' }}</td></tr>}</tbody>
          </table>
        }

        @if (d.interviews.length) {
          <h2>Interview history</h2>
          <table>
            <thead><tr><th>Date</th><th>Role</th><th>Round</th><th>Result</th>@if (internal()) {<th>Tech</th><th>Comm</th><th>Reason</th>}</tr></thead>
            <tbody>
              @for (i of d.interviews.slice(0, 12); track $index) {
                <tr>
                  <td>{{ fmt(i.date) }}</td><td>{{ i.role }}@if (i.client) {<span style="color:#777"> · {{ i.client }}</span>}</td><td>{{ i.round }}</td>
                  <td>{{ i.attendance === 'no_show' ? 'No-show' : i.outcome === 'pending' ? 'Awaiting' : label(i.outcome) }}</td>
                  @if (internal()) {<td>{{ i.techRating ?? '–' }}</td><td>{{ i.commRating ?? '–' }}</td><td>{{ label(i.outcomeReason) }}</td>}
                </tr>
              }
            </tbody>
          </table>
        }

        <div class="foot"><span>55 TalentPool · internal</span><span>Generated {{ fmt(d.generatedAt) }}</span></div>
      </article>
    } @else if (!failed()) { <div class="sheet"><tp-loading [height]="400" /></div> }
  `,
  styles: [PRINT_STYLES],
})
export class PortfolioPrintComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  private auth = inject(AuthService);
  readonly data = signal<Portfolio | null>(null);
  readonly failed = signal(false);
  readonly label = label;
  private readonly id = this.route.snapshot.paramMap.get('id') ?? 'me';
  /** Sales and admin see ratings and reasons; the candidate's own copy shows results only. */
  readonly internal = computed(() => this.id !== 'me' && this.auth.role() !== 'candidate');
  readonly attended = computed(() => this.data()?.interviews.filter(i => i.attendance === 'appeared').length ?? 0);
  readonly selected = computed(() => this.data()?.interviews.filter(i => i.outcome === 'selected').length ?? 0);
  readonly availability = computed(() => {
    const p = this.data()?.profile;
    if (!p) return '';
    if (!p.openToWork) return 'Not open to new projects';
    if (p.freeHours >= 40) return 'Available full-time';
    return p.freeHours > 0 ? `Available ${p.freeHours} h/week` : 'Fully booked';
  });

  ngOnInit() {
    const call = this.id === 'me' ? this.api.myPortfolio() : this.api.portfolio(this.id);
    call.subscribe({
      next: d => { this.data.set(d); document.title = `${d.profile.fullName} portfolio`; },
      error: e => { this.failed.set(true); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  fmt(iso: string) { return new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }
  print() { window.print(); }
  back() { if (history.length > 1) this.location.back(); else location.assign(this.auth.homeFor(this.auth.role())); }
}
