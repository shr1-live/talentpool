import { ErrorHandler, Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { isLocal } from './local/data-source';

/**
 * Error monitoring for the web app. Uncaught errors go to the API log (/api/client-errors) and, when a
 * Sentry DSN is configured, to Sentry. HTTP errors are handled on screen, so they are not reported twice.
 * At most 10 reports per page load, the same error only once; no form data or personal details are sent.
 */
@Injectable()
export class ErrorReporter implements ErrorHandler {
  private http = new HttpClient(inject(HttpBackend)); // bypasses interceptors: no auth header, no local-data rerouting
  private seen = new Set<string>();
  private sent = 0;

  handleError(error: unknown): void {
    console.error(error);
    if (error instanceof HttpErrorResponse) return;
    const e = error instanceof Error ? error : new Error(String(error));
    const key = `${e.message}|${e.stack?.split('\n')[1] ?? ''}`;
    if (this.seen.has(key) || this.sent >= 10) return;
    this.seen.add(key);
    this.sent++;
    const report = { message: e.message.slice(0, 500), stack: (e.stack ?? '').slice(0, 4000), url: location.pathname, release: environment.release };
    if (!isLocal()) this.http.post(`${environment.apiUrl}/api/client-errors`, report).subscribe({ error: () => {} });
    if (environment.sentryDsn) this.toSentry(e, report.url);
  }

  /** Minimal Sentry "store" call, so no SDK is needed. DSN format: https://<key>@<host>/<projectId>. */
  private toSentry(e: Error, path: string) {
    const m = environment.sentryDsn.match(/^https:\/\/([^@]+)@([^/]+)\/(\d+)$/);
    if (!m) return;
    const [, key, host, project] = m;
    const body = {
      event_id: crypto.randomUUID().replace(/-/g, ''), timestamp: Date.now() / 1000, platform: 'javascript', level: 'error',
      release: environment.release, environment: environment.production ? 'production' : 'development',
      request: { url: location.origin + path }, exception: { values: [{ type: e.name, value: e.message, stacktrace: { frames: [] } }] },
      extra: { stack: e.stack?.slice(0, 4000) },
    };
    fetch(`https://${host}/api/${project}/store/?sentry_key=${key}&sentry_version=7`, { method: 'POST', body: JSON.stringify(body), keepalive: true }).catch(() => {});
  }
}
