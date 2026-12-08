import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { ago, initials } from '../../core/format';
import { PoolEntry } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent, SwitchComponent } from '../../shared/ui';

@Component({
  selector: 'tp-pool',
  standalone: true,
  imports: [FormsModule, PageHeaderComponent, SwitchComponent, LoadingComponent, IconComponent, EmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Talent pool" />

      <div class="card card--tight">
        <div class="row" style="gap: 12px 24px">
          <span class="input-icon grow" style="flex-basis: 320px">
            <tp-icon name="search" [size]="17" />
            <input class="input" type="search" [(ngModel)]="q" (ngModelChange)="debounced()" placeholder="Search people or skills" aria-label="Search people or skills">
          </span>
          <div><tp-switch label="Only 20 h+ free" [(checked)]="freeOnly" (changed)="load()" [compact]="true" /></div>
        </div>
        <div class="row" role="group" aria-label="Filter by tech stack" style="gap: 6px">
          @for (t of stacks; track t) {<button type="button" class="pill" [attr.aria-pressed]="tech() === t" (click)="tech.set(t); load()">{{ t }}</button>}
        </div>
      </div>

      <section class="card card--flush">
        <div class="card__head" style="padding: 16px 20px"><span class="strong">{{ list()?.length ?? 0 }} people</span></div>
        @if (list(); as rows) {
          @if (rows.length) {
            <div class="scroll-x">
              <table class="table">
                <thead><tr><th>Person</th><th>Skills</th><th>Current project</th><th style="width: 170px">Bandwidth</th></tr></thead>
                <tbody>
                  @for (p of rows; track p.profileId) {
                    <tr>
                      <td><div class="row row--nowrap" style="gap: 12px"><span class="avatar avatar--sm" [style.background]="p.avatarHue">{{ initials(p.name) }}</span>
                        <div><div class="strong">{{ p.name }}</div><div class="tiny">{{ p.title ?? 'Candidate' }} · {{ p.yearsExperience }} yrs · {{ ago(p.updatedAt) }}</div></div></div></td>
                      <td><div class="chips" style="min-width: 240px">
                        @for (s of p.skills.slice(0, 5); track s) {<span class="chip" [class.chip--tint]="tech() !== 'All' && s.toLowerCase() === tech().toLowerCase()">{{ s }}</span>}
                        @if (p.skills.length > 5) {<span class="chip">+{{ p.skills.length - 5 }}</span>}
                        @for (s of p.learning.slice(0, 2); track s) {<span class="chip chip--learn">{{ s }}</span>}
                      </div></td>
                      <td class="small">{{ p.currentProject ?? 'Available' }}</td>
                      <td><div class="stack" style="--gap: 6px"><div class="row row--between"><span class="tiny">{{ p.hoursBooked }} h booked</span><span class="tiny strong" [style.color]="p.freeHours >= 16 ? 'var(--good)' : 'var(--warn)'">{{ p.freeHours }} h free</span></div>
                        <div class="track"><span [style.width.%]="p.hoursBooked / 40 * 100"></span></div></div></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <tp-empty icon="search" title="Nobody matches" text="Try another skill or turn off the free-hours filter." />
          }
        } @else { <div style="padding: 20px"><tp-loading /></div> }
      </section>
    </div>
  `,
})
export class PoolComponent implements OnInit {
  private readonly live = onLiveChange(['profiles'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly stacks = ['All', 'Angular', 'React', '.NET Core', 'Java', 'Node.js', 'Python', 'Azure', 'Kubernetes', 'SQL Server'];
  readonly tech = signal('All');
  readonly list = signal<PoolEntry[] | null>(null);
  readonly ago = ago;
  readonly initials = initials;
  q = '';
  freeOnly = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit() { this.load(); }

  debounced() { clearTimeout(this.timer); this.timer = setTimeout(() => this.load(), 300); }

  load() {
    this.api.pool({ q: this.q.trim(), skill: this.tech() === 'All' ? undefined : this.tech(), minFreeHours: this.freeOnly ? 20 : undefined })
      .subscribe({ next: l => this.list.set(l), error: e => this.ui.fail(this.ui.errorText(e)) });
  }
}
