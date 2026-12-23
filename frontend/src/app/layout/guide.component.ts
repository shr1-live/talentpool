import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { GuideService } from '../core/guide.service';
import { IconComponent } from '../shared/icon.component';
import { TOURS, TourKey, TourStep } from './guide-tours';

const HIT = 'tp-guide-hit';

/**
 * The guided walkthrough: a small floating coach panel that follows the user through their role's tour.
 * Next and Back move the router; the current step follows the route if the user navigates on their own.
 * Switched on and off with Guide in the side rail (or More on a phone).
 */
@Component({
    selector: 'tp-guide',
    imports: [IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: `
    @if (guide.on() && !guide.collapsed() && tour(); as t) {
      <div class="coach" [class.coach--min]="guide.collapsed()" role="dialog" aria-label="Guided tour">
        <button type="button" class="coach__bar" [attr.aria-expanded]="!guide.collapsed()" aria-controls="coach-body"
                [attr.aria-label]="'Close guide: ' + label()" (click)="guide.setCollapsed(true)">
          <tp-icon [name]="done() ? 'check-circle' : 'info'" [size]="16" />
          <span class="coach__label">{{ label() }}</span>
          <tp-icon class="coach__chev" name="x" [size]="16" />
        </button>
        @if (!guide.collapsed()) {
          <div class="coach__body" id="coach-body">
            <div aria-live="polite" aria-atomic="true">
              @if (done()) {
                <h2 class="coach__title">You are all set</h2>
                <p class="coach__text">That was the whole workflow. You can restart the tour any time from your account menu.</p>
              } @else {
                @if (step(); as s) {
                  <h2 class="coach__title">{{ s.title }}</h2>
                  <p class="coach__text">{{ s.text }}</p>
                  @if (!onStep()) {<p class="coach__hint">You are on a different page. Next takes you to this step.</p>}
                }
              }
            </div>
            @if (!done()) {
              <ol class="coach__dots" aria-label="Progress">
                @for (s of t; track s.path; let i = $index) {
                  <li [class.is-done]="i < index()" [class.is-now]="i === index()" [attr.aria-current]="i === index() ? 'step' : null"><span class="sr-only">Step {{ i + 1 }}: {{ s.title }}</span></li>
                }
              </ol>
              <div class="coach__actions">
                <button type="button" class="btn btn--plain btn--sm" (click)="skip()">Skip tour</button>
                <span class="coach__spacer"></span>
                <button type="button" class="btn btn--secondary btn--sm" [disabled]="index() === 0 && onStep()" (click)="back()">Back</button>
                <button type="button" class="btn btn--primary btn--sm" (click)="next()">{{ index() === t.length - 1 && onStep() ? 'Finish' : 'Next' }}<tp-icon name="chevron-right" [size]="14" /></button>
              </div>
            } @else {
              <div class="coach__actions">
                <button type="button" class="btn btn--plain btn--sm" (click)="guide.set(false)">Close</button>
                <span class="coach__spacer"></span>
                <button type="button" class="btn btn--secondary btn--sm" (click)="restart()">Restart tour</button>
              </div>
            }
          </div>
        }
      </div>
    }
  `,
    styles: [`
    tp-guide { display: contents; }
    .coach { position: fixed; right: 16px; bottom: calc(16px + var(--dock-h)); z-index: 25; width: min(340px, calc(100vw - 32px)); max-height: calc(100vh - 140px); overflow: auto;
      background: var(--surface); color: var(--ink); border: 1px solid var(--hair); border-top: 3px solid var(--primary); border-radius: var(--r-card, 12px); box-shadow: var(--shadow-pop); }
    .coach--min { width: auto; max-width: calc(100vw - 32px); border-radius: var(--r-pill, 999px); border-top-width: 1px; }
    .coach__bar { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px; padding: 0 14px; border: none; background: none; cursor: pointer; color: var(--primary); font: 700 13px var(--font-ui); text-align: left; }
    .coach__bar:focus-visible, .coach .btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
    .coach__chev { display: inline-flex; }
    .coach--min .coach__chev { transform: rotate(180deg); }
    .coach__label { flex: 1; min-width: 0; color: var(--head); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .coach__body { padding: 0 16px 14px; display: flex; flex-direction: column; gap: 12px; }
    .coach__title { margin: 0 0 4px; font: 700 16px/1.3 var(--font); color: var(--head); }
    .coach__text { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ink); }
    .coach__hint { margin: 8px 0 0; font-size: 13px; color: var(--muted); }
    .coach__dots { list-style: none; margin: 0; padding: 0; display: flex; gap: 6px; flex-wrap: wrap; }
    .coach__dots li { width: 8px; height: 8px; border-radius: 999px; background: var(--hair); box-shadow: inset 0 0 0 1px var(--muted); }
    .coach__dots li.is-done { background: var(--muted); }
    .coach__dots li.is-now { width: 22px; background: var(--primary); box-shadow: none; }
    .coach__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .coach__spacer { flex: 1; }
    @media (max-width: 720px) {
      .coach { left: 0; right: 0; bottom: var(--dock-h); width: auto; max-height: 60vh; border-radius: var(--r-card, 12px) var(--r-card, 12px) 0 0; border-left: 0; border-right: 0; border-bottom: 0; padding-bottom: env(safe-area-inset-bottom); }
      .coach--min { left: auto; right: 12px; bottom: calc(12px + var(--dock-h)); border-radius: var(--r-pill, 999px); border: 1px solid var(--hair); padding-bottom: 0; }
    }
    .tp-guide-hit { outline: 3px solid var(--primary); outline-offset: 3px; border-radius: var(--r-control, 8px); }
    @media (prefers-reduced-motion: no-preference) {
      .tp-guide-hit { animation: tp-guide-pulse 1.6s ease-in-out 3; }
      @keyframes tp-guide-pulse { 50% { outline-offset: 6px; } }
    }
  `]
})
export class GuideComponent {
  readonly guide = inject(GuideService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private readonly path = signal(pathOf(this.router.url));
  private sub = this.router.events.subscribe(e => { if (e instanceof NavigationEnd) this.path.set(pathOf(e.urlAfterRedirects)); });

  readonly key = computed<TourKey | null>(() => this.auth.role());
  readonly tour = computed<TourStep[] | null>(() => { const k = this.key(); return k ? TOURS[k] ?? null : null; });
  private readonly saved = computed(() => { const k = this.key(); return k ? this.guide.of(k) : { step: 0, done: false }; });
  readonly done = computed(() => this.saved().done);
  readonly index = computed(() => Math.min(this.saved().step, (this.tour()?.length ?? 1) - 1));
  readonly step = computed<TourStep | null>(() => this.tour()?.[this.index()] ?? null);
  /** True when the page on screen is the page of the current step. */
  readonly onStep = computed(() => this.step()?.path === this.path());
  readonly label = computed(() => this.done() ? 'Tour complete' : `Step ${this.index() + 1} of ${this.tour()?.length ?? 0}`);

  /** The current step follows the route when the user navigates by themselves. */
  private follow = effect(() => {
    const p = this.path(), t = this.tour(), k = this.key();
    if (!t || !k) return;
    untracked(() => {
      const i = t.findIndex(s => s.path === p);
      const cur = this.guide.of(k);
      if (i >= 0 && !cur.done && i !== cur.step) this.guide.setStep(k, i);
    });
  }, { allowSignalWrites: true });

  /** Rings the step's target element when the page has one (found by data-guide). Silent if it is missing. */
  private ring = effect(onCleanup => {
    const s = this.step(), on = this.guide.on(), show = this.onStep() && !this.done() && !this.guide.collapsed();
    this.path();
    if (!on || !show || !s?.target) return;
    let el: Element | null = null, tries = 0;
    const find = () => {
      el = document.querySelector(`[data-guide="${s.target}"]`);
      if (el) el.classList.add(HIT);
      else if (++tries < 8) timer = setTimeout(find, 250);
    };
    let timer = setTimeout(find, 150);
    onCleanup(() => { clearTimeout(timer); el?.classList.remove(HIT); });
  });

  next() {
    const k = this.key(), t = this.tour();
    if (!k || !t) return;
    // Off the tour's page: Next first brings you to the current step; on it, Next moves on.
    if (!this.onStep()) { this.go(t[this.index()]!); return; }
    if (this.index() >= t.length - 1) { this.guide.finish(k); return; }
    this.guide.setStep(k, this.index() + 1);
    this.go(t[this.index() + 1]!);
  }

  back() {
    const k = this.key(), t = this.tour();
    if (!k || !t) return;
    const i = this.onStep() ? Math.max(0, this.index() - 1) : this.index();
    this.guide.setStep(k, i);
    this.go(t[i]!);
  }

  skip() { this.guide.set(false); }

  restart() {
    const k = this.key(), t = this.tour();
    if (!k || !t) return;
    this.guide.restart(k);
    this.go(t[0]!);
  }

  private go(s: TourStep) { void this.router.navigate([s.path], { queryParams: s.query }); }
}

function pathOf(url: string): string { return url.split('?')[0]!.split('#')[0]!; }
