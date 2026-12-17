import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { ProjectInfo } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { DialogComponent, SkillEditorComponent } from '../../shared/ui';

/** A manager adds a resource to the pool: someone who has no account yet. With an email, signing up later claims the profile. */
@Component({
  selector: 'tp-add-resource',
  standalone: true,
  imports: [FormsModule, DialogComponent, SkillEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tp-dialog heading="Add a resource to the pool" [open]="open()" (closed)="closed.emit()">
      <p class="small" style="margin:0 0 12px">For someone who is not on TalentPool yet. They join your team and show up in the talent pool and in matching. If you add their email, they can create an account later and take over this profile.</p>
      <div class="grid" style="--min: 200px; gap: 14px">
        <label class="field">Full name *<input class="input" [(ngModel)]="fullName" name="ar-name" maxlength="120" autocomplete="off"></label>
        <label class="field">Work email (optional)<input class="input" type="email" [(ngModel)]="email" name="ar-email" maxlength="254" autocomplete="off"></label>
        <label class="field">Job title<input class="input" [(ngModel)]="title" name="ar-title" maxlength="200" placeholder="e.g. Senior .NET Engineer"></label>
        <label class="field">Years of experience<input class="input" type="number" min="0" max="50" step="0.5" [(ngModel)]="years" name="ar-years"></label>
        <label class="field">Location<input class="input" [(ngModel)]="location" name="ar-loc" maxlength="200"></label>
        <label class="field">Project
          <select class="select" [(ngModel)]="projectId" name="ar-proj">
            <option value="">Not on a project</option>
            @for (p of projects(); track p.id) {<option [value]="p.id">{{ p.name }}{{ p.client ? ' · ' + p.client : '' }}</option>}
          </select>
        </label>
      </div>
      <tp-skill-editor [(skills)]="skills" [suggestions]="catalog()" label="Skills" placeholder="Add a skill and press Enter" />
      <div class="field">
        <div class="row row--between"><span>Hours already booked per week</span><span class="num strong">{{ hours }} / 40 h · {{ 40 - hours }} h free</span></div>
        <input type="range" min="0" max="40" step="2" [(ngModel)]="hours" name="ar-hours" aria-label="Hours already booked per week">
      </div>
      @if (error()) {<p class="field__error" role="alert">{{ error() }}</p>}
      <div class="card__foot">
        <button type="button" class="btn btn--primary" [disabled]="busy() || !fullName.trim()" (click)="save()">{{ busy() ? 'Adding…' : 'Add to pool' }}</button>
        <button type="button" class="btn btn--ghost" (click)="closed.emit()">Cancel</button>
      </div>
    </tp-dialog>
  `,
})
export class AddResourceComponent {
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly open = input(false);
  readonly closed = output<void>();
  readonly added = output<void>();
  readonly projects = signal<ProjectInfo[]>([]);
  readonly catalog = signal<string[]>([]);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  fullName = ''; email = ''; title = ''; location = ''; years = 0; hours = 0; projectId = '';
  skills: string[] = [];

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.fullName = this.email = this.title = this.location = this.projectId = ''; this.years = 0; this.hours = 0; this.skills = []; this.error.set(null);
        this.api.activeProjects().subscribe({ next: p => this.projects.set(p), error: () => {} });
        this.api.skills().subscribe({ next: k => this.catalog.set(k.map(x => x.name)), error: () => {} });
      });
    });
  }

  save() {
    this.error.set(null);
    this.busy.set(true);
    this.api.addResource({
      fullName: this.fullName.trim(), email: this.email.trim() || undefined, title: this.title.trim() || undefined, location: this.location.trim() || undefined,
      yearsExperience: Number(this.years), hoursBooked: Number(this.hours), skills: this.skills, projectId: this.projectId || undefined,
    }).subscribe({
      next: p => { this.busy.set(false); this.ui.say(`${p.fullName} is in the pool and on your team.`); this.added.emit(); this.closed.emit(); },
      error: e => { this.busy.set(false); this.error.set(this.ui.errorText(e)); },
    });
  }
}
