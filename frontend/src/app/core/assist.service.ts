import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { LOAD_RETRY_MS, SUGGESTIONS, loadWithRetry, refreshDelayMs, safeAssistUrl, tokenReply } from './assist';
import { isLocal } from './local/data-source';

/** What we assume the Atlas widget element offers. Each part is optional; see docs/ASSIST.md ("Assumptions"). */
interface AtlasElement extends HTMLElement {
  token?: string;
  tokenProvider?: () => Promise<{ token: string; expiresAt: number }>;
  question?: string;
  open?: (options?: { question?: string }) => void;
}

/**
 * The Atlas assistant: a document Q&A widget served by Atlas. Off unless GET /api/assist/token says enabled, and always
 * off in local data mode. The widget script is loaded from Atlas only then. The widget gets its token from us (the
 * token endpoint needs the signed-in session), so we set it on the element and renew it before it ends.
 */
@Injectable({ providedIn: 'root' })
export class AssistService {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  /** The server says the assistant is set up. */
  readonly enabled = signal(false);
  /** The widget script has loaded and the element is on the page. Buttons that talk to it show only now. */
  readonly ready = signal(false);
  readonly available = computed(() => this.enabled() && this.ready());

  private base: string | null = null;
  private el: AtlasElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private run = 0;

  /** Call once after sign-in. Never throws: any failure leaves the assistant hidden. */
  async start(): Promise<void> {
    if (isLocal() || this.el || this.enabled()) return;
    const run = ++this.run;
    try {
      const t = await firstValueFrom(this.api.assistToken());
      const base = safeAssistUrl(t.apiUrl);
      if (run !== this.run || !t.enabled || !t.token || !base) return;
      this.base = base;
      this.enabled.set(true);
      // A sleeping Atlas fails the first tries (the host answers with an error), so try again while it wakes up.
      let tries = 0;
      await loadWithRetry(n => { tries = n; this.wake(base); return this.loadScript(base, n); }, LOAD_RETRY_MS, undefined, () => run !== this.run);
      if (run !== this.run) return;
      let { token, expiresAt } = t;
      if (tries > 0) { // the first token may be old after a long wait
        const again = await firstValueFrom(this.api.assistToken());
        if (run !== this.run) return;
        if (!again.enabled || !again.token) throw new Error('assistant off');
        ({ token, expiresAt } = again);
      }
      this.mount(base, token, expiresAt);
    } catch {
      if (run === this.run) this.enabled.set(false); // an old run must not switch off the next person's assistant
    }
  }

  /** Call on sign-out. */
  stop(): void {
    this.run++;
    clearTimeout(this.timer);
    this.el?.remove();
    this.el = null;
    this.base = null;
    this.enabled.set(false);
    this.ready.set(false);
  }

  /** Opens the panel with a question filled in. */
  ask(question: string): void {
    const el = this.el;
    if (!el) return;
    el.question = question;
    el.setAttribute('question', question);
    if (typeof el.open === 'function') el.open({ question });
    else {
      el.dispatchEvent(new CustomEvent('atlas-assist:open', { detail: { question } }));
      el.setAttribute('open', '');
    }
  }

  /** The free tier sleeps when idle: a plain GET to the health route wakes it while the person signs in. The answer is not read. */
  private wake(base: string) {
    void fetch(`${base}/v1/assist/health`, { mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).catch(() => undefined);
  }

  private loadScript(base: string, attempt = 0): Promise<void> {
    if (customElements.get('atlas-assist')) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      // A browser can remember a failed module fetch per address, so each try uses its own.
      s.src = `${base}/widget/atlas-assist.js${attempt > 0 ? `?try=${attempt}` : ''}`;
      s.type = 'module'; // the widget is an ES module: a plain script fails with "Unexpected token 'export'" and never starts
      s.async = true;
      s.referrerPolicy = 'no-referrer';
      s.onload = () => {
        // The script loaded but the element must also register; a host error page that answers 200 never does.
        const timer = setTimeout(() => { s.remove(); reject(new Error('widget did not start')); }, 10_000);
        customElements.whenDefined('atlas-assist').then(() => { clearTimeout(timer); resolve(); });
      };
      s.onerror = () => { s.remove(); reject(new Error('widget')); };
      document.head.appendChild(s);
    });
  }

  private mount(base: string, token: string, expiresAt: string | null) {
    const candidate = this.auth.role() === 'candidate';
    const el = document.createElement('atlas-assist') as AtlasElement;
    el.className = 'assist-host';
    el.setAttribute('api-url', base);
    // A plain URL cannot carry our sign-in, so the widget also gets the token itself and a way to renew it.
    el.setAttribute('token-url', `${environment.apiUrl.replace(/\/$/, '')}/api/assist/token`);
    el.setAttribute('title', candidate ? 'Ask about my resume' : 'Ask about candidates');
    el.setAttribute('suggestions', JSON.stringify(candidate ? SUGGESTIONS.candidate : SUGGESTIONS.sales));
    this.setToken(el, token);
    el.tokenProvider = () => this.fresh();
    document.body.appendChild(el);
    this.el = el;
    this.ready.set(true);
    this.schedule(expiresAt);
  }

  private setToken(el: AtlasElement, token: string) {
    el.token = token;
    el.setAttribute('token', token);
  }

  private async fresh(): Promise<{ token: string; expiresAt: number }> {
    const t = await firstValueFrom(this.api.assistToken());
    if (!t.enabled || !t.token) throw new Error('assistant off');
    if (this.el) this.setToken(this.el, t.token);
    this.schedule(t.expiresAt);
    return tokenReply(t.token, t.expiresAt);
  }

  private schedule(expiresAt: string | null) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.fresh().catch(() => this.schedule(null)); }, refreshDelayMs(expiresAt));
  }
}
