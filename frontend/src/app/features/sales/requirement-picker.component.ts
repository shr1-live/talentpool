import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { dateOnly } from '../../core/format';
import { IconComponent } from '../../shared/icon.component';
import { SalesState } from './sales-state.service';

/** Requirement selector plus its key facts, shared by Ranked and Interviews. */
@Component({
    selector: 'tp-requirement-picker',
    imports: [FormsModule, IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    @if (state.requirements().length) {
      <div class="card card--tight picker">
        <label class="field picker__select">Requirement
          <select class="select" [ngModel]="$safeNavigationMigration(state.selected()?.id)" (ngModelChange)="state.selectedId.set($event)">
            @for (r of state.requirements(); track r.id) {<option [value]="r.id">{{ r.title }}@if (r.client) { — {{ r.client }}}</option>}
          </select>
        </label>
        @if (state.selected(); as r) {
          <div class="facts">
            <div><span class="tiny">Must have</span><div class="chips">@for (s of r.must; track s) {<span class="chip chip--tint">{{ s }}</span>}</div></div>
            @if (r.nice.length) {<div><span class="tiny">Nice to have</span><div class="chips">@for (s of r.nice; track s) {<span class="chip">{{ s }}</span>}</div></div>}
            <div><span class="tiny">Needs</span><div class="fact"><tp-icon name="hours" [size]="14" />{{ r.hoursNeeded }} h/wk · {{ r.minExperience }}+ yrs</div></div>
            @if (r.startDate) {<div><span class="tiny">Starts</span><div class="fact"><tp-icon name="calendar" [size]="14" />{{ dateOnly(r.startDate) }}</div></div>}
          </div>
        }
      </div>
    }
  `,
    styles: [`
    .picker { flex-direction: row; flex-wrap: wrap; align-items: flex-end; gap: 16px 28px; }
    .picker__select { flex: 0 1 380px; }
    .facts { flex: 1 1 420px; display: flex; flex-wrap: wrap; gap: 12px 28px; }
    .facts > div { display: flex; flex-direction: column; gap: 6px; }
    .fact { display: inline-flex; align-items: center; gap: 6px; min-height: 26px; font: 600 13px var(--font-ui); }
  `]
})
export class RequirementPickerComponent {
  readonly state = inject(SalesState);
  readonly dateOnly = dateOnly;
}
