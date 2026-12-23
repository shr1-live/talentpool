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

interface Tab { path: string; label: string; icon: string; badge?: number; /** Shorter label for the phone bar. */ short?: string; }

const NOTE_ICON: Record<AppNotification['type'], string> = {
  match: 'target', note: 'mail', invite: 'calendar', reschedule: 'clock', interest: 'sparkle', system: 'info',
  available: 'users', reminder: 'bell', result: 'check-circle', rsvp: 'send', nudge: 'user', closed: 'briefcase', approval: 'check-circle',
};

@Component({
    selector: 'tp-shell',
    imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, GuideComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <a class="skip" href="#main" (click)="skip($event)">Skip to content</a>
    <div class="app" [class.is-min]="min()">
      <aside class="rail">
        <a class="brand" [routerLink]="auth.homeFor(auth.role())" aria-label="55 TalentPool home">
          <span class="brand__mark" aria-hidden="true">55</span><span class="brand__name">TalentPool</span>
        </a>
        <nav class="nav" aria-label="Main">
          @for (t of tabs(); track t.path) {
            <a [routerLink]="t.path" routerLinkActive="is-active" ariaCurrentWhenActive="page" class="nav__a" [attr.title]="min() ? t.label : null" [attr.aria-label]="min() ? t.label : null">
              <tp-icon [name]="t.icon" [size]="19" /><span>{{ t.label }}</span>@if (t.badge) {<span class="nav__badge" [attr.aria-label]="t.badge + ' waiting'">{{ t.badge > 9 ? '9+' : t.badge }}</span>}
            </a>
          }
        </nav>
        <button type="button" class="nav__a nav__guide" [attr.aria-pressed]="guide.showing()" [attr.title]="min() ? 'Show me around' : null" (click)="guide.toggle()">
          <tp-icon name="info" [size]="19" /><span>{{ guide.showing() ? 'Close the guide' : 'Show me around' }}</span>
        </button>
        <button type="button" class="nav__a nav__fold" [attr.aria-pressed]="min()" [attr.aria-label]="min() ? 'Expand the side menu' : 'Collapse the side menu'" [attr.title]="min() ? 'Expand the side menu' : null" (click)="toggleMin()">
          <tp-icon [name]="min() ? 'chevron-right' : 'chevron-left'" [size]="19" /><span>Collapse menu</span>
        </button>
      </aside>

      <div class="body">
        <header class="top">
          <a class="brand brand--top" [routerLink]="auth.homeFor(auth.role())" aria-label="55 TalentPool home"><span class="brand__mark" aria-hidden="true">55</span><span class="brand__name">TalentPool</span></a>
          <span class="where">{{ area() }}</span>
          @if (local) {<span class="demo" title="Nothing here is real. It is saved in this browser only.">Demo data</span>}
          <div class="tools">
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
        </header>
        <tp-guide />
        <main id="main" tabindex="-1"><router-outlet /></main>
      </div>

      <nav class="dock" aria-label="Main">
        @for (t of dock(); track t.path) {
          <a [routerLink]="t.path" routerLinkActive="is-active" ariaCurrentWhenActive="page" class="dock__a" (click)="more.set(false)">
            <span class="dock__i"><tp-icon [name]="t.icon" [size]="21" />@if (t.badge) {<i class="dock__dot"><span class="sr-only">{{ t.badge }} waiting</span></i>}</span><span>{{ t.short ?? t.label }}</span>
          </a>
        }
        @if (rest().length) {
          <button type="button" class="dock__a" [class.is-active]="inRest()" [attr.aria-expanded]="more()" (click)="more.set(!more())">
            <span class="dock__i"><tp-icon name="menu" [size]="21" />@if (restBadge()) {<i class="dock__dot"><span class="sr-only">Something is waiting</span></i>}</span><span>More</span>
          </button>
        }
      </nav>
      @if (more()) {
        <button type="button" class="scrim" aria-label="Close menu" (click)="more.set(false)"></button>
        <div class="sheet" role="dialog" aria-label="More pages">
          @for (t of rest(); track t.path) {
            <a [routerLink]="t.path" routerLinkActive="is-active" class="sheet__a" (click)="more.set(false)"><tp-icon [name]="t.icon" [size]="20" />{{ t.label }}@if (t.badge) {<span class="nav__badge">{{ t.badge }}</span>}</a>
          }
          <button type="button" class="sheet__a" (click)="guide.toggle(); more.set(false)"><tp-icon name="info" [size]="20" />{{ guide.showing() ? 'Close the guide' : 'Show me around' }}</button>
        </div>
      }
    </div>
  `,
    styles: [`
    .app { min-height: 100vh; }
    .skip { position: fixed; left: 12px; top: -60px; z-index: 80; padding: 10px 16px; background: var(--surface); color: var(--link); }
    .skip:focus { top: 12px; box-shadow: var(--shadow-pop); }
    main:focus { outline: none; }

    /* The rail carries the brand; everything beside it stays quiet. */
    .rail { position: fixed; inset: 0 auto 0 0; z-index: 32; width: var(--rail-w); display: flex; flex-direction: column; gap: 20px; padding: 18px 12px 14px; overflow-y: auto; background: var(--rail-bg); border-right: 1px solid var(--rail-line); }
    .body { margin-left: var(--rail-w); min-width: 0; }
    .brand { display: flex; align-items: center; gap: 11px; padding: 0 8px; min-height: 40px; text-decoration: none; color: var(--rail-ink); }
    .brand__mark { width: 32px; height: 32px; display: grid; place-items: center; background: var(--rail-mark-bg); color: var(--rail-mark-ink); border-radius: var(--r-mark); font: 800 14px/1 var(--font-ui); letter-spacing: -0.02em; }
    .brand__name { font: 700 18px/1 var(--font); letter-spacing: -0.02em; }
    .nav { display: flex; flex-direction: column; gap: 2px; flex: 1; }
    .nav__a { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0 12px; border: none; background: none; border-radius: var(--r-control); color: var(--rail-muted); font: 600 14px/1 var(--font-ui); text-decoration: none; text-align: left; cursor: pointer; }
    .nav__a:hover { color: var(--rail-ink); background: var(--rail-hover); }
    .nav__a.is-active { color: var(--rail-on-ink); background: var(--rail-on-bg); }
    .nav__a:focus-visible { outline: 2px solid var(--rail-ink); outline-offset: -2px; }
    .nav__fold { display: none; }
    @media (min-width: 1024px) {
      .nav__fold { display: flex; }
      .rail { transition: width .18s ease; }
      .body { transition: margin-left .18s ease; }
      .app.is-min .rail { padding-inline: 10px; overflow-x: hidden; }
      .app.is-min .brand { padding: 0; justify-content: center; }
      .app.is-min .brand__name, .app.is-min .nav__a > span:not(.nav__badge) { display: none; }
      .app.is-min .nav__a { justify-content: center; padding: 0; position: relative; }
      .app.is-min .nav__badge { position: absolute; top: 4px; right: 6px; min-width: 16px; height: 16px; padding: 0 4px; font-size: 10px; }
    }
    @media (prefers-reduced-motion: reduce) { .rail, .body { transition: none; } }
    .nav__badge { margin-left: auto; min-width: 20px; height: 20px; padding: 0 6px; display: inline-grid; place-items: center; border-radius: 10px; background: var(--badge-bg); color: var(--badge-ink); font: 700 11px/1 var(--font-ui); }

    .top { position: sticky; top: 0; z-index: 30; min-height: 60px; display: flex; align-items: center; gap: 12px; padding: 0 28px; background: var(--nav-bg); backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px); border-bottom: 1px solid var(--hair); }
    .brand--top { display: none; padding: 0; color: var(--head); }
    .brand--top .brand__mark { background: var(--primary); color: var(--on-primary); }
    .where { font: 500 13px var(--font-ui); color: var(--muted); }
    .demo { padding: 5px 9px; border-radius: var(--r-pill); background: var(--warn-bg); color: var(--warn); font: 600 12px/1 var(--font-ui); white-space: nowrap; }
    .tools { margin-left: auto; display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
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

    .dock, .scrim, .sheet { display: none; }
    @media (max-width: 1023px) {
      .rail { display: none; }
      .body { margin-left: 0; padding-bottom: var(--dock-h); }
      .top { padding: 0 16px; min-height: 56px; }
      .brand--top { display: flex; }
      .where { display: none; }
      .dock { position: fixed; inset: auto 0 0 0; z-index: 38; display: flex; height: var(--dock-h); padding: 0 4px env(safe-area-inset-bottom, 0px); background: var(--surface); border-top: 1px solid var(--hair); }
      .dock__a { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; border: none; background: none; color: var(--muted); font: 600 11px/1 var(--font-ui); text-decoration: none; cursor: pointer; }
      .dock__a > span:last-child { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dock__a.is-active { color: var(--link); box-shadow: inset 0 3px 0 var(--primary); }
      .dock__i { position: relative; display: inline-flex; }
      .dock__dot { position: absolute; top: -2px; right: -5px; width: 9px; height: 9px; border-radius: 9px; background: var(--alert); border: 2px solid var(--surface); box-sizing: content-box; }
      .scrim { position: fixed; inset: 0; z-index: 36; display: block; border: none; background: rgba(10, 10, 35, .35); }
      .sheet { position: fixed; inset: auto 0 var(--dock-h) 0; z-index: 37; display: flex; flex-direction: column; padding: 8px; background: var(--surface); border-radius: var(--r-card) var(--r-card) 0 0; box-shadow: var(--shadow-pop); }
      .sheet__a { display: flex; align-items: center; gap: 14px; min-height: 50px; padding: 0 14px; border: none; background: none; border-radius: var(--r-control); color: var(--ink); font: 600 15px var(--font-ui); text-decoration: none; text-align: left; cursor: pointer; }
      .sheet__a.is-active { background: var(--tint); color: var(--link); }
    }
    @media (max-width: 560px) { .me__name { display: none; } }
    @media (max-width: 380px) { .brand--top .brand__name { display: none; } }
    @media print { .rail, .top, .dock { display: none; } .body { margin: 0; padding: 0; } }
  `]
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
  /** Side menu folded to icons. Remembered per browser; only applies on wide screens. */
  readonly min = signal(this.readMin());
  private readMin() { try { return localStorage.getItem('tp.rail') === 'min'; } catch { return false; } }
  toggleMin() {
    const v = !this.min();
    this.min.set(v);
    try { localStorage.setItem('tp.rail', v ? 'min' : 'full'); } catch { /* ignore */ }
  }
  /** The width token is shared by the pool pill and the save bars, so it lives on the root element. */
  private railAttr = effect(() => { const v = this.min(); document.documentElement.setAttribute('data-rail', v ? 'min' : 'full'); });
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
        { path: '/candidate/opportunities', label: 'Opportunities', icon: 'target', short: 'Roles' },
        { path: '/candidate/interviews', label: 'Interviews', icon: 'calendar' },
        { path: '/candidate/resume', label: 'Resume', icon: 'file' },
        { path: '/candidate/profile', label: 'My profile', icon: 'user', short: 'Profile' },
      ]
    : [
        { path: '/sales/dashboard', label: 'Overview', icon: 'overview' },
        ...(this.auth.role() === 'manager' ? [] : [{ path: '/sales/requirements', label: 'Requirements', icon: 'briefcase', short: 'Roles' }]),
        { path: '/sales/ranked', label: 'Ranked', icon: 'ranking' },
        { path: '/sales/pool', label: 'Talent pool', icon: 'users', short: 'Pool' },
        { path: '/sales/invites', label: 'Interviews', icon: 'calendar' },
        { path: '/sales/approvals', label: 'Approvals', icon: 'check-circle', badge: this.approvalBadge() },
        { path: '/sales/reports', label: 'Reports', icon: 'trend' },
        ...(this.isManager() ? [{ path: '/sales/team', label: 'Team', icon: 'team' } as Tab] : []),
        ...(this.auth.role() === 'admin' ? [{ path: '/sales/admin', label: 'Admin', icon: 'settings' } as Tab] : []),
      ]);
  /** Phones: everything when it fits in five, otherwise the first four and a More sheet. */
  readonly dock = computed(() => this.tabs().length <= 5 ? this.tabs() : this.tabs().slice(0, 4));
  readonly rest = computed(() => this.tabs().length <= 5 ? [] : this.tabs().slice(4));
  readonly restBadge = computed(() => this.rest().some(t => t.badge));
  readonly inRest = computed(() => this.rest().some(t => this.url().startsWith(t.path)));
  readonly more = signal(false);
  readonly area = computed(() => ({ candidate: 'Candidate workspace', sales: 'Sales workspace', manager: 'Manager workspace', admin: 'Admin workspace' })[this.auth.role() ?? 'candidate']);
  skip(e: Event) { e.preventDefault(); this.host.nativeElement.querySelector('#main')?.focus(); }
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
  ngOnDestroy() { document.documentElement.removeAttribute('data-rail'); this.sub.unsubscribe(); this.approvalSub.unsubscribe(); this.rt.stop(); this.assist.stop(); }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent) {
    if (!this.open()) return;
    const anchors = this.host.nativeElement.querySelectorAll('.pop-anchor');
    if (![...anchors].some((a: Element) => a.contains(e.target as Node))) this.open.set(null);
  }

  @HostListener('document:keydown.escape')
  onEscape() { this.open.set(null); this.more.set(false); }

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
