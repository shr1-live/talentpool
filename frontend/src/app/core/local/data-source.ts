// Decides where API calls go: the .NET API, or the in-browser local data source (local-api.ts).
//
// environment.dataSource:
//   'api'   always the API. A slow or sleeping server is waited for; people never see demo data by accident.
//           This is what a production build with NG_API_URL uses.
//   'local' always data saved in this browser (offline demos, UI work).
//   'auto'  local development only: the API when GET {apiUrl}/health answers, otherwise local data.
import { HttpErrorResponse, HttpEvent, HttpInterceptorFn } from '@angular/common/http';
import { signal } from '@angular/core';
import { Observable, catchError, defer, delay, from, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { handleLocal } from './local-api';

export type DataSource = 'api' | 'local';

/** Where API calls currently go. Set once at start-up by detectDataSource(). */
export const dataSource = signal<DataSource>('api');
export const isLocal = () => dataSource() === 'local';

/** ok, waking (no answer yet, still trying) or down (no answer for 90 seconds; tried again every 15). */
export const serverState = signal<'ok' | 'waking' | 'down'>('ok');

const base = environment.apiUrl.replace(/\/$/, '');
const GIVE_UP_AFTER = 90_000;

async function ping(ms: number): Promise<boolean> {
  try { return (await fetch(`${base}/health`, { signal: AbortSignal.timeout(ms) })).ok; } catch { return false; }
}

export async function detectDataSource(): Promise<void> {
  const mode = (environment as { dataSource?: string }).dataSource ?? 'auto';
  if (mode === 'local') { dataSource.set('local'); return; }
  if (mode === 'api') { void waitForServer(); return; }
  dataSource.set(await ping(2500) ? 'api' : 'local');
}

let waiting: Promise<void> | null = null;

/** Resolves when the API answers, or after 90 seconds so the page can say what is wrong. One loop at a time. */
export function waitForServer(): Promise<void> {
  if (isLocal()) return Promise.resolve();
  return waiting ??= new Promise<void>(done => {
    const started = Date.now();
    const attempt = async () => {
      if (await ping(8000)) { serverState.set('ok'); waiting = null; done(); return; }
      const down = Date.now() - started > GIVE_UP_AFTER;
      serverState.set(down ? 'down' : 'waking');
      if (down) done();
      setTimeout(attempt, down ? 15_000 : 2500);
    };
    void attempt();
  });
}

/** Answers API calls from local data. Must come after authInterceptor, which adds the X-Demo-Email header. */
export const localDataInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(base)) return next(req);
  if (!isLocal())
    return next(req).pipe(catchError((e: unknown) => {
      // No answer, or the host's "service unavailable" page: start watching for it to come back.
      if (e instanceof HttpErrorResponse && [0, 502, 503, 504].includes(e.status) && !req.url.includes('/resume-ai')) void waitForServer();
      return throwError(() => e);
    }));
  const path = req.url.slice(base.length).split('?')[0];
  // A short delay keeps loading states honest and lets Angular finish the current change-detection pass.
  return defer(() => from(handleLocal(req, path))).pipe(delay(80)) as Observable<HttpEvent<unknown>>;
};
