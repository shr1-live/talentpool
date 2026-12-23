import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ago, initials } from '../../core/format';
import { AdminClient, AdminSkill, AdminUser, Role } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { DialogComponent, EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent } from '../../shared/ui';

type Tab = 'users' | 'clients' | 'skills';

/** Admin: who can sign in and as what, and keeping the client and skill lists tidy. */
@Component({
    selector: 'tp-admin',
    imports: [FormsModule, PageHeaderComponent, IconComponent, EmptyComponent, LoadingComponent, DialogComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="Admin">
        <div class="seg" role="tablist" aria-label="Admin sections">
          @for (t of tabs; track t.key) {<button type="button" role="tab" [attr.aria-selected]="tab() === t.key" (click)="setTab(t.key)">{{ t.label }}</button>}
        </div>
      </tp-page-header>

      @if (tab() !== 'clients') {
        <div class="card card--tight">
          <span class="input-icon">
            <tp-icon name="search" [size]="17" />
            <input class="input" type="search" [(ngModel)]="q" (ngModelChange)="debounced()" [placeholder]="tab() === 'users' ? 'Search by name or email' : 'Search skills or aliases'" aria-label="Search">
          </span>
        </div>
      }

      <section class="card card--flush">
        @switch (tab()) {
          @case ('users') {
            @if (asking().length) {
              <div class="asks">
                <h2 class="h2">{{ asking().length === 1 ? '1 person is' : asking().length + ' people are' }} waiting for access</h2>
                <ul>
                  @for (u of asking(); track u.id) {
                    <li><div class="grow"><span class="strong">{{ u.name }}</span><div class="small">{{ u.email }}, asked for {{ roleLabel(u.requestedRole!) }}</div></div>
                      <button type="button" class="btn btn--primary btn--sm" (click)="grant(u)">Give {{ roleLabel(u.requestedRole!) }} access</button>
                      <button type="button" class="btn btn--secondary btn--sm" (click)="decline(u)">Keep as candidate</button></li>
                  }
                </ul>
              </div>
            }
            @if (users(); as rows) {
              <div class="scroll-x">
                <table class="table">
                  <thead><tr><th>Person</th><th>Role</th><th>Account</th><th>Last update</th></tr></thead>
                  <tbody>
                    @for (u of rows; track u.id) {
                      <tr [class.muted-row]="!u.active">
                        <td><div class="row row--nowrap" style="gap: 12px"><span class="avatar avatar--sm" style="background: var(--tint)">{{ initials(u.name) }}</span>
                          <div><div class="strong">{{ u.name }}@if (u.id === meId()) { <span class="tiny">(you)</span>}</div><div class="tiny">{{ u.email }}@if (u.title) { · {{ u.title }}}</div></div></div></td>
                        <td>
                          <select class="select select--sm" [disabled]="u.id === meId()" (change)="setRole(u, $any($event.target).value)" [attr.aria-label]="'Role for ' + u.name">
                            @for (r of roles; track r) {<option [value]="r" [selected]="r === u.role">{{ roleLabel(r) }}</option>}
                          </select>
                        </td>
                        <td>
                          <button type="button" class="btn btn--sm" [class.btn--secondary]="u.active" [class.btn--ghost]="!u.active" [disabled]="u.id === meId()" (click)="toggleActive(u)">
                            {{ u.active ? 'Active' : 'Turned off' }}
                          </button>
                        </td>
                        <td class="tiny">{{ ago(u.updatedAt) }}</td>
                      </tr>
                    } @empty { <tr><td colspan="4"><tp-empty icon="users" title="Nobody matches" /></td></tr> }
                  </tbody>
                </table>
              </div>
            } @else { <div style="padding: 20px"><tp-loading /></div> }
          }
          @case ('clients') {
            @if (clients(); as rows) {
              <div class="scroll-x">
                <table class="table">
                  <thead><tr><th>Client</th><th>Requirements</th><th><span class="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    @for (c of rows; track c.id) {
                      <tr>
                        <td>
                          @if (renaming() === c.id) {
                            <form class="row row--nowrap" style="gap: 8px" (ngSubmit)="renameClient(c)">
                              <input class="input input--sm" [(ngModel)]="draft" name="draft" aria-label="Client name">
                              <button type="submit" class="btn btn--primary btn--sm">Save</button>
                              <button type="button" class="btn btn--ghost btn--sm" (click)="renaming.set(null)">Cancel</button>
                            </form>
                          } @else { <span class="strong">{{ c.name }}</span>@if (c.location) {<div class="tiny">{{ c.location }}</div>} }
                        </td>
                        <td class="num">{{ c.requirements }}</td>
                        <td style="text-align:right; white-space: nowrap">
                          <button type="button" class="btn btn--ghost btn--sm" (click)="startRename(c.id, c.name)">Rename</button>
                          <button type="button" class="btn btn--ghost btn--sm" [disabled]="rows.length < 2" (click)="openMerge('client', c.id, c.name)">Merge</button>
                        </td>
                      </tr>
                    } @empty { <tr><td colspan="3"><tp-empty icon="building" title="No clients yet" text="Clients are added when a requirement names one." /></td></tr> }
                  </tbody>
                </table>
              </div>
            } @else { <div style="padding: 20px"><tp-loading /></div> }
          }
          @case ('skills') {
            @if (skills(); as rows) {
              <div class="scroll-x">
                <table class="table">
                  <thead><tr><th>Skill</th><th>Also matches</th><th>Category</th><th>Used by</th><th><span class="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    @for (s of rows; track s.id) {
                      <tr>
                        <td>
                          @if (renaming() === 's' + s.id) {
                            <form class="row row--nowrap" style="gap: 8px" (ngSubmit)="saveSkillName(s)">
                              <input class="input input--sm" [(ngModel)]="draft" name="draft" aria-label="Skill name">
                              <button type="submit" class="btn btn--primary btn--sm">Save</button>
                              <button type="button" class="btn btn--ghost btn--sm" (click)="renaming.set(null)">Cancel</button>
                            </form>
                          } @else { <span class="strong">{{ s.name }}</span> }
                        </td>
                        <td>
                          @if (aliasFor() === s.id) {
                            <form class="row row--nowrap" style="gap: 8px" (ngSubmit)="saveAliases(s)">
                              <input class="input input--sm" [(ngModel)]="draft" name="aliases" placeholder="comma separated" aria-label="Aliases">
                              <button type="submit" class="btn btn--primary btn--sm">Save</button>
                              <button type="button" class="btn btn--ghost btn--sm" (click)="aliasFor.set(null)">Cancel</button>
                            </form>
                          } @else {
                            <button type="button" class="alias" (click)="startAliases(s)" [attr.aria-label]="'Edit aliases for ' + s.name">
                              @for (a of s.aliases; track a) {<span class="chip">{{ a }}</span>} @empty {<span class="tiny">Add</span>}
                            </button>
                          }
                        </td>
                        <td>
                          <select class="select select--sm" (change)="setCategory(s, $any($event.target).value)" [attr.aria-label]="'Category for ' + s.name">
                            @for (c of categories(); track c) {<option [value]="c" [selected]="c === s.category">{{ c }}</option>}
                          </select>
                        </td>
                        <td class="tiny num">{{ s.people }} people · {{ s.requirements }} reqs</td>
                        <td style="text-align:right; white-space: nowrap">
                          <button type="button" class="btn btn--ghost btn--sm" (click)="startRename('s' + s.id, s.name)">Rename</button>
                          <button type="button" class="btn btn--ghost btn--sm" (click)="openMerge('skill', s.id, s.name)">Merge</button>
                        </td>
                      </tr>
                    } @empty { <tr><td colspan="5"><tp-empty icon="layers" title="No skills match" /></td></tr> }
                  </tbody>
                </table>
              </div>
            } @else { <div style="padding: 20px"><tp-loading /></div> }
          }
        }
      </section>
    </div>

    <tp-dialog [heading]="'Merge ' + (merge()?.name ?? '')" [open]="!!merge()" (closed)="merge.set(null)">
      @if (merge(); as m) {
        <label class="field">Merge into
          <select class="select" [(ngModel)]="mergeInto" name="into">
            <option [ngValue]="null" disabled>Pick one</option>
            @for (o of mergeOptions(); track o.id) {<option [ngValue]="o.id">{{ o.name }}</option>}
          </select>
        </label>
        <p class="help" style="margin:0">{{ m.kind === 'client' ? 'Its requirements move across and ' + m.name + ' is removed.' : 'Profiles and requirements that use ' + m.name + ' switch to the other skill, and ' + m.name + ' becomes one of its aliases.' }} This can't be undone.</p>
        <div class="card__foot" style="margin-top: 4px">
          <button type="button" class="btn btn--danger" [disabled]="mergeInto === null || busy()" (click)="doMerge()">Merge</button>
          <button type="button" class="btn btn--ghost" (click)="merge.set(null)">Cancel</button>
        </div>
      }
    </tp-dialog>
  `,
    styles: [`
    .asks { padding: 18px 20px; background: var(--warn-bg); display: grid; gap: 8px; } .asks ul { list-style: none; margin: 0; padding: 0; } .asks li { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 0; }
    .muted-row td { opacity: 0.6; }
    .select--sm, .input--sm { min-height: 34px; padding-top: 4px; padding-bottom: 4px; font-size: 13px; }
    .select--sm { width: auto; min-width: 120px; }
    .alias { display: flex; flex-wrap: wrap; gap: 4px; background: none; border: none; padding: 0; cursor: pointer; text-align: left; max-width: 280px; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  `]
})
export class AdminComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private auth = inject(AuthService);
  readonly tabs: { key: Tab; label: string }[] = [{ key: 'users', label: 'Users' }, { key: 'clients', label: 'Clients' }, { key: 'skills', label: 'Skills' }];
  readonly roles: Role[] = ['candidate', 'sales', 'manager', 'admin'];
  readonly tab = signal<Tab>('users');
  readonly users = signal<AdminUser[] | null>(null);
  readonly clients = signal<AdminClient[] | null>(null);
  readonly skills = signal<AdminSkill[] | null>(null);
  readonly categories = signal<string[]>([]);
  readonly renaming = signal<string | null>(null);
  readonly aliasFor = signal<number | null>(null);
  readonly merge = signal<{ kind: 'client' | 'skill'; id: string | number; name: string } | null>(null);
  readonly busy = signal(false);
  readonly meId = computed(() => this.auth.profile()?.id);
  readonly mergeOptions = computed(() => {
    const m = this.merge();
    if (!m) return [];
    const list: { id: string | number; name: string }[] = m.kind === 'client' ? this.clients() ?? [] : this.skills() ?? [];
    return list.filter(x => x.id !== m.id);
  });
  readonly ago = ago;
  readonly initials = initials;
  q = '';
  draft = '';
  mergeInto: string | number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit() { this.load(); }

  roleLabel(r: Role) { return r === 'sales' ? 'Sales' : r === 'manager' ? 'Manager' : r === 'admin' ? 'Admin' : 'Candidate'; }

  setTab(t: Tab) { this.tab.set(t); this.q = ''; this.renaming.set(null); this.aliasFor.set(null); this.load(); }

  debounced() { clearTimeout(this.timer); this.timer = setTimeout(() => this.load(), 300); }

  load() {
    const fail = (e: unknown) => this.ui.fail(this.ui.errorText(e));
    switch (this.tab()) {
      case 'users': this.api.adminUsers(this.q.trim()).subscribe({ next: l => this.users.set(l), error: fail }); break;
      case 'clients': this.api.adminClients().subscribe({ next: l => this.clients.set(l), error: fail }); break;
      case 'skills':
        this.api.adminSkills(this.q.trim()).subscribe({ next: l => this.skills.set(l), error: fail });
        if (!this.categories().length) this.api.adminSkillCategories().subscribe({ next: c => this.categories.set(c), error: fail });
        break;
    }
  }

  private async run(call: Promise<unknown>, done: string) {
    this.busy.set(true);
    try { await call; this.ui.say(done); this.load(); }
    catch (e) { this.ui.fail(this.ui.errorText(e)); this.load(); }
    finally { this.busy.set(false); }
  }

  readonly asking = computed(() => (this.users() ?? []).filter(u => u.requestedRole && u.active));
  grant(u: AdminUser) { this.run(firstValueFrom(this.api.adminUpdateUser(u.id, { role: u.requestedRole! })), `${u.name} now has ${this.roleLabel(u.requestedRole!)} access.`); }
  decline(u: AdminUser) { this.run(firstValueFrom(this.api.adminUpdateUser(u.id, { role: 'candidate' })), `${u.name} stays a candidate.`); }
  setRole(u: AdminUser, role: Role) {
    if (role === u.role) return;
    this.run(firstValueFrom(this.api.adminUpdateUser(u.id, { role })), `${u.name} is now ${this.roleLabel(role).toLowerCase()}.`);
  }

  toggleActive(u: AdminUser) {
    if (u.active && !confirm(`Turn off ${u.name}'s account? They won't be able to sign in or be matched.`)) return;
    this.run(firstValueFrom(this.api.adminUpdateUser(u.id, { active: !u.active })), u.active ? `${u.name} turned off.` : `${u.name} turned back on.`);
  }

  startRename(key: string, name: string) { this.aliasFor.set(null); this.draft = name; this.renaming.set(key); }

  renameClient(c: AdminClient) {
    const name = this.draft.trim();
    if (!name || name === c.name) { this.renaming.set(null); return; }
    this.renaming.set(null);
    this.run(firstValueFrom(this.api.adminRenameClient(c.id, name)), 'Client renamed.');
  }

  saveSkillName(s: AdminSkill) {
    const name = this.draft.trim();
    if (!name || name === s.name) { this.renaming.set(null); return; }
    this.renaming.set(null);
    this.run(firstValueFrom(this.api.adminUpdateSkill(s.id, { name })), 'Skill renamed.');
  }

  startAliases(s: AdminSkill) { this.renaming.set(null); this.draft = s.aliases.join(', '); this.aliasFor.set(s.id); }

  saveAliases(s: AdminSkill) {
    const aliases = [...new Set(this.draft.split(',').map(a => a.trim()).filter(Boolean))];
    this.aliasFor.set(null);
    this.run(firstValueFrom(this.api.adminUpdateSkill(s.id, { aliases })), 'Aliases saved. Resumes and JDs using them now match.');
  }

  setCategory(s: AdminSkill, category: string) {
    if (category === s.category) return;
    this.run(firstValueFrom(this.api.adminUpdateSkill(s.id, { category })), `${s.name} moved to ${category}.`);
  }

  openMerge(kind: 'client' | 'skill', id: string | number, name: string) { this.mergeInto = null; this.merge.set({ kind, id, name }); }

  doMerge() {
    const m = this.merge()!;
    const into = this.mergeInto!;
    this.merge.set(null);
    const call = m.kind === 'client'
      ? firstValueFrom(this.api.adminMergeClient(String(m.id), String(into)))
      : firstValueFrom(this.api.adminMergeSkill(Number(m.id), Number(into)));
    this.run(call, `${m.name} merged.`);
  }
}
