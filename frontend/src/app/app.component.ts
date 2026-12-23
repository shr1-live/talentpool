import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { UiService } from './core/ui.service';
import { serverState } from './core/local/data-source';
import { IconComponent } from './shared/icon.component';

@Component({
    selector: 'tp-root',
    imports: [RouterOutlet, IconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    @if (server() !== 'ok') {
      <div class="server" role="status">
        <tp-icon [name]="server() === 'waking' ? 'clock' : 'alert'" [size]="17" />
        <span>{{ server() === 'waking' ? 'Waking the server. This can take up to a minute after a quiet spell.' : 'The server is not answering. We keep trying; nothing you saved is lost.' }}</span>
      </div>
    }
    <router-outlet />
    <div class="toasts" aria-live="polite">
      @if (ui.toast(); as t) {
        <div class="toast" [class.toast--error]="t.tone === 'error'" [attr.role]="t.tone === 'error' ? 'alert' : 'status'">
          <tp-icon [name]="t.tone === 'error' ? 'alert' : t.tone === 'info' ? 'bell' : 'check-circle'" [size]="18" />
          <span>{{ t.text }}</span>
          <button type="button" class="toast__x" aria-label="Dismiss" (click)="ui.dismiss()"><tp-icon name="x" [size]="14" /></button>
        </div>
      }
    </div>
  `,
    styles: [`
    .server { position: relative; z-index: 50; display: flex; align-items: center; justify-content: center; gap: 10px; padding: 10px 16px; background: var(--warn-bg); color: var(--warn); font: 600 14px/1.4 var(--font-ui); }
    .toasts { position: fixed; right: 24px; bottom: calc(24px + var(--dock-h)); z-index: 60; max-width: min(420px, calc(100vw - 32px)); }
    .toast { display: flex; align-items: center; gap: 10px; padding: 12px 12px 12px 16px; background: var(--toast-bg); color: #fff; border-radius: var(--r-control); font: 500 14px/1.4 var(--font-ui); box-shadow: 0 12px 32px rgba(0,0,0,.22); animation: rise .22s ease-out; }
    .toast--error { background: #8f1d1d; }
    .toast__x { margin-left: auto; display: inline-flex; padding: 6px; border: none; background: transparent; color: inherit; opacity: .7; cursor: pointer; border-radius: 999px; }
    .toast__x:hover { opacity: 1; background: rgba(255,255,255,.12); }
    @keyframes rise { from { transform: translateY(8px); opacity: 0; } }
    @media (max-width: 560px) { .toasts { left: 16px; right: 16px; bottom: calc(16px + var(--dock-h)); max-width: none; } }
  `]
})
export class AppComponent {
  readonly ui = inject(UiService);
  readonly server = serverState;
}
