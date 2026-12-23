import { ChangeDetectionStrategy, Component, HostListener, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AddResourceComponent } from './add-resource.component';
import { ago, availabilityBadge, initials, today } from '../../core/format';
import { Match, PoolEntry } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent, RingComponent, SwitchComponent, saveBlob } from '../../shared/ui';
import { AskLeadComponent, AskPerson } from '../../shared/ask-lead.component';
import { AskAssistComponent } from '../../shared/ask-assist.component';
import { askAboutCandidate } from '../../core/assist';
import { ScheduleComponent, SchedulePerson } from '../../shared/schedule.component';
import { SalesState } from './sales-state.service';

@Component({
    selector: 'tp-pool',
    imports: [FormsModule, RouterLink, RingComponent, PageHeaderComponent, SwitchComponent, LoadingComponent, IconComponent, EmptyComponent, AskLeadComponent, ScheduleComponent, AddResourceComponent, AskAssistComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="Talent pool">
        @if (canManage()) {<button type="button" class="btn btn--primary" (click)="addingResource.set(true)"><tp-icon name="plus" [size]="16" />Add resource</button>}
        <div class="pop-anchor">
          <button type="button" class="btn btn--secondary" aria-haspopup="menu" [attr.aria-expanded]="exportOpen()" (click)="exportOpen.set(!exportOpen())"><tp-icon name="download" [size]="16" />Export<tp-icon name="chevron-down" [size]="14" /></button>
          @if (exportOpen()) {
            <div class="pop pop--right" role="menu" aria-label="Export">
              <button type="button" role="menuitem" class="menu__item" (click)="excel()"><tp-icon name="file" [size]="16" />Excel (.csv)</button>
              <a role="menuitem" class="menu__item" routerLink="/print/pool" [queryParams]="printParams()"><tp-icon name="print" [size]="16" />PDF</a>
            </div>
          }
        </div>
      </tp-page-header>

      <div class="card card--tight">
        <div class="row" style="gap: 12px 24px">
          <span class="input-icon grow" style="flex-basis: 320px">
            <tp-icon name="search" [size]="17" />
            <input class="input" type="search" [(ngModel)]="q" (ngModelChange)="debounced()" placeholder="Search people or skills" aria-label="Search people or skills">
          </span>
          @if (state.requirements().length) {
            <label class="rq"><span class="tiny">Match score for</span>
              <select class="select" name="matchReq" [ngModel]="$safeNavigationMigration(state.selected()?.id)" (ngModelChange)="state.selectedId.set($event)" aria-label="Show match score for requirement">
                @for (r of state.requirements(); track r.id) {<option [value]="r.id">{{ r.title }}{{ r.client ? ' — ' + r.client : '' }}</option>}
              </select></label>
          }
          <div><tp-switch label="Only 20 h+ free" [(checked)]="freeOnly" (changed)="load()" [compact]="true" /></div>
          <div><tp-switch label="Free within 30 days" [(checked)]="soon" (changed)="load()" [compact]="true" /></div>
        </div>
        <div class="row" role="group" aria-label="Filter by tech stack" style="gap: 6px">
          @for (t of stacks; track t) {<button type="button" class="pill" [attr.aria-pressed]="tech() === t" (click)="tech.set(t); load()">{{ t }}</button>}
        </div>
      </div>

      @if (top3().length) {
        <aside class="float" aria-label="Top 3 matches">
          @if (barMin()) {
            <button type="button" class="float__pill" (click)="barMin.set(false)"><tp-icon name="trophy" [size]="15" />Top 3 matches</button>
          } @else {
            <div class="float__bar">
              <span class="float__t"><tp-icon name="trophy" [size]="15" />Top 3</span>
              @for (m of top3(); track m.profileId; let i = $index) {
                <button type="button" class="float__chip" [attr.data-fit]="m.total >= 80 ? 'high' : m.total >= 60 ? 'mid' : 'low'" (click)="sched.set({ profileId: m.profileId, name: m.name })" [attr.aria-label]="'Schedule ' + m.name + ', ' + m.total + ' percent match'" title="Schedule an interview">
                  <b>{{ m.name.split(' ')[0] }}</b><i>{{ m.total }}%</i>
                </button>
              }
              <button type="button" class="icon-btn icon-btn--sm" aria-label="Hide top 3" (click)="barMin.set(true)"><tp-icon name="x" [size]="14" /></button>
            </div>
          }
        </aside>
      }

      <section class="card card--flush">
        <div class="card__head" style="padding: 16px 20px"><span class="strong">{{ list()?.length ?? 0 }} people</span>
          @if (pages() > 1) {<span class="small num">{{ page() * size + 1 }}–{{ min((page() + 1) * size, list()!.length) }} of {{ list()!.length }}</span>}</div>
        @if (list(); as rows) {
          @if (rows.length) {
            <div class="scroll-x">
              <table class="table">
                <thead><tr><th>Person</th><th>Top skills</th><th>Availability</th><th class="r" title="Interviews attended / still ahead">Interviews</th>@if (hasScores()) {<th class="r" title="Match for the selected requirement">Match</th>}<th><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  @for (p of rows.slice(page() * size, (page() + 1) * size); track p.profileId) {
                    <tr>
                      <td><div class="row row--nowrap" style="gap: 14px"><span class="avatar" [style.background]="p.avatarHue">{{ initials(p.name) }}</span>
                        <div class="who"><div class="who__n">{{ p.name }}</div><div class="who__t">{{ p.title ?? 'Candidate' }} · {{ p.yearsExperience }} yrs</div>
                          <tp-ask-assist [question]="askAbout(p.name)" [aria]="'Ask about ' + p.name" /></div></div></td>
                      <td><div class="chips">
                        @for (s of p.skills.slice(0, 3); track s) {<span class="chip" [class.chip--tint]="tech() !== 'All' && s.toLowerCase() === tech().toLowerCase()">{{ s }}</span>}
                        @if (p.skills.length > 3) {<span class="chip chip--more" [title]="p.skills.slice(3).join(', ')">+{{ p.skills.length - 3 }}</span>}
                      </div></td>
                      <td><div class="av">
                        <div class="av__top"><b [style.color]="p.freeHours >= 16 ? 'var(--good)' : 'var(--warn)'">{{ p.freeHours }} h free</b>
                          @if (badge(p); as b) {<span class="av__sub">{{ b.text }}</span>} @else {<span class="av__sub">{{ p.currentProject ?? 'Available' }}</span>}</div>
                        <div class="track"><span [style.width.%]="p.hoursBooked / 40 * 100"></span></div>
                        @if (p.approval === 'pending') {<span class="chip chip--sm chip--tint">Waiting for lead</span>}
                        @else if (p.approval === 'approved') {<span class="chip chip--sm chip--good">Lead approved</span>}
                        @else if (p.approval === 'declined') {<span class="chip chip--sm chip--warn">Lead declined</span>}
                        @if (p.noShows) {<span class="chip chip--sm chip--warn">{{ p.noShows }} no-show{{ p.noShows > 1 ? 's' : '' }}</span>}
                      </div></td>
                      <td class="r num nowrap"><span class="strong">{{ p.interviewsAppeared }}</span><div class="tiny">attended@if (p.upcomingInterviews) { · {{ p.upcomingInterviews }} ahead}</div></td>
                      @if (hasScores()) {
                        <td class="r">@if (scoreOf(p.profileId); as m) {<div class="ms" [attr.data-fit]="m.total >= 80 ? 'high' : m.total >= 60 ? 'mid' : 'low'"><tp-ring [value]="m.total" [size]="52" /><span class="tiny">{{ m.mustHit.length }}/{{ m.mustHit.length + m.missing.length }} must-have</span></div>} @else {<span class="tiny">–</span>}</td>
                      }
                      <td><div class="acts">
                        <button type="button" class="btn btn--secondary btn--sm" [disabled]="p.approval === 'pending'" (click)="ask.set([{ profileId: p.profileId, name: p.name }])" [attr.aria-label]="'Ask a lead if ' + p.name + ' is free'">Ask lead</button>
                        <button type="button" class="btn btn--primary btn--sm" (click)="sched.set({ profileId: p.profileId, name: p.name })" [attr.aria-label]="'Schedule an interview for ' + p.name">Schedule</button>
                        <a class="icon-btn icon-btn--sm" [routerLink]="['/print/portfolio', p.profileId]" [attr.aria-label]="'Portfolio for ' + p.name" title="Portfolio"><tp-icon name="user" [size]="16" /></a>
                      </div></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (pages() > 1) {
              <nav class="pager" aria-label="Pages">
                <button type="button" class="btn btn--ghost btn--sm" [disabled]="page() === 0" (click)="go(page() - 1)"><tp-icon name="chevron-right" [size]="15" style="transform: rotate(180deg)" />Previous</button>
                <span class="small num">Page {{ page() + 1 }} of {{ pages() }}</span>
                <button type="button" class="btn btn--ghost btn--sm" [disabled]="page() >= pages() - 1" (click)="go(page() + 1)">Next<tp-icon name="chevron-right" [size]="15" /></button>
              </nav>
            }
          } @else {
            <tp-empty icon="search" title="Nobody matches" text="Try another skill or turn off the free-hours filter." />
          }
        } @else { <div style="padding: 20px"><tp-loading /></div> }
      </section>
    </div>
    <tp-add-resource [open]="addingResource()" (closed)="addingResource.set(false)" (added)="load()" />
    <tp-ask-lead [people]="ask()" (closed)="ask.set([])" (done)="load()" />
    <tp-schedule [person]="sched()" (closed)="sched.set(null)" (done)="load()" />
  `,
    styles: [`
    .who { min-width: 180px; } .who__n { font: 700 15px/1.3 var(--font); color: var(--ink); } .who__t { font: 500 13px/1.4 var(--font-ui); color: var(--muted); margin-top: 2px; }
    .av { display: grid; gap: 6px; min-width: 170px; } .av__top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; font: 600 13px var(--font-ui); } .av__sub { font: 500 12px var(--font-ui); color: var(--muted); }
    .av .chip--sm { justify-self: start; }
    .chip--more { background: transparent; border: 1px dashed var(--hair); color: var(--muted); }
    :host ::ng-deep .table td { padding-top: 18px; padding-bottom: 18px; vertical-align: middle; }
    .float { position: fixed; left: calc(24px + var(--rail-w)); bottom: calc(24px + var(--dock-h)); z-index: 40; }
    .float__bar, .float__pill { display: flex; align-items: center; gap: 8px; background: var(--surface); border: 1px solid var(--hair); border-radius: 999px; padding: 6px 8px 6px 14px; box-shadow: 0 10px 30px -8px rgba(0,0,60,.4); }
    .float__pill { cursor: pointer; font: 700 13px var(--font-ui); color: var(--link); padding: 10px 16px; }
    .float__t { display: inline-flex; align-items: center; gap: 6px; font: 700 12px var(--font-ui); color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
    .float__chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--hair); background: var(--tint); border-radius: 999px; padding: 6px 12px; cursor: pointer; font: 600 13px var(--font-ui); color: var(--ink); }
    .float__chip i { font-style: normal; font-weight: 700; color: var(--link); } .float__chip[data-fit='high'] i { color: var(--good); } .float__chip[data-fit='low'] i { color: var(--warn); }
    .float__chip:hover { border-color: var(--primary); }
    @media (max-width: 720px) { .float { left: 12px; right: 12px; bottom: 76px; } .float__bar { flex-wrap: wrap; border-radius: 16px; } }
    .rq { display: flex; flex-direction: column; gap: 2px; min-width: 240px; }
    .ms { white-space: nowrap; display: inline-flex; flex-direction: column; align-items: center; gap: 2px; }
    .acts { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; }
    .r { text-align: right; }
    .link-sm { font: 500 12px var(--font-ui); color: var(--link); margin-left: 4px; }
    .pager { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 20px; border-top: 1px solid var(--hair); }
    .chip--sm { font-size: 11px; padding: 1px 8px; margin: 4px 4px 0 0; }
    .pop-anchor { position: relative; }
    .pop--right { position: absolute; right: 0; top: calc(100% + 8px); min-width: 190px; background: var(--surface); border-radius: calc(var(--r-card) * .8); box-shadow: var(--shadow-pop); padding: 8px; z-index: 40; display: flex; flex-direction: column; gap: 2px; }
    .menu__item { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 0 10px; border: none; background: none; border-radius: var(--r-control); color: var(--ink); text-decoration: none; font: 500 14px var(--font-ui); cursor: pointer; text-align: left; }
    .menu__item:hover { background: var(--surface-2); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    /* Phones: each person is a block instead of a row that runs off the screen. */
    @media (max-width: 760px) {
      .table thead { display: none; }
      .table tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; padding: 16px; border-bottom: 1px solid var(--hair); }
      .table tbody tr:last-child { border-bottom: none; }
      :host ::ng-deep .table td { padding: 0; border: none; }
      .table td:first-child { grid-column: 1; } .table td:has(.ms) { grid-column: 2; grid-row: 1; }
      .table td:nth-child(2), .table td:nth-child(3), .table td:last-child { grid-column: 1 / -1; }
      .table td:nth-child(4) { display: none; }
      .who, .av { min-width: 0; } .acts { justify-content: flex-start; }
      .float__t { display: none; } .float__bar { padding-left: 8px; gap: 4px; } .float__chip { padding: 6px 9px; }
      .float { left: 12px; bottom: calc(12px + var(--dock-h)); }
    }
  `]
})
export class PoolComponent implements OnInit {
  private readonly live = onLiveChange(['profiles', 'approvals', 'approval', 'invite'], () => this.load());
  private api = inject(ApiService);
  readonly askAbout = askAboutCandidate;
  private ui = inject(UiService);
  private auth = inject(AuthService);
  readonly canManage = computed(() => this.auth.role() === 'manager' || this.auth.role() === 'admin');
  readonly addingResource = signal(false);
  readonly stacks = ['All', 'Angular', 'React', '.NET Core', 'Java', 'Node.js', 'Python', 'Azure', 'Kubernetes', 'SQL Server'];
  readonly tech = signal('All');
  readonly state = inject(SalesState);
  private readonly raw = signal<PoolEntry[] | null>(null);
  private readonly scores = signal<Map<string, Match>>(new Map());
  readonly hasScores = computed(() => this.scores().size > 0);
  /** Starts folded on a phone, where it would sit on top of the list. */
  readonly barMin = signal(window.innerWidth < 760);
  readonly top3 = computed(() => [...this.scores().values()].sort((a, b) => b.total - a.total).slice(0, 3));
  scoreOf(id: string) { return this.scores().get(id); }
  /** With a requirement chosen, the best match comes first. */
  readonly list = computed(() => {
    const rows = this.raw(); const sc = this.scores();
    if (!rows || !sc.size) return rows;
    return [...rows].sort((a, b) => (sc.get(b.profileId)?.total ?? -1) - (sc.get(a.profileId)?.total ?? -1));
  });
  private readonly scoreFx = effect(() => {
    const id = this.state.selected()?.id;
    if (!id) { this.scores.set(new Map()); return; }
    this.api.matches(id).subscribe({ next: ms => this.scores.set(new Map(ms.map(m => [m.profileId, m]))), error: () => this.scores.set(new Map()) });
  }, { allowSignalWrites: true });
  /** 25 rows a page keeps the table quick and readable at company size (300+ people). */
  readonly size = 25;
  readonly page = signal(0);
  readonly pages = computed(() => Math.ceil((this.list()?.length ?? 0) / this.size));
  readonly min = Math.min;
  go(p: number) { this.page.set(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  readonly ago = ago;
  readonly initials = initials;
  readonly badge = availabilityBadge;
  readonly exportOpen = signal(false);
  readonly ask = signal<AskPerson[]>([]);
  readonly sched = signal<SchedulePerson | null>(null);
  q = '';
  freeOnly = false;
  soon = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private route = inject(ActivatedRoute);
  /** The overview links here with a name or skill already typed in. */
  ngOnInit() { this.q = this.route.snapshot.queryParamMap.get('q') ?? ''; this.state.ensureLoaded(); this.load(); }

  debounced() { clearTimeout(this.timer); this.timer = setTimeout(() => this.load(), 300); }

  load() {
    this.api.pool({ q: this.q.trim(), skill: this.tech() === 'All' ? undefined : this.tech(), minFreeHours: this.freeOnly ? 20 : undefined, availableSoon: this.soon })
      .subscribe({ next: l => { this.raw.set(l); this.page.set(0); }, error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  printParams() {
    return { q: this.q.trim() || null, skill: this.tech() === 'All' ? null : this.tech(), free: this.freeOnly ? 20 : null, soon: this.soon ? 1 : null };
  }

  excel() {
    this.exportOpen.set(false);
    this.api.export('pool').subscribe({ next: b => saveBlob(b, `talent-pool-${today()}.csv`), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  @HostListener('document:click', ['$event'])
  outside(e: MouseEvent) { if (this.exportOpen() && !(e.target as Element).closest('.pop-anchor')) this.exportOpen.set(false); }
}
