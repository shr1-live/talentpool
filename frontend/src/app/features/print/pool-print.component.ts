import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { availabilityBadge } from '../../core/format';
import { PoolEntry } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { IconComponent, LoadingComponent } from '../../shared/ui';
import { PRINT_STYLES } from './print';

/** The talent pool as a printable list, with the same filters the pool page had. */
@Component({
  selector: 'tp-pool-print',
  standalone: true,
  imports: [IconComponent, LoadingComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <button type="button" class="btn btn--ghost" (click)="back()"><tp-icon name="chevron-right" [size]="16" style="transform: rotate(180deg)" />Back</button>
      <button type="button" class="btn btn--primary" [disabled]="!rows()" (click)="print()"><tp-icon name="download" [size]="16" />Save as PDF</button>
    </div>
    @if (rows(); as list) {
      <article class="sheet sheet--wide">
        <h1>Talent pool</h1>
        <div class="sub">{{ list.length }} people@if (filters) { · {{ filters }}}</div>
        <table style="margin-top: 18px">
          <thead><tr><th>Name</th><th>Title</th><th>Yrs</th><th>Skills</th><th>Project</th><th>Free</th><th>Availability</th></tr></thead>
          <tbody>
            @for (p of list; track p.profileId) {
              <tr>
                <td><b>{{ p.name }}</b></td><td>{{ p.title ?? '' }}</td><td>{{ p.yearsExperience }}</td>
                <td>{{ p.skills.slice(0, 6).join(', ') }}</td><td>{{ p.currentProject ?? '–' }}</td><td>{{ p.freeHours }} h</td>
                <td>{{ badge(p)?.text ?? '' }}@if (p.noShows) {<span style="color:#a33"> · {{ p.noShows }} no-show</span>}</td>
              </tr>
            }
          </tbody>
        </table>
        <div class="foot"><span>55 TalentPool · internal</span><span>Generated {{ now }}</span></div>
      </article>
    } @else { <div class="sheet"><tp-loading [height]="400" /></div> }
  `,
  styles: [PRINT_STYLES, `.sheet--wide { max-width: 1040px; } @page { size: A4 landscape; margin: 12mm; }`],
})
export class PoolPrintComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  private auth = inject(AuthService);
  readonly rows = signal<PoolEntry[] | null>(null);
  readonly badge = availabilityBadge;
  readonly now = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  filters = '';

  ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    const f = { q: q.get('q') ?? undefined, skill: q.get('skill') ?? undefined, minFreeHours: Number(q.get('free')) || undefined, availableSoon: q.get('soon') === '1' };
    this.filters = [f.skill, f.q && `"${f.q}"`, f.minFreeHours && `${f.minFreeHours} h+ free`, f.availableSoon && 'free within 30 days'].filter(Boolean).join(' · ');
    document.title = 'Talent pool';
    this.api.pool(f).subscribe({ next: l => this.rows.set(l), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  print() { window.print(); }
  back() { if (history.length > 1) this.location.back(); else location.assign(this.auth.homeFor(this.auth.role())); }
}
