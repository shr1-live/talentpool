import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { Match, ResumeData, ResumeDoc } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { IconComponent, LoadingComponent } from '../../shared/ui';
import { coverage, draftFromProfile, normaliseResume, tailor } from '../candidate/resume-tools';
import { PRINT_STYLES } from './print';
import { ResumeSheetComponent } from './resume-sheet.component';

interface Pick { match: Match; doc: ResumeDoc; data: ResumeData; saved: boolean; score: number; }

/**
 * The three best-matched people for a requirement, each with a resume tailored to it, as one printable pack.
 * Saved tailored copies are used as they are; anyone without one gets a draft from their master resume or profile
 * (marked as a draft, so Sales knows to check it or ask the person).
 */
@Component({
  selector: 'tp-top-resumes',
  standalone: true,
  imports: [RouterLink, IconComponent, LoadingComponent, ResumeSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <button type="button" class="btn btn--ghost" (click)="back()"><tp-icon name="chevron-right" [size]="16" style="transform: rotate(180deg)" />Back</button>
      <div class="row" style="gap: 8px">
        <label class="check"><input type="checkbox" [checked]="highlight()" (change)="highlight.set($any($event.target).checked)"> Highlight keywords</label>
        <button type="button" class="btn btn--primary" [disabled]="!picks()" (click)="print()"><tp-icon name="download" [size]="16" />Save all as PDF</button>
      </div>
    </div>

    @if (picks(); as list) {
      <section class="sheet summary">
        <h1>Top {{ list.length }} for {{ title() }}</h1>
        <div class="sub">{{ client() }} · ranked {{ today }}</div>
        <table style="margin-top: 16px">
          <thead><tr><th>#</th><th>Name</th><th>Match</th><th>Keywords on resume</th><th>Free</th><th>Resume</th></tr></thead>
          <tbody>
            @for (p of list; track p.match.profileId; let i = $index) {
              <tr><td>{{ i + 1 }}</td><td><b>{{ p.match.name }}</b><div class="muted">{{ p.match.title ?? '' }}</div></td>
                <td>{{ p.match.total }}%</td><td>{{ p.score }}%</td><td>{{ p.match.freeHours }} h/wk</td>
                <td>{{ p.saved ? 'Tailored' : 'Draft' }}</td></tr>
            }
          </tbody>
        </table>
        @if (drafts()) {<p class="muted" style="margin-top: 12px">Drafts are built from the person's master resume or profile and haven't been checked by them yet.
          <a [routerLink]="['/sales/invites']">Ask them</a> or open Build resume to edit.</p>}
      </section>
      @for (p of list; track p.match.profileId) {
        <div class="page-break"></div>
        <div class="tag-row"><span class="tag">{{ p.saved ? 'Tailored resume' : 'Draft' }}</span><span class="muted">Match {{ p.match.total }}% · keywords {{ p.score }}%</span>
          <a class="btn btn--plain btn--sm" [routerLink]="['/sales/resume', reqId, p.match.profileId]">Edit</a></div>
        <tp-resume-sheet [data]="p.data" [person]="p.doc.person" [keywords]="highlight() ? p.doc.target?.keywords ?? [] : []" />
      }
    } @else if (!failed()) { <div class="sheet"><tp-loading [height]="400" /></div> }
    @else { <div class="sheet"><p>Couldn't build the pack. The requirement may have been closed.</p></div> }
  `,
  styles: [PRINT_STYLES, `
    .summary table td, .summary table th { font-size: 12.5px; }
    .muted { color: #666; font-size: 12px; }
    .page-break { height: 24px; }
    .tag-row { max-width: 820px; margin: 0 auto 8px; display: flex; align-items: center; gap: 10px; }
    .tag { font: 700 11px/1 var(--font-ui); letter-spacing: .06em; text-transform: uppercase; padding: 5px 8px; background: var(--tint); color: var(--link); }
    .check { display: inline-flex; align-items: center; gap: 6px; font: 500 13px var(--font-ui); margin-right: 8px; }
    @media print {
      .page-break { break-after: page; height: 0; }
      .tag-row { display: none; }
    }
  `],
})
export class TopResumesComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  readonly picks = signal<Pick[] | null>(null);
  readonly failed = signal(false);
  readonly highlight = signal(true);
  readonly title = signal('');
  readonly client = signal('');
  readonly drafts = signal(false);
  readonly today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  readonly reqId = this.route.snapshot.paramMap.get('requirementId') ?? '';

  async ngOnInit() {
    try {
      const top = (await firstValueFrom(this.api.matches(this.reqId, { hideBooked: true }))).slice(0, 3);
      const list: Pick[] = [];
      for (const m of top) {
        const doc = await firstValueFrom(this.api.candidateResume(this.reqId, m.profileId));
        const saved = !!doc.resume;
        const data = saved ? normaliseResume(doc.resume) : tailor(doc.master ? normaliseResume(doc.master) : draftFromProfile(doc.person), doc.target!, doc.person);
        list.push({ match: m, doc, data, saved, score: coverage(data, doc.target).score });
      }
      const t = list[0]?.doc.target;
      this.title.set(t?.title ?? 'this role');
      this.client.set(t?.client ?? 'Internal');
      this.drafts.set(list.some(p => !p.saved));
      this.picks.set(list);
      document.title = `Top ${list.length} resumes · ${this.title()}`;
    } catch (e) {
      this.failed.set(true);
      this.ui.fail(this.ui.errorText(e));
    }
  }

  print() { window.print(); }
  back() { this.location.back(); }
}
