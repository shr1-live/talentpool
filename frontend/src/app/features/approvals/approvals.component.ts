import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Approval } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';
import { UiService } from '../../core/ui.service';
import { EmptyComponent, IconComponent, LoadingComponent, PageHeaderComponent } from '../../shared/ui';
import { ApprovalCardComponent, Decision } from './approval-card.component';

type Box = 'inbox' | 'sent' | 'all';

/**
 * Approvals. Leads see "To approve" first: one tap per person, or tick several and approve them together.
 * Sales see what they asked and the answers, and can remind or withdraw. Opened from a Teams card as
 * /sales/approvals?open={id}&d=approved, the request is highlighted with that answer ready to confirm.
 */
@Component({
  selector: 'tp-approvals',
  standalone: true,
  imports: [RouterLink, PageHeaderComponent, EmptyComponent, LoadingComponent, IconComponent, ApprovalCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <tp-page-header title="Approvals" [subtitle]="lead() ? 'Confirm who is free before Sales proposes them. One tap answers.' : 'Ask a team lead to confirm a person is free. You get the answer here and by notification.'">
        <a class="btn btn--secondary" routerLink="/sales/pool"><tp-icon name="plus" [size]="16" />Ask about someone</a>
      </tp-page-header>

      <div class="seg" role="group" aria-label="Show">
        @if (lead()) {<button type="button" [attr.aria-pressed]="box() === 'inbox'" (click)="setBox('inbox')">To approve@if (inboxCount()) { ({{ inboxCount() }})}</button>}
        <button type="button" [attr.aria-pressed]="box() === 'sent'" (click)="setBox('sent')">I asked</button>
        <button type="button" [attr.aria-pressed]="box() === 'all'" (click)="setBox('all')">All</button>
      </div>

      @if (preset(); as p) {
        <div class="notice notice--tint" role="status">
          <tp-icon name="info" [size]="16" />
          <div>Tap <b>{{ p.d === 'approved' ? 'Approve' : 'Decline' }}</b> on the highlighted request to confirm your answer.</div>
        </div>
      }

      @if (list(); as rows) {
        @if (box() === 'inbox' && rows.length > 1) {
          <div class="bulk">
            <label class="check"><input type="checkbox" [checked]="allPicked()" (change)="pickAll()"> Select all</label>
            <span class="small">{{ picked().size }} selected</span>
            <span class="grow"></span>
            <button type="button" class="btn btn--secondary btn--sm" [disabled]="!picked().size || busyId() !== null" (click)="decideMany('declined')">Decline selected</button>
            <button type="button" class="btn btn--primary btn--sm" [disabled]="!picked().size || busyId() !== null" (click)="decideMany('approved')"><tp-icon name="check" [size]="14" />Approve selected</button>
          </div>
        }
        <div class="cards">
          @for (a of rows; track a.id) {
            <tp-approval-card [item]="a" [busy]="busyId() === a.id" [focus]="preset()?.open === a.id" [selectable]="box() === 'inbox' && rows.length > 1"
              [selected]="picked().has(a.id)" (toggled)="pick(a.id)" (decided)="decide(a, $event)">
              @if (a.status === 'pending' && !a.canDecide) {
                <div class="row" style="gap: 8px">
                  <button type="button" class="btn btn--secondary btn--sm" (click)="remind(a)"><tp-icon name="bell" [size]="14" />Remind</button>
                  <button type="button" class="btn btn--plain btn--sm" (click)="withdraw(a)">Withdraw</button>
                </div>
              }
              @if (a.myLink) {<a class="tiny phone" [routerLink]="['/a', a.myLink]" [queryParams]="{ via: 'mobile' }" target="_blank" rel="noopener">Open the phone view</a>}
            </tp-approval-card>
          } @empty {
            <div class="card">
              @if (box() === 'inbox') {<tp-empty icon="check-circle" title="Nothing waiting for you" text="When Sales asks whether someone is free, it shows up here, in your email and in Teams." />}
              @else {<tp-empty icon="check-circle" title="No requests yet" text="Use Ask lead on Ranked profiles or the Talent pool to check someone is free." />}
            </div>
          }
        </div>
      } @else {
        <tp-loading [height]="360" />
      }
    </div>
  `,
  styles: [`
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 440px), 1fr)); gap: 16px; align-items: start; }
    .bulk { position: sticky; top: 64px; z-index: 5; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 14px; background: var(--nav-bg); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border: 1px solid var(--hair); border-radius: var(--r-card); }
    .phone { color: var(--link); align-self: flex-start; }
  `],
})
export class ApprovalsComponent implements OnInit {
  private readonly live = onLiveChange(['approvals', 'approval'], () => this.load());
  private api = inject(ApiService);
  private ui = inject(UiService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly lead = computed(() => this.auth.role() === 'manager' || this.auth.role() === 'admin');
  readonly box = signal<Box>('sent');
  readonly list = signal<Approval[] | null>(null);
  readonly inboxCount = signal(0);
  readonly picked = signal(new Set<string>());
  readonly busyId = signal<string | null>(null);
  readonly preset = signal<{ open: string; d: 'approved' | 'declined'; via: string | null } | null>(null);
  readonly allPicked = computed(() => {
    const rows = (this.list() ?? []).filter(a => a.canDecide);
    return rows.length > 0 && rows.every(a => this.picked().has(a.id));
  });

  ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    const open = q.get('open'), d = q.get('d');
    if (open && (d === 'approved' || d === 'declined')) this.preset.set({ open, d, via: q.get('via') });
    const asked = q.get('box') as Box | null;
    this.box.set(asked && ['inbox', 'sent', 'all'].includes(asked) ? asked : this.lead() ? (open ? 'all' : 'inbox') : 'sent');
    this.load();
  }

  setBox(b: Box) {
    this.box.set(b);
    this.picked.set(new Set());
    this.list.set(null);
    this.load();
  }

  load() {
    this.api.approvals(this.box()).subscribe({
      next: rows => {
        const p = this.preset();
        // The highlighted request goes first.
        this.list.set(p ? [...rows.filter(a => a.id === p.open), ...rows.filter(a => a.id !== p.open)] : rows);
        if (this.box() === 'inbox') this.inboxCount.set(rows.length);
      },
      error: e => { this.list.set([]); this.ui.fail(this.ui.errorText(e)); },
    });
    if (this.lead() && this.box() !== 'inbox') this.api.approvalSummary().subscribe({ next: s => this.inboxCount.set(s.toDecide) });
  }

  pick(id: string) {
    const next = new Set(this.picked());
    if (next.has(id)) next.delete(id); else next.add(id);
    this.picked.set(next);
  }
  pickAll() {
    this.picked.set(this.allPicked() ? new Set() : new Set((this.list() ?? []).filter(a => a.canDecide).map(a => a.id)));
  }

  decide(a: Approval, d: Decision) {
    const p = this.preset();
    this.busyId.set(a.id);
    this.api.decide(a.id, d.decision, d.note, p?.open === a.id ? p.via : 'app').subscribe({
      next: updated => {
        this.busyId.set(null);
        this.ui.say(`${d.decision === 'approved' ? 'Approved' : 'Declined'}: ${a.name}. ${a.requestedBy ?? 'Sales'} has been told.`);
        if (p?.open === a.id) { this.preset.set(null); void this.router.navigate([], { queryParams: {}, replaceUrl: true }); }
        this.list.update(rows => this.box() === 'inbox' ? rows?.filter(x => x.id !== a.id) ?? null : rows?.map(x => x.id === a.id ? updated : x) ?? null);
        this.inboxCount.update(n => Math.max(0, n - 1));
      },
      error: e => { this.busyId.set(null); this.ui.fail(this.ui.errorText(e)); this.load(); },
    });
  }

  decideMany(decision: 'approved' | 'declined') {
    const ids = [...this.picked()];
    this.busyId.set('many');
    this.api.decideMany(ids, decision).subscribe({
      next: r => {
        this.busyId.set(null);
        this.picked.set(new Set());
        this.ui.say(`${decision === 'approved' ? 'Approved' : 'Declined'} ${r.decided}.${r.skipped ? ` ${r.skipped} were already answered.` : ''}`);
        this.load();
      },
      error: e => { this.busyId.set(null); this.ui.fail(this.ui.errorText(e)); },
    });
  }

  remind(a: Approval) {
    this.api.remindApproval(a.id).subscribe({ next: () => this.ui.say('Reminder sent.'), error: e => this.ui.fail(this.ui.errorText(e)) });
  }

  withdraw(a: Approval) {
    this.api.withdrawApproval(a.id).subscribe({ next: () => { this.ui.say('Request withdrawn.'); this.load(); }, error: e => this.ui.fail(this.ui.errorText(e)) });
  }
}
