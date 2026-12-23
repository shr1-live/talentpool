import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../core/api.service';
import { ago } from '../../core/format';
import { Opportunity, ResumeAiReview, ResumeData, ResumeDoc, ResumeKeyword, ResumeListItem, ResumeRole } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent, RingComponent, saveBlob } from '../../shared/ui';
import { coverage, draftFromProfile, fileSafe, normaliseResume, tailor } from './resume-tools';
import { RESUME_LOGO, clientWordFile, enhanceAll, enhanceLine } from './resume-format';

/**
 * Resume builder. The master resume holds everything; a tailored copy per requirement puts the role's skills first,
 * moves the most relevant bullets up and shows which of the job description's keywords are covered.
 */
@Component({
    selector: 'tp-resume-builder',
    imports: [FormsModule, RouterLink, PageHeaderComponent, IconComponent, LoadingComponent, EmptyComponent, RingComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <div class="page">
      @if (doc(); as doc) {
        <tp-page-header [title]="sales() ? doc.person.fullName + ' · resume' : doc.target ? 'Resume for ' + doc.target.title : 'Resume builder'"
          [subtitle]="sales() ? 'For ' + $safeNavigationMigration(doc.target?.title) + ' · ' + (doc.target?.client ?? 'Internal') + (doc.editedBy ? ' · last edited by ' + doc.editedBy : '') : doc.target ? (doc.target.client ?? 'Internal') + ' · tailored from your master resume' + (doc.editedBy ? ' · edited by ' + doc.editedBy : '') : 'Your master resume. Tailor a copy for each role you go for.'">
          @if (sales()) {<a class="btn btn--ghost" routerLink="/sales/invites"><tp-icon name="chevron-right" [size]="16" style="transform: rotate(180deg)" />Interviews</a>}
          @else if (doc.target) {<a class="btn btn--ghost" routerLink="/candidate/resume"><tp-icon name="chevron-right" [size]="16" style="transform: rotate(180deg)" />Master resume</a>}
        </tp-page-header>

        @if (!doc.resume) {
          <p class="notice"><tp-icon name="sparkle" [size]="16" />
            <span>{{ sales() ? 'First draft built from ' + doc.person.fullName + "'s " + (doc.master ? 'master resume' : 'profile') + ' for this role. Edit it, then save: they are told and can see it.' : doc.target ? 'This is a first draft built from your master resume for this role. Check it, then save.' : 'This draft comes from your profile. Add your roles and achievements, then save. Every tailored copy starts from here.' }}</span></p>
        }

        <div class="rb">
          <div class="stack" style="--gap: 16px; min-width: 0">
            <section class="card">
              <h2 class="h2">Basics</h2>
              <div class="grid" style="--min: 220px; gap: 14px">
                <label class="field">Headline<input class="input" [(ngModel)]="d.headline" (ngModelChange)="touch()" name="headline" placeholder="e.g. Senior .NET Engineer"></label>
                <label class="field">Phone<input class="input" [(ngModel)]="d.phone" (ngModelChange)="touch()" name="phone" placeholder="+44 7700 900000"></label>
              </div>
              <label class="field">Links <span class="field__hint">(LinkedIn, GitHub, portfolio; comma separated)</span>
                <input class="input" [ngModel]="d.links.join(', ')" (ngModelChange)="d.links = split($event); touch()" name="links"></label>
              <p class="tiny" style="margin:0">Name, email and location come from {{ sales() ? 'their' : 'your' }} profile: {{ doc.person.fullName }} · {{ doc.person.email }}@if (doc.person.location) { · {{ doc.person.location }}}</p>
            </section>

            <section class="card">
              <div class="card__head"><h2 class="h2">Summary</h2>
                <div class="row" style="gap: 8px">
                  @if (ai() && doc.target) {<button type="button" class="btn btn--plain btn--sm" [disabled]="aiBusy() !== null" (click)="aiSummary()"><tp-icon name="sparkle" [size]="14" />{{ aiBusy() === 'summary' ? 'Writing…' : 'Write with AI' }}</button>}
                  <span class="tiny num">{{ words(d.summary) }} words</span>
                </div></div>
              <textarea class="textarea" rows="4" [(ngModel)]="d.summary" (ngModelChange)="touch()" name="summary"
                placeholder="Two or three sentences: what you do, for how long, and what you're best at."></textarea>
              <p class="tiny" style="margin:0">40 to 80 words reads best. Lead with the skills the role asks for.</p>
            </section>

            <section class="card">
              <div class="card__head"><h2 class="h2">Skills</h2><span class="tiny">Grouped into rows on the resume. Type "Label: a, b" for your own row.</span></div>
              <ul class="skills" aria-label="Skills on the resume">
                @for (s of d.skills; track s; let i = $index) {
                  <li class="chip" [class.chip--good]="isKeyword(s)">
                    @if (i > 0) {<button type="button" class="mini" (click)="moveSkill(i, -1)" [attr.aria-label]="'Move ' + s + ' earlier'">‹</button>}
                    {{ s }}
                    <button type="button" class="mini" (click)="removeSkill(i)" [attr.aria-label]="'Remove ' + s">×</button>
                  </li>
                }
              </ul>
              <form class="row row--nowrap" style="gap: 8px" (ngSubmit)="addSkill(newSkill); newSkill = ''">
                <input class="input" [(ngModel)]="newSkill" name="newSkill" placeholder="Add a skill" aria-label="Add a skill" list="profile-skills">
                <datalist id="profile-skills">@for (s of doc.person.skills; track s) {<option [value]="s"></option>}</datalist>
                <button type="submit" class="btn btn--secondary" [disabled]="!newSkill.trim()">Add</button>
              </form>
            </section>

            <section class="card">
              <div class="card__head"><h2 class="h2">Major projects</h2><div class="row" style="gap: 6px"><button type="button" class="btn btn--ghost btn--sm" (click)="enhance()"><tp-icon name="sparkle" [size]="15" />Enhance all</button><button type="button" class="btn btn--ghost btn--sm" (click)="addRole()"><tp-icon name="plus" [size]="15" />Add project</button></div></div>
              @for (r of d.experience; track $index; let i = $index) {
                <div class="block">
                  <div class="grid" style="--min: 200px; gap: 12px">
                    <label class="field">Job title<input class="input" [(ngModel)]="r.title" (ngModelChange)="touch()" [name]="'rt' + i"></label>
                    <label class="field">Company<input class="input" [(ngModel)]="r.company" (ngModelChange)="touch()" [name]="'rc' + i"></label>
                    <label class="field">Location<input class="input" [(ngModel)]="r.location" (ngModelChange)="touch()" [name]="'rl' + i"></label>
                  </div>
                  <div class="grid" style="--min: 240px; gap: 12px">
                    <label class="field">Project name <span class="field__hint">(optional)</span><input class="input" [(ngModel)]="r.project" (ngModelChange)="touch()" [name]="'rp' + i"></label>
                    <label class="field">Team size<input class="input" [(ngModel)]="r.teamSize" (ngModelChange)="touch()" [name]="'rz' + i" placeholder="e.g. 17"></label>
                    <label class="field">Tech stack <span class="field__hint">(comma separated)</span><input class="input" [ngModel]="techText(r)" [ngModelOptions]="{ updateOn: 'blur' }" (ngModelChange)="setTech(r, $event)" [name]="'rk' + i"></label>
                  </div>
                  <label class="field">Project description <span class="field__hint">(one or two lines)</span><textarea class="textarea" rows="2" [(ngModel)]="r.description" (ngModelChange)="touch()" [name]="'rd' + i"></textarea></label>
                  <div class="row" style="gap: 12px; align-items: flex-end">
                    <label class="field">From<input class="input" type="month" [(ngModel)]="r.start" (ngModelChange)="touch()" [name]="'rs' + i"></label>
                    @if (r.end !== null) {<label class="field">To<input class="input" type="month" [(ngModel)]="r.end" (ngModelChange)="touch()" [name]="'re' + i"></label>}
                    <label class="check"><input type="checkbox" [checked]="r.end === null" (change)="r.end = $any($event.target).checked ? null : ''; touch()"> I work here now</label>
                  </div>
                  <div class="field"><span>What you did <span class="field__hint">(start with a verb, add a number where you can)</span></span>
                    @for (b of r.bullets; track $index; let j = $index) {
                      <div class="bullet">
                        <span class="bul" aria-hidden="true">•</span>
                        <textarea class="textarea textarea--line" rows="2" [ngModel]="b" (ngModelChange)="r.bullets[j] = $event; touch()" [name]="'rb' + i + '_' + j"
                          [attr.aria-label]="'Bullet ' + (j + 1) + ' for ' + (r.title || 'this role')"></textarea>
                        @if (ai() && doc.target) {<button type="button" class="icon-btn icon-btn--sm" [disabled]="aiBusy() !== null || !b.trim()" (click)="aiBullet(r.bullets, j)" title="Improve with AI" aria-label="Improve this bullet with AI"><tp-icon [name]="aiBusy() === 'b' + i + '_' + j ? 'clock' : 'sparkle'" [size]="14" /></button>}
                        <button type="button" class="icon-btn icon-btn--sm" (click)="r.bullets.splice(j, 1); touch()" aria-label="Remove bullet"><tp-icon name="x" [size]="14" /></button>
                      </div>
                    }
                    <div class="row" style="gap: 6px">
                      <button type="button" class="btn btn--plain btn--sm" (click)="r.bullets.push(''); touch()"><tp-icon name="plus" [size]="14" />Add bullet</button>
                      <button type="button" class="btn btn--plain btn--sm" (click)="enhanceRole(r)"><tp-icon name="sparkle" [size]="14" />Enhance responsibilities</button>
                    </div>
                  </div>
                  <div class="row block__acts">
                    @if (i > 0) {<button type="button" class="btn btn--ghost btn--sm" (click)="move(d.experience, i, -1)">Move up</button>}
                    <button type="button" class="btn btn--ghost btn--sm" (click)="d.experience.splice(i, 1); touch()">Remove role</button>
                  </div>
                </div>
              } @empty { <p class="small" style="margin:0">No roles yet. Start with your current one.</p> }
            </section>

            <section class="card">
              <div class="card__head"><h2 class="h2">Projects <span class="field__hint">(optional)</span></h2><button type="button" class="btn btn--ghost btn--sm" (click)="d.projects.push({ name: '', tech: [], bullets: [''] }); touch()"><tp-icon name="plus" [size]="15" />Add project</button></div>
              @for (p of d.projects; track $index; let i = $index) {
                <div class="block">
                  <div class="grid" style="--min: 220px; gap: 12px">
                    <label class="field">Name<input class="input" [(ngModel)]="p.name" (ngModelChange)="touch()" [name]="'pn' + i"></label>
                    <label class="field">Tech <span class="field__hint">(comma separated)</span><input class="input" [ngModel]="p.tech.join(', ')" (ngModelChange)="p.tech = split($event); touch()" [name]="'pt' + i"></label>
                  </div>
                  @for (b of p.bullets; track $index; let j = $index) {
                    <div class="bullet">
                      <span class="bul" aria-hidden="true">•</span>
                      <textarea class="textarea textarea--line" rows="2" [ngModel]="b" (ngModelChange)="p.bullets[j] = $event; touch()" [name]="'pb' + i + '_' + j" aria-label="Project detail"></textarea>
                      <button type="button" class="icon-btn icon-btn--sm" (click)="p.bullets.splice(j, 1); touch()" aria-label="Remove line"><tp-icon name="x" [size]="14" /></button>
                    </div>
                  }
                  <div class="row block__acts">
                    <button type="button" class="btn btn--plain btn--sm" (click)="p.bullets.push(''); touch()"><tp-icon name="plus" [size]="14" />Add line</button>
                    <button type="button" class="btn btn--ghost btn--sm" (click)="d.projects.splice(i, 1); touch()">Remove project</button>
                  </div>
                </div>
              }
            </section>

            <section class="card">
              <div class="card__head"><h2 class="h2">Education and certifications</h2></div>
              @for (e of d.education; track $index; let i = $index) {
                <div class="row row--nowrap edu">
                  <input class="input" [(ngModel)]="e.degree" (ngModelChange)="touch()" [name]="'ed' + i" placeholder="Degree" aria-label="Degree">
                  <input class="input" [(ngModel)]="e.school" (ngModelChange)="touch()" [name]="'es' + i" placeholder="School or university" aria-label="School">
                  <input class="input year" [(ngModel)]="e.year" (ngModelChange)="touch()" [name]="'ey' + i" placeholder="Year" aria-label="Year">
                  <button type="button" class="icon-btn icon-btn--sm" (click)="d.education.splice(i, 1); touch()" aria-label="Remove"><tp-icon name="x" [size]="14" /></button>
                </div>
              }
              <button type="button" class="btn btn--plain btn--sm" style="align-self:flex-start" (click)="d.education.push({ school: '', degree: '', year: '' }); touch()"><tp-icon name="plus" [size]="14" />Add education</button>
              @for (c of d.certifications; track $index; let i = $index) {
                <div class="row row--nowrap edu">
                  <input class="input" [ngModel]="c" (ngModelChange)="d.certifications[i] = $event; touch()" [name]="'ce' + i" placeholder="Certification" aria-label="Certification">
                  <button type="button" class="icon-btn icon-btn--sm" (click)="d.certifications.splice(i, 1); touch()" aria-label="Remove"><tp-icon name="x" [size]="14" /></button>
                </div>
              }
              <button type="button" class="btn btn--plain btn--sm" style="align-self:flex-start" (click)="d.certifications.push(''); touch()"><tp-icon name="plus" [size]="14" />Add certification</button>
            </section>
          </div>

          <aside class="side">
            <section class="card">
              <div class="row row--between"><span class="small">{{ dirty() ? 'Unsaved changes' : savedAt() ? 'Saved ' + ago(savedAt()!) : 'Not saved yet' }}</span></div>
              <button type="button" class="btn btn--primary btn--block" [disabled]="busy() || (!dirty() && !!savedAt())" (click)="save()">{{ busy() ? 'Saving…' : 'Save' }}</button>
              <div class="row" style="gap: 8px">
                <button type="button" class="btn btn--secondary btn--sm grow" [disabled]="busy()" (click)="pdf()"><tp-icon name="download" [size]="15" />PDF</button>
                <button type="button" class="btn btn--secondary btn--sm grow" (click)="word()"><tp-icon name="file" [size]="15" />Word</button>
              </div>
              @if (doc.target) {
                <button type="button" class="btn btn--ghost btn--sm" (click)="retailor()" title="Rebuild this copy from your master resume">Rebuild from master</button>
              }
            </section>

            @if (doc.target; as t) {
              <section class="card">
                <div class="row" style="gap: 16px; align-items: center">
                  <tp-ring [value]="cov().score" [size]="84" caption="keywords" />
                  <div class="small">{{ cov().covered.length }} of {{ t.keywords.length }} keywords from the requirement and job description are on {{ sales() ? 'this' : 'your' }} resume.</div>
                </div>
                @if (missingSkills().length) {
                  <h3 class="h3">Missing skills</h3>
                  <ul class="kws">
                    @for (k of missingSkills(); track k.term) {
                      <li>
                        <span class="chip" [class.chip--warn]="k.kind === 'must'">{{ k.term }}<span class="kind">{{ kindLabel(k) }}</span></span>
                        @if (onProfile(k); as own) {
                          <button type="button" class="btn btn--plain btn--sm" (click)="addSkill(own)">Add</button>
                        } @else {
                          @if (sales()) {<span class="tiny">Not on their profile. Check with them before adding.</span>}
                          @else {<span class="tiny">Not on your profile. Add only if you've used it.</span>
                          <button type="button" class="btn btn--plain btn--sm" (click)="addSkill(k.term)">I've used it</button>}
                        }
                      </li>
                    }
                  </ul>
                }
                @if (missingTerms().length) {
                  <h3 class="h3">Mention in a bullet, if true</h3>
                  <div class="chips">@for (k of missingTerms(); track k.term) {<span class="chip">{{ k.term }}</span>}</div>
                }
                @if (cov().covered.length) {
                  <h3 class="h3">Covered</h3>
                  <div class="chips">@for (k of cov().covered; track k.term) {<span class="chip chip--good"><tp-icon name="check" [size]="12" />{{ k.term }}</span>}</div>
                }
                @if (ai()) {
                  <div class="aibox">
                    <div class="row row--between"><h3 class="h3" style="margin:0">AI review</h3>
                      <button type="button" class="btn btn--secondary btn--sm" [disabled]="aiBusy() !== null" (click)="aiReview()"><tp-icon name="sparkle" [size]="14" />{{ aiBusy() === 'review' ? 'Reading…' : review() ? 'Run again' : 'Review fit' }}</button></div>
                    @if (review(); as rv) {
                      <p class="small" style="margin:0"><b class="num">{{ rv.score }}%</b> fit, counting related experience worded differently.</p>
                      @if (rv.strengths.length) {<div class="tiny strong">Strengths</div><ul class="ai">@for (x of rv.strengths; track $index) {<li>{{ x }}</li>}</ul>}
                      @if (rv.gaps.length) {<div class="tiny strong">Gaps</div><ul class="ai">@for (x of rv.gaps; track $index) {<li>{{ x }}</li>}</ul>}
                      @if (rv.suggestions.length) {<div class="tiny strong">Suggested edits, if true</div><ul class="ai">@for (x of rv.suggestions; track $index) {<li>{{ x }}</li>}</ul>}
                    } @else {<p class="tiny" style="margin:0">Reads the resume and job description together, including experience described in other words.</p>}
                  </div>
                }
                <details class="jd"><summary>Job description</summary><p>{{ t.description }}</p></details>
              </section>
            } @else {
              <section class="card">
                <h2 class="h2">Tailor for a role</h2>
                <p class="tiny" style="margin: -4px 0 0">Each copy puts the role's skills first and shows which keywords you're missing.</p>
                <ul class="list">
                  @for (o of roles(); track o.requirementId) {
                    <li><a [routerLink]="['/candidate/resume', o.requirementId]"><span class="strong">{{ o.title }}</span><span class="tiny">{{ o.client ?? 'Internal' }} · {{ o.score }}% match</span></a>
                      @if (savedFor(o.requirementId)) {<span class="chip chip--good">Saved</span>}</li>
                  } @empty { <li class="small">No open roles match you right now.</li> }
                </ul>
                @if (others().length) {
                  <h3 class="h3">Other saved copies</h3>
                  <ul class="list">
                    @for (r of others(); track r.requirementId) {<li><a [routerLink]="['/candidate/resume', r.requirementId]"><span class="strong">{{ r.title }}</span><span class="tiny">Saved {{ ago(r.updatedAt) }}</span></a></li>}
                  </ul>
                }
              </section>
            }
          </aside>
        </div>
      } @else if (failed()) {
        <div class="card"><tp-empty icon="file" title="Couldn't open this resume" text="The role may have been closed."><a class="btn btn--primary" routerLink="/candidate/resume">Master resume</a></tp-empty></div>
      } @else { <tp-loading [height]="420" /> }
    </div>
  `,
    styles: [`
    .rb { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 20px; align-items: start; }
    .side { position: sticky; top: 84px; display: flex; flex-direction: column; gap: 16px; }
    .side .card { gap: 12px; }
    .h3 { font: 600 13px var(--font-ui); color: var(--ink); margin: 6px 0 0; }
    .skills { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .skills .chip { gap: 4px; padding-right: 4px; }
    .mini { border: none; background: none; cursor: pointer; color: inherit; opacity: .6; padding: 0 4px; font-size: 14px; line-height: 1; }
    .mini:hover { opacity: 1; }
    .block { display: flex; flex-direction: column; gap: 12px; padding: 16px 0; border-top: 1px solid var(--hair); }
    .block:first-of-type { border-top: none; padding-top: 0; }
    .block__acts { gap: 6px; justify-content: flex-end; }
    .bullet { display: flex; align-items: flex-start; gap: 8px; }
    .bullet .bul { color: var(--faint); padding-top: 10px; }
    .textarea--line { min-height: 44px; padding: 8px 12px; }
    .check { display: inline-flex; align-items: center; gap: 8px; font: 500 14px var(--font-ui); min-height: 44px; }
    .edu { gap: 8px; } .edu .year { max-width: 100px; }
    .kws { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .kws li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .kind { margin-left: 6px; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; opacity: .7; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .list { list-style: none; margin: 0; padding: 0; }
    .list li { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--hair); padding: 10px 0; }
    .list li:first-child { border-top: none; }
    .list a { display: flex; flex-direction: column; gap: 2px; flex: 1; text-decoration: none; color: inherit; }
    .list a:hover .strong { color: var(--link); }
    .jd summary { cursor: pointer; font: 500 13px var(--font-ui); color: var(--link); }
    .jd p { font-size: 13px; color: var(--muted); margin: 8px 0 0; }
    .btn--block { width: 100%; }
    .aibox { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: var(--r-control); background: var(--tint); }
    .ai { margin: 0; padding-left: 18px; font-size: 13px; color: var(--ink); }
    .ai li { margin: 2px 0; }
    @media (max-width: 980px) { .rb { grid-template-columns: 1fr; } .side { position: static; order: -1; } }
  `]
})
export class ResumeBuilderComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly doc = signal<ResumeDoc | null>(null);
  readonly failed = signal(false);
  readonly busy = signal(false);
  readonly dirty = signal(false);
  readonly savedAt = signal<string | null>(null);
  readonly roles = signal<Opportunity[]>([]);
  readonly saved = signal<ResumeListItem[]>([]);
  private readonly rev = signal(0);
  readonly ago = ago;
  d: ResumeData = normaliseResume(null);
  newSkill = '';
  private requirementId: string | null = null;
  /** Set when Sales builds the resume for a candidate (/sales/resume/:requirementId/:profileId). */
  private profileId: string | null = null;
  readonly sales = signal(false);
  /** AI help shows only when the backend has an AI key; otherwise the rule-based check is all there is. */
  readonly ai = signal(false);
  readonly aiBusy = signal<string | null>(null);
  readonly review = signal<ResumeAiReview | null>(null);

  readonly key = computed(() => this.doc()?.target?.requirementId ?? 'master');
  readonly cov = computed(() => { this.rev(); return coverage(this.d, this.doc()?.target ?? null); });
  readonly missingSkills = computed(() => this.cov().missing.filter(k => k.kind !== 'term'));
  readonly missingTerms = computed(() => this.cov().missing.filter(k => k.kind === 'term'));
  readonly others = computed(() => this.saved().filter(r => r.requirementId && !this.roles().some(o => o.requirementId === r.requirementId)));

  ngOnInit() {
    this.api.aiStatus().subscribe({ next: s => this.ai.set(s.enabled), error: () => this.ai.set(false) });
    this.route.paramMap.subscribe(pm => {
      this.requirementId = pm.get('requirementId');
      this.profileId = pm.get('profileId');
      this.sales.set(!!this.profileId);
      this.load();
    });
  }

  load() {
    this.doc.set(null); this.failed.set(false); this.dirty.set(false);
    const id = this.requirementId;
    const call = this.profileId && id ? this.api.candidateResume(id, this.profileId) : this.api.myResume(id);
    call.subscribe({
      next: doc => {
        const master = normaliseResume(doc.master ?? null);
        if (doc.resume) this.d = normaliseResume(doc.resume);
        else if (doc.target) this.d = tailor(doc.master ? master : draftFromProfile(doc.person), doc.target, doc.person);
        else this.d = draftFromProfile(doc.person);
        this.savedAt.set(doc.updatedAt);
        this.doc.set(doc);
        this.rev.update(v => v + 1);
      },
      error: e => { this.failed.set(true); this.ui.fail(this.ui.errorText(e)); },
    });
    if (!id && !this.profileId) {
      forkJoin({ o: this.api.opportunities().pipe(catchError(() => of({ matched: [], others: [] }))), r: this.api.myResumes().pipe(catchError(() => of([]))) })
        .subscribe(({ o, r }) => { this.roles.set(o.matched.slice(0, 6)); this.saved.set(r); });
    }
  }

  aiBullet(list: string[], j: number) {
    const t = this.doc()!.target!;
    const i = this.d.experience.findIndex(r => r.bullets === list);
    this.aiBusy.set(`b${i}_${j}`);
    this.api.aiText('bullet', t.requirementId, this.d, list[j]).subscribe({
      next: r => { this.aiBusy.set(null); list[j] = r.text; this.touch(); this.ui.say('Bullet rewritten. Check the facts are still right.'); },
      error: e => { this.aiBusy.set(null); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  aiSummary() {
    this.aiBusy.set('summary');
    this.api.aiText('summary', this.doc()!.target!.requirementId, this.d).subscribe({
      next: r => { this.aiBusy.set(null); this.d.summary = r.text; this.touch(); this.ui.say('Summary written from the resume. Check it before saving.'); },
      error: e => { this.aiBusy.set(null); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  aiReview() {
    this.aiBusy.set('review');
    this.api.aiReview(this.doc()!.target!.requirementId, this.d).subscribe({
      next: r => { this.aiBusy.set(null); this.review.set(r); },
      error: e => { this.aiBusy.set(null); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  touch() { this.dirty.set(true); this.rev.update(v => v + 1); }

  /** The PDF page reads the saved copy, so unsaved edits are saved first. */
  pdf() {
    const go = () => this.router.navigate(['/print/resume', this.key()], this.profileId ? { queryParams: { profile: this.profileId } } : {});
    if (this.dirty() || !this.savedAt()) this.save(go); else go();
  }

  save(then?: () => void) {
    this.busy.set(true);
    const clean: ResumeData = {
      ...this.d,
      links: this.d.links.filter(Boolean),
      certifications: this.d.certifications.map(c => c.trim()).filter(Boolean),
      experience: this.d.experience.map(r => ({ ...r, project: r.project?.trim() ?? '', description: r.description?.trim() ?? '', tech: (r.tech ?? []).map(t => t.trim()).filter(Boolean), bullets: r.bullets.map(b => b.trim()).filter(Boolean) })),
      projects: this.d.projects.filter(p => p.name.trim()).map(p => ({ ...p, bullets: p.bullets.map(b => b.trim()).filter(Boolean) })),
      education: this.d.education.filter(e => e.school.trim() || e.degree.trim()),
    };
    const call = this.profileId && this.requirementId
      ? this.api.saveCandidateResume(this.requirementId, this.profileId, clean)
      : this.api.saveResume(this.requirementId, clean);
    call.subscribe({
      next: r => {
        this.busy.set(false); this.dirty.set(false); this.savedAt.set(r.updatedAt);
        if (then) then();
        else this.ui.say(this.sales() ? `Saved. ${this.doc()!.person.fullName} has been told.` : this.requirementId ? 'Saved. Sales can now see this version for the role.' : 'Master resume saved.');
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  retailor() {
    const doc = this.doc()!;
    if (!doc.target) return;
    if (this.dirty() || this.savedAt()) { if (!confirm('Rebuild this copy from your master resume? Edits made only here will be replaced.')) return; }
    this.d = tailor(doc.master ? normaliseResume(doc.master) : draftFromProfile(doc.person), doc.target, doc.person);
    this.touch();
    this.ui.say('Rebuilt from your master resume. Save to keep it.');
  }

  enhance() { const n = enhanceAll(this.d); this.touch(); this.ui.say(n ? `${n} responsibilities polished. Check them, then save.` : 'Responsibilities already read well.'); }
  enhanceRole(r: ResumeRole) { r.bullets = r.bullets.map(b => b.trim() ? enhanceLine(b, r.tech ?? []) : b); this.touch(); }

  word() {
    const p = this.doc()!.person;
    saveBlob(clientWordFile(this.d, p, new URL(RESUME_LOGO, document.baseURI).href), `${p.fullName.replace(/\s+/g, '_')}_Resume${this.doc()!.target ? '_' + fileSafe(this.doc()!.target!.title) : ''}.doc`);
  }

  // ------------------------------------------------------------ skills
  isKeyword(skill: string) {
    const s = skill.toLowerCase();
    return !!this.doc()?.target?.keywords.some(k => k.kind !== 'term' && (k.aliases.includes(s) || k.term.toLowerCase() === s));
  }
  onProfile(k: ResumeKeyword): string | null {
    return this.doc()!.person.skills.find(s => k.aliases.includes(s.toLowerCase()) || s.toLowerCase() === k.term.toLowerCase()) ?? null;
  }
  addSkill(raw: string) {
    const s = raw.trim();
    if (!s || this.d.skills.some(x => x.toLowerCase() === s.toLowerCase())) return;
    this.d.skills = this.isKeyword(s) ? [s, ...this.d.skills] : [...this.d.skills, s];
    this.touch();
  }
  removeSkill(i: number) { this.d.skills.splice(i, 1); this.touch(); }
  moveSkill(i: number, by: number) { this.move(this.d.skills, i, by); }

  // ------------------------------------------------------------ helpers
  techText(r: ResumeRole) { return (r.tech ?? []).join(', '); }
  setTech(r: ResumeRole, v: string) { r.tech = v.split(',').map(x => x.trim()).filter(Boolean); this.touch(); }
  addRole() {
    this.d.experience.unshift({ company: '', title: '', location: '', start: '', end: null, bullets: [''] } satisfies ResumeRole);
    this.touch();
  }
  move<T>(list: T[], i: number, by: number) {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.touch();
  }
  split(v: string) { return v.split(',').map(x => x.trim()).filter(Boolean); }
  words(s: string) { return s.trim() ? s.trim().split(/\s+/).length : 0; }
  kindLabel(k: ResumeKeyword) { return k.kind === 'must' ? 'must' : k.kind === 'nice' ? 'nice' : 'in JD'; }
  savedFor(id: string) { return this.saved().some(r => r.requirementId === id); }
}
