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
          <header class="cv__head">
            <div>
              <h1>{{ person().fullName }}</h1>
              @if (r.headline) {<div class="sub">{{ r.headline }}</div>}
              <div class="meta">
                @if (person().location) {<span>{{ person().location }}</span>}
                <span>{{ person().email }}</span>
                @if (r.phone) {<span>{{ r.phone }}</span>}
                @for (l of r.links; track l) {<span>{{ l }}</span>}
              </div>
            </div>
          </header>

          @if (r.summary) {<h2>Profile summary</h2><p class="just">@for (x of m(r.summary); track $index) {@if (x.on) {<mark>{{ x.t }}</mark>} @else {{{ x.t }}}}</p>}

          @if (groups(r).length) {
            <h2>Technical skills</h2>
            <table class="skills">
              @for (g of groups(r); track g.name) {
                <tr><th scope="row">{{ g.name }}</th><td>@for (s of g.items; track s; let last = $last) {@if (isKey(s)) {<mark>{{ s }}</mark>} @else {{{ s }}}@if (!last) {, }}</td></tr>
              }
            </table>
          }

          @if (r.certifications.length) {
            <h2>Certifications &amp; awards</h2>
            <ul class="pts">@for (c of r.certifications; track $index) {<li>{{ c }}</li>}</ul>
          }

          @if (roles(r).length) {
            <h2>Major projects</h2>
            @for (x of roles(r); track $index) {
              <table class="proj">
                <tr><th scope="row">Project</th><td><b>{{ x.project || x.title }}</b></td></tr>
                @if (x.description) {<tr><th scope="row">Description</th><td class="just">{{ x.description }}</td></tr>}
                @if (x.start) {<tr><th scope="row">Duration</th><td>{{ month(x.start) }} – {{ month(x.end) }}</td></tr>}
                @if (x.company) {<tr><th scope="row">Company</th><td>{{ x.company }}@if (x.location) {<span class="muted"> · {{ x.location }}</span>}</td></tr>}
                @if (x.project && x.title) {<tr><th scope="row">Role</th><td>{{ x.title }}</td></tr>}
                <tr><th scope="row">Responsibilities</th><td><ul>@for (b of filled(x.bullets); track $index) {<li class="just">@for (y of m(b); track $index) {@if (y.on) {<mark>{{ y.t }}</mark>} @else {{{ y.t }}}}</li>}</ul></td></tr>
                @if (x.tech?.length) {<tr><th scope="row">Tech-stack</th><td>{{ x.tech!.join(', ') }}</td></tr>}
              </table>
            }
          }

          @if (r.projects.length) {
            <h2>Other projects</h2>
            @for (x of r.projects; track $index) {
              <table class="proj">
                <tr><th scope="row">Project</th><td><b>{{ x.name }}</b></td></tr>
                <tr><th scope="row">Details</th><td><ul>@for (b of filled(x.bullets); track $index) {<li class="just">@for (y of m(b); track $index) {@if (y.on) {<mark>{{ y.t }}</mark>} @else {{{ y.t }}}}</li>}</ul></td></tr>
                @if (x.tech.length) {<tr><th scope="row">Tech-stack</th><td>{{ x.tech.join(', ') }}</td></tr>}
              </table>
            }
          }

          @if (r.education.length) {
            <h2>Education</h2>
            @for (e of r.education; track $index) {<div>{{ e.degree }}, {{ e.school }}@if (e.year) {<span class="muted"> · {{ e.year }}</span>}</div>}
          }
        </article>
    }
  `,
  styles: [PRINT_STYLES, `
    :host { display: block; background: none; min-height: 0; padding: 0; }

    .cv { font: 400 13.5px/1.5 Calibri, 'Segoe UI', Arial, sans-serif; color: #111; }
    .cv__head { display: flex; align-items: center; gap: 16px; margin-bottom: 18px; }
    .cv h1 { font: 700 18px/1.2 Calibri, 'Segoe UI', Arial, sans-serif; color: #1f5f9f; }
    .cv .sub { font-weight: 700; font-size: 15px; color: #111; margin-top: 4px; }
    .cv h2 { font: 700 13px/1 Calibri, 'Segoe UI', Arial, sans-serif; letter-spacing: 0; text-transform: uppercase; color: #1f5f9f; margin: 24px 0 10px; padding-bottom: 6px; border-bottom: 1.5px solid #1f5f9f; }
    .cv p { margin: 0; }
    .just { text-align: justify; }
    .muted { color: #555; }
    .cv table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    .cv table.skills th { width: 150px; font-weight: 700; color: #111; padding: 4px 8px 4px 8px; border: 0; }
    .cv table.skills td { padding: 4px 0; border: 0; }
    .cv table.proj { border: 1px solid #111; margin: 0 0 16px; break-inside: avoid; }
    .cv table.proj th { width: 130px; font-weight: 700; color: #111; border: 1px solid #111; padding: 7px 8px; }
    .cv table.proj td { border: 1px solid #111; padding: 7px 8px; }
    .cv ul { margin: 0; padding-left: 18px; }
    .cv li { margin: 2px 0; }
    .cv ul.pts { margin-top: 2px; }
    @media (max-width: 640px) { .cv table.proj th { width: 96px; } .cv table.skills th { width: 100px; } }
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
  /** Groups skills into the standard rows (Languages, Frontend, Backend ...). Anything unmatched goes under Other. */
  groups(r: ResumeData): { name: string; items: string[] }[] {
    const rules: [string, RegExp][] = [
      ['Languages', /^(java|python|c#|c\+\+|c|go|golang|rust|kotlin|swift|typescript|javascript|php|ruby|scala|sql|bash)$/i],
      ['Frontend', /(react|angular|vue|svelte|html|css|sass|bootstrap|tailwind|next\.?js|redux|rxjs|jquery)/i],
      ['Backend', /(\.net|asp|dotnet|node|express|spring|django|flask|fastapi|\bapis?\b|mvc|linq|entity framework|graphql|grpc|microservice)/i],
      ['Databases', /(sql server|mysql|postgres|mongodb|redis|oracle|sqlite|dynamo|cosmos|elasticsearch|database|nosql)/i],
      ['Reporting & ETL', /(power bi|dax|ssis|etl|tableau|looker|airflow|dbt|data warehouse|reporting)/i],
      ['Testing', /(selenium|jest|karate|testng|cucumber|bdd|junit|xunit|nunit|cypress|playwright|sonar|tdd|testing)/i],
      ['DevOps & Cloud', /(\bgit\b|jenkins|devops|docker|kubernetes|ci\/cd|terraform|azure|aws|gcp|cloud|linux|github actions)/i],
      ['AI & ML', /(\b(ai|ml|nlp|llm|lstm|ocr)\b|machine learning|prompt|naive bayes|deep learning|generative)/i],
      ['Methodologies', /(agile|scrum|kanban|\bsolid\b|\boops?\b|design|dbms|architecture)/i],
      ['Message Brokers', /(rabbitmq|kafka|service bus)/i],
    ];
    const out = new Map<string, string[]>();
    for (const s of r.skills) {
      const name = rules.find(([, re]) => re.test(s.trim()))?.[0] ?? 'Other';
      (out.get(name) ?? out.set(name, []).get(name)!).push(s);
    }
    const order = [...rules.map(x => x[0]), 'Other'];
    return order.filter(n => out.has(n)).map(name => ({ name, items: out.get(name)! }));
  }
  isKey(skill: string) {
    const s = skill.toLowerCase();
    return this.keys().some(k => k.kind !== 'term' && (k.aliases.includes(s) || k.term.toLowerCase() === s));
  }
}
