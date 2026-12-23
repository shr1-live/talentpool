import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, input, model, output, signal, viewChild } from '@angular/core';
import { scoreTone } from '../core/format';
import { IconComponent } from './icon.component';
import { SparklineComponent } from './charts';

export * from './charts';

export { IconComponent } from './icon.component';

/** iOS-style on/off switch (square in the 55 theme). */
@Component({
  selector: 'tp-switch',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" role="switch" class="sw" [class.sw--compact]="compact()" [attr.aria-checked]="checked()" [disabled]="disabled()" (click)="flip()">
      <span class="sw__text"><span class="sw__label">{{ label() }}</span>@if (help()) {<span class="sw__help">{{ help() }}</span>}</span>
      <span class="sw__track" aria-hidden="true"><span class="sw__knob"></span></span>
    </button>`,
  styles: [`
    .sw { display: flex; align-items: center; justify-content: space-between; gap: 16px; width: 100%; min-height: 48px; padding: 6px 0; border: none; background: none; cursor: pointer; text-align: left; }
    .sw--compact { min-height: 40px; width: auto; justify-content: flex-start; gap: 12px; }
    .sw:disabled { opacity: .5; cursor: not-allowed; }
    .sw__text { display: flex; flex-direction: column; gap: 1px; }
    .sw__label { font: 500 14px/1.35 var(--font-ui); color: var(--ink); }
    .sw__help { font: 400 13px/1.4 var(--font-ui); color: var(--faint); }
    .sw__track { flex: 0 0 auto; position: relative; width: 44px; height: 26px; border-radius: 999px; background: var(--switch-off); transition: background .2s ease; }
    .sw__knob { position: absolute; top: 2px; left: 2px; width: 22px; height: 22px; border-radius: 999px; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .2s ease; }
    [aria-checked='true'] .sw__track { background: var(--switch-on); }
    [aria-checked='true'] .sw__knob { transform: translateX(18px); }
    :host-context([data-theme='ff55']) .sw__track, :host-context([data-theme='ff55']) .sw__knob { border-radius: 0; }
  `],
})
export class SwitchComponent {
  label = input.required<string>();
  help = input<string>('');
  disabled = input(false);
  compact = input(false);
  checked = model(false);
  changed = output<boolean>();
  flip() { this.checked.set(!this.checked()); this.changed.emit(this.checked()); }
}

/** Circular score indicator. */
@Component({
  selector: 'tp-ring',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ring" role="img" [attr.aria-label]="value() + '% match'" [style.width.px]="size()" [style.height.px]="size()"
         [style.background]="'conic-gradient(' + tone() + ' ' + value() * 3.6 + 'deg, var(--track) 0)'">
      <div class="ring__in" [style.width.px]="size() - thickness() * 2" [style.height.px]="size() - thickness() * 2">
        <span class="ring__v" [style.color]="tone()" [style.font-size.px]="size() > 80 ? 24 : size() > 56 ? 17 : 13">{{ value() }}<small>%</small></span>
        @if (caption()) {<span class="ring__c">{{ caption() }}</span>}
      </div>
    </div>`,
  styles: [`
    .ring { flex: 0 0 auto; border-radius: 999px; display: flex; align-items: center; justify-content: center; }
    .ring__in { border-radius: 999px; background: var(--surface); display: flex; flex-direction: column; align-items: center; justify-content: center; }
    .ring__v { font-weight: 700; font-family: var(--font); line-height: 1; letter-spacing: -0.02em; }
    .ring__v small { font-size: .6em; margin-left: 1px; }
    .ring__c { font: 500 11px/1.3 var(--font-ui); color: var(--faint); margin-top: 2px; }
  `],
})
export class RingComponent {
  value = input.required<number>();
  size = input(64);
  caption = input('');
  thickness = computed(() => (this.size() > 80 ? 8 : 6));
  tone = computed(() => scoreTone(this.value()));
}

