import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ago, initials } from '../../core/format';
import { Approval, label } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

export interface Decision { decision: 'approved' | 'declined'; note: string | null; }

/**
 * One availability question with everything a lead needs to answer without opening another page:
 * free hours against what is needed, current project and when it ends, interviews ahead, other open asks.
 */
@Component({
  selector: 'tp-approval-card',
  standalone: true,
  imports: [DatePipe, FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let a = item();
    <article class="ac" [class.ac--focus]="focus()" [class.ac--done]="a.status !== 'pending'">
      <div class="ac__head">
        @if (selectable() && a.canDecide) {
          <label class="ac__sel"><input type="checkbox" [checked]="selected()" (change)="toggled.emit()" [attr.aria-label]="'Select ' + a.name"></label>
        }
        <span class="avatar" [style.background]="a.avatarHue" aria-hidden="true">{{ initials(a.name) }}</span>
        <div class="grow" style="min-width: 0">
          <div class="ac__name">{{ a.name }}</div>
          <div class="small">{{ a.title ?? 'Candidate' }}</div>
        </div>
        <span class="status" [class]="'status status--' + a.status">{{ statusText() }}</span>
      </div>

      <div class="ac__for">
        <tp-icon name="briefcase" [size]="15" />
        <span>For <b>{{ a.requirementTitle ?? 'general availability' }}</b>@if (a.client) { · {{ a.client }}}</span>
      </div>

      <ul class="facts" aria-label="Availability">
        <li [class.ok]="a.freeHours >= a.hoursPerWeek" [class.bad]="a.freeHours < a.hoursPerWeek">
          <span class="facts__k">Free now</span><span class="facts__v">{{ a.freeHours }} h/week</span>
        </li>
        <li><span class="facts__k">Needs</span><span class="facts__v">{{ a.hoursPerWeek }} h/week@if (a.startDate) {<span class="tiny"> from {{ a.startDate | date: 'd MMM' }}</span>}</span></li>
        <li><span class="facts__k">Current project</span><span class="facts__v">{{ a.currentProject ?? 'None' }}@if (a.projectEndDate) {<span class="tiny"> until {{ a.projectEndDate | date: 'd MMM' }}</span>}</span></li>
        <li [class.warn]="a.upcomingInterviews > 0"><span class="facts__k">Interviews ahead</span><span class="facts__v">{{ a.upcomingInterviews }}</span></li>
        @if (a.otherPending) {<li class="warn"><span class="facts__k">Also asked for</span><span class="facts__v">{{ a.otherPending }} other role{{ a.otherPending > 1 ? 's' : '' }}</span></li>}
      </ul>

      @if (a.note) {<p class="ac__note"><tp-icon name="mail" [size]="14" /><span>{{ a.requestedBy ?? 'Sales' }}: {{ a.note }}</span></p>}
      <div class="tiny">Asked by {{ a.requestedBy ?? 'Sales' }} {{ ago(a.createdAt) }}@if (a.approver) { · to {{ a.approver }}}</div>

      @if (a.status !== 'pending' && a.status !== 'cancelled') {
        <div class="ac__result" [class.ac__result--no]="a.status === 'declined'">
          <tp-icon [name]="a.status === 'approved' ? 'check-circle' : 'x'" [size]="16" />
          <span>{{ a.status === 'approved' ? 'Approved' : 'Declined' }} by {{ a.decidedBy ?? 'a lead' }}@if (a.decidedVia) { from {{ via(a.decidedVia) }}}@if (a.decidedAt) { · {{ ago(a.decidedAt) }}}@if (a.decisionNote) {<span>: “{{ a.decisionNote }}”</span>}</span>
        </div>
      }

      @if (a.canDecide) {
        @if (noteOpen()) {
          <input class="input" [(ngModel)]="note" name="note" maxlength="500" placeholder="Note for Sales (optional)" aria-label="Note for Sales">
        }
        <div class="ac__acts">
          <button type="button" class="btn btn--primary btn--lg grow" [disabled]="busy()" (click)="decided.emit({ decision: 'approved', note: note.trim() || null })">
            <tp-icon name="check" [size]="18" />{{ busy() ? 'Saving…' : 'Approve' }}
          </button>
          <button type="button" class="btn btn--secondary btn--lg grow" [disabled]="busy()" (click)="decided.emit({ decision: 'declined', note: note.trim() || null })">
            <tp-icon name="x" [size]="18" />Decline
          </button>
          @if (!noteOpen()) {<button type="button" class="btn btn--plain btn--sm" (click)="noteOpen.set(true)">Add a note</button>}
        </div>
      }
      <ng-content />
    </article>
  `,
  styles: [`
    .ac { display: flex; flex-direction: column; gap: 12px; padding: 18px 20px; background: var(--surface); border: 1px solid var(--hair); border-radius: var(--r-card); }
    .ac--focus { border-color: var(--primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent); }
    .ac--done { background: var(--surface-2); }
    .ac__head { display: flex; align-items: center; gap: 12px; }
    .ac__sel { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 44px; cursor: pointer; }
    .ac__sel input { width: 18px; height: 18px; }
    .ac__name { font: 600 16px/1.3 var(--font); color: var(--ink); }
    .ac__for { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--ink); }
    .status { flex: 0 0 auto; font: 600 12px/1 var(--font-ui); padding: 6px 10px; border-radius: 999px; background: var(--surface-2); color: var(--muted); }
    .status--pending { background: var(--warn-bg); color: var(--ink); }
    .status--approved { background: var(--good-bg); color: var(--ink); }
    .status--declined { background: var(--surface-3); color: var(--ink); }
    .facts { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
    .facts li { display: flex; flex-direction: column; gap: 3px; padding: 9px 11px; border-radius: var(--r-control); background: var(--surface-2); border-left: 3px solid transparent; }
    .facts li.ok { border-left-color: var(--good); }
    .facts li.bad, .facts li.warn { border-left-color: var(--warn); }
    .facts__k { font: 500 11px/1.2 var(--font-ui); color: var(--muted); text-transform: uppercase; letter-spacing: .03em; }
    .facts__v { font: 600 14px/1.3 var(--font); color: var(--ink); }
    .ac__note { display: flex; gap: 8px; align-items: flex-start; margin: 0; padding: 10px 12px; border-radius: var(--r-control); background: var(--tint); font-size: 14px; }
    .ac__result { display: flex; gap: 8px; align-items: flex-start; font-size: 14px; color: var(--ink); }
    .ac__result tp-icon { color: var(--good); margin-top: 2px; }
    .ac__result--no tp-icon { color: var(--warn); }
    .ac__acts { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .ac__acts .btn--lg { min-height: 48px; min-width: 130px; }
  `],
})
export class ApprovalCardComponent {
  readonly item = input.required<Approval>();
  readonly busy = input(false);
  readonly focus = input(false);
  readonly selectable = input(false);
  readonly selected = input(false);
  readonly decided = output<Decision>();
  readonly toggled = output<void>();
  readonly noteOpen = signal(false);
  note = '';
  readonly initials = initials;
  readonly ago = ago;
  via(v: string) { return label(v); }
  readonly statusText = computed(() => ({ pending: 'Waiting', approved: 'Approved', declined: 'Declined', cancelled: 'Withdrawn' })[this.item().status]);
}
