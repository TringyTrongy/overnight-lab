import type { CarSpec, TrackDef } from '../../core/types';
import type { LapJob, LapReply } from './lap.worker';
/** Runs one lap solve at a time in a worker, always for the newest circuit. */
export class LapSolver {
  private w: Worker | null = null; private busy = false; private id = 0; private timer = 0; private readonly out: (r: LapReply, def: TrackDef, spec: CarSpec) => void; private readonly wait: number;
  constructor(out: (r: LapReply, def: TrackDef, spec: CarSpec) => void, wait = 450) { this.out = out; this.wait = wait; }
  /** Starts after a short pause without further requests. */
  request(def: TrackDef, spec: CarSpec): void { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.run(def, spec), this.wait); }
  private run(def: TrackDef, spec: CarSpec): void {
    if (this.busy) this.stop(); const id = ++this.id; try { this.w ??= new Worker(new URL('./lap.worker.ts', import.meta.url), { type: 'module' }); } catch { this.out({ id, error: 'No background work on this page.' }, def, spec); return; } this.busy = true;
    this.w.onmessage = (e: MessageEvent<LapReply>) => { if (e.data.id !== this.id) return; if ('error' in e.data || e.data.stage === 'final') this.busy = false; this.out(e.data, def, spec); };
    this.w.onerror = e => { this.stop(); this.out({ id, error: e.message || 'The lap estimate stopped.' }, def, spec); }; this.w.postMessage({ id, def, spec } satisfies LapJob);
  }
  stop(): void { clearTimeout(this.timer); this.w?.terminate(); this.w = null; this.busy = false; }
}
