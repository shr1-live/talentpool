// Browser globals the local data layer expects, for running under Node.
class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
}
const g = globalThis as Record<string, unknown>;
g['localStorage'] ??= new MemoryStorage();
g['sessionStorage'] ??= new MemoryStorage();
// Node's BroadcastChannel keeps the process alive; the local API works without it (same-tab events only).
g['BroadcastChannel'] = undefined;
