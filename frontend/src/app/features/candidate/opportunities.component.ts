import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ago, dateOnly } from '../../core/format';
import { Opportunities, Opportunity } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent, RingComponent } from '../../shared/ui';

@Component({
    selector: 'tp-opportunities',
    imports: [RouterLink, PageHeaderComponent, RingComponent, LoadingComponent, IconComponent, EmptyComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="Opportunities" />

      @if (data(); as d) {
        <div class="stack" style="--gap: 16px">
          @for (o of d.matched; track o.requirementId) {
            <article class="card opp" [class.card--accent]="!o.interested">
              <div class="opp__main">
                <tp-ring [value]="o.score" [size]="76" caption="match" />
                <div class="stack grow" style="--gap: 6px">
                  <div class="row" style="gap: 8px">
                    @if (!o.interested) {<span class="chip chip--tint"><tp-icon name="sparkle" [size]="12" />You might want to check this</span>}
                    @if (o.rank) {<span class="chip">Ranked #{{ o.rank }}</span>}
                    <span class="tiny">{{ ago(o.postedAt) }}</span>
                  </div>
                  <h2 class="h2" style="font-size: 20px">{{ o.title }}</h2>
                  <div class="meta">
                    <span><tp-icon name="building" [size]="14" />{{ o.client ?? 'Internal' }}</span>
                    <span><tp-icon name="calendar" [size]="14" />Starts {{ o.startDate ? dateOnly(o.startDate) : 'soon' }}</span>
                    <span><tp-icon name="hours" [size]="14" />{{ o.hoursNeeded }} h/week · you have {{ o.freeHours }} h</span>
                  </div>
                </div>
                <div class="opp__cta">
                  @if (!o.interested) {
                    <button type="button" class="btn btn--primary" (click)="interested(o)">I'm interested</button>
                  } @else {
                    <span class="chip chip--good sent" role="status"><tp-icon name="check" [size]="13" />Interest sent</span>
                  }
                  <a class="btn btn--ghost btn--sm" [routerLink]="['/candidate/resume', o.requirementId]"><tp-icon name="file" [size]="15" />Tailor resume</a>
                </div>
              </div>
              <ul class="chips" aria-label="How you match">
                @for (s of o.mustHit.concat(o.niceHit); track s) {<li class="chip chip--good"><tp-icon name="check" [size]="12" />{{ s }}</li>}
                @for (s of o.learning; track s) {<li class="chip chip--learn">Learning {{ s }}</li>}
                @for (s of o.missing; track s) {<li class="chip chip--warn">Missing {{ s }}</li>}
              </ul>
              @if (o.note) {
                <div class="note"><span class="avatar avatar--sm" style="background:#FFEDA9">{{ o.noteFrom?.charAt(0) }}</span><div><div class="tiny">{{ o.noteFrom }} wrote</div><div>{{ o.note }}</div></div></div>
              }
            </article>
          } @empty {
            <div class="card"><tp-empty icon="target" title="No matches right now" text="Keep your skills and free hours current and you'll be notified as soon as a role fits." /></div>
          }
        </div>

        @if (d.others.length) {
          <section class="card card--flush">
            <div style="padding: 20px 24px 8px"><h2 class="h2">Other open roles</h2></div>
            <ul class="others">
              @for (o of d.others; track o.requirementId) {
                <li>
                  <div class="grow"><div class="strong">{{ o.title }}</div><div class="small">{{ o.client ?? 'Internal' }}@if (o.missing.length) { · you'd need {{ o.missing.join(', ') }}}</div></div>
                  <span class="score num" [style.color]="o.score >= 60 ? 'var(--link)' : 'var(--faint)'">{{ o.score }}% match</span>
                  @if (o.interested) {<span class="chip chip--good" role="status"><tp-icon name="check" [size]="13" />Interest sent</span>}
                  @else {<button type="button" class="btn btn--secondary btn--sm" (click)="interested(o)" [attr.aria-label]="'I am interested in ' + o.title">I'm interested</button>}
                </li>
              }
            </ul>
          </section>
        }
      } @else {
        <tp-loading [height]="320" />
      }
    </div>
  `,
    styles: [`
    .opp__main { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; }
    .opp__cta { flex: 0 0 auto; display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
    .sent { justify-content: center; min-height: 34px; }
    .meta { display: flex; flex-wrap: wrap; gap: 6px 18px; font: 500 13px/1.4 var(--font-ui); color: var(--muted); }
    .meta span { display: inline-flex; align-items: center; gap: 6px; }
    .note { display: flex; gap: 12px; align-items: flex-start; padding: 14px; border-radius: var(--r-control); background: var(--surface-2); font: 400 14px/1.55 var(--font); }
    .others { list-style: none; margin: 0; padding: 0 24px 8px; }
    .others li { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; padding: 14px 0; border-top: 1px solid var(--hair); }
    .score { font: 700 16px var(--font-ui); }
  `]
})
export class OpportunitiesComponent implements OnInit {
  private readonly live = onLiveChange(['match', 'note', 'requirements', 'profiles'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  private auth = inject(AuthService);
  readonly data = signal<Opportunities | null>(null);
  readonly dateOnly = dateOnly;
  readonly ago = ago;

  ngOnInit() {
    this.load();
  }

  load() { this.api.opportunities().subscribe({ next: d => this.data.set(d), error: e => this.ui.fail(this.ui.errorText(e)) }); }

  interested(o: Opportunity) {
    this.api.markInterested(o.requirementId).subscribe({
      next: () => { this.ui.say(`Sent. ${o.postedBy ?? 'Sales'} can see you're interested.`); this.load(); },
      error: e => this.ui.fail(this.ui.errorText(e)),
    });
  }
}
