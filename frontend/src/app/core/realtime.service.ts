import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HubConnection, HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import { Subject, Subscription } from 'rxjs';
import { environment } from '../../environments/environment';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { AppNotification } from './models';
import { UiService } from './ui.service';
import { isLocal } from './local/data-source';
import { localEvents } from './local/local-api';

/**
 * Live updates over SignalR (/hubs/notifications). New notifications appear instantly, and
 * "changed" pings (for example an interview reschedule) let open pages refetch.
 * With local data the same events come from core/local/local-api.ts, across all open tabs.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private auth = inject(AuthService);
  private api = inject(ApiService);
  private ui = inject(UiService);
  private hub: HubConnection | null = null;
  private local: Subscription | null = null;

  readonly notifications = signal<AppNotification[]>([]);
  readonly unread = signal(0);
  readonly changed$ = new Subject<string>();

  async start() {
    await this.stop();
    this.refresh();
    if (isLocal()) { this.startLocal(); return; }
    const { demoEmail } = this.auth.credentials();
    const query = demoEmail ? `?demo_email=${encodeURIComponent(demoEmail)}` : '';
    this.hub = new HubConnectionBuilder()
      .withUrl(`${environment.apiUrl}/hubs/notifications${query}`, {
        // Asked again on every reconnect: a sign-in token lasts an hour, a working day does not.
        accessTokenFactory: () => this.auth.credentials().token ?? '',
      })
      .withAutomaticReconnect([0, 2000, 10_000, 30_000, 60_000, 60_000, 60_000])
      .configureLogging(LogLevel.Warning)
      .build();

    this.hub.on('notification', (n: AppNotification) => this.receive(n));
    this.hub.on('changed', (topic: string) => this.changed$.next(topic));
    // Whatever happened while the connection was away is fetched now.
    this.hub.onreconnected(() => { this.refresh(); this.changed$.next('reconnected'); });

    try { await this.hub.start(); } catch { /* the app still works without live updates */ }
  }

  private receive(n: AppNotification) {
    if (this.notifications().some(x => x.id === n.id)) return;
    this.notifications.update(list => [n, ...list].slice(0, 50));
    this.unread.update(u => u + 1);
    this.ui.info(n.title);
    this.changed$.next(n.type);
  }

  private startLocal() {
    this.local = localEvents.subscribe(e => {
      const myId = this.auth.profile()?.id;
      if (e.kind === 'notification') {
        if (e.profileId === myId) this.receive(e.notification);
        return;
      }
      if (e.topic === 'reset') { location.reload(); return; }
      if (e.profileIds === 'all' || (myId && e.profileIds.includes(myId))) this.changed$.next(e.topic);
    });
  }

  async stop() {
    this.local?.unsubscribe();
    this.local = null;
    if (this.hub) { try { await this.hub.stop(); } catch { /* ignore */ } }
    this.hub = null;
  }

  refresh() {
    this.api.notifications().subscribe({
      next: list => { this.notifications.set(list); this.unread.set(list.filter(n => !n.read).length); },
      error: () => { /* signed out or API down */ },
    });
  }

  markAllRead() {
    this.unread.set(0);
    this.notifications.update(list => list.map(n => ({ ...n, read: true })));
    this.api.readAll().subscribe({ error: () => {} });
  }
}

/**
 * Re-runs `reload` when another user (or another tab) changes data this page shows.
 * Call from a component or service field initialiser. Topics: profiles, requirements, matches, shortlist,
 * interviews, plus notification types (match, note, invite, reschedule, interest, system). 'any' for all.
 */
export function onLiveChange(topics: string[] | 'any', reload: () => void): void {
  const rt = inject(RealtimeService);
  let timer: ReturnType<typeof setTimeout> | undefined;
  rt.changed$.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(topic => {
    if (topics !== 'any' && !topics.includes(topic)) return;
    clearTimeout(timer);
    timer = setTimeout(reload, 150);
  });
}
