// Decides where API calls go: the .NET API, or the in-browser local data source (local-api.ts).
//
// environment.dataSource:
//   'auto'  (default) use the API when GET {apiUrl}/health answers, otherwise local data
//   'api'   always the API (production with a backend)
//   'local' always local data (offline demos, UI work)
import { HttpEvent, HttpInterceptorFn } from '@angular/common/http';
import { signal } from '@angular/core';
import { Observable, defer, delay, from } from 'rxjs';
import { environment } from '../../../environments/environment';
import { handleLocal } from './local-api';

export type DataSource = 'api' | 'local';

/** Where API calls currently go. Set once at start-up by detectDataSource(). */
export const dataSource = signal<DataSource>('api');
export const isLocal = () => dataSource() === 'local';

const base = environment.apiUrl.replace(/\/$/, '');

export async function detectDataSource(): Promise<void> {
  const mode = (environment as { dataSource?: string }).dataSource ?? 'auto';
  if (mode === 'local') { dataSource.set('local'); return; }
  if (mode === 'api') { dataSource.set('api'); return; }
  try {
    const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2500) });
    dataSource.set(res.ok ? 'api' : 'local');
  } catch {
    dataSource.set('local');
  }
}

/** Answers API calls from local data. Must come after authInterceptor, which adds the X-Demo-Email header. */
export const localDataInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isLocal() || !req.url.startsWith(base)) return next(req);
  const path = req.url.slice(base.length).split('?')[0];
  // A short delay keeps loading states honest and lets Angular finish the current change-detection pass.
  return defer(() => from(handleLocal(req, path))).pipe(delay(80)) as Observable<HttpEvent<unknown>>;
};
