import { ChangeDetectionStrategy, Component, OnInit, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { ManagerOption, ProjectInfo } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { IconComponent } from '../../shared/ui';

/** Managers keep the project list: who owns each project, how many people are on it and their booked hours. */
@Component({
  selector: 'tp-projects-card',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card">
      <div class="card__head">
        <h2 class="h2">Projects</h2>
        <button type="button" class="btn btn--secondary btn--sm" (click)="startNew()"><tp-icon name="plus" [size]="14" />Add project</button>
      </div>
      @if (editing(); as e) {
        <form class="edit" (ngSubmit)="save()">
          <label class="field">Name<input class="input" [(ngModel)]="e.name" name="n" maxlength="120" required></label>
          <label class="field">Client <span class="field__hint">(optional)</span><input class="input" [(ngModel)]="e.client" name="c" maxlength="120"></label>
          <label class="field">Owner
            <select class="select" [(ngModel)]="e.managerId" name="m">
              <option [ngValue]="null">No owner</option>
              @for (m of managers(); track m.id) {<option [ngValue]="m.id">{{ m.fullName }}</option>}
            </select>
          </label>
          @if (e.id) {
            <label class="field">Status
              <select class="select" [(ngModel)]="e.status" name="s"><option value="active">Active</option><option value="closed">Closed</option></select>
            </label>
          }
          <div class="row" style="gap: 8px; align-self: end">
            <button type="submit" class="btn btn--primary btn--sm" [disabled]="busy()">{{ e.id ? 'Save' : 'Add' }}</button>
            <button type="button" class="btn btn--ghost btn--sm" (click)="editing.set(null)">Cancel</button>
          </div>
        </form>
      }
      <div class="scroll-x" style="margin: 0 -24px -24px">
        <table class="table">
          <thead><tr><th>Project</th><th>Owner</th><th class="r">People</th><th class="r">Hours booked</th><th>Status</th><th><span class="sr-only">Edit</span></th></tr></thead>
          <tbody>
            @for (p of list(); track p.id) {
              <tr>
                <td><div class="strong">{{ p.name }}</div>@if (p.client) {<div class="tiny">{{ p.client }}</div>}</td>
                <td class="small">{{ p.managerName ?? '–' }}</td>
                <td class="r num">{{ p.members }}</td>
                <td class="r num">{{ p.hoursBooked }} h</td>
                <td><span class="chip chip--sm" [class.chip--good]="p.status === 'active'">{{ p.status === 'active' ? 'Active' : 'Closed' }}</span></td>
                <td><button type="button" class="btn btn--ghost btn--sm" (click)="edit(p)" [attr.aria-label]="'Edit ' + p.name">Edit</button></td>
              </tr>
            } @empty { <tr><td colspan="6" class="small">No projects yet. Add one, or candidates add theirs from their profile.</td></tr> }
          </tbody>
        </table>
      </div>
    </section>
  `,
  styles: [`
    .edit { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; padding: 14px; border-radius: var(--r-control); background: var(--surface-2); }
    .r { text-align: right; }
    .chip--sm { font-size: 11px; padding: 1px 8px; }
  `],
})
export class ProjectsCardComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly changed = output<void>();
  readonly list = signal<ProjectInfo[]>([]);
  readonly managers = signal<ManagerOption[]>([]);
  readonly editing = signal<{ id: string | null; name: string; client: string; managerId: string | null; status: 'active' | 'closed' } | null>(null);
  readonly busy = signal(false);

  ngOnInit() {
    this.load();
    this.api.managers().subscribe({ next: m => this.managers.set(m) });
  }
  load() { this.api.teamProjects().subscribe({ next: l => this.list.set(l), error: e => this.ui.fail(this.ui.errorText(e)) }); }
  startNew() { this.editing.set({ id: null, name: '', client: '', managerId: null, status: 'active' }); }
  edit(p: ProjectInfo) { this.editing.set({ id: p.id, name: p.name, client: p.client ?? '', managerId: p.managerId, status: p.status }); }

  save() {
    const e = this.editing()!;
    if (!e.name.trim()) { this.ui.fail('Give the project a name.'); return; }
    this.busy.set(true);
    const body = { name: e.name.trim(), client: e.client.trim() || null, managerId: e.managerId, status: e.status };
    (e.id ? this.api.updateProject(e.id, body) : this.api.createProject(body)).subscribe({
      next: () => { this.busy.set(false); this.editing.set(null); this.ui.say(e.id ? 'Project saved.' : 'Project added.'); this.load(); this.changed.emit(); },
      error: err => { this.busy.set(false); this.ui.fail(this.ui.errorText(err)); },
    });
  }
}
