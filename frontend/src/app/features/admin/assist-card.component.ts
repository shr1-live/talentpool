import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { ago } from '../../core/format';
import { AssistStatus } from '../../core/models';
import { UiService } from '../../core/ui.service';

/** Admin: is the Atlas assistant set up and reachable, and a button to send every resume to Atlas now. See docs/ASSIST.md. */
@Component({
  selector: 'tp-assist-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (status(); as s) {
      <section class="card card--tight assist" aria-label="Atlas assistant">
        <div class="assist__main">
          <div class="assist__text">
            <h2 class="assist__title">Atlas assistant</h2>
            <p class="small">
              @if (!s.enabled) { Not set up. See docs/ASSIST.md.
              } @else if (!s.atlasReachable) { Atlas did not answer. It may be waking up, so check again in a minute.
              } @else { Atlas is reachable. }
            </p>
            @if (s.enabled) {
              <p class="small" role="status">
                @if (running()) { Sending resumes to Atlas. This can take a few minutes.
                } @else if (s.lastBackfill) { Last send {{ ago(s.lastBackfill.at) }}: {{ s.lastBackfill.pushed }} sent, {{ s.lastBackfill.failed }} failed.
                } @else { No send since the server started. }
              </p>
            }
          </div>
          <span class="chip" [class.chip--good]="s.enabled && s.atlasReachable" [class.chip--warn]="s.enabled && !s.atlasReachable">
            {{ !s.enabled ? 'Off' : s.atlasReachable ? 'Ready' : 'Waiting' }}
          </span>
        </div>
        <div class="assist__actions">
          <button type="button" class="btn btn--primary btn--sm" [disabled]="!s.enabled || running()" (click)="send()">Send resumes to Atlas now</button>
          <button type="button" class="btn btn--ghost btn--sm" [disabled]="running()" (click)="load()">Check again</button>
        </div>
      </section>
    }
  `,
  styles: [`
    .assist { gap: 12px; }
    .assist__main { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .assist__text { min-width: 0; flex: 1 1 240px; display: grid; gap: 4px; }
    .assist__title { margin: 0; font: var(--w-head) 16px/1.3 var(--font); color: var(--head); }
    .assist__actions { display: flex; flex-wrap: wrap; gap: 8px; }
  `],
})
export class AssistCardComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly status = signal<AssistStatus | null>(null);
  readonly running = signal(false);
  readonly ago = ago;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private gone = false;

  ngOnInit() { this.load(); }
  ngOnDestroy() { this.gone = true; clearTimeout(this.timer); }

  load() { this.api.assistStatus().subscribe({ next: s => this.status.set(s), error: () => this.status.set(null) }); }

  send() {
    const before = this.status()?.lastBackfill?.at ?? null;
    this.running.set(true);
    this.api.assistBackfill().subscribe({
      next: () => this.poll(before, 0),
      error: e => { this.running.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  /** The backfill runs on the server in the background, so ask for the result every few seconds (up to about 3 minutes). */
  private poll(before: string | null, n: number) {
    this.timer = setTimeout(() => {
      if (this.gone) return;
      this.api.assistStatus().subscribe({
        next: s => {
          this.status.set(s);
          const at = s.lastBackfill?.at ?? null;
          if (at && at !== before) {
            this.running.set(false);
            this.ui.say(`Sent ${s.lastBackfill!.pushed} resumes to Atlas, ${s.lastBackfill!.failed} failed.`);
          } else if (n >= 60) {
            this.running.set(false);
            this.ui.say('Still sending. Press Check again in a few minutes.');
          } else this.poll(before, n + 1);
        },
        error: () => { this.running.set(false); },
      });
    }, n === 0 ? 1500 : 3000);
  }
}