/** KPI tile with an icon and a context line. */
@Component({
    selector: 'tp-kpi',
    imports: [IconComponent, SparklineComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="kpi">
      <div class="kpi__top"><span class="kpi__label">{{ label() }}</span>@if (icon()) {<span class="kpi__icon"><tp-icon [name]="icon()" [size]="16" /></span>}</div>
      <div class="kpi__mid">
        <span class="kpi__value">{{ value() }}</span>
        @if (delta() !== null && delta() !== 0) {<span class="kpi__delta" [class.kpi__delta--down]="delta()! < 0" [attr.title]="deltaHint()" [attr.aria-label]="(delta()! > 0 ? 'Up ' : 'Down ') + abs(delta()!) + ' percent ' + deltaHint()">{{ delta()! > 0 ? '▲' : '▼' }} {{ abs(delta()!) }}%</span>}
      </div>
      @if (progress() !== null) {<div class="kpi__bar" role="img" [attr.aria-label]="progress() + ' percent'"><span [style.width.%]="progress()"></span></div>}
      @if (spark().length) {<tp-spark [values]="spark()" [color]="sparkColor()" [height]="30" />}
      @if (note()) {<span class="kpi__note" [class.kpi__note--good]="tone() === 'good'" [class.kpi__note--warn]="tone() === 'warn'">{{ note() }}</span>}
    </div>`,
    styles: [`
    :host { display: block; min-width: 0; }
    .kpi { height: 100%; background: var(--surface); border: 1px solid var(--card-border); border-radius: var(--r-card); box-shadow: var(--shadow-card); padding: 18px 20px; display: flex; flex-direction: column; gap: 6px; }
    .kpi__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .kpi__label { font: 500 13px/1.3 var(--font-ui); color: var(--muted); }
    .kpi__icon { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--tint); color: var(--link); }
    :host-context([data-theme='ff55']) .kpi__icon { border-radius: 0; }
    .kpi__mid { display: flex; align-items: baseline; gap: 10px; }
    .kpi__value { font: 600 30px/1.1 var(--font); color: var(--head); letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
    .kpi__delta { font: 700 12px/1 var(--font-ui); color: var(--good); white-space: nowrap; }
    .kpi__delta--down { color: var(--alert); }
    .kpi__bar { height: 6px; border-radius: 3px; background: var(--surface-3); overflow: hidden; }
    .kpi__bar span { display: block; height: 100%; border-radius: 3px; background: var(--primary); }
    .kpi__note { font: 500 12px/1.4 var(--font-ui); color: var(--faint); }
    .kpi__note--good { color: var(--muted); } .kpi__note--warn { color: var(--warn); }
  `]
})
export class KpiComponent {
  label = input.required<string>();
  value = input.required<string | number>();
  note = input('');
  icon = input('');
  tone = input<'good' | 'warn' | ''>('');
  spark = input<number[]>([]);
  sparkColor = input('var(--c1)');
  /** Percent change vs the previous period; null hides it. */
  delta = input<number | null>(null);
  /** What the change is measured against, shown on hover and read out by screen readers. */
  deltaHint = input('');
  /** 0 to 100: draws a thin bar under the number, for rates and shares. */
  progress = input<number | null>(null);
  abs = Math.abs;
}

/** Page title: eyebrow, title, one-line subtitle, actions on the right. */
@Component({
  selector: 'tp-page-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="ph">
      <div class="ph__text">
        @if (eyebrow()) {<span class="eyebrow">{{ eyebrow() }}</span>}
        <h1 class="title">{{ title() }}</h1>
        @if (subtitle()) {<p class="subtitle">{{ subtitle() }}</p>}
      </div>
      <div class="ph__actions"><ng-content /></div>
    </header>`,
  styles: [`
    .ph { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px 24px; }
    .ph__text { flex: 1 1 420px; min-width: 0; }
    .ph__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .ph__actions:empty { display: none; }
  `],
})
export class PageHeaderComponent {
  eyebrow = input('');
  title = input.required<string>();
  subtitle = input('');
}

/** Empty state with an icon, a line of text and an optional action. */
@Component({
    selector: 'tp-empty',
    imports: [IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="empty">
      <span class="empty__icon"><tp-icon [name]="icon()" [size]="24" /></span>
      <p class="h3" style="margin:0">{{ title() }}</p>
      @if (text()) {<p class="help">{{ text() }}</p>}
      <ng-content />
    </div>`
})
export class EmptyComponent {
  icon = input('info');
  title = input.required<string>();
  text = input('');
}

/** Chip input for skills: type and press Enter (or comma) to add, Backspace to remove the last one. */
@Component({
    selector: 'tp-skill-editor',
    imports: [IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="se" [class.se--focus]="focused()" (click)="box.focus()">
      @for (s of skills(); track s) {
        <span class="chip" [class.chip--learn]="variant() === 'learning'" [class.chip--good]="variant() === 'has'" [class.chip--tint]="variant() === 'plain'">
          {{ s }}<button type="button" [attr.aria-label]="'Remove ' + s" (click)="$event.stopPropagation(); remove(s)"><tp-icon name="x" [size]="12" [stroke]="2.2" /></button>
        </span>
      }
      <input #box class="se__input" [attr.aria-label]="label()" [attr.list]="listId" [placeholder]="skills().length ? '' : placeholder()"
             (keydown)="key($event, box)" (blur)="focused.set(false); commit(box)" (focus)="focused.set(true)" autocomplete="off">
      <datalist [id]="listId">@for (o of suggestions(); track o) {<option [value]="o"></option>}</datalist>
    </div>`,
    styles: [`
    .se { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 44px; padding: 7px 10px; border: 1px solid var(--input-border); border-radius: var(--r-control); background: var(--input-bg); cursor: text; transition: border-color 140ms ease, box-shadow 140ms ease; }
    .se--focus { border-color: var(--primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent); }
    .se__input { flex: 1 1 140px; min-width: 120px; border: none; outline: none; background: transparent; font: 400 15px/1.4 var(--font); padding: 4px 2px; }
  `]
})
export class SkillEditorComponent {
  private static seq = 0;
  readonly listId = `skills-${++SkillEditorComponent.seq}`;
  skills = model<string[]>([]);
  suggestions = input<string[]>([]);
  label = input('Skills');
  placeholder = input('Type a skill and press Enter');
  variant = input<'has' | 'learning' | 'plain'>('has');
  readonly focused = signal(false);

  key(e: KeyboardEvent, box: HTMLInputElement) {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); this.commit(box); }
    else if (e.key === 'Backspace' && !box.value && this.skills().length) this.skills.set(this.skills().slice(0, -1));
  }

  commit(box: HTMLInputElement) {
    const v = box.value.replace(/,/g, '').trim();
    box.value = '';
    if (v && !this.skills().some(s => s.toLowerCase() === v.toLowerCase())) this.skills.set([...this.skills(), v]);
  }

  remove(s: string) { this.skills.set(this.skills().filter(x => x !== s)); }
}

