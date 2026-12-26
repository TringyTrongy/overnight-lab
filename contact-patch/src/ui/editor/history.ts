// Undo and redo over immutable states. Each step keeps only what changed (states share the rest), and the oldest go first when memory runs up.
export interface Step<T> { state: T; label: string; size: number }
export class History<T extends object> {
  present: T; private past: Step<T>[] = []; private future: Step<T>[] = []; private base: T | null = null; private bytes = 0; private lastKey = ''; private lastAt = 0;
  private readonly weigh: (a: T, b: T) => number; private readonly budget: number;
  constructor(state: T, weigh: (a: T, b: T) => number = () => 2000, budget = 24e6) { this.present = state; this.weigh = weigh; this.budget = budget; }
  /** One finished edit. Edits with the same non-empty `key` within `gap` ms join into one step (typing, sliders, arrow keys). */
  push(next: T, label: string, key = '', now = 0, gap = 900): boolean {
    this.cancel(); if (next === this.present) return false;
    const join = key !== '' && key === this.lastKey && now - this.lastAt < gap && this.past.length > 0;
    if (!join) this.add({ state: this.present, label, size: this.weigh(this.present, next) }); this.present = next; this.future = []; this.lastKey = key; this.lastAt = now; return true;
  }
  /** A drag in progress: the state shows, but is not a step until commit(). */
  preview(next: T): void { if (this.base === null) this.base = this.present; this.present = next; }
  get previewing(): boolean { return this.base !== null; }
  /** The state a running drag started from. */
  get origin(): T { return this.base ?? this.present; }
  commit(label: string): boolean { const b = this.base; this.base = null; if (b === null || b === this.present) return false; this.add({ state: b, label, size: this.weigh(b, this.present) }); this.future = []; this.lastKey = ''; return true; }
  cancel(): void { if (this.base !== null) { this.present = this.base; this.base = null; } }
  undo(): string | null { this.cancel(); const s = this.past.pop(); if (!s) return null; this.bytes -= s.size; this.future.push({ ...s, state: this.present }); this.present = s.state; this.lastKey = ''; return s.label; }
  redo(): string | null { this.cancel(); const s = this.future.pop(); if (!s) return null; this.past.push({ ...s, state: this.present }); this.bytes += s.size; this.present = s.state; this.lastKey = ''; return s.label; }
  get undoLabel(): string | null { return this.past.at(-1)?.label ?? null; } get redoLabel(): string | null { return this.future.at(-1)?.label ?? null; }
  get depth(): number { return this.past.length; }
  reset(state: T): void { this.present = state; this.past = []; this.future = []; this.base = null; this.bytes = 0; this.lastKey = ''; }
  private add(s: Step<T>) { this.past.push(s); this.bytes += s.size; let k = 0; while (this.bytes > this.budget && k < this.past.length - 50) this.bytes -= this.past[k++].size; if (k) this.past.splice(0, k); }
}
/** Rough bytes a new TrackDef adds next to the old one: every array and object that is not shared. */
export function weighDef(a: any, b: any): number { if (a === b || b === null || typeof b !== 'object') return 0; let n = 40; if (Array.isArray(b)) { n += b.length * 8; for (let i = 0; i < b.length; i++) if (b[i] !== a?.[i]) n += weighDef(a?.[i], b[i]) + 8; } else for (const k in b) n += 16 + (b[k] !== a?.[k] ? weighDef(a?.[k], b[k]) : 0); return n; }
