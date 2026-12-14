import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ResumeLink } from '../core/models';
import { DialogComponent, IconComponent } from './ui';

/**
 * Shows a stored resume on the page instead of downloading it. PDFs are shown in a frame inside the dialog.
 * Word files cannot be shown by a browser, so the dialog says so and offers the download.
 * Download and "Open in a new tab" are always separate buttons the person has to choose.
 */
@Component({
  selector: 'tp-resume-viewer',
  standalone: true,
  imports: [DialogComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tp-dialog [heading]="'Resume · ' + name()" [open]="!!link()" [wide]="true" (closed)="closed.emit()">
      @if (link(); as l) {
        @if (isPdf()) {
          <iframe class="rv__frame" [src]="frameUrl()!" [title]="'Resume of ' + name()"></iframe>
        } @else {
          <div class="rv__nopreview">
            <tp-icon name="file" [size]="28" />
            <p class="strong">This file can't be previewed in the browser.</p>
            <p class="small">{{ l.fileName || 'Word document' }} is not a PDF. Download it to read it.</p>
          </div>
        }
        <div class="rv__actions">
          <a class="btn btn--primary" [href]="downloadHref()" [attr.download]="isBlob() ? (l.fileName || 'resume') : null" rel="noopener"><tp-icon name="download" [size]="16" />Download</a>
          @if (isPdf()) {
            <a class="btn btn--secondary" [href]="l.url" target="_blank" rel="noopener">Open in a new tab</a>
          }
        </div>
      }
    </tp-dialog>
  `,
  styles: [`
    :host { display: contents; }
    .rv__frame { width: 100%; height: min(72vh, 780px); border: 1px solid var(--hair); border-radius: var(--r-control, 10px); background: var(--surface); }
    .rv__nopreview { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 6px; padding: 36px 12px; color: var(--muted); }
    .rv__nopreview p { margin: 0; }
    .rv__actions { display: flex; flex-wrap: wrap; gap: 10px; justify-content: flex-end; }
  `],
})
export class ResumeViewerComponent {
  private readonly sanitizer = inject(DomSanitizer);
  /** The link to show; set to null to close. */
  readonly link = input<ResumeLink | null>(null);
  readonly name = input('candidate');
  readonly closed = output<void>();

  readonly isPdf = computed(() => {
    const l = this.link();
    if (!l) return false;
    if (l.contentType) return l.contentType === 'application/pdf';
    return (l.fileName ?? '').toLowerCase().endsWith('.pdf');
  });
  readonly isBlob = computed(() => this.link()?.url.startsWith('blob:') ?? false);

  /** The URL comes from our own API (signed storage link or a local blob), never from user input. */
  readonly frameUrl = computed(() => {
    const l = this.link();
    // Defence in depth: only https and blob links may be framed, never javascript: or data:.
    return l && /^(https:|blob:)/i.test(l.url) ? this.sanitizer.bypassSecurityTrustResourceUrl(l.url) : null;
  });

  /** Storage links serve files inline; adding ?download= makes them save instead. */
  readonly downloadHref = computed(() => {
    const l = this.link();
    if (!l) return '';
    if (this.isBlob() || !l.url.includes('/storage/v1/')) return l.url;
    return `${l.url}${l.url.includes('?') ? '&' : '?'}download=${encodeURIComponent(l.fileName || 'resume')}`;
  });
}
