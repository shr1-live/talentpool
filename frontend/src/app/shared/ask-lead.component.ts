import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Approval, Approver, Requirement } from '../core/models';
import { UiService } from '../core/ui.service';
import { DialogComponent } from './ui';

export interface AskPerson { profileId: string; name: string; }

/**
 * "Ask a lead": Sales asks a team lead to confirm one or more people are free. Everything is filled in from the
 * requirement (hours, start date) and "Any lead" is the default, so the usual case is one click.
 */
@Component({
  selector: 'tp-ask-lead',
  standalone: true,
  imports: [FormsModule, DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tp-dialog [heading]="heading()" [open]="people().length > 0" (closed)="closed.emit()">
      @if (people().length) {
        <p class="help" style="margin:0">The lead gets it in TalentPool, by email and in Teams, with Approve and Decline buttons that work on a phone. Approving adds {{ people().length === 1 ? 'them' : 'everyone' }} to the shortlist.</p>
        <label class="field">Requirement
          <select class="select" [ngModel]="reqId()" (ngModelChange)="pickReq($event)" name="req">
            <option [ngValue]="null">General availability (no requirement)</option>
            @for (r of reqs(); track r.id) {<option [ngValue]="r.id">{{ r.shortTitle || r.title }}{{ r.client ? ' · ' + r.client : '' }}</option>}
          </select>
        </label>
        <div class="grid" style="--min: 140px; gap: 14px">
          <label class="field">Ask
            <select class="select" [(ngModel)]="approverId" name="lead">
              <option [ngValue]="null">Any team lead (first answer wins)</option>
              @for (a of approvers(); track a.id) {<option [ngValue]="a.id">{{ a.fullName }}{{ a.pending ? ' · ' + a.pending + ' waiting' : '' }}</option>}
            </select>
          </label>
          <label class="field">Hours per week<input class="input" type="number" min="1" max="40" [(ngModel)]="hours" name="hours"></label>
          <label class="field">From<input class="input" type="date" [(ngModel)]="start" name="start"></label>
        </div>
        <label class="field">Note <span class="field__hint">(optional)</span><input class="input" [(ngModel)]="note" name="note" maxlength="500" placeholder="For example: client wants profiles by Friday"></label>
        <div class="card__foot" style="margin-top: 4px">
          <button type="button" class="btn btn--primary" [disabled]="busy() || hours < 1 || hours > 40" (click)="send()">{{ busy() ? 'Sending…' : 'Ask lead' }}</button>
          <button type="button" class="btn btn--ghost" (click)="closed.emit()">Cancel</button>
        </div>
      }
    </tp-dialog>
  `,
})
export class AskLeadComponent {
  private api = inject(ApiService);
  private ui = inject(UiService);
  /** Who to ask about. Empty closes the dialog. */
  readonly people = input<AskPerson[]>([]);
  /** Pre-selected requirement, if the page has one. */
  readonly requirementId = input<string | null>(null);
  readonly closed = output<void>();
  readonly done = output<Approval[]>();

  readonly reqs = signal<Requirement[]>([]);
  readonly approvers = signal<Approver[]>([]);
  readonly reqId = signal<string | null>(null);
  readonly busy = signal(false);
  approverId: string | null = null;
  hours = 40;
  start = '';
  note = '';

  readonly heading = computed(() => {
    const p = this.people();
    return p.length === 1 ? `Ask a lead about ${p[0].name}` : `Ask a lead about ${p.length} people`;
  });

  constructor() {
    effect(() => {
      if (!this.people().length) return;
      const preset = this.requirementId();
      untracked(() => {
        this.note = '';
        this.api.approvers().subscribe({ next: a => this.approvers.set(a) });
        this.api.requirements('open').subscribe({
          next: list => { this.reqs.set(list); this.pickReq(preset && list.some(r => r.id === preset) ? preset : null); },
          error: () => this.pickReq(null),
        });
      });
    });
  }

  pickReq(id: string | null) {
    this.reqId.set(id);
    const r = this.reqs().find(x => x.id === id);
    this.hours = r?.hoursNeeded ?? 40;
    this.start = r?.startDate ?? '';
  }

  send() {
    this.busy.set(true);
    this.api.askApproval({
      profileIds: this.people().map(p => p.profileId), requirementId: this.reqId(), approverId: this.approverId,
      hoursPerWeek: this.hours, startDate: this.start || null, note: this.note.trim() || null,
    }).subscribe({
      next: list => {
        this.busy.set(false);
        const lead = this.approvers().find(a => a.id === this.approverId)?.fullName;
        this.ui.say(`Asked ${lead ?? 'the team leads'}. You'll get a notification when they answer.`);
        this.done.emit(list);
        this.closed.emit();
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
