import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ResumeData, ResumeKeyword, ResumePerson } from '../../core/models';
import { marks, monthLabel } from '../candidate/resume-tools';
import { PRINT_STYLES } from './print';

/** One resume as a clean single-column page. Used by the resume print view and the top-3 pack. */
@Component({
  selector: 'tp-resume-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (data(); as r) {
        <article class="sheet cv">
          <h1>{{ person().fullName }}</h1>
          @if (r.headline) {<div class="sub">{{ r.headline }}</div>}
          <div class="meta">
            @if (person().location) {<span>{{ person().location }}</span>}
            <span>{{ person().email }}</span>
            @if (r.phone) {<span>{{ r.phone }}</span>}
            @for (l of r.links; track l) {<span>{{ l }}</span>}
          </div>

          @if (r.summary) {<h2>Summary</h2><p>@for (x of m(r.summary); track $index) {@if (x.on) {<mark>{{ x.t }}</mark>} @else {{{ x.t }}}}</p>}

          @if (r.skills.length) {
            <h2>Skills</h2>
            <p class="skills">@for (s of r.skills; track s; let last = $last) {@if (isKey(s)) {<mark>{{ s }}</mark>} @else {{{ s }}}@if (!last) {<span class="sep"> · </span>}}</p>
          }

          @if (roles(r).length) {
            <h2>Experience</h2>
            @for (x of roles(r); track $index) {
              <div class="role">
                <div class="role__head">@if (x.start) {<span class="when">{{ month(x.start) }} – {{ month(x.end) }}</span>}<b>{{ x.title }}</b>@if (x.company) {<span>, {{ x.company }}</span>}@if (x.location) {<span class="muted"> · {{ x.location }}</span>}</div>
                <ul>@for (b of filled(x.bullets); track $index) {<li>@for (y of m(b); track $index) {@if (y.on) {<mark>{{ y.t }}</mark>} @else {{{ y.t }}}}</li>}</ul>
              </div>
            }
          }

          @if (r.projects.length) {
            <h2>Projects</h2>
            @for (x of r.projects; track $index) {
              <div class="role">
                <div class="role__head"><b>{{ x.name }}</b>@if (x.tech.length) {<span class="muted"> · {{ x.tech.join(', ') }}</span>}</div>
                <ul>@for (b of filled(x.bullets); track $index) {<li>@for (y of m(b); track $index) {@if (y.on) {<mark>{{ y.t }}</mark>} @else {{{ y.t }}}}</li>}</ul>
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
  `,
  styles: [PRINT_STYLES, `
    :host { display: block; background: none; min-height: 0; padding: 0; }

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
export class ResumeSheetComponent {
  readonly data = input.required<ResumeData>();
  readonly person = input.required<ResumePerson>();
  /** Keywords to highlight; empty for none. */
  readonly keywords = input<ResumeKeyword[]>([]);
  readonly month = monthLabel;
  private readonly keys = computed(() => this.keywords());
  /** Roles with something to show: a draft from a profile can have an empty role with no company or bullets. */
  roles(r: ResumeData) { return r.experience.filter(x => x.company.trim() || x.bullets.some(b => b.trim())); }
  filled(list: string[]) { return list.filter(b => b.trim()); }
  m(text: string) { return marks(text, this.keys()); }
  isKey(skill: string) {
    const s = skill.toLowerCase();
    return this.keys().some(k => k.kind !== 'term' && (k.aliases.includes(s) || k.term.toLowerCase() === s));
  }
}
