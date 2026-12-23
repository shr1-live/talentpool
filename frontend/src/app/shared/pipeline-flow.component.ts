import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** The hiring pipeline as one band that narrows from step to step. Turns into a plain list of bars on a narrow screen. */
@Component({
  selector: 'tp-pipeline-flow',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="flow">
      @for (s of rows(); track s.label) {
        <li>
          <b>{{ s.value }}</b><span class="l">{{ s.label }}</span>
          <span class="band" aria-hidden="true" [style.clip-path]="s.clip" [style.opacity]="s.shade"></span>
          <span class="bar" aria-hidden="true"><i [style.width.%]="s.pct"></i></span>
          <em>{{ s.note }}</em>
        </li>
      }
    </ol>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .flow { list-style: none; margin: 0; padding: 0; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); grid-template-rows: repeat(4, auto); column-gap: 2px; }
    /* Rows are shared, so a label that wraps never pushes its part of the band out of line. */
    li { display: grid; grid-row: span 4; grid-template-rows: subgrid; min-width: 0; }
    b { font: 600 26px/1.1 var(--font); color: var(--ink); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
    .l { font: 500 13px/1.35 var(--font-ui); color: var(--muted); padding-right: 8px; }
    .band { height: 84px; margin: 12px 0 10px; background: var(--o-hired); }
    .bar { display: none; }
    em { font: 500 12px/1.35 var(--font-ui); font-style: normal; color: var(--faint); padding-right: 8px; min-height: 17px; }
    @container (max-width: 620px) {
      .flow { grid-auto-flow: row; grid-template-rows: none; gap: 12px; }
      li { grid-row: auto; grid-template-rows: auto; grid-template-columns: 1fr auto; gap: 5px 12px; align-items: baseline; }
      b { order: 2; font-size: 17px; } .l { order: 1; color: var(--ink); } .band, em { display: none; }
      .bar { order: 3; grid-column: 1 / -1; display: block; height: 8px; background: var(--track); border-radius: var(--chart-r); overflow: hidden; }
      .bar i { display: block; height: 100%; background: var(--o-hired); }
    }
  `],
})
export class PipelineFlowComponent {
  readonly steps = input.required<{ label: string; value: number }[]>();
  readonly rows = computed(() => {
    const s = this.steps(), max = Math.max(1, ...s.map(x => x.value));
    const h = (v: number) => v ? Math.max(5, (100 * v) / max) : 1.5; // a step with nobody is a hairline, not a gap
    return s.map((x, i) => {
      const a = h(x.value), b = h((s[i + 1] ?? x).value), prev = s[i - 1]?.value ?? 0;
      return {
        ...x, pct: (100 * x.value) / max, shade: 0.42 + (0.58 * i) / Math.max(1, s.length - 1),
        clip: `polygon(0 ${50 - a / 2}%, 100% ${50 - b / 2}%, 100% ${50 + b / 2}%, 0 ${50 + a / 2}%)`,
        // People can join a step without the one before it (Sales shortlists someone directly), so a share over 100% is not shown.
        note: i && prev && x.value <= prev ? `${Math.round((100 * x.value) / prev)}% went on` : '',
      };
    });
  });
}
