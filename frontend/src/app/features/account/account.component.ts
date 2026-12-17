import { passwordError, passwordRules } from '../../core/password-policy';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ago, initials } from '../../core/format';
import { isLocal } from '../../core/local/data-source';
import { resetLocalData, scalePeopleCount, setScalePeople } from '../../core/local/local-api';
import { RealtimeService } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { PrefsService, SalesPrefs } from '../../core/prefs.service';
import { NotificationType } from '../../core/local/seed';
import { IconComponent, PageHeaderComponent, SwitchComponent, saveBlob } from '../../shared/ui';

type Section = 'profile' | 'availability' | 'notifications' | 'scheduling' | 'requirements' | 'appearance' | 'security' | 'data' | 'admin' | 'github' | 'help';

/** Account settings for everyone: details, notifications, appearance, password and sessions, data, help. */
@Component({
  selector: 'tp-account',
  standalone: true,
  imports: [FormsModule, RouterLink, PageHeaderComponent, IconComponent, SwitchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Account" subtitle="Your details, notifications, appearance and security." />
      @if (auth.profile(); as p) {
        <div class="acc">
          <nav class="side card card--tight" aria-label="Account sections">
            <div class="who">
              <span class="avatar avatar--lg" [style.background]="p.avatarHue">{{ initials(p.fullName) }}</span>
              <div style="min-width:0"><div class="strong ell">{{ p.fullName }}</div><div class="tiny ell">{{ p.email }}</div>
                <span class="chip chip--tint" style="margin-top:6px">{{ roleLabel() }}</span></div>
            </div>
            @for (s of sections; track s.key) {
              <a class="nav" [class.is-on]="section() === s.key" [routerLink]="[]" [queryParams]="{ s: s.key }" [attr.aria-current]="section() === s.key ? 'page' : null">
                <tp-icon [name]="s.icon" [size]="17" />{{ s.label }}</a>
            }
          </nav>

          <div class="stack" style="--gap: 16px; min-width: 0">
            @switch (section()) {
              @case ('profile') {
                <section class="card">
                  <h2 class="h2">Your details</h2>
                  <div class="grid" style="--min: 240px; gap: 14px">
                    <label class="field">Full name<input class="input" [(ngModel)]="name" name="name" autocomplete="name"></label>
                    <label class="field">Job title<input class="input" [(ngModel)]="title" name="title" autocomplete="organization-title"></label>
                    <label class="field">Location<input class="input" [(ngModel)]="location" name="location"></label>
                    <label class="field">Work email<input class="input" [value]="p.email" readonly aria-describedby="email-hint"></label>
                  </div>
                  <p class="tiny" id="email-hint">Your email is your sign-in and can only be changed by an admin.</p>
                  <div class="card__foot">
                    <button type="button" class="btn btn--primary" [disabled]="busy() || !name.trim()" (click)="saveDetails()">Save changes</button>
                    @if (p.role === 'candidate') {<a class="btn btn--ghost" routerLink="/candidate/profile">Skills, project and hours</a>}
                  </div>
                </section>
                @if (p.role === 'sales' || p.role === 'manager') {
                  <section class="card">
                    <h2 class="h2">Who you report to</h2>
                    <p class="help" style="margin-top:-8px">Choose your manager or team lead. You then show up in their Team page, and they can help keep your details up to date.</p>
                    <label class="field">Reports to
                      <select class="select" [(ngModel)]="managerId" name="reports-to">
                        <option value="">Nobody yet</option>
                        @for (m of managerChoices(); track m.id) {<option [value]="m.id">{{ m.fullName }}{{ m.title ? ' · ' + m.title : '' }}</option>}
                      </select>
                    </label>
                    <div class="card__foot"><button type="button" class="btn btn--primary" [disabled]="busy()" (click)="saveManager()">Save</button></div>
                  </section>
                }
                <section class="card card--tight">
                  <div class="facts">
                    <div><span class="tiny">Role</span><b>{{ roleLabel() }}</b></div>
                    <div><span class="tiny">Location</span><b>{{ p.location || '–' }}</b></div>
                    <div><span class="tiny">Last updated</span><b>{{ ago(p.updatedAt) }}</b></div>
                  </div>
                </section>
              }

              @case ('notifications') {
                <section class="card">
                  <h2 class="h2">Notifications</h2>
                  <p class="help" style="margin-top:-8px">Choose how TalentPool tells you about {{ p.role === 'candidate' ? 'matches, invites and results' : 'interest, replies and interviews' }}.</p>
                  <div class="opt"><div><b>In the app</b><span class="tiny">The bell at the top, updated live.</span></div>
                    <tp-switch [label]="inApp ? 'On' : 'Off'" [compact]="true" [(checked)]="inApp" (changed)="saveNotify()" /></div>
                  <div class="opt"><div><b>Email</b><span class="tiny">To {{ p.email }}. Interview invites include a calendar file for Outlook.</span></div>
                    <tp-switch [label]="email ? 'On' : 'Off'" [compact]="true" [(checked)]="email" (changed)="saveNotify()" /></div>
                  @if (p.role !== 'candidate') {
                    <div class="opt"><div><b>Monday summary</b><span class="tiny">A weekly email with open roles, interviews and who is free. Sent when email is on.</span></div>
                      <span class="chip">{{ email ? 'On' : 'Off' }}</span></div>
                  }
                </section>
                @if (p.role !== 'candidate') {
                <section class="card">
                  <h2 class="h2">What shows in the bell</h2>
                  <p class="help" style="margin-top:-8px">Turn off the kinds you don't need. They are still saved, and still emailed if email is on.</p>
                  @for (a of alertTypes; track a.type) {
                    <div class="opt"><div><b>{{ a.label }}</b><span class="tiny">{{ a.text }}</span></div>
                      <tp-switch [label]="muted(a.type) ? 'Off' : 'On'" [compact]="true" [checked]="!muted(a.type)" (changed)="toggleAlert(a.type, $event)" /></div>
                  }
                  </section>
                }
                <section class="card card--tight">
                  <div class="opt"><div><b>{{ rt.unread() }} unread</b><span class="tiny">Notifications you haven't opened yet.</span></div>
                    <button type="button" class="btn btn--ghost btn--sm" [disabled]="!rt.unread()" (click)="rt.markAllRead()">Mark all as read</button></div>
                </section>
              }

              @case ('availability') {
                <section class="card">
                  <h2 class="h2">Availability</h2>
                  <p class="help" style="margin-top:-8px">Sales sees this when matching you to roles. Keep it current.</p>
                  <div class="opt"><div><b>Open to new projects</b><span class="tiny">Turn off to pause matches and invites.</span></div>
                    <tp-switch [label]="openToWork ? 'On' : 'Off'" [compact]="true" [(checked)]="openToWork" /></div>
                  <div class="grid" style="--min: 200px; gap: 14px">
                    <label class="field">Hours booked per week <span class="field__hint">(0–40)</span><input class="input" type="number" min="0" max="40" [(ngModel)]="hours" name="hours"></label>
                    <label class="field">Current project ends <span class="field__hint">(optional)</span><input class="input" type="date" [(ngModel)]="projectEnd" name="end"></label>
                  </div>
                  <p class="tiny">That leaves {{ 40 - (hours || 0) }} h free a week.</p>
                  <div class="card__foot"><button type="button" class="btn btn--primary" [disabled]="busy()" (click)="saveAvailability()">Save availability</button>
                    <a class="btn btn--ghost" routerLink="/candidate/profile">Skills and project details</a></div>
                </section>
              }

              @case ('github') {
                <section class="card">
                  <h2 class="h2">GitHub</h2>
                  <p class="help" style="margin-top:-8px">Connect your public GitHub to find skills you use but haven't listed. Nothing is posted to GitHub, and only public repositories are read.</p>
                  <form class="row row--nowrap" style="gap: 8px; max-width: 460px" (ngSubmit)="scanGithub()">
                    <span class="input-icon grow"><tp-icon name="code" [size]="16" />
                      <input class="input" [(ngModel)]="ghUser" name="gh" placeholder="GitHub username" autocomplete="off" aria-label="GitHub username" pattern="[A-Za-z0-9-]{1,39}"></span>
                    <button type="submit" class="btn btn--primary" [disabled]="busy() || !ghUser.trim()">{{ busy() ? 'Reading…' : 'Scan repositories' }}</button>
                  </form>
                  @if (gh(); as g) {
                    <div class="opt"><div><b><a [href]="'https://github.com/' + g.user" target="_blank" rel="noopener">github.com/{{ g.user }}</a></b>
                      <span class="tiny">{{ g.repos }} public repositories · last push {{ g.lastPush ? ago(g.lastPush) : 'never' }}</span></div>
                      <button type="button" class="btn btn--ghost btn--sm" (click)="disconnectGithub()">Disconnect</button></div>
                    @if (g.suggest.length) {
                      <h3 class="h3">Skills found in your repositories</h3>
                      <ul class="chips">
                        @for (x of g.suggest; track x.name) {
                          <li><button type="button" class="chip" [class.chip--good]="x.added" [disabled]="x.added" (click)="addGithubSkill(x)">
                            <tp-icon [name]="x.added ? 'check' : 'plus'" [size]="12" />{{ x.name }}<span class="tiny"> · {{ x.repos }} repo{{ x.repos > 1 ? 's' : '' }}</span></button></li>
                        }
                      </ul>
                      <p class="tiny">Only add a skill you have actually used. It goes onto your profile and into matching.</p>
                    } @else {<p class="small">Every language in your repositories is already on your profile.</p>}
                  }
                  @if (ghError()) {<p class="field__error" role="alert"><tp-icon name="alert" [size]="15" />{{ ghError() }}</p>}
                </section>
              }

              @case ('scheduling') {
                <section class="card">
                  <h2 class="h2">Interview defaults</h2>
                  <p class="help" style="margin-top:-8px">Used to fill in new invites on the Interviews page. You can still change them per invite.</p>
                  <label class="field">Meeting link <span class="field__hint">(your Teams or Zoom room)</span>
                    <input class="input" type="url" [ngModel]="prefs.sales().meetingUrl" (ngModelChange)="prefs.save({ meetingUrl: $event })" name="url" placeholder="https://teams.microsoft.com/l/meetup-join/…"></label>
                  <div class="grid" style="--min: 200px; gap: 14px">
                    <label class="field">Length
                      <select class="select" [ngModel]="prefs.sales().durationMinutes" (ngModelChange)="savePrefs({ durationMinutes: $event })" name="dur">
                        @for (d of durations; track d) {<option [ngValue]="d">{{ d }} minutes</option>}</select></label>
                    <label class="field">Invite type
                      <select class="select" [ngModel]="prefs.sales().interviewMode" (ngModelChange)="savePrefs({ interviewMode: $event })" name="mode">
                        <option value="group">Group session</option><option value="individual">One-to-one slots</option></select></label>
                    <label class="field">Time zone
                      <select class="select" [ngModel]="prefs.sales().timeZone" (ngModelChange)="savePrefs({ timeZone: $event })" name="tz">
                        @for (z of zones; track z) {<option [value]="z">{{ z }}</option>}</select></label>
                  </div>
                  <div class="grid" style="--min: 200px; gap: 14px">
                    <label class="field">Working day starts<input class="input" type="time" [ngModel]="prefs.sales().workdayStart" (ngModelChange)="prefs.save({ workdayStart: $event })" name="ws"></label>
                    <label class="field">Working day ends<input class="input" type="time" [ngModel]="prefs.sales().workdayEnd" (ngModelChange)="prefs.save({ workdayEnd: $event })" name="we"></label>
                  </div>
                  <p class="tiny">Saved in this browser for your account.</p>
                </section>
              }

              @case ('requirements') {
                <section class="card">
                  <h2 class="h2">Requirement defaults</h2>
                  <p class="help" style="margin-top:-8px">Pre-filled when you post a new requirement.</p>
                  <label class="field" style="max-width: 260px">Hours needed per week
                    <input class="input" type="number" min="1" max="40" [ngModel]="prefs.sales().defaultHoursNeeded" (ngModelChange)="prefs.save({ defaultHoursNeeded: +$event || 40 })" name="hn"></label>
                  <div class="opt"><div><b>Notify the top 3 automatically</b><span class="tiny">When a new requirement is posted, the best three matches scoring 60% or more are told.</span></div>
                    <tp-switch [label]="prefs.sales().autoNotifyByDefault ? 'On' : 'Off'" [compact]="true" [checked]="prefs.sales().autoNotifyByDefault" (changed)="savePrefs({ autoNotifyByDefault: $event })" /></div>
                  <div class="opt"><div><b>How matching scores</b><span class="tiny">Must-have skills 50% · nice-to-have 10% · experience 15% · free hours 25%.</span></div>
                    @if (p.role === 'admin') {<a class="btn btn--plain btn--sm" routerLink="/sales/admin">Admin</a>}</div>
                </section>
              }

              @case ('admin') {
                <section class="card">
                  <h2 class="h2">Administration</h2>
                  <div class="opt"><div><b>Users and roles</b><span class="tiny">Change who is Sales or admin, and turn accounts off.</span></div><a class="btn btn--secondary btn--sm" routerLink="/sales/admin">Open</a></div>
                  <div class="opt"><div><b>Clients</b><span class="tiny">Rename or merge client names.</span></div><a class="btn btn--secondary btn--sm" routerLink="/sales/admin">Open</a></div>
                  <div class="opt"><div><b>Skills</b><span class="tiny">Rename, merge, aliases and categories.</span></div><a class="btn btn--secondary btn--sm" routerLink="/sales/admin">Open</a></div>
                  <div class="opt"><div><b>Integrations</b><span class="tiny">Email (SMTP), Teams channel and AI are set on the server. See docs/DEPLOYMENT.md.</span></div></div>
                </section>
              }

              @case ('appearance') {
                <section class="card">
                  <h2 class="h2">Appearance</h2>
                  <div class="themes" role="radiogroup" aria-label="Theme">
                    @for (t of themes; track t.key) {
                      <button type="button" role="radio" class="theme" [attr.aria-checked]="ui.theme() === t.key" (click)="ui.setTheme(t.key)">
                        <span class="theme__pv" [attr.data-pv]="t.key"><i></i><i></i><i></i></span>
                        <b>{{ t.label }}</b><span class="tiny">{{ t.text }}</span>
                      </button>
                    }
                  </div>
                  <p class="tiny">Saved in this browser.</p>
                </section>
              }

              @case ('security') {
                <section class="card">
                  <h2 class="h2">Password</h2>
                  @if (canChangePassword) {
                    <form class="stack" (ngSubmit)="changePassword()" style="max-width: 420px">
                      <label class="field">Current password<input class="input" type="password" [(ngModel)]="pwOld" name="old" autocomplete="current-password" required></label>
                      <label class="field">New password <span class="field__hint">(8+ characters, a letter and a number)</span>
                        <input class="input" type="password" [ngModel]="pwNew" (ngModelChange)="pwNew = $event; pwSig.set($event)" name="new" autocomplete="new-password" minlength="8" maxlength="128" required></label>
                      @if (pwSig()) {
                        <ul class="pw-rules" aria-label="Password rules">
                          @for (r of pwRules(); track r.id) {<li [class.ok]="r.ok"><tp-icon [name]="r.ok ? 'check' : 'dot'" [size]="13" />{{ r.label }}</li>}
                        </ul>
                      }
                      <label class="field">Repeat new password<input class="input" type="password" [(ngModel)]="pwAgain" name="again" autocomplete="new-password" required></label>
                      @if (pwError()) {<p class="field__error" role="alert"><tp-icon name="alert" [size]="15" />{{ pwError() }}</p>}
                      <div><button type="submit" class="btn btn--primary" [disabled]="busy()">Change password</button></div>
                    </form>
                  } @else {
                    <p class="help">This is a demo account signed in without a password, so there is nothing to change.</p>
                  }
                </section>
                <section class="card">
                  <h2 class="h2">Sessions</h2>
                  <div class="opt"><div><b>This browser</b><span class="tiny">{{ device }}</span></div><span class="chip chip--tint">Current</span></div>
                  <div class="card__foot">
                    <button type="button" class="btn btn--secondary" (click)="auth.signOut()"><tp-icon name="logout" [size]="16" />Sign out</button>
                    <button type="button" class="btn btn--danger" (click)="signOutEverywhere()">Sign out on all devices</button>
                  </div>
                </section>
              }

              @case ('data') {
                <section class="card">
                  <h2 class="h2">{{ p.role === 'candidate' ? 'Your data' : 'Data and exports' }}</h2>
                  <div class="opt"><div><b>Download my data</b><span class="tiny">Your profile, notifications{{ p.role === 'candidate' ? ', interviews and saved resumes' : '' }} as a JSON file.</span></div>
                    <button type="button" class="btn btn--secondary btn--sm" [disabled]="busy()" (click)="exportData()"><tp-icon name="download" [size]="15" />Download</button></div>
                  @if (p.role !== 'candidate') {
                    <div class="opt"><div><b>Talent pool</b><span class="tiny">Everyone active: skills, hours, project, availability.</span></div>
                      <button type="button" class="btn btn--secondary btn--sm" (click)="exportCsv('pool')"><tp-icon name="download" [size]="15" />Excel</button></div>
                    <div class="opt"><div><b>Pipeline</b><span class="tiny">Each person on each requirement and their stage.</span></div>
                      <button type="button" class="btn btn--secondary btn--sm" (click)="exportCsv('pipeline')"><tp-icon name="download" [size]="15" />Excel</button></div>
                    <div class="opt"><div><b>Interviews</b><span class="tiny">Attendance and results.</span></div>
                      <button type="button" class="btn btn--secondary btn--sm" (click)="exportCsv('interviews')"><tp-icon name="download" [size]="15" />Excel</button></div>
                  }
                  @if (p.role === 'candidate') {
                    <div class="opt"><div><b>Portfolio</b><span class="tiny">One printable page with your skills, projects and interview history.</span></div>
                      <a class="btn btn--secondary btn--sm" routerLink="/print/portfolio/me"><tp-icon name="file" [size]="15" />Open</a></div>
                  }
                  @if (local && p.role !== 'candidate') {
                    <div class="opt"><div><b>Load-test people</b><span class="tiny">Add 300 generated candidates (120 available) to see the app at company size. {{ scale() ? scale() + ' loaded.' : '' }}</span></div>
                      <button type="button" class="btn btn--secondary btn--sm" (click)="toggleScale()">{{ scale() ? 'Remove' : 'Add 300' }}</button></div>
                  }
                  @if (local) {
                    <div class="opt"><div><b>Reset demo data</b><span class="tiny">Data in this browser goes back to the starting demo. Accounts you created are removed.</span></div>
                      <button type="button" class="btn btn--danger btn--sm" (click)="reset()">Reset</button></div>
                  }
                  <p class="tiny">To delete your account, ask an admin. Interview history is kept for reporting without your contact details.</p>
                </section>
              }

              @case ('help') {
                <section class="card">
                  <h2 class="h2">Help</h2>
                  <ul class="faq">
                    @for (q of help(); track q.q) {<li><details><summary>{{ q.q }}</summary><p>{{ q.a }}</p></details></li>}
                  </ul>
                </section>
                <section class="card card--tight">
                  <div class="opt"><div><b>Need something else?</b><span class="tiny">Contact your resource manager or the TalentPool admin.</span></div>
                    <a class="btn btn--secondary btn--sm" href="mailto:talentpool-support@55.local?subject=TalentPool%20help"><tp-icon name="mail" [size]="15" />Email support</a></div>
                  <p class="tiny">55 TalentPool · internal tool · version {{ version }}</p>
                </section>
              }
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .acc { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 20px; align-items: start; }
    .side { position: sticky; top: 84px; gap: 2px; padding: 12px; }
    .who { display: flex; gap: 12px; align-items: center; padding: 8px 8px 14px; margin-bottom: 6px; border-bottom: 1px solid var(--hair); }
    .ell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nav { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 0 10px; border-radius: var(--r-control); color: var(--muted); text-decoration: none; font: 600 14px var(--font-ui); }
    .nav:hover { background: var(--surface-2); color: var(--ink); }
    .nav.is-on { background: var(--tint); color: var(--link); }
    .opt { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; border-top: 1px solid var(--hair); }
    .opt:first-of-type { border-top: none; }
    .opt > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .opt b { font: 600 14px var(--font-ui); color: var(--ink); }
    .facts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .facts div { display: flex; flex-direction: column; gap: 4px; }
    .facts b { font: 600 14px var(--font-ui); }
    .themes { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
    .theme { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 12px; border: 1px solid var(--hair); border-radius: var(--r-control); background: var(--surface); cursor: pointer; text-align: left; }
    .theme[aria-checked='true'] { border: 2px solid var(--primary); padding: 11px; }
    .theme b { font: 600 14px var(--font-ui); color: var(--ink); }
    .theme__pv { width: 100%; height: 72px; display: grid; grid-template-columns: 1fr 2fr; grid-template-rows: 16px 1fr; gap: 6px; padding: 8px; }
    .theme__pv i { display: block; }
    .theme__pv i:first-child { grid-column: 1 / 3; }
    .theme__pv[data-pv='ff55'] { background: #f6f7fc; } .theme__pv[data-pv='ff55'] i { background: #fff; border: 1px solid #dfe2ef; } .theme__pv[data-pv='ff55'] i:first-child { background: #000099; }
    .theme__pv[data-pv='industry'] { background: #f5f5f7; border-radius: 10px; } .theme__pv[data-pv='industry'] i { background: #fff; border-radius: 8px; } .theme__pv[data-pv='industry'] i:first-child { background: #0071e3; border-radius: 999px; }
    .faq { list-style: none; margin: 0; padding: 0; }
    .faq li { border-top: 1px solid var(--hair); padding: 12px 0; }
    .faq li:first-child { border-top: none; padding-top: 0; }
    .faq summary { font: 600 14px var(--font-ui); color: var(--ink); }
    .faq p { margin: 8px 0 0 15px; color: var(--muted); font-size: 14px; }
    @media (max-width: 860px) { .acc { grid-template-columns: 1fr; } .side { position: static; } .facts { grid-template-columns: 1fr 1fr; } }
  `],
})
export class AccountComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly ui = inject(UiService);
  readonly rt = inject(RealtimeService);
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly section = signal<Section>('profile');
  readonly busy = signal(false);
  readonly pwError = signal<string | null>(null);
  readonly initials = initials;
  readonly ago = ago;
  readonly local = isLocal();
  readonly version = '3.0';
  readonly device = `${navigator.platform || 'This device'} · ${/Edg\//.test(navigator.userAgent) ? 'Edge' : /Chrome\//.test(navigator.userAgent) ? 'Chrome' : /Firefox\//.test(navigator.userAgent) ? 'Firefox' : /Safari\//.test(navigator.userAgent) ? 'Safari' : 'Browser'}`;
  /** Demo sessions against the API have no password; local accounts and Supabase accounts do. */
  readonly canChangePassword = this.local || !this.auth.credentials().demoEmail;
  /** Candidates get a short list; Sales get scheduling and requirement defaults, alert controls and exports; admins also get Admin. */
  readonly sections: { key: Section; label: string; icon: string }[] = (() => {
    const role = this.auth.role();
    const s = (key: Section, label: string, icon: string) => ({ key, label, icon });
    if (role === 'candidate') return [
      s('profile', 'Your details', 'user'), s('availability', 'Availability', 'clock'), s('github', 'GitHub', 'code'), s('notifications', 'Notifications', 'bell'),
      s('appearance', 'Appearance', 'sparkle'), s('security', 'Password and sessions', 'settings'), s('data', 'Your data', 'download'), s('help', 'Help', 'info'),
    ];
    return [
      s('profile', 'Your details', 'user'), s('notifications', 'Notifications and alerts', 'bell'), s('scheduling', 'Interview defaults', 'calendar'),
      s('requirements', 'Requirement defaults', 'briefcase'), s('appearance', 'Appearance', 'sparkle'), s('security', 'Password and sessions', 'settings'),
      s('data', 'Data and exports', 'download'), ...(role === 'admin' ? [s('admin', 'Administration', 'settings')] : []), s('help', 'Help', 'info'),
    ];
  })();
  readonly prefs = inject(PrefsService);
  readonly alertTypes: { type: NotificationType; label: string; text: string }[] = [
    { type: 'interest', label: 'Candidate interest', text: 'Someone says they are interested in your requirement.' },
    { type: 'rsvp', label: 'Interview replies', text: 'Accepted, declined, or asked for another time.' },
    { type: 'reminder', label: 'Reminders and feedback due', text: '24 h and 1 h before interviews, and results still to record.' },
    { type: 'available', label: 'Now available', text: 'A good match for an open role frees up hours.' },
    { type: 'system', label: 'System messages', text: 'Resume requests and other updates.' },
  ];
  readonly zones = ['Asia/Kolkata', 'Europe/London', 'Europe/Stockholm', 'Asia/Dubai', 'UTC'];
  readonly durations = [30, 45, 60, 90];
  hours = 0; openToWork = true; projectEnd = '';
  readonly themes = [
    { key: 'ff55' as const, label: '55', text: 'Navy and white, square corners. The house style.' },
    { key: 'industry' as const, label: 'Industry', text: 'Soft neutrals, rounded cards and pills.' },
  ];
  readonly roleLabel = computed(() => ({ candidate: 'Candidate', sales: 'Sales', manager: 'Manager', admin: 'Admin' })[this.auth.role() ?? 'candidate']);
  readonly help = computed(() => this.auth.role() === 'candidate' ? [
    { q: 'How do I get matched to roles?', a: 'Keep your skills, current project and booked hours up to date on My profile. New requirements are ranked against every profile, and the top matches are notified.' },
    { q: 'How do I tailor my resume?', a: 'Open Opportunities and choose Tailor resume on a role. The role’s skills move to the top and the keyword check shows what is missing.' },
    { q: 'Can I move an interview?', a: 'Yes. On Interviews, choose Ask for another time and pick a reason. Sales is told straight away.' },
    { q: 'Who can see my ratings?', a: 'Only Sales and admins. You see the result of each interview, not the scores.' },
  ] : [
    { q: 'How are candidates ranked?', a: 'Must-have skills 50%, nice-to-have 10%, experience 15% and free hours 25%. The top three scoring 60% or more are notified automatically.' },
    { q: 'How do I build a resume for a candidate?', a: 'On Interviews or Ranked, choose Build resume. It starts from their master resume; the candidate is told when you save it.' },
    { q: 'What happens when I close a requirement?', a: 'Everyone still in the pipeline is released, pending results are recorded as role closed, and upcoming interviews are cancelled with notice.' },
    { q: 'Where are exports?', a: 'Reports has Excel exports of the talent pool, pipeline and interviews. Talent pool also exports to PDF.' },
  ]);
  name = ''; title = ''; location = '';
  inApp = true; email = true;
  pwOld = ''; pwNew = ''; pwAgain = '';

  ngOnInit() {
    const p = this.auth.profile();
    if (p) {
      this.name = p.fullName; this.title = p.title ?? ''; this.location = p.location ?? ''; this.inApp = p.notifyInApp; this.email = p.notifyEmail;
      this.hours = p.hoursBooked; this.openToWork = p.openToWork; this.projectEnd = p.projectEndDate ?? '';
      this.managerId = p.managerId ?? '';
      if (p.role === 'sales' || p.role === 'manager') this.api.managers().subscribe({ next: m => this.managerChoices.set(m.filter(x => x.id !== p.id)), error: () => {} });
    }
    this.route.queryParamMap.subscribe(q => {
      const s = q.get('s') as Section | null;
      this.section.set(s && this.sections.some(x => x.key === s) ? s : 'profile');
    });
  }

  date(iso: string) { return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }

  private async update(body: Parameters<ApiService['updateProfile']>[0], done: string) {
    this.busy.set(true);
    try { this.auth.profile.set(await firstValueFrom(this.api.updateProfile(body))); this.ui.say(done); }
    catch (e) { this.ui.fail(this.ui.errorText(e)); }
    finally { this.busy.set(false); }
  }

  managerId = this.auth.profile()?.managerId ?? '';
  readonly managerChoices = signal<{ id: string; fullName: string; title: string | null }[]>([]);
  saveManager() { this.update({ managerId: this.managerId }, this.managerId ? 'Saved. You now report to them.' : 'Saved.'); }

  saveDetails() { this.update({ fullName: this.name.trim(), title: this.title.trim(), location: this.location.trim() }, 'Details saved.'); }
  saveNotify() { this.update({ notifyInApp: this.inApp, notifyEmail: this.email }, 'Notification settings saved.'); }

  readonly pwSig = signal('');
  private readonly pwCtx = () => ({ email: this.auth.profile()?.email, name: this.auth.profile()?.fullName });
  readonly pwRules = computed(() => passwordRules(this.pwSig(), this.pwCtx()));

  async changePassword() {
    this.pwError.set(null);
    const bad = passwordError(this.pwNew, this.pwCtx());
    if (bad) return this.pwError.set(bad);
    if (this.pwNew !== this.pwAgain) return this.pwError.set('The new passwords don’t match.');
    if (this.pwNew === this.pwOld) return this.pwError.set('Choose a password you haven’t used here.');
    this.busy.set(true);
    try {
      await this.auth.changePassword(this.pwOld, this.pwNew);
      this.pwOld = this.pwNew = this.pwAgain = '';
      this.ui.say('Password changed.');
    } catch (e) { this.pwError.set(this.ui.errorText(e)); }
    finally { this.busy.set(false); }
  }

  signOutEverywhere() {
    if (confirm('Sign out on every device, including this one?')) this.auth.signOutEverywhere();
  }

  async exportData() {
    this.busy.set(true);
    try {
      const p = this.auth.profile()!;
      const get = async <T>(o: import('rxjs').Observable<T>) => { try { return await firstValueFrom(o); } catch { return null; } };
      const data: Record<string, unknown> = { exportedAt: new Date().toISOString(), profile: p, notifications: this.rt.notifications() };
      if (p.role === 'candidate') {
        data['interviews'] = await get(this.api.myInterviews());
        data['resumes'] = await get(this.api.myResumes());
        data['masterResume'] = (await get(this.api.myResume(null)))?.resume ?? null;
      }
      saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `talentpool-my-data-${new Date().toISOString().slice(0, 10)}.json`);
    } finally { this.busy.set(false); }
  }

  readonly scale = signal(this.local ? scalePeopleCount() : 0);
  toggleScale() {
    const n = setScalePeople(!this.scale());
    this.scale.set(n);
    this.ui.say(n ? `${n} test people added. Open Ranked or Talent pool to see them.` : 'Test people removed.');
  }

  reset() {
    if (!confirm('Reset all data in this browser to the starting demo?')) return;
    resetLocalData();
    location.assign('/login');
  }

  saveAvailability() {
    this.update({ hoursBooked: Math.max(0, Math.min(40, Number(this.hours) || 0)), openToWork: this.openToWork, projectEndDate: this.projectEnd }, 'Availability saved. Matching uses it straight away.');
  }

  muted(t: NotificationType) { return this.prefs.sales().mutedTypes.includes(t); }
  toggleAlert(t: NotificationType, on: boolean) {
    const list = this.prefs.sales().mutedTypes.filter(x => x !== t);
    this.prefs.save({ mutedTypes: on ? list : [...list, t] });
    this.ui.say(on ? 'Shown in the bell.' : 'Hidden from the bell.');
  }
  savePrefs(patch: Partial<SalesPrefs>, msg = 'Saved.') { this.prefs.save(patch); this.ui.say(msg); }

  exportCsv(kind: 'pool' | 'pipeline' | 'interviews') {
    this.api.export(kind).subscribe({ next: b => saveBlob(b, `${kind}-${new Date().toISOString().slice(0, 10)}.csv`), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  // ------------------------------------------------------------ GitHub
  ghUser = localStorage.getItem(`tp.github.${this.auth.profile()?.id}`) ?? '';
  readonly gh = signal<{ user: string; repos: number; lastPush: string | null; suggest: { name: string; repos: number; added: boolean }[] } | null>(null);
  readonly ghError = signal<string | null>(null);

  /** Reads public repos (languages and topics) from the GitHub API and suggests catalogue skills not yet on the profile. */
  async scanGithub() {
    const user = this.ghUser.trim();
    this.ghError.set(null);
    if (!/^[A-Za-z0-9-]{1,39}$/.test(user)) { this.ghError.set('That isn’t a valid GitHub username.'); return; }
    this.busy.set(true);
    try {
      const res = await fetch(`https://api.github.com/users/${user}/repos?per_page=100&sort=pushed&type=owner`, { headers: { Accept: 'application/vnd.github+json' } });
      if (res.status === 404) throw new Error('No GitHub user with that name.');
      if (res.status === 403) throw new Error('GitHub is limiting requests right now. Try again in a few minutes.');
      if (!res.ok) throw new Error('GitHub didn’t answer. Try again.');
      const repos = (await res.json()) as { language: string | null; topics?: string[]; fork: boolean; pushed_at: string }[];
      const own = repos.filter(r => !r.fork);
      const catalog = await firstValueFrom(this.api.skills());
      const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9+#]/g, '');
      const bySlug = new Map(catalog.flatMap(c => [[norm(c.name), c.name], [norm(c.slug), c.name]] as [string, string][]));
      const counts = new Map<string, number>();
      for (const r of own) {
        const found = new Set([r.language, ...(r.topics ?? [])].filter((x): x is string => !!x).map(x => bySlug.get(norm(x))).filter((x): x is string => !!x));
        found.forEach(n => counts.set(n, (counts.get(n) ?? 0) + 1));
      }
      const have = new Set(this.auth.profile()!.skills.map(norm));
      const suggest = [...counts].filter(([n]) => !have.has(norm(n))).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, n]) => ({ name, repos: n, added: false }));
      try { localStorage.setItem(`tp.github.${this.auth.profile()!.id}`, user); } catch { /* storage blocked */ }
      this.gh.set({ user, repos: own.length, lastPush: own[0]?.pushed_at ?? null, suggest });
    } catch (e) { this.ghError.set(e instanceof Error ? e.message : 'GitHub didn’t answer.'); }
    finally { this.busy.set(false); }
  }

  async addGithubSkill(x: { name: string; added: boolean }) {
    const skills = [...this.auth.profile()!.skills, x.name];
    await this.update({ skills }, `${x.name} added to your skills.`);
    x.added = true;
    this.gh.update(g => g && { ...g });
  }

  disconnectGithub() {
    try { localStorage.removeItem(`tp.github.${this.auth.profile()!.id}`); } catch { /* storage blocked */ }
    this.ghUser = ''; this.gh.set(null);
  }

  goto(s: Section) { this.router.navigate([], { queryParams: { s } }); }
}