/** Horizontal bar with a label and a value, used by dashboards. */
@Component({
  selector: 'tp-bar-row',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar-row">
      <span class="bar-row__l">{{ label() }}</span>
      <div class="track" [class.track--good]="good()" aria-hidden="true"><span [style.width.%]="width()"></span></div>
      <span class="bar-row__v num">{{ value() }}</span>
    </div>`,
  styles: [`
    .bar-row { display: grid; grid-template-columns: minmax(100px, 150px) minmax(0, 1fr) 56px; align-items: center; gap: 12px; }
    .bar-row__l { font: 500 13px/1.3 var(--font-ui); color: var(--ink); }
    .bar-row__v { font: 700 13px/1 var(--font-ui); text-align: right; }
  `],
})
export class BarRowComponent {
  label = input.required<string>();
  value = input.required<string | number>();
  ratio = input.required<number>();
  good = input(false);
  width = computed(() => Math.max(0, Math.min(100, this.ratio() * 100)));
}

/** Simple loading placeholder. */
@Component({ selector: 'tp-loading', standalone: true, changeDetection: ChangeDetectionStrategy.Eager,
 template: `<div class="skeleton" [style.min-height.px]="height()" aria-label="Loading" role="status"></div>` })
export class LoadingComponent { height = input(160); }

/** Signal helper for a "busy" flag around async work. */
export function busyFlag() {
  const busy = signal(false);
  return {
    busy,
    async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
      if (busy()) return undefined;
      busy.set(true);
      try { return await fn(); } finally { busy.set(false); }
    },
  };
}

/**
 * Modal dialog on the native <dialog> element: focus is trapped, Escape closes it, and the page behind is inert.
 * Open it by setting [open]; it emits (closed) when dismissed.
 */
@Component({
    selector: 'tp-dialog',
    imports: [IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <dialog #dlg class="dlg" [class.dlg--wide]="wide()" [attr.aria-labelledby]="id" (close)="closed.emit()" (click)="backdrop($event)">
      <div class="dlg__box">
        <div class="dlg__head">
          <h2 class="h2" [id]="id">{{ heading() }}</h2>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Close" (click)="dlg.close()"><tp-icon name="x" [size]="16" /></button>
        </div>
        <ng-content />
      </div>
    </dialog>
  `,
    styles: [`
    .dlg { border: none; padding: 0; background: transparent; max-width: min(480px, calc(100vw - 24px)); width: 100%; color: var(--ink); }
    .dlg--wide { max-width: min(960px, calc(100vw - 24px)); }
    .dlg::backdrop { background: rgba(10, 12, 40, 0.42); }
    .dlg__box { background: var(--surface); border-radius: var(--r-card, 16px); padding: 22px 24px 24px; display: flex; flex-direction: column; gap: 16px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.22); }
    .dlg__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  `]
})
export class DialogComponent {
  private static seq = 0;
  readonly id = `tp-dlg-${++DialogComponent.seq}`;
  readonly heading = input.required<string>();
  readonly open = input(false);
  /** Wider box for previews such as a PDF. */
  readonly wide = input(false);
  readonly closed = output<void>();
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => {
      const el = this.dlg().nativeElement;
      if (this.open() && !el.open) el.showModal();
      else if (!this.open() && el.open) el.close();
    });
  }

  /** Clicking the dimmed area outside the box closes it. */
  backdrop(e: MouseEvent) { if (e.target === this.dlg().nativeElement) this.dlg().nativeElement.close(); }
}

/** 1 to 5 rating as a row of buttons (radio group). */
@Component({
  selector: 'tp-rating',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rate" role="radiogroup" [attr.aria-label]="label()">
      @for (n of steps; track n) {
        <button type="button" role="radio" [attr.aria-checked]="value() === n" [attr.aria-label]="n + ' of 5'" (click)="value.set(value() === n ? null : n)">{{ n }}</button>
      }
    </div>
  `,
  styles: [`
    .rate { display: inline-flex; gap: 6px; }
    .rate button { width: 40px; height: 40px; border: 1px solid var(--hair); border-radius: var(--r-control); background: var(--surface); font: 600 15px var(--font-ui); color: var(--muted); cursor: pointer; }
    .rate button:hover { border-color: var(--input-border); color: var(--ink); }
    .rate button[aria-checked='true'] { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  `],
})
export class RatingComponent {
  readonly label = input.required<string>();
  readonly value = model<number | null>(null);
  readonly steps = [1, 2, 3, 4, 5];
}

/** Saves a Blob as a file (exports, calendar files). */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
