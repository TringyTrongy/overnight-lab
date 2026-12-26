import type { TrackDef } from '../core/types';
import { encodeGhost, quantiseGhost, type Ghost, type GhostMeta } from '../race/ghost';
import type { TrackModel } from '../track/model';
import type { PackReply, PackRequest } from './ghost-worker';

export interface Packed { ghost: Ghost; bytes: Uint8Array }
/** Packs laps in a worker that starts with the first lap. If that fails, the page does the work itself. */
export class GhostPacker {
  private w: Worker | null = null; private broken = false; private seq = 0; private readonly open = new Map<number, { ok(p: Packed): void; no(e: Error): void }>();
  async pack(track: TrackModel, frames: Float32Array, n: number, meta: GhostMeta): Promise<Packed> {
    if (typeof Worker !== 'undefined' && !this.broken) try { return await this.ask(track.def, frames, n, meta); } catch (e) { if (!this.broken) throw e; }
    const ghost = quantiseGhost(frames, n, track, meta); return { ghost, bytes: encodeGhost(ghost) };
  }
  private ask(def: TrackDef, frames: Float32Array, n: number, meta: GhostMeta): Promise<Packed> {
    const w = (this.w ??= this.start()), id = ++this.seq; return new Promise((ok, no) => { this.open.set(id, { ok, no }); w.postMessage({ id, def, frames, n, meta } satisfies PackRequest); });
  }
  private start(): Worker {
    let w: Worker; try { w = new Worker(new URL('./ghost-worker.ts', import.meta.url), { type: 'module' }); } catch (e) { this.broken = true; throw e; } w.onmessage = (e: MessageEvent<PackReply>) => { const r = e.data, o = this.open.get(r.id); this.open.delete(r.id); if (r.ghost && r.bytes) o?.ok({ ghost: r.ghost, bytes: r.bytes }); else o?.no(new Error(r.error)); };
    w.onerror = e => { this.broken = true; const all = [...this.open.values()]; this.open.clear(); for (const o of all) o.no(new Error(e.message || 'the worker did not start')); w.terminate(); this.w = null; }; return w;
  }
  dispose(): void { this.w?.terminate(); this.w = null; }
}
