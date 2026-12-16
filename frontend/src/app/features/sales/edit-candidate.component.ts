import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { CandidateTrack, ManagerOption, ProjectInfo } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { DialogComponent } from '../../shared/ui';

/** A manager edits one candidate: who they report to, the project they're on, their role, hours and end date. */
@Component({
  selector: 'tp-edit-candidate',
  standalone: true,
  imports: [FormsModule, DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tp-dialog [heading]="'Edit ' + (person()?.fullName ?? '')" [open]="!!person()" (closed)="closed.emit()">
      @if (person()) {
        <div class="grid" style="--min: 200px; gap: 14px">
          <label class="field">Reports to
            <select class="select" [(ngModel)]="managerId" name="mgr">
              <option value="">Not set</option>
              @for (m of managers(); track m.id) {<option [value]="m.id">{{ m.fullName }} · {{ m.teamSize }} in team</option>}
            </select>
          </label>
          <label class="field">Project
            <select class="select" [(ngModel)]="projectId" name="proj">
              <option value="">Not on a project</option>
              @for (p of projects(); track p.id) {<option [value]="p.id">{{ p.name }}{{ p.client ? ' · ' + p.client : '' }}</option>}
            </select>
          </label>
          <label class="field">Role on the project<input class="input" [(ngModel)]="projectRole" name="role" maxlength="200" placeholder="e.g. Tech lead, API layer"></label>
          <label class="field">Project ends<input class="input" type="date" [(ngModel)]="endDate" name="end"></label>
        </div>
        <div class="field">
          <div class="row row--between"><span>Hours booked per week</span><span class="num strong">{{ hours }} / 40 h · {{ 40 - hours }} h free</span></div>
          <input type="range" min="0" max="40" step="2" [(ngModel)]="hours" name="hours" aria-label="Hours booked per week">
        </div>
        <label class="check"><input type="checkbox" [(ngModel)]="openToWork" name="open"> Open to new work</label>
        <p class="tiny" style="margin:0">{{ person()!.fullName }} gets a notification with the new details.</p>
        <div class="card__foot">
          <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="save()">{{ busy() ? 'Saving…' : 'Save changes' }}</button>
          <button type="button" class="btn btn--ghost" (click)="closed.emit()">Cancel</button>
        </div>
      }
    </tp-dialog>
  `,
  styles: [`.check { display: inline-flex; align-items: center; gap: 8px; font: 500 14px var(--font-ui); min-height: 44px; }`],
})
export class EditCandidateComponent {
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly person = input<CandidateTrack | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();
  readonly managers = signal<ManagerOption[]>([]);
  readonly projects = signal<ProjectInfo[]>([]);
  readonly busy = signal(false);
  managerId = '';
  projectId = '';
  projectRole = '';
  endDate = '';
  hours = 0;
  openToWork = true;

  constructor() {
    effect(() => {
      const c = this.person();
      if (!c) return;
      untracked(() => {
        this.managerId = c.managerId ?? '';
        this.projectId = c.projectId ?? '';
        this.projectRole = c.projectRole ?? '';
        this.endDate = c.projectEndDate ?? '';
        this.hours = c.hoursBooked;
        this.openToWork = c.openToWork;
        this.api.managers().subscribe({ next: m => this.managers.set(m) });
        this.api.activeProjects().subscribe({ next: p => this.projects.set(p) });
      });
    });
  }

  save() {
    const c = this.person()!;
    this.busy.set(true);
    this.api.editCandidate(c.id, {
      managerId: this.managerId, projectId: this.projectId, projectRole: this.projectRole, projectEndDate: this.endDate,
      hoursBooked: Number(this.hours), openToWork: this.openToWork,
    }).subscribe({
      next: () => { this.busy.set(false); this.ui.say(`Saved. ${c.fullName} has been told.`); this.saved.emit(); this.closed.emit(); },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
