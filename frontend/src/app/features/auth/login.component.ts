import { emailError, nameError, passwordError, passwordLevel, passwordRules } from '../../core/password-policy';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { initials } from '../../core/format';
import { DemoAccount } from '../../core/models';
import { isLocal } from '../../core/local/data-source';
import { TEST_PASSWORD } from '../../core/local/seed';
import { UiService } from '../../core/ui.service';
import { ChartSeries, DonutComponent, DonutSlice, IconComponent, LineChartComponent, RingComponent, SkillEditorComponent, busyFlag } from '../../shared/ui';

@Component({
  selector: 'tp-login',
  standalone: true,
  imports: [FormsModule, IconComponent, RingComponent, SkillEditorComponent, LineChartComponent, DonutComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth">
      <!-- form side -->
      <section class="side">
        <div class="side__top">
          <span class="brand"><span class="brand__mark" aria-hidden="true">55</span>TalentPool</span>
          <div class="seg seg--sm" role="group" aria-label="Theme">
            <button type="button" [attr.aria-pressed]="ui.theme() === 'ff55'" (click)="ui.setTheme('ff55')">55</button>
            <button type="button" [attr.aria-pressed]="ui.theme() === 'industry'" (click)="ui.setTheme('industry')">Industry</button>
          </div>
        </div>

        <div class="mbanner">
          <p class="mbanner__t">Find the right person for every project, fast.</p>
          <p class="mbanner__s">Skills, availability and interviews in one place.</p>
        </div>

        <div class="form-wrap">
          <div class="seg seg--block mode-tabs" role="tablist" aria-label="Sign in or create account">
            <button type="button" role="tab" [attr.aria-selected]="mode() === 'signin'" (click)="setMode('signin')">Sign in</button>
            <button type="button" role="tab" [attr.aria-selected]="mode() === 'register'" (click)="setMode('register')">Create account</button>
          </div>

          <h1 class="auth__title">{{ mode() === 'signin' ? 'Welcome back' : 'Create your account' }}</h1>
          <p class="auth__sub">{{ mode() === 'signin' ? 'Sign in to continue to your workspace.' : 'Takes a minute. Pick your role and you are in.' }}</p>

          <form class="stack" style="--gap: 16px" (ngSubmit)="submit()" novalidate>
            @if (mode() === 'register') {
              <div class="roles" role="radiogroup" aria-label="I am joining as">
                <button type="button" role="radio" class="role" [attr.aria-checked]="role() === 'candidate'" (click)="role.set('candidate')">
                  <span class="role__icon"><tp-icon name="user" [size]="18" /></span>
                  <span class="role__text"><b>Candidate</b><span>Skills, hours, resume</span></span>
                  <span class="role__tick"><tp-icon name="check" [size]="14" /></span>
                </button>
                <button type="button" role="radio" class="role" [attr.aria-checked]="role() === 'sales'" (click)="role.set('sales')">
                  <span class="role__icon"><tp-icon name="briefcase" [size]="18" /></span>
                  <span class="role__text"><b>Sales</b><span>Requirements, shortlists</span></span>
                  <span class="role__tick"><tp-icon name="check" [size]="14" /></span>
                </button>
                <button type="button" role="radio" class="role" [attr.aria-checked]="role() === 'manager'" (click)="role.set('manager')">
                  <span class="role__icon"><tp-icon name="users" [size]="18" /></span>
                  <span class="role__text"><b>Manager</b><span>Team lead, approvals</span></span>
                  <span class="role__tick"><tp-icon name="check" [size]="14" /></span>
                </button>
              </div>
              <label class="field">Full name
                <span class="input-icon"><tp-icon name="user" [size]="17" /><input class="input" name="name" [ngModel]="fullName" (ngModelChange)="fullName = $event; nameSig.set($event)" maxlength="100" autocomplete="name" placeholder="e.g. John Carter"></span>
              </label>
            }
            <label class="field">Work email
              <span class="input-icon"><tp-icon name="mail" [size]="17" /><input class="input" type="email" name="email" [ngModel]="email" (ngModelChange)="email = $event; emailSig.set($event)" maxlength="254" autocomplete="email" placeholder="name@company.com"></span>
            </label>
            <div class="field">
              <span class="field__row"><label for="pw">Password</label>
                @if (mode() === 'signin') {<button type="button" class="btn btn--plain btn--sm" style="min-height:auto" (click)="forgot()">Forgot password?</button>}
              </span>
              <span class="input-icon"><tp-icon name="lock" [size]="17" />
                <input id="pw" class="input" [type]="showPw() ? 'text' : 'password'" name="password" [ngModel]="password" (ngModelChange)="password = $event; pw.set($event)" [autocomplete]="mode() === 'signin' ? 'current-password' : 'new-password'" maxlength="128" [placeholder]="mode() === 'register' ? 'At least 8 characters, a letter and a number' : 'Your password'">
                <button type="button" class="pw-eye" [attr.aria-label]="showPw() ? 'Hide password' : 'Show password'" (click)="showPw.set(!showPw())"><tp-icon name="eye" [size]="17" /></button>
              </span>
              @if (mode() === 'register' && pw()) {
                <span class="meter" [attr.data-level]="strength().level" aria-live="polite">
                  <span class="meter__bars"><i></i><i></i><i></i><i></i></span>
                  <span class="meter__label">{{ strength().label }}</span>
                </span>
                <ul class="pw-rules" aria-label="Password rules">
                  @for (r of rules(); track r.id) {<li [class.ok]="r.ok"><tp-icon [name]="r.ok ? 'check' : 'dot'" [size]="13" />{{ r.label }}</li>}
                </ul>
              }
            </div>
            @if (mode() === 'register' && role() === 'candidate') {
              <div class="field"><span>Main skills <span class="field__hint">(optional, you can add more later)</span></span>
                <tp-skill-editor [(skills)]="skills" [suggestions]="catalog()" label="Main skills" placeholder="e.g. Angular, then Enter" variant="plain" />
              </div>
            }
            @if (mode() === 'signin') {
              <label class="remember"><input type="checkbox" name="remember" [(ngModel)]="remember"> Keep me signed in</label>
            }
            @if (error()) {<p class="field__error" role="alert"><tp-icon name="alert" [size]="15" />{{ error() }}</p>}
            <button type="submit" class="btn btn--primary btn--lg btn--block" [disabled]="flag.busy()">
              {{ flag.busy() ? 'Please wait…' : mode() === 'signin' ? 'Sign in' : 'Create account' }}
              @if (!flag.busy()) {<tp-icon name="arrow-right" [size]="16" />}
            </button>
          </form>

          @if (supabaseOn) {
            <div class="or" aria-hidden="true"><span></span>or<span></span></div>
            <button type="button" class="btn btn--secondary btn--lg btn--block" (click)="microsoft()"><tp-icon name="microsoft" [size]="16" />Continue with Microsoft</button>
          }

          @if (mode() === 'signin' && demoPicks().length) {
            <div class="demo">
              <div class="or" aria-hidden="true"><span></span>Demo accounts<span></span></div>
              @for (g of demoGroups(); track g.label) {
                <div class="demo__label">{{ g.label }}</div>
                <div class="demo__row">
                  @for (d of g.people; track d.email) {
                    <button type="button" class="demo__btn" [disabled]="flag.busy()" (click)="useDemo(d.email)" [attr.aria-label]="'Sign in as ' + d.fullName + ', ' + g.label">
                      <span class="avatar avatar--sm" [style.background]="d.role === 'candidate' ? '#D4DBFF' : d.role === 'admin' ? '#F1EBFF' : '#FFEDA9'">{{ initials(d.fullName) }}</span>
                      <span class="demo__text"><b>{{ d.fullName }}</b><span>{{ d.title ?? '' }}</span></span>
                      <tp-icon name="arrow-right" [size]="15" />
                    </button>
                  }
                </div>
              }
              @if (local) {<p class="tiny" style="margin: 4px 0 0; text-align: center">Demo password: <code>{{ demoPassword }}</code></p>}
            </div>
          }

        </div>
      </section>

      <!-- product preview (decorative), changes with the form -->
      <section class="showcase">
        <div class="promise">
          <span class="promise__eyebrow">TalentPool by FiftyFive</span>
          <p class="promise__h">The right people, on the right project, sooner.</p>
          <ul class="promise__list">
            <li><tp-icon name="check" [size]="16" />Ranked matches from skills and free hours</li>
            <li><tp-icon name="check" [size]="16" />Interviews and approvals tracked in one place</li>
            <li><tp-icon name="check" [size]="16" />Live availability for sales, candidates and managers</li>
          </ul>
        </div>
        <div class="showcase__pv" aria-hidden="true">
        @if (mode() === 'signin') {
          <div class="showcase__in">
            <div class="pv pv--wide">
              <div class="pv__head"><span class="pv__title">Interviews</span><span class="pv__chip">Last 6 weeks</span></div>
              <div class="pv__kpis">
                <div><span>Scheduled</span><b>58</b></div>
                <div><span>Appeared</span><b>46</b></div>
                <div><span>Hired</span><b class="good">17</b></div>
              </div>
              <tp-line-chart [labels]="pvLabels" [series]="pvSeries" [height]="210" [legend]="false" />
            </div>
            <div class="pv">
              <div class="mock__row">
                <span class="avatar" style="background:#D4DBFF">JC</span>
                <div class="mock__who"><b>John Carter</b><span>.NET Lead · 20 h free</span></div>
                <tp-ring [value]="96" [size]="56" />
              </div>
              <div class="params">
                @for (p of pvParams; track p.label) {
                  <div class="param"><span>{{ p.label }}</span><b>{{ p.value }}</b><i><em [style.width.%]="p.pct"></em></i></div>
                }
              </div>
            </div>
            <div class="pv">
              <span class="pv__title">Availability</span>
              <tp-donut [slices]="pvAvail" [size]="124" centerLabel="profiles" />
            </div>
          </div>
        } @else if (role() === 'candidate') {
          <div class="showcase__in showcase__in--one">
            <div class="pv">
              <div class="pv__head"><span class="pv__title">Matched for you</span><span class="pv__chip">3 new</span></div>
              @for (m of pvMatches; track m.title) {
                <div class="opp">
                  <tp-ring [value]="m.score" [size]="48" />
                  <div class="opp__body">
                    <b>{{ m.title }}</b>
                    <span>{{ m.client }} · {{ m.hours }} h/week</span>
                    <div class="chips">@for (c of m.skills; track c) {<span class="chip chip--good">{{ c }}</span>}</div>
                  </div>
                </div>
              }
            </div>
            <div class="pv pv--row">
              <div class="bw"><span>Bandwidth</span><b>20 h <small>free of 40</small></b><i><em style="width:50%"></em></i></div>
              <div class="next"><span class="next__date"><small>DEC</small>10</span><span><b>Tech round</b><small>11:00 AM · Group</small></span></div>
            </div>
          </div>
        } @else {
          <div class="showcase__in showcase__in--one">
            <div class="pv">
              <div class="pv__head"><span class="pv__title">Ranked for .NET + Angular lead</span><span class="pv__chip">Auto-ranked</span></div>
              @for (r of pvRanked; track r.name; let i = $index) {
                <div class="rk">
                  <span class="rk__n">{{ i + 1 }}</span>
                  <span class="avatar avatar--sm" [style.background]="r.hue">{{ initials(r.name) }}</span>
                  <div class="rk__body"><b>{{ r.name }}</b><i><em [style.width.%]="r.score"></em></i></div>
                  <span class="rk__score">{{ r.score }}%</span>
                </div>
              }
            </div>
            <div class="pv pv--row">
              <div class="stat"><span>Open requirements</span><b>12</b></div>
              <div class="stat"><span>Interviews this week</span><b>9</b></div>
              <div class="stat"><span>Hired, 30 days</span><b class="good">4</b></div>
            </div>
          </div>
        }
        </div>
      </section>
    </main>
  `,
  styles: [`
    .auth { min-height: 100vh; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); background: var(--surface); }
    .side { display: flex; flex-direction: column; padding: 24px 32px; min-height: 100vh; background: var(--bg); }
    :host-context([data-theme='industry']) .side { background: var(--surface); }
    .side__top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .brand { display: inline-flex; align-items: center; gap: 10px; font: 700 17px/1 var(--font); letter-spacing: -0.02em; color: var(--head); }
    .brand__mark { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; background: var(--primary); color: var(--on-primary); border-radius: 8px; font: 800 13px/1 var(--font-ui); }
    :host-context([data-theme='ff55']) .brand__mark { border-radius: 0; }
    .form-wrap { width: 100%; max-width: 440px; margin: 24px auto; padding: 32px; background: var(--surface); border: 1px solid var(--card-border); border-radius: var(--r-card); box-shadow: var(--shadow-card); }
    :host-context([data-theme='ff55']) .form-wrap { border-top: 4px solid var(--primary); }
    :host-context([data-theme='industry']) .form-wrap { box-shadow: none; padding: 24px 0; border: 0; }
    .mbanner { display: none; }
    .auth__sub { margin: -16px 0 24px; font: 500 14px/1.5 var(--font-ui); color: var(--muted); }
    .form-wrap :focus-visible { outline: 3px solid var(--primary); outline-offset: 2px; }
    .mode-tabs { margin-bottom: 28px; }
    .mode-tabs button { min-height: 40px; font-size: 14px; }
    .auth__title { margin: 0 0 24px; font-size: 30px; font: var(--w-head) 32px/1.15 var(--font); letter-spacing: var(--track-head); color: var(--head); }
    .pw-eye { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 34px; height: 34px; display: inline-flex; align-items: center; justify-content: center; border: none; background: none; color: var(--faint); cursor: pointer; border-radius: 999px; }
    .pw-eye:hover { color: var(--ink); background: var(--surface-2); }
    .input-icon #pw { padding-right: 44px; }
    .roles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    @media (max-width: 480px) { .roles { grid-template-columns: 1fr; gap: 8px; } .role { flex-direction: row; align-items: center; padding: 10px 12px; } .role__tick { top: 50%; transform: translateY(-50%); } }
    .role { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px; text-align: left; border: 1.5px solid var(--hair); border-radius: var(--r-control); background: var(--surface); cursor: pointer; transition: border-color 140ms ease, background 140ms ease; }
    .role:hover { border-color: var(--input-border); }
    .role[aria-checked='true'] { border-color: var(--primary); background: var(--tint); }
    .role__icon { width: 36px; height: 36px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--surface-2); color: var(--link); }
    .role[aria-checked='true'] .role__icon { background: var(--primary); color: var(--on-primary); }
    .role__text { display: flex; flex-direction: column; gap: 2px; }
    .role__text b { font: 700 15px/1.2 var(--font); color: var(--ink); }
    .role__text span { font: 500 12px/1.3 var(--font-ui); color: var(--faint); }
    .role__tick { position: absolute; top: 12px; right: 12px; width: 20px; height: 20px; display: none; align-items: center; justify-content: center; border-radius: 999px; background: var(--primary); color: var(--on-primary); }
    .role[aria-checked='true'] .role__tick { display: inline-flex; }
    :host-context([data-theme='ff55']) .role__icon, :host-context([data-theme='ff55']) .role__tick { border-radius: 0; }
    .meter { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
    .meter__bars { flex: 1; display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
    .meter__bars i { height: 4px; border-radius: 99px; background: var(--track); }
    .meter__label { font: 600 12px var(--font-ui); color: var(--faint); min-width: 56px; text-align: right; }
    .meter[data-level='1'] .meter__bars i:nth-child(-n+1) { background: var(--alert, #c62828); }
    .meter[data-level='2'] .meter__bars i:nth-child(-n+2) { background: var(--warn); }
    .meter[data-level='3'] .meter__bars i:nth-child(-n+3) { background: var(--c2); }
    .meter[data-level='4'] .meter__bars i { background: var(--good); }
    .remember { display: inline-flex; align-items: center; gap: 8px; font: 500 14px var(--font-ui); color: var(--ink); cursor: pointer; }
    .remember input { width: 17px; height: 17px; accent-color: var(--primary); }
    .btn--block tp-icon { margin-left: 2px; }
    .or { display: flex; align-items: center; gap: 12px; margin: 20px 0; font: 600 11px var(--font-ui); letter-spacing: .06em; text-transform: uppercase; color: var(--faint); }
    .or span { flex: 1; height: 1px; background: var(--hair); }
    .demo { margin-top: 8px; display: flex; flex-direction: column; gap: 10px; }
    .demo .or { margin: 16px 0 4px; }
    .demo__label { font: 600 11px/1 var(--font-ui); letter-spacing: .06em; text-transform: uppercase; color: var(--faint); margin-top: 6px; }
    .demo__btn:disabled { opacity: .6; cursor: progress; }
    .demo__row { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 8px; }
    .demo__btn { display: flex; align-items: center; gap: 8px; padding: 8px 10px; min-height: 44px; text-align: left; border: 1px solid var(--hair); border-radius: var(--r-control); background: var(--surface); cursor: pointer; color: var(--faint); transition: border-color 140ms ease, background 140ms ease; }
    .demo__btn:hover { border-color: var(--primary); background: var(--tint); color: var(--link); }
    .demo__text { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
    .demo__text b { font: 600 13px/1.2 var(--font-ui); color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .demo__text span { font: 500 11px/1.2 var(--font-ui); color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .terms { margin: 20px 0 0; text-align: center; font: 500 12px/1.5 var(--font-ui); color: var(--faint); }

    .showcase { background: var(--primary); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 32px; padding: 48px 56px; overflow: hidden; color: var(--on-primary); }
    :host-context([data-theme='industry']) .showcase { color: var(--ink); }
    .promise, .showcase__pv { width: 100%; max-width: 640px; }
    .promise__eyebrow { font: 700 12px/1 var(--font-ui); letter-spacing: .14em; text-transform: uppercase; opacity: .85; }
    .promise__h { margin: 14px 0 18px; font: 700 clamp(28px, 3vw, 40px)/1.12 var(--font); letter-spacing: -0.02em; max-width: 18em; }
    .promise__list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
    .promise__list li { display: flex; align-items: center; gap: 10px; font: 600 15px/1.35 var(--font-ui); }
    .promise__list tp-icon { flex: 0 0 auto; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; background: rgba(255,255,255,.18); border-radius: 999px; }
    :host-context([data-theme='ff55']) .promise__list tp-icon { border-radius: 0; }
    :host-context([data-theme='industry']) .promise__list tp-icon { background: var(--tint); color: var(--primary); }
    :host-context([data-theme='industry']) .showcase { background: #f5f5f7; }
    .showcase__in { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; animation: rise 320ms ease both; }
    .showcase__in--one { grid-template-columns: 1fr; max-width: 520px; }
    @keyframes rise { from { transform: translateY(8px); } to { transform: none; } }
    .pv { background: var(--surface); color: var(--ink); border-radius: 18px; padding: 24px; display: flex; flex-direction: column; gap: 18px; box-shadow: 0 18px 28px -14px rgba(0,0,40,.45); min-width: 0; }
    :host-context([data-theme='ff55']) .pv { border-radius: 0; }
    :host-context([data-theme='industry']) .pv { box-shadow: 0 12px 40px rgba(0,0,0,.08); }
    .pv--wide { grid-column: 1 / -1; }
    .pv--row { flex-direction: row; align-items: center; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
    .pv tp-donut { align-self: center; }
    .pv ::ng-deep .donut__legend { display: none; }
    .pv__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .pv__title { font: 700 18px/1.25 var(--font); color: var(--head); letter-spacing: -0.01em; }
    .pv__chip { flex: 0 0 auto; font: 600 12px var(--font-ui); color: var(--link); background: var(--tint); padding: 5px 10px; border-radius: 999px; }
    :host-context([data-theme='ff55']) .pv__chip { border-radius: 0; }
    .pv__kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .pv__kpis div, .stat { display: flex; flex-direction: column; gap: 2px; }
    .pv__kpis span, .stat span { font: 500 13px var(--font-ui); color: var(--faint); }
    .pv__kpis b, .stat b { font: 700 30px/1.1 var(--font); color: var(--head); letter-spacing: -0.02em; }
    .good { color: var(--good) !important; }
    .mock__row { display: flex; align-items: center; gap: 12px; }
    .mock__who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .mock__who b { font: 700 16px/1.2 var(--font); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mock__who span { font: 500 13px/1.3 var(--font-ui); color: var(--faint); }
    .params { display: flex; flex-direction: column; gap: 12px; }
    .param { display: grid; grid-template-columns: 1fr auto; gap: 6px 8px; font: 500 13px var(--font-ui); color: var(--muted); }
    .param b { color: var(--ink); font-weight: 700; }
    .param i, .rk i, .bw i { grid-column: 1 / -1; height: 6px; border-radius: 99px; background: var(--track); overflow: hidden; }
    .param em, .rk em, .bw em { display: block; height: 100%; background: var(--good); border-radius: inherit; }
    .opp { display: flex; gap: 14px; padding-top: 16px; border-top: 1px solid var(--hair); }
    .opp__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .opp__body b { font: 700 15px/1.3 var(--font); }
    .opp__body > span { font: 500 13px var(--font-ui); color: var(--faint); }
    .opp .chips { margin-top: 6px; }
    .bw { flex: 1 1 200px; display: grid; grid-template-columns: 1fr; gap: 6px; font: 500 13px var(--font-ui); color: var(--faint); }
    .bw b { font: 700 24px/1.1 var(--font); color: var(--head); } .bw small { font: 500 13px var(--font-ui); color: var(--faint); }
    .bw em { background: var(--primary); }
    .next { display: flex; align-items: center; gap: 12px; }
    .next__date { width: 52px; height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: var(--tint); color: var(--link); font: 700 20px/1 var(--font); border-radius: 12px; }
    :host-context([data-theme='ff55']) .next__date { border-radius: 0; }
    .next__date small { font: 700 10px var(--font-ui); letter-spacing: .06em; }
    .next > span:last-child { display: flex; flex-direction: column; gap: 2px; } .next b { font: 700 15px var(--font); } .next small { font: 500 13px var(--font-ui); color: var(--faint); }
    .rk { display: grid; grid-template-columns: 20px 32px 1fr auto; align-items: center; gap: 12px; padding-top: 14px; border-top: 1px solid var(--hair); }
    .rk__n { font: 700 15px var(--font); color: var(--link); }
    .rk__body { display: grid; gap: 7px; min-width: 0; } .rk__body b { font: 600 15px var(--font); }
    .rk__score { font: 700 16px var(--font); color: var(--good); font-variant-numeric: tabular-nums; }

    @media (max-width: 900px) {
      .auth { grid-template-columns: 1fr; }
      .showcase { display: none; }
      .side { padding: 0 0 24px; min-height: 100vh; }
      .side__top { padding: 16px 20px; }
      .mbanner { display: block; padding: 20px; background: var(--primary); color: var(--on-primary); }
      :host-context([data-theme='industry']) .mbanner { background: var(--tint); color: var(--ink); }
      .mbanner__t { margin: 0 0 4px; font: 700 20px/1.2 var(--font); letter-spacing: -0.01em; }
      .mbanner__s { margin: 0; font: 500 14px/1.4 var(--font-ui); opacity: .9; }
      .form-wrap { margin: 0 auto; max-width: 480px; width: calc(100% - 32px); position: relative; top: -8px; padding: 24px 20px; }
      :host-context([data-theme='industry']) .form-wrap { top: 0; padding: 20px 4px; }
    }
    @media (max-width: 420px) { .demo__row { grid-template-columns: 1fr; } }
  `],
})
export class LoginComponent implements OnInit {
  private auth = inject(AuthService);
  private api = inject(ApiService);
  private router = inject(Router);
  readonly ui = inject(UiService);
  readonly flag = busyFlag();
  readonly supabaseOn = !!this.auth.supabase;
  readonly initials = initials;
  // Static sample data for the decorative preview panel.
  readonly pvLabels = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'];
  readonly pvSeries: ChartSeries[] = [
    { name: 'Scheduled', color: 'var(--c2)', values: [6, 8, 7, 11, 10, 14] },
    { name: 'Appeared', color: 'var(--c1)', values: [5, 6, 6, 9, 8, 12] },
    { name: 'Hired', color: 'var(--c3)', values: [1, 2, 2, 3, 3, 5] },
  ];
  readonly pvAvail: DonutSlice[] = [
    { label: 'Booked', value: 41, color: 'var(--c1)' }, { label: 'Part-time', value: 29, color: 'var(--c2)' },
    { label: 'Available', value: 34, color: 'var(--c3)' },
  ];

  readonly pvParams = [
    { label: 'Must-have skills', value: '3/3', pct: 100 },
    { label: 'Experience', value: '8 yrs', pct: 100 },
    { label: 'Bandwidth', value: '20 h free', pct: 83 },
  ];
  readonly pvMatches = [
    { score: 96, title: 'Senior Full-Stack (.NET + Angular)', client: 'Retail client', hours: 24, skills: ['Angular', '.NET Core', 'SQL Server'] },
    { score: 84, title: 'Azure API Developer', client: 'Fintech client', hours: 16, skills: ['.NET Core', 'Azure'] },
  ];
  readonly pvRanked = [
    { name: 'John Carter', score: 96, hue: '#D4DBFF' },
    { name: 'James Wilson', score: 92, hue: '#E6E9FB' },
    { name: 'Olivia Brown', score: 81, hue: '#FFEDA9' },
    { name: 'Michael Turner', score: 74, hue: '#F1EBFF' },
  ];

  readonly mode = signal<'signin' | 'register'>('signin');
  readonly pw = signal('');
  readonly nameSig = signal('');
  readonly emailSig = signal('');
  readonly rules = computed(() => passwordRules(this.pw(), { email: this.emailSig(), name: this.nameSig() }));
  readonly strength = computed(() => {
    const level = passwordLevel(this.pw(), { email: this.emailSig(), name: this.nameSig() });
    return { level, label: ['', 'Not yet', 'Fair', 'Good', 'Strong'][level] };
  });
  remember = true;
  readonly role = signal<'candidate' | 'sales' | 'manager'>('candidate');
  readonly error = signal<string | null>(null);
  readonly showPw = signal(false);
  readonly demo = signal<DemoAccount[]>([]);
  readonly catalog = signal<string[]>([]);
  /** Every demo person, grouped by role: candidate, sales, manager, admin. */
  readonly demoPicks = computed(() => this.demo());
  readonly demoGroups = computed(() => {
    const list = this.demo();
    return [
      { label: 'Candidate', people: list.filter(d => d.role === 'candidate') },
      { label: 'Sales', people: list.filter(d => d.role === 'sales') },
      { label: 'Manager', people: list.filter(d => d.role === 'manager') },
      { label: 'Admin', people: list.filter(d => d.role === 'admin') },
    ].filter(g => g.people.length);
  });
  readonly local = isLocal();
  readonly demoPassword = TEST_PASSWORD;

  fullName = '';
  email = '';
  password = '';
  skills: string[] = [];

  ngOnInit() {
    if (environment.demoMode) this.api.demoAccounts().subscribe({ next: list => this.demo.set(list), error: () => {} });
  }

  setMode(m: 'signin' | 'register') {
    this.mode.set(m);
    this.error.set(null);
    this.password = '';
    this.pw.set('');
    if (m === 'register' && !this.catalog().length) this.api.skills().subscribe({ next: s => this.catalog.set(s.map(x => x.name)), error: () => {} });
  }

  async submit() {
    this.error.set(null);
    const email = this.email.trim();
    if (this.mode() === 'register') { const n = nameError(this.fullName); if (n) return this.error.set(n); }
    const e = emailError(email); if (e) return this.error.set(e);
    if (this.mode() === 'register') { const p = passwordError(this.password, { email, name: this.fullName }); if (p) return this.error.set(p); }
    if (this.mode() === 'signin' && !this.password) return this.error.set('Enter your password.');

    await this.flag.run(async () => {
      try {
        if (this.mode() === 'signin') {
          await this.auth.signIn(email, this.password, this.remember);
        } else {
          const needsConfirm = await this.auth.register({ fullName: this.fullName.trim(), email, password: this.password, role: this.role(), skills: this.skills });
          if (needsConfirm) { this.ui.say('Check your inbox to confirm your email, then sign in.', 6000); this.setMode('signin'); return; }
          this.ui.say(this.role() === 'candidate' ? 'Account created. Add your resume to finish your profile.' : 'Account created.');
        }
        const role = this.auth.role();
        await this.router.navigateByUrl(this.mode() === 'register' && role === 'candidate' ? '/candidate/profile' : this.auth.homeFor(role));
      } catch (e) {
        this.error.set(this.ui.errorText(e));
      }
    });
  }

  async useDemo(email: string) {
    // Browser-only data: sign in with the demo password like any other account.
    if (this.local) { this.mode.set('signin'); this.email = email; this.password = TEST_PASSWORD; return this.submit(); }
    try {
      await this.auth.signInDemo(email);
      await this.router.navigateByUrl(this.auth.homeFor(this.auth.role()));
    } catch (e) { this.error.set(this.ui.errorText(e, 'Demo sign-in failed. Is the API running?')); }
  }

  async microsoft() {
    try { await this.auth.signInWithMicrosoft(); } catch (e) { this.error.set(this.ui.errorText(e)); }
  }

  async forgot() {
    if (!this.email.trim()) return this.error.set('Enter your work email first, then click Forgot.');
    try { await this.auth.sendPasswordReset(this.email.trim()); this.ui.say('Password reset link sent to your email.'); }
    catch (e) { this.error.set(this.ui.errorText(e)); }
  }
}
