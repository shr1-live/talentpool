import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { Requirement } from '../../core/models';
import { onLiveChange } from '../../core/realtime.service';

/** Requirement list and the one currently selected, shared by Requirements, Ranked profiles and Invites. */
@Injectable({ providedIn: 'root' })
export class SalesState {
  private api = inject(ApiService);
  readonly requirements = signal<Requirement[]>([]);
  readonly selectedId = signal<string | null>(null);
  readonly loaded = signal(false);
  private readonly live = onLiveChange(['requirements', 'matches', 'shortlist', 'interviews', 'interest'], () => { if (this.loaded()) this.refresh(); });
  readonly selected = computed(() => this.requirements().find(r => r.id === this.selectedId()) ?? this.requirements().at(0) ?? null);

  refresh(selectId?: string) {
    this.api.requirements().subscribe({
      next: list => {
        this.requirements.set(list);
        this.loaded.set(true);
        if (selectId) this.selectedId.set(selectId);
        // Default to a requirement that has people in its pipeline: that's where work is waiting.
        else if (!this.selectedId() && list.length) this.selectedId.set((list.find(r => r.shortlistCount > 0) ?? list[0]!).id);
      },
      error: () => this.loaded.set(true),
    });
  }

  ensureLoaded() { if (!this.loaded()) this.refresh(); }
}
