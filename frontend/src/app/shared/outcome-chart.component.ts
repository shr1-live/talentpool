import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { TrendPoint } from '../core/models';

type Key = 'hired' | 'attended' | 'missed' | 'waiting';
const PARTS: { key: Key; label: string; color: string }[] = [
  { key: 'hired', label: 'Hired', color: 'var(--o-hired)' },
  { key: 'attended', label: 'Attended, not hired', color: 'var(--o-attended)' },
  { key: 'missed', label: 'Missed', color: 'var(--o-missed)' },
  { key: 'waiting', label: 'Not recorded', color: 'var(--o-waiting)' },
];

/**
 * How interviews turned out, one bar per slice of the period. A bar is every interview; its parts are the outcomes,
 * so the height is the total and nothing is counted twice. `focus` greys the parts the chosen card is not about.
 */
@Component({
  selector: 'tp-outcome-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="key">
      @for (p of legend(); track p.key) {<li [class.off]="!lit(p.key)"><i [style.background]="p.color"></i>{{ p.label }}<b>{{ p.total }}</b></li>}
    </ul>
    <div class="plot" aria-hidden="true">
      @for (b of bars(); track $index; let i = $index) {
        <div class="col" [class.col--on]="hover() === i" (mouseenter)="hover.set(i)" (mouseleave)="hover.set(-1)" (click)="hover.set(hover() === i ? -1 : i)">
          <div class="stack">
            @if (b.n) {<span class="n">{{ b.n }}</span>}
            @for (s of b.parts; track s.key) {<span class="part" [class.off]="!lit(s.key)" [style.background]="s.color" [style.height.%]="s.pct"></span>}
          </div>
          <span class="x">{{ b.label }}</span>
          @if (hover() === i) {
            <div class="tip" [class.tip--left]="i > bars().length / 2">
              <strong>{{ b.label }}{{ step() }}</strong>
              @for (s of b.all; track s.key) {<span><i [style.background]="s.color"></i>{{ s.label }}<b>{{ s.value }}</b></span>}
            </div>
          }
        </div>
      }
    </div>
    <div class="sr-only"><table>
      <caption>Interviews by outcome</caption>
      <thead><tr><th>From</th><th>All</th>@for (p of legend(); track p.key) {<th>{{ p.label }}</th>}</tr></thead>
      <tbody>@for (b of bars(); track $index) {<tr><th>{{ b.label }}</th><td>{{ b.n }}</td>@for (s of b.all; track s.key) {<td>{{ s.value }}</td>}</tr>}</tbody>
    </table></div>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
    .key { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 16px; font: 500 13px/1.4 var(--font-ui); color: var(--muted); }
    .key li { display: inline-flex; align-items: center; gap: 7px; }
    .key b { color: var(--ink); font-variant-numeric: tabular-nums; }
    i { flex: 0 0 auto; width: 10px; height: 10px; border-radius: 2px; }
    .key .off { opacity: .45; }
    .plot { display: flex; height: 208px; align-items: stretch; border-bottom: 0; }
    .col { position: relative; flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; cursor: default; }
    .col--on { background: var(--surface-2); }
    .stack { flex: 1; width: 100%; min-height: 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 2px; border-bottom: 1px solid var(--input-border); padding-top: 20px; }
    .part { width: min(44px, 74%); min-height: 5px; flex: 0 0 auto; transition: opacity 160ms ease; }
    .part:first-of-type { border-radius: var(--chart-r) var(--chart-r) 0 0; }
    .part.off { opacity: .18; }
    .n { font: 700 13px/1 var(--font-ui); color: var(--ink); margin-bottom: 4px; font-variant-numeric: tabular-nums; }
    .x { font: 500 11.5px/1 var(--font-ui); color: var(--faint); white-space: nowrap; }
    .tip { position: absolute; z-index: 5; top: 6px; left: calc(50% + 14px); display: grid; gap: 5px; min-width: 190px; padding: 10px 12px; background: var(--surface); border-radius: var(--r-control); box-shadow: var(--shadow-pop); font: 500 12.5px/1.3 var(--font-ui); color: var(--muted); pointer-events: none; }
    .tip--left { left: auto; right: calc(50% + 14px); }
    .tip strong { color: var(--ink); }
    .tip span { display: flex; align-items: center; gap: 8px; }
    .tip b { margin-left: auto; color: var(--ink); }
    @media (max-width: 480px) { .plot { height: 176px; } .plot:has(.col:nth-child(8)) .col:nth-child(even) .x { visibility: hidden; } }
  `],
})
export class OutcomeChartComponent {
  readonly points = input.required<TrendPoint[]>();
  readonly focus = input<'interviews' | 'attended' | 'hired'>('interviews');
  /** Said after the label in the tooltip, e.g. " and 6 days". */
  readonly step = input('');
  readonly hover = signal(-1);

  private value(t: TrendPoint, k: Key) { return k === 'hired' ? t.selected : k === 'attended' ? t.appeared - t.selected : k === 'missed' ? t.noShow : t.waiting; }
  lit(k: Key) { const f = this.focus(); return f === 'interviews' || k === 'hired' || (f === 'attended' && k === 'attended'); }

  readonly legend = computed(() => PARTS.map(p => ({ ...p, total: this.points().reduce((n, t) => n + this.value(t, p.key), 0) })));
  readonly bars = computed(() => {
    const max = Math.max(1, ...this.points().map(t => t.scheduled));
    return this.points().map(t => {
      const all = PARTS.map(p => ({ ...p, value: this.value(t, p.key), pct: 86 * this.value(t, p.key) / max }));
      return { label: t.label, n: t.scheduled, all, parts: all.filter(p => p.value > 0).reverse() }; // drawn top to bottom, hired at the base
    });
  });
}
