// Packs a finished lap into a ghost off the page: on a long circuit it is a tenth of a second of work, right after the start line.
import type { TrackDef } from '../core/types';
import { encodeGhost, quantiseGhost, type Ghost, type GhostMeta } from '../race/ghost';
import { TrackModel } from '../track/model';

export interface PackRequest { id: number; def: TrackDef; frames: Float32Array; n: number; meta: GhostMeta }
export interface PackReply { id: number; ghost?: Ghost; bytes?: Uint8Array; error?: string }
let key = '', track: TrackModel | null = null;
self.onmessage = (e: MessageEvent<PackRequest>) => {
  const { id, def, frames, n, meta } = e.data;
  try { const k = JSON.stringify(def); if (k !== key || !track) { track = new TrackModel(def, { terrain: false }); key = k; } const ghost = quantiseGhost(frames, n, track, meta), bytes = encodeGhost(ghost); (self as unknown as Worker).postMessage({ id, ghost, bytes } satisfies PackReply, [bytes.buffer as ArrayBuffer]); }
  catch (err) { (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies PackReply); }
};
