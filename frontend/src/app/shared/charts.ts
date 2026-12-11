import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';

/**
 * Responsive SVG charts drawn at the element's real pixel width (ResizeObserver), so text never scales.
 * Colours are CSS variables, so both themes work. No chart library needed.
 */

export interface ChartSeries { name: string; color: string; values: number[]; }

/** Measures the host width and keeps it in a signal. */
function hostWidth(min = 200) {
  const el = inject(ElementRef<HTMLElement>);
  const width = signal(640);
  const destroy = inject(DestroyRef);
  afterNextRender(() => {
    const ro = new ResizeObserver(entries => width.set(Math.max(min, Math.floor(entries[0]!.contentRect.width))));
    ro.observe(el.nativeElement);
    destroy.onDestroy(() => ro.disconnect());
  });
  return width;
}

/** A rounded "nice" maximum and evenly spaced ticks for the y axis. */
export function niceScale(max: number, count = 4): { max: number; ticks: number[] } {
  if (max <= 0) return { max: count, ticks: Array.from({ length: count + 1 }, (_, i) => i) };
  const raw = max / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(s => s >= raw) ?? 10 * pow;
  const top = Math.ceil(max / step) * step;
  return { max: top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => +(i * step).toFixed(2)) };
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(1)}`);

/* ------------------------------------------------------------------ line / area */
@Component({
  selector: 'tp-line-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block;position:relative' },
  template: `
    @if (legend()) {
      <div class="lg">@for (s of series(); track s.name; let i = $index) {
        <button type="button" class="lg__item" [class.lg__item--off]="hidden().has(i)" [attr.aria-pressed]="!hidden().has(i)" (click)="toggle(i)">
          <i [style.background]="s.color"></i>{{ s.name }}<b>{{ total(s) }}</b>
        </button>
      }</div>
    }
    <svg [attr.width]="w()" [attr.height]="height()" role="img" [attr.aria-label]="aria()" (mousemove)="move($event)" (mouseleave)="hover.set(-1)">
      @for (t of scale().ticks; track t) {
        <line class="grid" [attr.x1]="padL" [attr.x2]="w() - padR" [attr.y1]="y(t)" [attr.y2]="y(t)" />
        <text class="ytick" [attr.x]="padL - 8" [attr.y]="y(t) + 4" text-anchor="end">{{ fmtT(t) }}</text>
      }
      @for (l of labels(); track $index; let i = $index) {
        @if (showLabel(i)) {<text class="xtick" [attr.x]="x(i)" [attr.y]="height() - 6" text-anchor="middle">{{ l }}</text>}
      }
      @for (s of shown(); track s.name; let k = $index) {
        @if (area() && k === 0) {<path [attr.d]="areaPath(s.values)" [style.fill]="s.color" class="area" />}
        <path [attr.d]="linePath(s.values)" [style.stroke]="s.color" class="line" />
      }
      @if (hover() >= 0) {
        <line class="cross" [attr.x1]="x(hover())" [attr.x2]="x(hover())" [attr.y1]="padT" [attr.y2]="height() - padB" />
        @for (s of shown(); track s.name) {
          <circle [attr.cx]="x(hover())" [attr.cy]="y(val(s, hover()))" r="4.5" class="dot" [style.stroke]="s.color" />
        }
      }
    </svg>
    @if (hover() >= 0) {
      <div class="tip" [style.left.px]="tipLeft()" [style.top.px]="padT + (legend() ? 36 : 0)">
        <div class="tip__h">{{ labels()[hover()] }}</div>
        @for (s of shown(); track s.name) {<div class="tip__r"><i [style.background]="s.color"></i>{{ s.name }}<b>{{ s.values[hover()] }}</b></div>}
      </div>
    }
  `,
  styleUrl: './charts.scss',
})
export class LineChartComponent {
  labels = input.required<string[]>();
  series = input.required<ChartSeries[]>();
  height = input(260);
  area = input(true);
  legend = input(true);
  readonly w = hostWidth();
  readonly hover = signal(-1);
  readonly hidden = signal(new Set<number>());
  readonly padL = 40; readonly padR = 12; readonly padT = 12; readonly padB = 30;

  readonly shown = computed(() => this.series().filter((_, i) => !this.hidden().has(i)));
  readonly scale = computed(() => niceScale(Math.max(1, ...this.shown().flatMap(s => s.values))));
  readonly aria = computed(() => this.series().map(s => `${s.name}: ${s.values.join(', ')}`).join('. '));
  readonly tipLeft = computed(() => {
    const x = this.x(this.hover());
    return x > this.w() - 180 ? x - 168 : x + 12;
  });

  fmtT = fmt;
  val(s: ChartSeries, i: number) { return s.values[i] ?? 0; }
  total(s: ChartSeries) { return s.values.reduce((a, b) => a + b, 0); }
  toggle(i: number) {
    const next = new Set(this.hidden());
    if (next.has(i)) next.delete(i); else if (next.size < this.series().length - 1) next.add(i);
    this.hidden.set(next);
  }
  x(i: number) {
    const n = this.labels().length;
    const inner = this.w() - this.padL - this.padR;
    return this.padL + (n <= 1 ? inner / 2 : (i * inner) / (n - 1));
  }
  y(v: number) { return this.padT + (this.height() - this.padT - this.padB) * (1 - v / this.scale().max); }
  showLabel(i: number) {
    const n = this.labels().length;
    const every = Math.ceil(n / Math.max(2, Math.floor(this.w() / 64)));
    return i % every === 0 || i === n - 1;
  }
  /** Monotone curve (Fritsch–Carlson): smooth, but never dips below zero or overshoots a real value. */
  linePath(values: number[]) {
    const n = values.length;
    if (!n) return '';
    const xs = values.map((_, i) => this.x(i)), ys = values.map(v => this.y(v));
    if (n === 1) return `M${xs[0]},${ys[0]}`;
    const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
    const m = ys.map((_, i) => i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    let p = `M${xs[0]},${ys[0]}`;
    for (let i = 0; i < n - 1; i++) {
      const dx = (xs[i + 1] - xs[i]) / 3;
      p += ` C${xs[i] + dx},${ys[i] + m[i] * dx} ${xs[i + 1] - dx},${ys[i + 1] - m[i + 1] * dx} ${xs[i + 1]},${ys[i + 1]}`;
    }
    return p;
  }
  areaPath(values: number[]) {
    if (!values.length) return '';
    const base = this.height() - this.padB;
    return `${this.linePath(values)} L${this.x(values.length - 1)},${base} L${this.x(0)},${base} Z`;
  }
  move(e: MouseEvent) {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const n = this.labels().length;
    if (!n) return;
    const inner = this.w() - this.padL - this.padR;
    const i = n <= 1 ? 0 : Math.round(((e.clientX - rect.left - this.padL) / inner) * (n - 1));
    this.hover.set(Math.max(0, Math.min(n - 1, i)));
  }
}

/* ------------------------------------------------------------------ grouped bars */
@Component({
  selector: 'tp-bar-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block;position:relative' },
  template: `
    @if (legend() && series().length > 1) {
      <div class="lg">@for (s of series(); track s.name) {<span class="lg__item lg__item--static"><i [style.background]="s.color"></i>{{ s.name }}</span>}</div>
    }
    <svg [attr.width]="w()" [attr.height]="height()" role="img" [attr.aria-label]="aria()" (mouseleave)="hover.set(-1)">
      @for (t of scale().ticks; track t) {
        <line class="grid" [attr.x1]="padL" [attr.x2]="w() - padR" [attr.y1]="y(t)" [attr.y2]="y(t)" />
        <text class="ytick" [attr.x]="padL - 8" [attr.y]="y(t) + 4" text-anchor="end">{{ fmtT(t) }}</text>
      }
      @for (l of labels(); track $index; let i = $index) {
        <rect class="hit" [attr.x]="groupX(i)" [attr.y]="padT" [attr.width]="groupW()" [attr.height]="height() - padT - padB" (mouseenter)="hover.set(i)" [class.hit--on]="hover() === i" />
        @for (s of series(); track s.name; let j = $index) {
          <rect class="bar" [attr.x]="barX(i, j)" [attr.y]="y(val(s, i))" [attr.width]="barW()" [attr.height]="barH(val(s, i))"
                [style.fill]="s.color" [class.bar--dim]="hover() >= 0 && hover() !== i" (mouseenter)="hover.set(i)" />
        }
        <text class="xtick" [attr.x]="groupX(i) + groupW() / 2" [attr.y]="height() - 8" text-anchor="middle">{{ l }}</text>
      }
    </svg>
    @if (hover() >= 0) {
      <div class="tip" [style.left.px]="tipLeft()" [style.top.px]="padT + (legend() && series().length > 1 ? 36 : 0)">
        <div class="tip__h">{{ labels()[hover()] }}</div>
        @for (s of series(); track s.name) {<div class="tip__r"><i [style.background]="s.color"></i>{{ s.name }}<b>{{ s.values[hover()] }}</b></div>}
      </div>
    }
  `,
  styleUrl: './charts.scss',
})
export class BarChartComponent {
  labels = input.required<string[]>();
  series = input.required<ChartSeries[]>();
  height = input(240);
  legend = input(true);
  /** Highlight the last group (e.g. the current month). */
  highlightLast = input(false);
  readonly w = hostWidth();
  readonly hover = signal(-1);
  readonly padL = 36; readonly padR = 8; readonly padT = 12; readonly padB = 30;
  fmtT = fmt;
  val(s: ChartSeries, i: number) { return s.values[i] ?? 0; }

  readonly scale = computed(() => niceScale(Math.max(1, ...this.series().flatMap(s => s.values))));
  readonly aria = computed(() => this.labels().map((l, i) => `${l}: ${this.series().map(s => `${s.name} ${s.values[i]}`).join(', ')}`).join('; '));
  /** Groups never get wider than this, so one or two categories don't float in empty space. */
  readonly maxGroupW = 150;
  readonly groupW = computed(() => Math.min(this.maxGroupW, (this.w() - this.padL - this.padR) / Math.max(1, this.labels().length)));
  readonly offsetX = computed(() => (this.w() - this.padL - this.padR - this.groupW() * this.labels().length) / 2);
  readonly barW = computed(() => Math.max(4, Math.min(28, (this.groupW() * 0.64) / this.series().length - 3)));
  readonly tipLeft = computed(() => {
    const x = this.groupX(this.hover()) + this.groupW() / 2;
    return x > this.w() - 180 ? x - 176 : x + 14;
  });

  groupX(i: number) { return this.padL + this.offsetX() + i * this.groupW(); }
  barX(i: number, j: number) {
    const n = this.series().length;
    const total = n * this.barW() + (n - 1) * 3;
    return this.groupX(i) + (this.groupW() - total) / 2 + j * (this.barW() + 3);
  }
  y(v: number) { return this.padT + (this.height() - this.padT - this.padB) * (1 - v / this.scale().max); }
  barH(v: number) { return Math.max(v > 0 ? 2 : 0, this.height() - this.padB - this.y(v)); }
}

/* ------------------------------------------------------------------ donut */
export interface DonutSlice { label: string; value: number; color: string; }

@Component({
  selector: 'tp-donut',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="donut">
      <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 120 120" role="img" [attr.aria-label]="aria()">
        <circle cx="60" cy="60" r="46" class="donut__track" />
        @for (s of arcs(); track s.label; let i = $index) {
          <circle cx="60" cy="60" r="46" class="donut__arc" [style.stroke]="s.color" [attr.stroke-dasharray]="s.dash" [attr.stroke-dashoffset]="s.offset"
                  [class.donut__arc--dim]="hover() >= 0 && hover() !== i" (mouseenter)="hover.set(i)" (mouseleave)="hover.set(-1)" />
        }
        <text x="60" y="58" text-anchor="middle" class="donut__v">{{ hover() >= 0 ? slices()[hover()]!.value : total() }}</text>
        <text x="60" y="74" text-anchor="middle" class="donut__l">{{ hover() >= 0 ? pct(slices()[hover()]!.value) + '%' : centerLabel() }}</text>
      </svg>
      <ul class="donut__legend">
        @for (s of slices(); track s.label; let i = $index) {
          <li [class.on]="hover() === i" (mouseenter)="hover.set(i)" (mouseleave)="hover.set(-1)">
            <i [style.background]="s.color"></i><span>{{ s.label }}</span><b>{{ s.value }}</b><em>{{ pct(s.value) }}%</em>
          </li>
        }
      </ul>
    </div>
  `,
  styleUrl: './charts.scss',
})
export class DonutComponent {
  slices = input.required<DonutSlice[]>();
  size = input(150);
  centerLabel = input('total');
  readonly hover = signal(-1);
  readonly total = computed(() => this.slices().reduce((a, s) => a + s.value, 0));
  readonly aria = computed(() => this.slices().map(s => `${s.label}: ${s.value}`).join(', '));
  readonly arcs = computed(() => {
    const C = 2 * Math.PI * 46;
    const total = Math.max(1, this.total());
    const gap = this.slices().filter(s => s.value > 0).length > 1 ? 2 : 0;
    let acc = 0;
    return this.slices().map(s => {
      const len = (s.value / total) * C;
      const arc = { ...s, dash: `${Math.max(0, len - gap)} ${C}`, offset: -acc };
      acc += len;
      return arc;
    });
  });
  pct(v: number) { return Math.round((100 * v) / Math.max(1, this.total())); }
}

