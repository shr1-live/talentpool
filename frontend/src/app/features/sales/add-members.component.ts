import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { UnassignedPerson } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { DialogComponent, EmptyComponent } from '../../shared/ui';

/** A manager adds people to their team: everyone nobody manages yet, with a search box. Details are filled in with Edit afterwards. */
@Component({
  selector: 'tp-add-members',
  standalone: true,
  imports: [FormsModule, DialogComponent, EmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tp-dialog heading="Add people to your team" [open]="open()" (closed)="closed.emit()">
      <p class="small" style="margin:0 0 12px">These people have an account but no manager yet. Add them, then use Edit to fill in their project, skills and hours. Someone who is not listed yet needs to create an account first (Create account on the sign-in page).</p>
      <input class="input" type="search" [ngModel]="q()" (ngModelChange)="q.set($event)" placeholder="Search name, email or role" aria-label="Search people" name="q">
      @if (loading()) {<p class="small">Loading…</p>}
      @else if (shown().length) {
        <ul class="list">
          @for (p of shown(); track p.id) {
            <li>
              <div>
                <div class="strong">{{ p.fullName }} <span class="chip chip--sm">{{ label(p.role) }}</span></div>
                <div class="tiny">{{ p.title ?? '' }}{{ p.title && p.email ? ' · ' : '' }}{{ p.email ?? '' }}</div>
              </div>
              <button type="button" class="btn btn--primary btn--sm" [disabled]="busyId() === p.id" (click)="add(p)">{{ busyId() === p.id ? 'Adding…' : 'Add to my team' }}</button>
            </li>
          }
        </ul>
      } @else {
        <tp-empty icon="users" title="Nobody to add right now" text="Everyone already has a manager, or has not created an account yet." />
      }
      <div class="card__foot"><button type="button" class="btn btn--ghost" (click)="closed.emit()">Done</button></div>
    </tp-dialog>
  `,
  styles: [`
    .list { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 4px; max-height: 360px; overflow: auto; }
    .list li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--hair); }
  `],
})
export class AddMembersComponent {
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly open = input(false);
  readonly closed = output<void>();
  readonly changed = output<void>();
  readonly people = signal<UnassignedPerson[]>([]);
  readonly loading = signal(false);
  readonly busyId = signal<string | null>(null);
  readonly q = signal('');
  readonly shown = computed(() => {
    const t = this.q().trim().toLowerCase();
    return this.people().filter(p => !t || `${p.fullName} ${p.email ?? ''} ${p.title ?? ''} ${p.role}`.toLowerCase().includes(t));
  });
  label = (r: string) => ({ candidate: 'Candidate', sales: 'Sales', manager: 'Manager' } as Record<string, string>)[r] ?? r;

  constructor() {
    effect(() => { if (this.open()) untracked(() => this.load()); });
  }

  private load() {
    this.loading.set(true);
    this.api.unassignedPeople().subscribe({ next: p => { this.people.set(p); this.loading.set(false); }, error: e => { this.loading.set(false); this.ui.fail(this.ui.errorText(e)); } });
  }

  add(p: UnassignedPerson) {
    this.busyId.set(p.id);
    this.api.claimMember(p.id).subscribe({
      next: () => { this.busyId.set(null); this.people.update(l => l.filter(x => x.id !== p.id)); this.ui.say(`${p.fullName} is now in your team. Use Edit to add their details.`); this.changed.emit(); },
      error: e => { this.busyId.set(null); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
