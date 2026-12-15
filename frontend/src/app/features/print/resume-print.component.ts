import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ResumeData, ResumeDoc } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { IconComponent, LoadingComponent, saveBlob } from '../../shared/ui';
import { draftFromProfile, fileSafe, normaliseResume, tailor } from '../candidate/resume-tools';
import { RESUME_LOGO, clientWordFile } from '../candidate/resume-format';
import { PRINT_STYLES } from './print';
import { ResumeSheetComponent } from './resume-sheet.component';

/**
 * A resume as one clean, single-column page that applicant tracking systems read well.
 * Candidates print their own (master or tailored); Sales opens a candidate's tailored copy with ?profile=.
 */
@Component({
  selector: 'tp-resume-print',
  standalone: true,
  imports: [IconComponent, LoadingComponent, ResumeSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <button type="button" class="btn btn--ghost" (click)="back()"><tp-icon name="chevron-right" [size]="16" style="transform: rotate(180deg)" />Back</button>
      <div class="row" style="gap: 8px">
        <label class="check"><input type="checkbox" [checked]="contact()" (change)="contact.set($any($event.target).checked)"> Contact details</label>
        @if (doc()?.target) {<label class="check"><input type="checkbox" [checked]="highlight()" (change)="highlight.set($any($event.target).checked)"> Highlight keywords</label>}
        <button type="button" class="btn btn--secondary" [disabled]="!d()" (click)="word()"><tp-icon name="file" [size]="16" />Word</button>
        <button type="button" class="btn btn--primary" [disabled]="!d()" (click)="print()"><tp-icon name="download" [size]="16" />Save as PDF</button>
      </div>
    </div>
    @if (d(); as r) {
      @if (doc(); as doc) {
        <tp-resume-sheet [data]="r" [person]="doc.person" [keywords]="keys()" [contact]="contact()" />
      }
    } @else if (!failed()) { <div class="sheet"><tp-loading [height]="400" /></div> }
    @else { <div class="sheet"><p>{{ error() }}</p></div> }
  `,
  styles: [PRINT_STYLES, `
    .check { display: inline-flex; align-items: center; gap: 6px; font: 500 13px var(--font-ui); margin-right: 8px; }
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
  /** Off by default: the client format is sent without the candidate's contact details. */
  readonly contact = signal(false);
  readonly keys = computed(() => this.highlight() ? this.doc()?.target?.keywords ?? [] : []);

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

  word() {
    const doc = this.doc()!, p = doc.person;
    saveBlob(clientWordFile(this.d()!, p, new URL(RESUME_LOGO, document.baseURI).href), `${p.fullName.replace(/\s+/g, '_')}_Resume${doc.target ? '_' + fileSafe(doc.target.title) : ''}.doc`);
  }
  print() { window.print(); }
  back() { if (history.length > 1) this.location.back(); else location.assign(this.auth.homeFor(this.auth.role())); }
}
