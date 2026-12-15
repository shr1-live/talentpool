import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { ApprovalLink } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { IconComponent } from '../../shared/icon.component';
import { ApprovalCardComponent, Decision } from './approval-card.component';

/**
 * The one-tap page behind the email and phone buttons: /a/{token}[,{token}…]?d=approved&via=email.
 * No sign-in; the secret token says who is answering. Opening the link never answers by itself (mail scanners
 * open links automatically), so the button the lead tapped in the email is waiting here, highlighted, for one tap.
 */
@Component({
  selector: 'tp-approve-link',
  standalone: true,
  imports: [IconComponent, ApprovalCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="wrap">
      <div class="brand"><span class="brand__mark" aria-hidden="true">55</span>TalentPool</div>

      @if (error()) {
        <section class="panel">
          <h1 class="h2">This link no longer works</h1>
          <p class="help">{{ error() }}</p>
          <a class="btn btn--primary btn--lg" href="/sales/approvals">Open TalentPool</a>
        </section>
      } @else {
      @if (items(); as list) {
        <section class="panel">
          <h1 class="h2">{{ pending().length ? 'Is ' + (list.length === 1 ? list[0].request.name : 'this team') + ' free?' : 'All answered' }}</h1>
          <p class="help">Hi {{ first(list[0].approverName) }}. @if (pending().length) {{{ list[0].request.requestedBy ?? 'Sales' }} is asking. Your answer goes straight back to them.} @else {Thank you. Sales has your answer.}</p>

          @if (pending().length > 1) {
            <div class="all">
              <button type="button" class="btn btn--primary btn--lg grow" [class.pulse]="hint() === 'approved'" [disabled]="busy()" (click)="answerAll('approved')"><tp-icon name="check" [size]="18" />Approve all {{ pending().length }}</button>
              <button type="button" class="btn btn--secondary btn--lg" [disabled]="busy()" (click)="answerAll('declined')">Decline all</button>
            </div>
          } @else if (pending().length === 1 && hint()) {
            <div class="all">
              <button type="button" class="btn btn--lg grow" [class.btn--primary]="hint() === 'approved'" [class.btn--danger]="hint() === 'declined'" [disabled]="busy()" (click)="answerAll(hint()!)">
                <tp-icon [name]="hint() === 'approved' ? 'check' : 'x'" [size]="18" />{{ busy() ? 'Saving…' : 'Confirm: ' + (hint() === 'approved' ? 'approve ' : 'decline ') + pending()[0].request.name }}
              </button>
            </div>
          }
        </section>

        <div class="cards">
          @for (x of list; track x.request.id) {
            <tp-approval-card [item]="x.request" [busy]="busy()" (decided)="answerOne(x, $event)" />
          }
        </div>
        <p class="tiny foot">This page is for {{ list[0].approverName }} only. It stops working once everything is answered or after 14 days.</p>
      } @else {
        <section class="panel"><div class="skeleton" style="min-height: 220px" role="status" aria-label="Loading"></div></section>
      }
      }
    </main>
  `,
  styles: [`
    :host { display: block; min-height: 100vh; background: var(--bg); }
    .wrap { max-width: 560px; margin: 0 auto; padding: 20px 16px 40px; display: flex; flex-direction: column; gap: 16px; }
    .brand { display: flex; align-items: center; gap: 10px; font: 700 17px/1 var(--font); color: var(--ink); }
    .brand__mark { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; background: var(--primary); color: var(--on-primary); border-radius: 8px; font: 800 13px/1 var(--font-ui); }
    .panel { background: var(--surface); border: 1px solid var(--hair); border-radius: var(--r-card); padding: 20px; display: flex; flex-direction: column; gap: 12px; }
    .panel .help { margin: 0; }
    .all { display: flex; gap: 10px; flex-wrap: wrap; }
    .all .btn--lg { min-height: 52px; }
    .cards { display: flex; flex-direction: column; gap: 12px; }
    .foot { text-align: center; color: var(--muted); }
    .pulse { box-shadow: 0 0 0 4px color-mix(in srgb, var(--primary) 22%, transparent); }
  `],
})
export class ApproveLinkComponent implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private route = inject(ActivatedRoute);
  readonly items = signal<ApprovalLink[] | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly hint = signal<'approved' | 'declined' | null>(null);
  readonly pending = computed(() => (this.items() ?? []).filter(x => x.request.status === 'pending'));
  private tokens = '';
  private via = 'email';

  ngOnInit() {
    const p = this.route.snapshot;
    this.tokens = p.paramMap.get('tokens') ?? '';
    const d = p.queryParamMap.get('d');
    this.hint.set(d === 'approved' || d === 'declined' ? d : null);
    const v = p.queryParamMap.get('via');
    this.via = v === 'teams' || v === 'mobile' ? v : /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'email';
    this.api.approvalLink(this.tokens).subscribe({
      next: list => this.items.set(list),
      error: e => this.error.set(this.ui.errorText(e, 'This link has expired. Open TalentPool to answer.')),
    });
  }

  first(name: string) { return name.split(' ')[0] || name; }

  answerAll(decision: 'approved' | 'declined') { this.send(this.pending().map(x => this.tokenFor(x)).join(','), decision, null); }

  answerOne(x: ApprovalLink, d: Decision) { this.send(this.tokenFor(x), d.decision, d.note); }

  private tokenFor(x: ApprovalLink): string { return x.token; }

  private send(tokens: string, decision: 'approved' | 'declined', note: string | null) {
    this.busy.set(true);
    this.api.answerLink(tokens, decision, note, this.via).subscribe({
      next: updated => {
        this.busy.set(false);
        this.hint.set(null);
        this.items.update(list => list?.map(x => updated.find(u => u.request.id === x.request.id) ?? x) ?? null);
        this.ui.say(decision === 'approved' ? 'Approved. Sales has been told.' : 'Declined. Sales has been told.');
      },
      error: e => { this.busy.set(false); this.ui.fail(this.ui.errorText(e)); },
    });
  }
}
