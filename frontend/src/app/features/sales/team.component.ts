import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Approval, CandidateTrack, EditablePerson, Team } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { AskLeadComponent, AskPerson } from '../../shared/ask-lead.component';
import { ScheduleComponent, SchedulePerson } from '../../shared/schedule.component';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent } from '../../shared/ui';
import { ApprovalCardComponent, Decision } from '../approvals/approval-card.component';
import { AuthService } from '../../core/auth.service';
import { EditCandidateComponent } from './edit-candidate.component';
import { AddMembersComponent } from './add-members.component';
import { AddResourceComponent } from './add-resource.component';
import { ProjectsCardComponent } from './projects-card.component';

type Period = '30d' | '90d' | '12m';
type Filter = 'mine' | 'all' | 'interviewing' | 'upcoming' | 'free' | 'noproject' | 'project' | 'waiting';
type Sort = 'interviews' | 'appeared' | 'next' | 'free' | 'name';

/**
 * Team lead and manager console: what needs a decision now, how each Sales person is doing, and how every
 * candidate is moving through interviews, with Schedule and Ask lead on each row.
 */
@Component({
    selector: 'tp-team',
    imports: [DatePipe, FormsModule, RouterLink, PageHeaderComponent, LoadingComponent, EmptyComponent, IconComponent, ApprovalCardComponent, AskLeadComponent, ScheduleComponent, EditCandidateComponent, ProjectsCardComponent, AddMembersComponent, AddResourceComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      <tp-page-header title="Team">
        <div class="seg" role="group" aria-label="Period">
          @for (p of periods; track p.key) {<button type="button" [attr.aria-pressed]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>}
        </div>
        <button type="button" class="btn btn--secondary" (click)="addingResource.set(true)">Add someone new</button>
        <button type="button" class="btn btn--primary" data-guide="team-add" (click)="adding.set(true)"><tp-icon name="plus" [size]="16" />Add to my team</button>
      </tp-page-header>

      @if (data(); as d) {
        @if (inbox().length) {
          <section class="card">
            <div class="card__head"><h2 class="h2">Waiting for your answer</h2><a class="btn btn--plain btn--sm" routerLink="/sales/approvals">All approvals</a></div>
            <div class="decide">@for (a of inbox().slice(0, 3); track a.id) {<tp-approval-card [item]="a" [busy]="busyId() === a.id" (decided)="decide(a, $event)" />}</div>
          </section>
        }

        <div class="nums" aria-label="Your people">
          @for (n of numbers(); track n.key) {<button type="button" [attr.aria-pressed]="view() === 'people' && filter() === n.key" (click)="view.set('people'); filter.set(n.key)"><b>{{ count(n.key) }}</b><span>{{ n.label }}</span></button>}
          <div><b>{{ d.totals.interviewsInPeriod }}</b><span>interviews held, {{ periodLabel().toLowerCase() }}</span></div>
          <div><b>{{ d.totals.selections }}</b><span>hired</span></div>
          <div><b>{{ d.totals.noShows }}</b><span>missed</span></div>
        </div>

        <div class="seg" role="tablist" aria-label="Team sections">
          @for (v of views; track v.key) {<button type="button" role="tab" [attr.aria-selected]="view() === v.key" (click)="view.set(v.key)">{{ v.label }}</button>}
        </div>

        @if (!d.candidates.length && d.members.length <= 1 && auth.role() === 'manager') {
          <section class="card">
            <h2 class="h2">Nobody reports to you yet</h2>
            <p class="small" style="margin:0">Your Team page shows the people who report to you. Candidates choose their manager on their profile, and Sales people and managers choose theirs on the Account page. Ask your team to pick you, and they appear here.</p>
          </section>
        }

        @if (view() === 'structure') {
          <section class="card">
            <div class="card__head"><h2 class="h2">Reporting structure</h2><span class="tiny">{{ tree().length - 1 }} {{ tree().length === 2 ? 'person' : 'people' }}</span></div>
            <ul class="org" aria-label="Reporting structure">
              @for (n of tree(); track n.id) {
                <li [style.padding-left.px]="n.depth * 26">
                  <span class="org__dot" [attr.data-role]="n.role" aria-hidden="true"></span>
                  <span class="strong">{{ n.name }}@if (n.id === myId()) { (you)}</span>
                  <span class="chip chip--sm">{{ roleLabel(n.role) }}</span>
                  @if (n.title) {<span class="tiny">{{ n.title }}</span>}
                  @if (n.direct) {<span class="tiny">· {{ n.direct }} direct report{{ n.direct > 1 ? 's' : '' }}</span>}
                </li>
              }
            </ul>
          </section>
        }

        @if (view() === 'people') {
        <section class="card">
          <div class="tools">
            <span class="input-icon grow" style="flex-basis: 240px">
              <tp-icon name="search" [size]="17" />
              <input class="input" type="search" [ngModel]="q()" (ngModelChange)="q.set($event)" placeholder="Search name, skill, project or location" aria-label="Search candidates">
            </span>
            <div class="row" role="group" aria-label="Show" style="gap: 6px">
              @for (f of filters; track f.key) {<button type="button" class="pill" [attr.aria-pressed]="filter() === f.key" (click)="filter.set(f.key)">{{ f.label }} <span class="num">{{ count(f.key) }}</span></button>}
            </div>
            <label class="sort">Sort
              <select class="select" [ngModel]="sort()" (ngModelChange)="sort.set($event)" aria-label="Sort candidates">
                <option value="interviews">Most interviews</option>
                <option value="appeared">Most attended</option>
                <option value="next">Next interview</option>
                <option value="free">Most free hours</option>
                <option value="name">Name</option>
              </select>
            </label>
          </div>
          @if (rows().length) {
            <div class="scroll-x" style="margin: 0 -24px -24px">
              <table class="table cand">
                <thead><tr>
                  <th>Person</th><th>Project now</th><th>Week</th><th>Interviews</th><th>Next interview</th><th><span class="sr-only">Actions</span></th>
                </tr></thead>
                <tbody>
                  @for (c of rows(); track c.id) {
                    <tr>
                      <td>
                        <div class="strong">{{ c.fullName }}</div>
                        <div class="tiny">{{ c.title ?? 'Candidate' }} · {{ c.yearsExperience }} yrs@if (c.location) { · {{ c.location }}}</div>
                        <div class="tiny">Reports to <b>{{ c.managerId === myId() ? 'you' : c.managerName ?? 'nobody yet' }}</b></div>
                        @if (c.skills?.length) {<div class="sk">@for (k of c.skills!.slice(0, 4); track k) {<span class="tag">{{ k }}</span>}@if (c.skills!.length > 4) {<span class="tiny">+{{ c.skills!.length - 4 }}</span>}</div>}
                        <div class="sk">
                          @if (!c.openToWork) {<span class="chip chip--sm">Not open to work</span>}
                          @if (c.approval === 'pending') {<span class="chip chip--sm chip--tint">Waiting for lead</span>}
                          @else if (c.approval === 'approved') {<span class="chip chip--sm chip--good">Approved</span>}
                          @else if (c.approval === 'declined') {<span class="chip chip--sm chip--warn">Declined</span>}
                        </div>
                      </td>
                      <td>
                        @if (c.currentProject) {
                          <div class="strong">{{ c.currentProject }}</div>
                          <div class="tiny">{{ c.projectRole ?? '' }}@if (c.projectRole && c.projectEndDate) { · }@if (c.projectEndDate) {until {{ c.projectEndDate | date: 'd MMM y' }}}</div>
                          @if (c.allocations) {<div class="tiny">{{ c.allocations }} allocation{{ c.allocations > 1 ? 's' : '' }}</div>}
                        } @else {<span class="small" style="color: var(--good)">Not on a project</span>}
                      </td>
                      <td>
                        <div class="bw" role="img" [attr.aria-label]="c.hoursBooked + ' of 40 hours booked'"><span [style.width.%]="c.hoursBooked / 40 * 100"></span></div>
                        <div class="tiny nowrap"><b>{{ c.hoursBooked }} h</b> booked, <b [style.color]="c.freeHours >= 20 ? 'var(--good)' : null">{{ c.freeHours }} h</b> free</div>
                        @if (c.availableSince && c.freeHours) {<div class="tiny">Free since {{ c.availableSince | date: 'd MMM' }}</div>}
                      </td>
                      <td>
                        @if (c.interviews) {
                          <div class="small"><b>{{ c.appeared }} of {{ c.interviews }}</b> attended@if (c.noShows) {, <span style="color: var(--warn)">{{ c.noShows }} missed</span>}</div>
                          <div class="small">{{ outcomes(c) }}</div>
                          @if (c.avgTech !== null || c.avgComm !== null) {<div class="tiny">Technical {{ c.avgTech ?? '–' }}, communication {{ c.avgComm ?? '–' }} of 5</div>}
                        } @else {<span class="small">None yet</span>}
                      </td>
                      <td class="small">
                        @if (c.nextInterview) {<span class="strong">{{ c.nextInterview | date: 'EEE d MMM, HH:mm' }}</span>@if (c.upcoming > 1) {<div>+{{ c.upcoming - 1 }} more</div>}}
                        @else {{{ c.lastInterview ? 'Last ' + (c.lastInterview | date: 'd MMM') : '–' }}@if (c.lastOutcome && c.lastOutcome !== 'pending') {<div>{{ outcomeLabel(c.lastOutcome) }}</div>}}
                      </td>
                      <td><div class="acts">
                        <button type="button" class="btn btn--secondary btn--sm" (click)="sched.set({ profileId: c.id, name: c.fullName })" [attr.aria-label]="'Schedule an interview for ' + c.fullName"><tp-icon name="calendar" [size]="14" />Schedule</button>
                        <button type="button" class="btn btn--ghost btn--sm" (click)="editing.set(asCandidate(c))" [attr.aria-label]="'Edit ' + c.fullName">Edit</button>
                        <a class="btn btn--plain btn--sm" [routerLink]="['/print/portfolio', c.id]" [attr.aria-label]="'Full profile of ' + c.fullName">Profile</a>
                      </div></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else { <tp-empty icon="calendar" title="Nobody matches" text="Try another filter or search." /> }
        </section>

        }
        @if (view() === 'projects') {<tp-projects-card (changed)="load()" />}

        @if (view() === 'sales') {
        <section class="card">
          <div class="card__head"><h2 class="h2">Who posts and fills roles</h2><span class="tiny">{{ periodLabel() }}</span></div>
          @if (d.members.length) {
            <div class="scroll-x" style="margin: 0 -24px -24px">
              <table class="table">
                <thead><tr><th>Person</th><th class="r">Requirements</th><th class="r">Open</th><th class="r">Shortlisted</th><th class="r">Interviews</th><th class="r">Selected</th><th class="r">Joined</th><th class="r">Days to shortlist</th><th>Last active</th><th><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  @for (m of d.members; track m.id) {
                    <tr>
                      <td><div class="strong">{{ m.fullName }}</div><div class="tiny">{{ m.title ?? '' }}{{ m.title ? ' · ' : '' }}{{ roleLabel(m.role) }}</div>@if (m.id !== myId()) {<div class="tiny">Reports to <b>{{ m.managerId === myId() ? 'you' : m.managerName ?? 'nobody yet' }}</b></div>}</td>
                      <td class="r num">{{ m.requirements }}</td><td class="r num">{{ m.openRequirements }}</td><td class="r num">{{ m.shortlisted }}</td>
                      <td class="r num">{{ m.interviews }}</td><td class="r num">{{ m.selected }}</td><td class="r num">{{ m.joined }}</td>
                      <td class="r num">{{ m.avgDaysToShortlist ?? '–' }}</td>
                      <td class="tiny">{{ m.lastActivity ? (m.lastActivity | date: 'd MMM') : 'No activity yet' }}</td>
                      <td>@if (m.id !== myId() && m.role !== 'admin') {<button type="button" class="btn btn--ghost btn--sm" (click)="editing.set({ kind: 'member', id: m.id, fullName: m.fullName, title: m.title, managerId: m.managerId ?? null, location: m.location ?? null, yearsExperience: m.yearsExperience ?? 0 })" [attr.aria-label]="'Edit ' + m.fullName">Edit</button>}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else { <tp-empty icon="users" title="No Sales people yet" /> }
        </section>
        }
      } @else {
        <tp-loading [height]="520" />
      }
    </div>
    <tp-schedule [person]="sched()" (closed)="sched.set(null)" (done)="load()" />
    <tp-ask-lead [people]="ask()" (closed)="ask.set([])" (done)="load()" />
    <tp-add-resource [open]="addingResource()" (closed)="addingResource.set(false)" (added)="load()" />
    <tp-add-members [open]="adding()" (closed)="adding.set(false)" (changed)="load()" />
    <tp-edit-candidate [person]="editing()" (closed)="editing.set(null)" (saved)="load()" />
  `,
    styles: [`
    .nums { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); background: var(--surface); border: 1px solid var(--card-border); border-radius: var(--r-card); overflow: hidden; }
    .nums > * { display: grid; align-content: start; gap: 2px; padding: 14px 18px; border: none; border-left: 1px solid var(--hair); background: none; color: inherit; text-align: left; } .nums > :first-child { border-left: none; }
    .nums button { cursor: pointer; } .nums button:hover { background: var(--surface-2); } .nums button[aria-pressed='true'] { box-shadow: inset 0 -3px 0 var(--primary); }
    .nums b { font: 600 26px/1.15 var(--font); letter-spacing: -0.02em; } .nums span { font: 500 13px/1.35 var(--font-ui); color: var(--muted); } .nums button span { color: var(--link); }
    @media (max-width: 860px) { .nums { grid-template-columns: repeat(3, minmax(0, 1fr)); } .nums > :nth-child(4) { border-left: none; } .nums > :nth-child(n+4) { border-top: 1px solid var(--hair); } }
    @media (max-width: 420px) { .nums > * { padding: 12px; } }
    .decide { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 14px; } .decide > :only-child { max-width: 640px; }
    .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
    .sort { display: inline-flex; align-items: center; gap: 8px; font: 500 13px var(--font-ui); color: var(--muted); }
    .sort .select { min-height: 40px; width: auto; }
    .acts { display: flex; gap: 6px; flex-wrap: nowrap; }
    .chip--sm { font-size: 11px; padding: 1px 8px; }
    .sk { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; align-items: center; }
    .tag { font: 500 11px/1.6 var(--font-ui); padding: 0 6px; border: 1px solid var(--hair); border-radius: 4px; color: var(--ink); }
    .bw { height: 6px; border-radius: 3px; background: var(--surface-3); overflow: hidden; margin-bottom: 5px; }
    .bw span { display: block; height: 100%; background: var(--primary); }
    .org { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    .org li { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 36px; border-left: 2px solid var(--hair); margin-left: 6px; padding-left: 10px; }
    .org__dot { width: 10px; height: 10px; border-radius: 50%; background: var(--primary); flex: none; margin-left: -16px; }
    .org__dot[data-role='candidate'] { background: var(--good); }
    .org__dot[data-role='sales'] { background: var(--warn); }
    .cand td { vertical-align: top; }
    .r { text-align: right; }
    tbody td:first-child { min-width: 210px; }
    @media (max-width: 760px) {
      .cand thead { display: none; } .cand tbody tr { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; padding: 16px 18px; border-bottom: 1px solid var(--hair); }
      .cand td { padding: 0; border: none; } .cand td:first-child, .cand td:last-child { grid-column: 1 / -1; }
      .cand .tiny.nowrap { white-space: normal; }
    }
  `]
})
export class TeamComponent implements OnInit {
  private readonly live = onLiveChange('any', () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly periods: { key: Period; label: string }[] = [{ key: '30d', label: '30 days' }, { key: '90d', label: '90 days' }, { key: '12m', label: '12 months' }];
  readonly filters: { key: Filter; label: string }[] = [
    { key: 'mine', label: 'Report to me' }, { key: 'all', label: 'All' }, { key: 'interviewing', label: 'In progress' },
    { key: 'noproject', label: 'Not on a project' }, { key: 'project', label: 'On a project' }, { key: 'waiting', label: 'Waiting for lead' },
  ];
  readonly views = [{ key: 'people', label: 'People' }, { key: 'structure', label: 'Who reports to whom' }, { key: 'projects', label: 'Projects' }, { key: 'sales', label: 'Sales activity' }] as const;
  readonly view = signal<'people' | 'structure' | 'projects' | 'sales'>('people');
  /** Numbers that are also filters: pressing one shows exactly those people. */
  readonly numbers = computed(() => [{ key: 'all' as Filter, label: this.auth.role() === 'admin' ? 'people in the pool' : 'people in your team' }, { key: 'free' as Filter, label: 'free 20 h or more' }, { key: 'upcoming' as Filter, label: 'with an interview ahead' }]);
  outcomes(c: CandidateTrack) {
    return [[c.selected, 'hired'], [c.inProgress, 'in progress'], [c.rejected, 'not selected']].filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(', ') || 'No results yet';
  }
  readonly period = signal<Period>('90d');
  readonly data = signal<Team | null>(null);
  readonly inbox = signal<Approval[]>([]);
  readonly busyId = signal<string | null>(null);
  readonly q = signal('');
  readonly filter = signal<Filter>('all');
  readonly sort = signal<Sort>('interviews');
  readonly sched = signal<SchedulePerson | null>(null);
  readonly ask = signal<AskPerson[]>([]);
  readonly adding = signal(false);
  readonly addingResource = signal(false);
  /** The reporting tree as indented rows: the manager first, then everyone below, managers before Sales before candidates. */
  readonly tree = computed(() => {
    const d = this.data();
    if (!d) return [];
    type N = { id: string; name: string; role: string; title: string | null; managerId: string | null; depth: number; direct: number };
    const all: N[] = [
      ...d.members.map(m => ({ id: m.id, name: m.fullName, role: m.role as string, title: m.title, managerId: m.managerId ?? null, depth: 0, direct: 0 })),
      ...d.candidates.map(c => ({ id: c.id, name: c.fullName, role: 'candidate', title: c.title, managerId: c.managerId, depth: 0, direct: 0 })),
    ];
    const ids = new Set(all.map(n => n.id));
    const kids = new Map<string, N[]>();
    for (const n of all) if (n.managerId && ids.has(n.managerId)) kids.set(n.managerId, [...(kids.get(n.managerId) ?? []), n]);
    const rank: Record<string, number> = { admin: 0, manager: 1, sales: 2, candidate: 3 };
    const order = (a: N, b: N) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9) || a.name.localeCompare(b.name);
    const out: N[] = [];
    const seen = new Set<string>();
    const walk = (n: N, depth: number) => {
      if (seen.has(n.id)) return;
      seen.add(n.id);
      const list = (kids.get(n.id) ?? []).sort(order);
      out.push({ ...n, depth, direct: list.length });
      for (const k of list) walk(k, depth + 1);
    };
    const mine = this.myId();
    const roots = all.filter(n => !n.managerId || !ids.has(n.managerId)).sort((a, b) => (a.id === mine ? -1 : b.id === mine ? 1 : order(a, b)));
    for (const r of roots) walk(r, 0);
    return out;
  });
  readonly editing = signal<EditablePerson | null>(null);
  asCandidate(c: CandidateTrack): EditablePerson { return { ...c, kind: 'candidate' }; }
  readonly auth = inject(AuthService);
  readonly myId = computed(() => this.auth.profile()?.id ?? null);
  readonly periodLabel = computed(() => ({ '30d': 'Last 30 days', '90d': 'Last 90 days', '12m': 'Last 12 months' })[this.period()]);

  readonly rows = computed(() => {
    const term = this.q().trim().toLowerCase();
    const list = (this.data()?.candidates ?? [])
      .filter(c => this.matches(c, this.filter()))
      .filter(c => !term || [c.fullName, c.title ?? '', c.currentProject ?? '', c.projectRole ?? '', c.location ?? '', ...(c.skills ?? [])].some(s => s.toLowerCase().includes(term)));
    const by: Record<Sort, (a: CandidateTrack, b: CandidateTrack) => number> = {
      interviews: (a, b) => b.interviews - a.interviews,
      appeared: (a, b) => b.appeared - a.appeared,
      next: (a, b) => (a.nextInterview ?? '9999').localeCompare(b.nextInterview ?? '9999'),
      free: (a, b) => b.freeHours - a.freeHours,
      name: () => 0,
    };
    return [...list].sort((a, b) => by[this.sort()](a, b) || a.fullName.localeCompare(b.fullName));
  });

  ngOnInit() { this.load(); }
  setPeriod(p: Period) { this.period.set(p); this.load(); }
  roleLabel(r: string) { return r === 'manager' ? 'Manager' : r === 'admin' ? 'Admin' : r === 'candidate' ? 'Candidate' : 'Sales'; }
  outcomeLabel(o: string) { return ({ selected: 'Selected', rejected: 'Not selected', on_hold: 'On hold', next_round: 'Next round' } as Record<string, string>)[o] ?? o; }
  count(f: Filter) { return (this.data()?.candidates ?? []).filter(c => this.matches(c, f)).length; }

  private matches(c: CandidateTrack, f: Filter) {
    switch (f) {
      case 'upcoming': return c.upcoming > 0;
      case 'interviewing': return c.inProgress > 0 || c.upcoming > 0;
      case 'free': return c.freeHours >= 20;
      case 'waiting': return c.approval === 'pending';
      case 'noproject': return !c.currentProject;
      case 'mine': return c.managerId === this.myId();
      case 'project': return !!c.currentProject;
      default: return true;
    }
  }

  load() {
    this.api.team(this.period()).subscribe({ next: d => this.data.set(d), error: e => this.ui.fail(this.ui.errorText(e)) });
    this.api.approvals('inbox').subscribe({ next: a => this.inbox.set(a), error: () => this.inbox.set([]) });
  }

  decide(a: Approval, d: Decision) {
    this.busyId.set(a.id);
    this.api.decide(a.id, d.decision, d.note).subscribe({
      next: () => {
        this.busyId.set(null);
        this.inbox.update(list => list.filter(x => x.id !== a.id));
        this.ui.say(`${d.decision === 'approved' ? 'Approved' : 'Declined'}: ${a.name}. ${a.requestedBy ?? 'Sales'} has been told.`);
      },
      error: e => { this.busyId.set(null); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
