import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { ago, dateTime, initials, timeOnly } from '../../core/format';
import { AppNotification, Interview } from '../../core/models';
import { RealtimeService, onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent } from '../../shared/ui';

@Component({
  selector: 'tp-my-interviews',
  standalone: true,
  imports: [PageHeaderComponent, LoadingComponent, IconComponent, EmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Interviews" />
      <div class="split">
        <div class="stack" style="--gap: 16px">
          @if (list(); as items) {
            @for (v of items; track v.id) {
              <article class="card iv" [class.card--accent]="v.status === 'rescheduled'">
                <div class="iv__date"><span>{{ month(v.startsAt) }}</span><b>{{ day(v.startsAt) }}</b><span>{{ weekday(v.startsAt) }}</span></div>
                <div class="stack grow" style="--gap: 10px">
                  <div class="row" style="gap: 8px">
                    <span class="chip" [class.chip--warn]="v.status === 'rescheduled'" [class.chip--good]="v.status !== 'rescheduled'">{{ v.status === 'rescheduled' ? 'Rescheduled' : 'Confirmed' }}</span>
                    <span class="chip">{{ v.mode === 'group' ? 'Group' : 'One-to-one' }}</span>
                  </div>
                  <h2 class="h2">{{ v.requirementTitle }}</h2>
                  <div class="meta">
                    <span><tp-icon name="clock" [size]="14" />{{ timeOnly(v.startsAt) }} · {{ v.durationMinutes }} min</span>
                    @if (v.client) {<span><tp-icon name="building" [size]="14" />{{ v.client }}</span>}
                  </div>
                  @if (v.previousStartsAt) {<p class="notice notice--warn"><tp-icon name="clock" [size]="16" />Moved from {{ dateTime(v.previousStartsAt) }}</p>}
                  @if (v.mode === 'group' && v.participants.length > 1) {
                    <div class="row" style="gap: 10px">
                      <div class="faces">@for (p of v.participants; track p.profileId) {<span class="avatar avatar--sm" [style.background]="p.avatarHue" [title]="p.name">{{ initials(p.name) }}</span>}</div>
                      <span class="small">{{ v.participants.length }} candidates</span>
                    </div>
                  }
                </div>
                <div class="iv__cta">
                  @if (v.meetingUrl) {
                    <a class="btn btn--primary" [href]="v.meetingUrl" target="_blank" rel="noopener">Join</a>
                  } @else {
                    <span class="tiny">Link shared before start</span>
                  }
                </div>
              </article>
            } @empty {
              <div class="card"><tp-empty icon="calendar" title="No interviews yet" text="When Sales shortlists you and sends an invite, it shows up here." /></div>
            }
          } @else { <tp-loading [height]="240" /> }
        </div>

        <section class="card">
          <h2 class="h2">Recent updates</h2>
          <ul class="timeline">
            @for (n of rt.notifications().slice(0, 8); track n.id) {
              <li>
                <span class="u-icon"><tp-icon [name]="icon(n)" [size]="15" /></span>
                <div><div class="strong" style="font-size:14px">{{ n.title }}</div><div class="tiny">{{ ago(n.createdAt) }}</div></div>
              </li>
            } @empty { <li class="small">Nothing yet.</li> }
          </ul>
        </section>
      </div>
    </div>
  `,
  styles: [`
    .iv { flex-direction: row; align-items: flex-start; gap: 20px; flex-wrap: wrap; }
    .iv__date { flex: 0 0 auto; width: 64px; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 10px 0; border-radius: var(--r-control); background: var(--tint); color: var(--link); }
    .iv__date span { font: 700 11px/1 var(--font-ui); text-transform: uppercase; letter-spacing: .08em; }
    .iv__date b { font: 700 28px/1 var(--font); }
    .iv__cta { flex: 0 0 auto; align-self: center; }
    .meta { display: flex; flex-wrap: wrap; gap: 6px 18px; font: 500 13px/1.4 var(--font-ui); color: var(--muted); }
    .meta span { display: inline-flex; align-items: center; gap: 6px; }
    .faces { display: flex; } .faces .avatar { margin-left: -8px; border: 2px solid var(--surface); } .faces .avatar:first-child { margin-left: 0; }
    .u-icon { flex: 0 0 auto; width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--tint); color: var(--link); }
    :host-context([data-theme='ff55']) .u-icon { border-radius: 0; }
  `],
})
export class MyInterviewsComponent implements OnInit {
  private readonly live = onLiveChange(['interviews', 'invite', 'reschedule', 'system'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly rt = inject(RealtimeService);
  readonly list = signal<Interview[] | null>(null);
  readonly dateTime = dateTime;
  readonly timeOnly = timeOnly;
  readonly ago = ago;
  readonly initials = initials;

  ngOnInit() {
    this.load();
  }

  load() { this.api.myInterviews().subscribe({ next: l => this.list.set(l), error: e => this.ui.fail(this.ui.errorText(e)) }); }

  month(iso: string) { return new Date(iso).toLocaleDateString(undefined, { month: 'short' }); }
  day(iso: string) { return new Date(iso).getDate(); }
  weekday(iso: string) { return new Date(iso).toLocaleDateString(undefined, { weekday: 'short' }); }
  icon(n: AppNotification) { return ({ match: 'target', note: 'mail', invite: 'calendar', reschedule: 'clock', interest: 'sparkle', system: 'info' } as Record<string, string>)[n.type] ?? 'info'; }
}