/* ------------------------------------------------------------------ funnel */
@Component({
  selector: 'tp-funnel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="fn">
      @for (s of steps(); track s.label; let i = $index; let last = $last) {
        <li>
          <div class="fn__top"><span>{{ s.label }}</span><b class="num">{{ s.value }}</b></div>
          <div class="fn__bar"><span [style.width.%]="(s.value / max()) * 100" [class.fn__bar--last]="last"></span></div>
          @if (i > 0 && rate(i) <= 100) {<em class="fn__rate">{{ rate(i) }}% of previous step</em>}
        </li>
      }
    </ol>
  `,
  styleUrl: './charts.scss',
})
export class FunnelComponent {
  steps = input.required<{ label: string; value: number }[]>();
  readonly max = computed(() => Math.max(1, ...this.steps().map(s => s.value)));
  rate(i: number) {
    const prev = this.steps()[i - 1]?.value ?? 0;
    return prev ? Math.round((100 * this.steps()[i]!.value) / prev) : 0;
  }
}

/* ------------------------------------------------------------------ sparkline */
@Component({
  selector: 'tp-spark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block' },
  template: `
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" [attr.height]="height()" width="100%" aria-hidden="true">
      <path [attr.d]="area()" [style.fill]="color()" class="spark__area" />
      <path [attr.d]="line()" [style.stroke]="color()" class="spark__line" vector-effect="non-scaling-stroke" />
    </svg>
  `,
  styleUrl: './charts.scss',
})
export class SparklineComponent {
  values = input.required<number[]>();
  color = input('var(--c1)');
  height = input(34);
  private pts = computed(() => {
    const v = this.values().length ? this.values() : [0, 0];
    const max = Math.max(1, ...v), min = Math.min(0, ...v);
    return v.map((n, i) => [v.length === 1 ? 50 : (i * 100) / (v.length - 1), 30 - ((n - min) / (max - min || 1)) * 26] as const);
  });
  readonly line = computed(() => this.pts().map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' '));
  readonly area = computed(() => `${this.line()} L100,32 L0,32 Z`);
}

export const CHARTS = [LineChartComponent, BarChartComponent, DonutComponent, FunnelComponent, SparklineComponent] as const;
