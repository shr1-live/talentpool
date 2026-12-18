import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth.service';
import { ago, initials } from '../core/format';
import { AppNotification } from '../core/models';
import { RealtimeService } from '../core/realtime.service';
import { isLocal } from '../core/local/data-source';
import { resetLocalData } from '../core/local/local-api';
import { UiService } from '../core/ui.service';
import { ApiService } from '../core/api.service';
import { PrefsService } from '../core/prefs.service';
import { IconComponent } from '../shared/icon.component';
import { GuideService } from '../core/guide.service';
import { AssistService } from '../core/assist.service';
import { GuideComponent } from './guide.component';

interface Tab { path: string; label: string; icon: string; badge?: number; }

const NOTE_ICON: Record<AppNotification['type'], string> = {
  match: 'target', note: 'mail', invite: 'calendar', reschedule: 'clock', interest: 'sparkle', system: 'info',
  available: 'users', reminder: 'bell', result: 'check-circle', rsvp: 'send', nudge: 'user', closed: 'briefcase', approval: 'check-circle',
};

@Component({
  selector: 'tp-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, GuideComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="sr-only" href="#main">Skip to content</a>
    <header class="top">
      <div class="top__in">
        <a class="brand" [routerLink]="auth.homeFor(auth.role())" aria-label="55 TalentPool home">
          <span class="brand__mark" aria-hidden="true">55</span><span class="brand__name">TalentPool</span>
        </a>
        @if (auth.role(); as r) {<span class="area" [class.area--sales]="r !== 'candidate'">{{ r === 'candidate' ? 'Candidate' : r === 'admin' ? 'Admin' : r === 'manager' ? 'Manager' : 'Sales' }}</span>}

        <nav class="tabs" aria-label="Main">
          @for (t of tabs(); track t.path) {
            <a [routerLink]="t.path" routerLinkActive="is-active" #rla="routerLinkActive" [attr.aria-current]="rla.isActive ? 'page' : null" class="tab">
              <tp-icon [name]="t.icon" [size]="17" /><span>{{ t.label }}</span>@if (t.badge) {<span class="tab__badge" [attr.aria-label]="t.badge + ' waiting'">{{ t.badge > 9 ? '9+' : t.badge }}</span>}
            </a>
          }
        </nav>

        <div class="tools">
          <button type="button" class="guide-toggle" role="switch" [attr.aria-checked]="guide.on()" (click)="guide.toggle()" title="Show or hide the step-by-step guide">
            <span class="guide-toggle__label">Guide</span><span class="guide-toggle__track" aria-hidden="true"><span class="guide-toggle__knob"></span></span>
          </button>
          @if (guide.on()) {<button type="button" class="btn btn--plain btn--sm guide-restart" (click)="restartTour()" title="Start the guided tour again">Restart tour</button>}
          <div class="pop-anchor">
            <button type="button" class="icon-btn" [attr.aria-label]="'Notifications, ' + rt.unread() + ' unread'" [attr.aria-expanded]="open() === 'bell'" (click)="toggle('bell')">
              <tp-icon name="bell" [size]="20" />
              @if (rt.unread() > 0) {<span class="badge">{{ rt.unread() > 9 ? '9+' : rt.unread() }}</span>}
            </button>
            @if (open() === 'bell') {
              <div class="pop pop--wide" role="dialog" aria-label="Notifications">
                <div class="pop__head">
                  <span class="h3">Notifications</span>
                  @if (rt.unread() > 0) {<button type="button" class="btn btn--plain btn--sm" (click)="rt.markAllRead()">Mark all read</button>}
                </div>
                <ul class="notes">
                  @for (n of bellList(); track n.id) {
                    <li>
                      <button type="button" class="note" [class.note--unread]="!n.read" (click)="openNote(n)">
                        <span class="note__icon"><tp-icon [name]="noteIcon(n)" [size]="16" /></span>
                        <span class="note__body">
                          <span class="note__title">{{ n.title }}</span>
                          @if (n.body) {<span class="note__text">{{ n.body }}</span>}
                          <span class="tiny">{{ ago(n.createdAt) }}@if (n.from) { · {{ n.from }}}</span>
                        </span>
                      </button>
                    </li>
                  } @empty {
                    <li class="pop__empty"><tp-icon name="bell" [size]="22" /><span>You're all caught up.</span></li>
                  }
                </ul>
              </div>
            }
          </div>

          @if (auth.profile(); as p) {
            <div class="pop-anchor">
              <button type="button" class="me" [attr.aria-expanded]="open() === 'menu'" aria-haspopup="menu" (click)="toggle('menu')">
                <span class="avatar avatar--sm" [style.background]="p.avatarHue">{{ initials(p.fullName) }}</span>
                <span class="me__name">{{ p.fullName.split(' ')[0] }}</span>
                <tp-icon name="chevron-down" [size]="16" />
              </button>
              @if (open() === 'menu') {
                <div class="pop" role="menu" aria-label="Account">
                  <div class="menu__who">
                    <span class="avatar" [style.background]="p.avatarHue">{{ initials(p.fullName) }}</span>
                    <div style="min-width:0">
                      <div class="strong">{{ p.fullName }}</div>
                      <div class="tiny" style="overflow:hidden; text-overflow:ellipsis">{{ p.email }}</div>
                      <div class="tiny">{{ p.title ?? '' }}{{ p.title ? ' · ' : '' }}{{ p.role === 'candidate' ? 'Candidate' : p.role === 'admin' ? 'Admin' : p.role === 'manager' ? 'Manager' : 'Sales' }}</div>
                    </div>
                  </div>
                  <div class="menu__group">
                    @if (p.role === 'candidate') {
                      <a role="menuitem" class="menu__item" routerLink="/candidate/profile" (click)="open.set(null)"><tp-icon name="user" [size]="16" />My profile</a>
                      <a role="menuitem" class="menu__item" routerLink="/candidate/resume" (click)="open.set(null)"><tp-icon name="file" [size]="16" />My resume</a>
                      <a role="menuitem" class="menu__item" routerLink="/print/portfolio/me" (click)="open.set(null)"><tp-icon name="download" [size]="16" />Download portfolio</a>
                    } @else {
                      @if (auth.role() === 'manager') {<a role="menuitem" class="menu__item" routerLink="/sales/team" (click)="open.set(null)"><tp-icon name="users" [size]="16" />Team and candidates</a>}
                      @else {<a role="menuitem" class="menu__item" routerLink="/sales/requirements" (click)="open.set(null)"><tp-icon name="briefcase" [size]="16" />My requirements</a>}
                      <a role="menuitem" class="menu__item" routerLink="/sales/reports" (click)="open.set(null)"><tp-icon name="trend" [size]="16" />Reports and exports</a>
                    }
                    @if (p.role === 'admin') {
                      <a role="menuitem" class="menu__item" routerLink="/sales/admin" (click)="open.set(null)"><tp-icon name="settings" [size]="16" />Admin: users, clients, skills</a>
                    }
                  </div>
                  <div class="menu__group">
                    <a role="menuitem" class="menu__item" [routerLink]="accountPath()" (click)="open.set(null)"><tp-icon name="user" [size]="16" />Account settings</a>
                    <a role="menuitem" class="menu__item" [routerLink]="accountPath()" [queryParams]="{ s: 'notifications' }" (click)="open.set(null)"><tp-icon name="bell" [size]="16" />Notification settings</a>
                    <a role="menuitem" class="menu__item" [routerLink]="accountPath()" [queryParams]="{ s: 'security' }" (click)="open.set(null)"><tp-icon name="settings" [size]="16" />Password and sessions</a>
                    <div class="menu__theme">
                      <span>Theme</span>
                      <div class="seg seg--sm" role="group" aria-label="Theme">
                        <button type="button" [attr.aria-pressed]="ui.theme() === 'ff55'" (click)="ui.setTheme('ff55')">55</button>
                        <button type="button" [attr.aria-pressed]="ui.theme() === 'industry'" (click)="ui.setTheme('industry')">Industry</button>
                      </div>
                    </div>
                  </div>
                  <div class="menu__group">
                    <a role="menuitem" class="menu__item" [routerLink]="accountPath()" [queryParams]="{ s: 'help' }" (click)="open.set(null)"><tp-icon name="info" [size]="16" />Help</a>
                    <button type="button" role="menuitem" class="menu__item" (click)="open.set(null); restartTour()"><tp-icon name="sparkle" [size]="16" />Restart guided tour</button>
                    @if (local) {
                      <button type="button" role="menuitem" class="menu__item" (click)="resetData()"><tp-icon name="clock" [size]="16" />Reset demo data</button>
                    }
                  </div>
                  <button type="button" role="menuitem" class="menu__item" (click)="auth.signOut()"><tp-icon name="logout" [size]="16" />Sign out</button>
                </div>
              }
            </div>
          }
        </div>
      </div>
    </header>

    <tp-guide />
    <main id="main"><router-outlet /></main>
  `,
  styles: [`
    .top { position: sticky; top: 0; z-index: 30; background: var(--nav-bg); backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px); border-bottom: 1px solid var(--hair); }
    .top__in { max-width: 1240px; margin: 0 auto; padding: 0 24px; min-height: 60px; display: flex; align-items: center; gap: 8px 24px; }
    .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--head); flex: 0 0 auto; }
    .brand__mark { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; background: var(--primary); color: var(--on-primary); border-radius: 8px; font: 800 13px/1 var(--font-ui); letter-spacing: -0.02em; }
    :host-context([data-theme='ff55']) .brand__mark { border-radius: 0; }
    .brand__name { font: 700 17px/1 var(--font); letter-spacing: -0.02em; }
    .area { margin-left: -14px; padding: 4px 8px; border-radius: var(--r-pill); background: var(--learn-bg); color: var(--learn); font: 700 10px/1 var(--font-ui); letter-spacing: .08em; text-transform: uppercase; flex: 0 0 auto; }
    .area--sales { background: var(--warn-bg); color: var(--warn); }
    @media (max-width: 720px) { .area { display: none; } }
    .guide-toggle { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 6px; border: none; background: none; cursor: pointer; font: 600 13px var(--font-ui); color: var(--muted); }
    .guide-toggle__track { position: relative; width: 36px; height: 20px; border-radius: 999px; background: var(--switch-off); transition: background .2s; }
    .guide-toggle__knob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 999px; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.3); transition: transform .2s; }
    .guide-toggle[aria-checked='true'] { color: var(--head); }
    .guide-toggle[aria-checked='true'] .guide-toggle__track { background: var(--switch-on); }
    .guide-toggle[aria-checked='true'] .guide-toggle__knob { transform: translateX(16px); }
    :host-context([data-theme='ff55']) .guide-toggle__track, :host-context([data-theme='ff55']) .guide-toggle__knob { border-radius: 0; }
    @media (max-width: 720px) { .guide-toggle__label { display: none; } }
    @media (max-width: 900px) { .guide-restart { display: none; } }
    .tabs { display: flex; align-items: stretch; gap: 2px; align-self: stretch; overflow-x: auto; scrollbar-width: none; }
    .tabs::-webkit-scrollbar { display: none; }
    .tab__badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--primary); color: var(--on-primary, #fff); font: 700 11px/18px var(--font-ui); text-align: center; }
    .tab { position: relative; display: inline-flex; align-items: center; gap: 7px; padding: 0 9px; color: var(--muted); text-decoration: none; font: 600 14px/1 var(--font-ui); white-space: nowrap; }
    .tab:hover { color: var(--ink); }
    .tab.is-active { color: var(--head); }
    .tab.is-active::after { content: ''; position: absolute; left: 9px; right: 9px; bottom: -1px; height: 2px; background: var(--primary); border-radius: 2px; }
    .tools { margin-left: auto; display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
    .view { margin-right: 6px; }
    .badge { position: absolute; top: 3px; right: 2px; min-width: 17px; height: 17px; padding: 0 4px; display: flex; align-items: center; justify-content: center; background: var(--alert); color: #fff; border-radius: 999px; font: 700 10px/1 var(--font-ui); border: 2px solid var(--surface); }
    .me { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 4px; border: none; background: transparent; border-radius: 999px; cursor: pointer; color: var(--ink); }
    :host-context([data-theme='ff55']) .me { border-radius: 0; }
    .me:hover, .me[aria-expanded='true'] { background: var(--surface-3); }
    .me__name { font: 600 14px/1 var(--font-ui); }
    .pop-anchor { position: relative; }
    .pop { position: absolute; right: 0; top: calc(100% + 8px); width: 280px; background: var(--surface); border-radius: calc(var(--r-card) * .8); box-shadow: var(--shadow-pop); padding: 8px; z-index: 40; display: flex; flex-direction: column; gap: 2px; }
    .pop--wide { width: min(380px, calc(100vw - 24px)); max-height: min(520px, 75vh); overflow: auto; padding: 0; }
    .pop__head { position: sticky; top: 0; background: var(--surface); display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 10px; border-bottom: 1px solid var(--hair); }
    .pop__empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px; color: var(--faint); font: 500 14px var(--font-ui); }
    .notes { list-style: none; margin: 0; padding: 4px 0; }
    .note { display: flex; gap: 12px; padding: 12px 16px; width: 100%; border: 0; background: transparent; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    .note:hover { background: var(--surface-2); }
    .note:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
    .note__body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .note--unread { background: color-mix(in srgb, var(--tint) 60%, transparent); }
    .note__icon { flex: 0 0 auto; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--tint); color: var(--link); }
    :host-context([data-theme='ff55']) .note__icon { border-radius: 0; }
    .note__body { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .note__title { font: 600 14px/1.35 var(--font-ui); color: var(--ink); }
    .note__text { font: 400 13px/1.45 var(--font); color: var(--muted); }
    .menu__who { display: flex; align-items: center; gap: 12px; padding: 10px 10px 12px; border-bottom: 1px solid var(--hair); margin-bottom: 4px; }
    .menu__section { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px 10px; border-bottom: 1px solid var(--hair); margin-bottom: 4px; }
    .menu__group { display: flex; flex-direction: column; padding: 4px 0; border-bottom: 1px solid var(--hair); }
    .menu__group:last-of-type { border-bottom: none; }
    .menu__item tp-icon { color: var(--faint); }
    .menu__item:hover tp-icon { color: var(--link); }
    .menu__theme { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 40px; padding: 0 10px; font: 500 14px var(--font-ui); color: var(--ink); }
    .menu__item { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 0 10px; border: none; background: none; border-radius: var(--r-control); color: var(--ink); text-decoration: none; font: 500 14px var(--font-ui); cursor: pointer; text-align: left; }
    .menu__item:hover { background: var(--surface-2); }
    /* Sales and managers have seven or eight tabs: they get their own row so none is hidden behind the edge. */
    .top__in:has(.tab:nth-child(7)) { flex-wrap: wrap; }
    .top__in:has(.tab:nth-child(7)) .tabs { order: 3; flex: 1 0 100%; min-height: 46px; border-top: 1px solid var(--hair); }
    @media (max-width: 1080px) {
      .top__in { flex-wrap: wrap; padding: 0 16px; }
      .tabs { order: 3; flex: 1 0 100%; min-height: 46px; margin: 0 -8px; border-top: 1px solid var(--hair); -webkit-mask-image: linear-gradient(90deg, #000 88%, transparent); mask-image: linear-gradient(90deg, #000 88%, transparent); }
      .tab[aria-current=page] { scroll-margin-inline: 24px; }
      .tab span { font-size: 13px; }
    }
    @media (max-width: 560px) {
      .me__name, .tab tp-icon { display: none; }
      .tab { padding: 0 9px; }
      .tab span { font-size: 12.5px; }
      .tabs { -webkit-mask-image: linear-gradient(90deg, #000 88%, transparent); mask-image: linear-gradient(90deg, #000 88%, transparent); }
      .view button { padding: 0 8px; }
    }
  `],
})
export class ShellComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  readonly ui = inject(UiService);
  readonly rt = inject(RealtimeService);
  private router = inject(Router);
  private host = inject(ElementRef<HTMLElement>);
  readonly initials = initials;
  readonly ago = ago;
  readonly open = signal<'bell' | 'menu' | null>(null);
  private url = signal(this.router.url);

  /** Each account sees only its own area: candidates theirs, Sales and admins the Sales area. Sign out to switch. */
  private prefs = inject(PrefsService);
  private api = inject(ApiService);
  /** Sales can hide some kinds of notification from the bell in Account → Notifications. */
  readonly bellList = computed(() => {
    const muted = this.auth.role() === 'candidate' ? [] : this.prefs.sales().mutedTypes;
    return this.rt.notifications().filter(n => !muted.includes(n.type)).slice(0, 12);
  });
  readonly accountPath = computed(() => this.auth.role() === 'candidate' ? '/candidate/account' : '/sales/account');
  readonly isCandidateArea = computed(() => this.auth.role() === 'candidate');

  readonly tabs = computed<Tab[]>(() => this.isCandidateArea()
    ? [
        { path: '/candidate/overview', label: 'Overview', icon: 'overview' },
        { path: '/candidate/opportunities', label: 'Opportunities', icon: 'target' },
        { path: '/candidate/interviews', label: 'Interviews', icon: 'calendar' },
        { path: '/candidate/resume', label: 'Resume', icon: 'file' },
        { path: '/candidate/profile', label: 'My profile', icon: 'user' },
      ]
    : [
        { path: '/sales/dashboard', label: 'Overview', icon: 'overview' },
        ...(this.auth.role() === 'manager' ? [] : [{ path: '/sales/requirements', label: 'Requirements', icon: 'briefcase' }]),
        { path: '/sales/ranked', label: 'Ranked', icon: 'ranking' },
        { path: '/sales/pool', label: 'Talent pool', icon: 'users' },
        { path: '/sales/invites', label: 'Interviews', icon: 'calendar' },
        { path: '/sales/approvals', label: 'Approvals', icon: 'check-circle', badge: this.approvalBadge() },
        { path: '/sales/reports', label: 'Reports', icon: 'trend' },
        ...(this.isManager() ? [{ path: '/sales/team', label: 'Team', icon: 'users' } as Tab] : []),
      ]);
  readonly isManager = computed(() => this.auth.role() === 'manager' || this.auth.role() === 'admin');
  /** Leads: requests waiting for their answer. Sales: their own questions still open. */
  readonly approvalBadge = signal(0);
  private approvalSub = this.rt.changed$.subscribe(topic => { if (topic === 'approvals' || topic === 'approval') this.loadApprovals(); });
  private loadApprovals() {
    if (this.auth.role() === 'candidate' || !this.auth.role()) return;
    this.api.approvalSummary().subscribe({ next: s => this.approvalBadge.set(this.isManager() ? s.toDecide : s.waiting), error: () => this.approvalBadge.set(0) });
  }

  readonly guide = inject(GuideService);
  private sub = this.router.events.subscribe(() => { this.url.set(this.router.url); this.open.set(null); });

  /** True when API calls are answered from data saved in this browser. */
  readonly local = isLocal();

  private assist = inject(AssistService);
  ngOnInit() { this.rt.start(); void this.assist.start(); }
  private approvalWatch = effect(() => { if (this.auth.role()) untracked(() => this.loadApprovals()); });

  restartTour() {
    const r = this.auth.role();
    if (!r) return;
    this.guide.restart(r);
    void this.router.navigateByUrl(r === 'candidate' ? '/candidate/overview' : '/sales/dashboard');
  }

  resetData() {
    if (!confirm('Reset all demo data in this browser? Your local changes and accounts are removed.')) return;
    resetLocalData();
    location.reload();
  }
  ngOnDestroy() { this.sub.unsubscribe(); this.approvalSub.unsubscribe(); this.rt.stop(); this.assist.stop(); }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent) {
    if (!this.open()) return;
    const anchors = this.host.nativeElement.querySelectorAll('.pop-anchor');
    if (![...anchors].some((a: Element) => a.contains(e.target as Node))) this.open.set(null);
  }

  @HostListener('document:keydown.escape')
  onEscape() { this.open.set(null); }

  toggle(which: 'bell' | 'menu') {
    this.open.set(this.open() === which ? null : which);
    if (this.open() === 'bell') this.rt.refresh();
  }

  noteIcon(n: AppNotification) { return NOTE_ICON[n.type] ?? 'info'; }

  /** Where a notification leads. Mirrors NotificationService.LinkFor on the API (used in emails). */
  noteLink(n: AppNotification): string {
    if (this.auth.role() === 'candidate') {
      switch (n.type) {
        case 'invite': case 'reschedule': case 'reminder': case 'result': return '/candidate/interviews';
        case 'nudge': return '/candidate/profile';
        default: return '/candidate/opportunities';
      }
    }
    if (n.type === 'approval') return '/sales/approvals';
    return n.type === 'rsvp' || n.type === 'reminder' ? '/sales/invites' : '/sales/ranked';
  }

  openNote(n: AppNotification) {
    this.open.set(null);
    void this.router.navigateByUrl(this.noteLink(n));
  }


}
