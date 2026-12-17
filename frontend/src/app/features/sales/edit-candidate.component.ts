import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { EditCandidate, EditablePerson, ManagerOption, ProjectInfo } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { DialogComponent, SkillEditorComponent } from '../../shared/ui';

/** A manager edits one person in their team: details, skills, who they report to, project, role, hours and end date. */
@Component({
  selector: 'tp-edit-candidate',
  standalone: true,
  imports: [FormsModule, DialogComponent, SkillEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tp-dialog [heading]="'Edit ' + (person()?.fullName ?? '')" [open]="!!person()" (closed)="closed.emit()">
      @if (person()) {
        <div class="grid" style="--min: 200px; gap: 14px">
          <label class="field">Full name<input class="input" [(ngModel)]="fullName" name="fn" maxlength="120"></label>
          <label class="field">Job title<input class="input" [(ngModel)]="title" name="ttl" maxlength="200"></label>
          <label class="field">Location<input class="input" [(ngModel)]="location" name="loc" maxlength="200"></label>
          <label class="field">Years of experience<input class="input" type="number" min="0" max="50" step="0.5" [(ngModel)]="years" name="yrs"></label>
          <label class="field">Reports to
            <select class="select" [(ngModel)]="managerId" name="mgr">
              <option value="">Not set</option>
              @for (m of managers(); track m.id) {<option [value]="m.id">{{ m.fullName }} · {{ m.teamSize }} in team</option>}
            </select>
          </label>
          @if (isCandidate()) {<label class="field">Project
            <select class="select" [(ngModel)]="projectId" name="proj">
              <option value="">Not on a project</option>
              @for (p of projects(); track p.id) {<option [value]="p.id">{{ p.name }}{{ p.client ? ' · ' + p.client : '' }}</option>}
            </select>
          </label>
          <label class="field">Role on the project<input class="input" [(ngModel)]="projectRole" name="role" maxlength="200" placeholder="e.g. Tech lead, API layer"></label>
          <label class="field">Project ends<input class="input" type="date" [(ngModel)]="endDate" name="end"></label>}
        </div>
        @if (isCandidate()) {
        <tp-skill-editor [(skills)]="skills" [suggestions]="catalog()" label="Skills" placeholder="Add a skill and press Enter" />
        <div class="field">
          <div class="row row--between"><span>Hours booked per week</span><span class="num strong">{{ hours }} / 40 h · {{ 40 - hours }} h free</span></div>
          <input type="range" min="0" max="40" step="2" [(ngModel)]="hours" name="hours" aria-label="Hours booked per week">
        </div>
        <label class="check"><input type="checkbox" [(ngModel)]="openToWork" name="open"> Open to new work</label>
        }
        <p class="tiny" style="margin:0">{{ person()!.fullName }} gets a notification with the new details.</p>
        <div class="card__foot">
          <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="save()">{{ busy() ? 'Saving…' : 'Save changes' }}</button>
          <button type="button" class="btn btn--ghost" (click)="closed.emit()">Cancel</button>
          <span class="grow"></span>
          @if (!confirmRemove()) {<button type="button" class="btn btn--ghost btn--danger" (click)="confirmRemove.set(true)">Remove from pool</button>}
        </div>
        @if (confirmRemove()) {
          <div class="remove" role="alert">
            <p class="small" style="margin:0"><b>Remove {{ person()!.fullName }} from the pool?</b> They disappear from the pool, matching and your team. Their history is kept, and an admin can turn them back on in Admin &gt; Users.@if (person()!.kind === 'candidate') { If they have an account, they cannot sign in until then.}</p>
            <div class="row" style="gap: 8px; margin-top: 10px">
              <button type="button" class="btn btn--danger btn--sm" [disabled]="busy()" (click)="remove()">Yes, remove</button>
              <button type="button" class="btn btn--ghost btn--sm" (click)="confirmRemove.set(false)">Keep</button>
            </div>
          </div>
        }
      }
    </tp-dialog>
  `,
  styles: [`.remove { margin-top: 12px; padding: 12px 14px; border: 1px solid var(--alert); border-radius: var(--r-card); background: var(--surface); } .btn--danger { color: var(--alert); } .btn--danger.btn--sm { background: var(--alert); color: #fff; border-color: var(--alert); } .check { display: inline-flex; align-items: center; gap: 8px; font: 500 14px var(--font-ui); min-height: 44px; }`],
})
export class EditCandidateComponent {
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly person = input<EditablePerson | null>(null);
  readonly catalog = signal<string[]>([]);
  readonly isCandidate = () => this.person()?.kind === 'candidate';
  readonly closed = output<void>();
  readonly saved = output<void>();
  readonly managers = signal<ManagerOption[]>([]);
  readonly projects = signal<ProjectInfo[]>([]);
  readonly busy = signal(false);
  readonly confirmRemove = signal(false);
  managerId = '';
  fullName = '';
  title = '';
  location = '';
  years = 0;
  skills: string[] = [];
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
        this.confirmRemove.set(false);
        this.managerId = c.managerId ?? '';
        this.fullName = c.fullName;
        this.title = c.title ?? '';
        this.location = c.location ?? '';
        this.years = c.yearsExperience ?? 0;
        if (c.kind === 'candidate') {
          this.projectId = c.projectId ?? '';
          this.projectRole = c.projectRole ?? '';
          this.endDate = c.projectEndDate ?? '';
          this.hours = c.hoursBooked;
          this.openToWork = c.openToWork;
          this.skills = [...(c.skills ?? [])];
          this.api.skills().subscribe({ next: k => this.catalog.set(k.map(x => x.name)), error: () => {} });
          this.api.activeProjects().subscribe({ next: p => this.projects.set(p) });
        }
        this.api.managers().subscribe({ next: m => this.managers.set(m) });
      });
    });
  }

  remove() {
    const c = this.person()!;
    this.busy.set(true);
    this.api.removeMember(c.id).subscribe({
      next: () => { this.busy.set(false); this.ui.say(`${c.fullName} was removed from the pool.`); this.saved.emit(); this.closed.emit(); },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  save() {
    const c = this.person()!;
    this.busy.set(true);
    const body: EditCandidate = { managerId: this.managerId, fullName: this.fullName, title: this.title, location: this.location, yearsExperience: Number(this.years) };
    if (c.kind === 'candidate') Object.assign(body, {
      projectId: this.projectId, projectRole: this.projectRole, projectEndDate: this.endDate,
      hoursBooked: Number(this.hours), openToWork: this.openToWork, skills: this.skills,
    });
    this.api.editCandidate(c.id, body).subscribe({
      next: () => { this.busy.set(false); this.ui.say(`Saved. ${c.fullName} has been told.`); this.saved.emit(); this.closed.emit(); },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
