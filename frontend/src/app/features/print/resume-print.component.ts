import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ResumeData, ResumeDoc } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { IconComponent, LoadingComponent, saveBlob } from '../../shared/ui';
import { draftFromProfile, fileSafe, marks, monthLabel, normaliseResume, tailor, wordFile } from '../candidate/resume-tools';
import { PRINT_STYLES } from './print';

/**
 * A resume as one clean, single-column page that applicant tracking systems read well.
 * Candidates print their own (master or tailored); Sales opens a candidate's tailored copy with ?profile=.
 */
@Component({
  selector: 'tp-resume-print',
  standalone: true,
  imports: [IconComponent, LoadingComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <button type="button" class="btn btn--ghost" (click)="back()"><tp-icon name="chevron-right" [size]="16" style="transform: rotate(180deg)" />Back</button>
      <div class="row" style="gap: 8px">
        @if (doc()?.target) {<label class="check"><input type="checkbox" [checked]="highlight()" (change)="highlight.set($any($event.target).checked)"> Highlight keywords</label>}
        <button type="button" class="btn btn--secondary" [disabled]="!d()" (click)="word()"><tp-icon name="file" [size]="16" />Word</button>
        <button type="button" class="btn btn--primary" [disabled]="!d()" (click)="print()"><tp-icon name="download" [size]="16" />Save as PDF</button>
      </div>
    </div>
    @if (d(); as r) {
      @if (doc(); as doc) {
        <article class="sheet cv">
          <h1>{{ doc.person.fullName }}</h1>
          @if (r.headline) {<div class="sub">{{ r.headline }}</div>}
          <div class="meta">
            @if (doc.person.location) {<span>{{ doc.person.location }}</span>}
            <span>{{ doc.person.email }}</span>
            @if (r.phone) {<span>{{ r.phone }}</span>}
            @for (l of r.links; track l) {<span>{{ l }}</span>}
          </div>

          @if (r.summary) {<h2>Summary</h2><p>@for (x of m(r.summary); track $index) {@if (x.on) {<mark>{{ x.t }}</mark>} @else {{{ x.t }}}}</p>}

          @if (r.skills.length) {
            <h2>Skills</h2>
            <p class="skills">@for (s of r.skills; track s; let last = $last) {@if (isKey(s)) {<mark>{{ s }}</mark>} @else {{{ s }}}@if (!last) {<span class="sep"> · </span>}}</p>
          }

          @if (r.experience.length) {
            <h2>Experience</h2>
            @for (x of r.experience; track $index) {
              <div class="role">
                <div class="role__head"><span class="when">{{ month(x.start) }} – {{ month(x.end) }}</span><b>{{ x.title }}</b>@if (x.company) {<span>, {{ x.company }}</span>}@if (x.location) {<span class="muted"> · {{ x.location }}</span>}</div>
                <ul>@for (b of x.bullets; track $index) {<li>@for (y of m(b); track $index) {@if (y.on) {<mark>{{ y.t }}</mark>} @else {{{ y.t }}}}</li>}</ul>
              </div>
            }
          }

          @if (r.projects.length) {
            <h2>Projects</h2>
            @for (x of r.projects; track $index) {
              <div class="role">
                <div class="role__head"><b>{{ x.name }}</b>@if (x.tech.length) {<span class="muted"> · {{ x.tech.join(', ') }}</span>}</div>
                <ul>@for (b of x.bullets; track $index) {<li>@for (y of m(b); track $index) {@if (y.on) {<mark>{{ y.t }}</mark>} @else {{{ y.t }}}}</li>}</ul>
              </div>
            }
          }

          @if (r.education.length || r.certifications.length) {
            <h2>Education and certifications</h2>
            @for (e of r.education; track $index) {<div>{{ e.degree }}, {{ e.school }}@if (e.year) {<span class="muted"> · {{ e.year }}</span>}</div>}
            @for (c of r.certifications; track $index) {<div>{{ c }}</div>}
          }
        </article>
      }
    } @else if (!failed()) { <div class="sheet"><tp-loading [height]="400" /></div> }
    @else { <div class="sheet"><p>{{ error() }}</p></div> }
  `,
  styles: [PRINT_STYLES, `
    .cv { font-size: 13.5px; line-height: 1.5; }
    .cv h2 { margin-top: 20px; }
    .cv p { margin: 0; }
    .role { margin: 0 0 12px; break-inside: avoid; }
    .role__head { overflow: hidden; }
    .when { float: right; margin-left: 12px; color: #555; font-size: 12px; white-space: nowrap; }
    .muted { color: #555; }
    .cv ul { margin: 4px 0 0; padding-left: 18px; }
    .cv li { margin: 2px 0; }
    .sep { color: #888; }
    mark { background: #fff3b0; color: inherit; padding: 0 1px; }
    .check { display: inline-flex; align-items: center; gap: 6px; font: 500 13px var(--font-ui); margin-right: 8px; }
    @media print { mark { background: none; } }
  `],
})
export class ResumePrintComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  private auth = inject(AuthService);
  readonly doc = signal<ResumeDoc | null>(null);
  readonly d = signal<ResumeData | null>(null);
  readonly failed = signal(false);
  readonly error = signal('');
  readonly highlight = signal(false);
  private readonly keys = computed(() => this.highlight() ? this.doc()?.target?.keywords ?? [] : []);
  readonly month = monthLabel;

  ngOnInit() {
    const key = this.route.snapshot.paramMap.get('key') ?? 'master';
    const profileId = this.route.snapshot.queryParamMap.get('profile');
    const call = profileId ? this.api.candidateResume(key, profileId) : this.api.myResume(key === 'master' ? null : key);
    call.subscribe({
      next: doc => {
        let r: ResumeData;
        if (doc.resume) r = normaliseResume(doc.resume);
        else if (doc.target) r = tailor(doc.master ? normaliseResume(doc.master) : draftFromProfile(doc.person), doc.target, doc.person);
        else r = draftFromProfile(doc.person);
        this.doc.set(doc); this.d.set(r);
        this.highlight.set(!!profileId && !!doc.target);
        document.title = `${doc.person.fullName} resume`;
      },
      error: e => { this.failed.set(true); this.error.set(this.ui.errorText(e)); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  m(text: string) { return marks(text, this.keys()); }
  isKey(skill: string) {
    const s = skill.toLowerCase();
    return this.keys().some(k => k.kind !== 'term' && (k.aliases.includes(s) || k.term.toLowerCase() === s));
  }
  word() {
    const doc = this.doc()!, p = doc.person;
    saveBlob(wordFile(this.d()!, p.fullName, p.email, p.location), `${p.fullName.replace(/\s+/g, '_')}_Resume${doc.target ? '_' + fileSafe(doc.target.title) : ''}.doc`);
  }
  print() { window.print(); }
  back() { if (history.length > 1) this.location.back(); else location.assign(this.auth.homeFor(this.auth.role())); }
}
