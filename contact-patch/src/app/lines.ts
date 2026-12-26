// Racing lines for everybody in a session: one solve per different car, the rest reuse its path with their own speeds.
import { loadLines, storedLines, type RacingLines } from '../ai/lines';
import { speedProfile } from '../ai/raceline';
import { applyUpgrades, carById, defaultSetup } from '../cars/index';
import type { CarSetup, CarSpec, GridEntry, RacingLine } from '../core/types';
import type { TrackModel } from '../track/model';

export const specOf = (e: GridEntry): CarSpec => applyUpgrades(carById(e.carId), e.upgrades);
export const setupOf = (e: GridEntry, spec: CarSpec): CarSetup => e.setup ?? defaultSetup(spec);
const keyOf = (e: GridEntry) => JSON.stringify([e.carId, e.upgrades ?? 0, e.setup ?? 0]);
const own = (track: TrackModel, spec: CarSpec, setup: CarSetup, l: RacingLine, wetness: number): RacingLine => { const o: RacingLine = { ds: l.ds, n: l.n, lat: l.lat, curvature: new Float32Array(l.n), speed: new Float32Array(l.n), lapTime: 0 }; speedProfile(track, spec, setup, o, { wetness }); return o; };

export interface LinesOptions { wetness: number; onProgress?(f: number): void; signal?: AbortSignal; /** See loadLines. */ onPage?: boolean }
/** Lines per entry, in grid order. */
export async function linesFor(track: TrackModel, entries: readonly GridEntry[], o: LinesOptions): Promise<RacingLines[]> {
  const done = new Map<string, RacingLines>(), keys = entries.map(keyOf), all = [...new Set(keys)]; let first: RacingLines | null = null, stored = true;
  // Solving a new circuit takes a while: there the paths of the first car serve everybody
  if (all.length > 1) { const spec = specOf(entries[0]); stored = (await storedLines(track, spec, setupOf(entries[0], spec))) !== null; }
  for (let i = 0; i < all.length; i++) {
    const e = entries[keys.indexOf(all[i])], spec = specOf(e), setup = setupOf(e, spec); let l: RacingLines;
    if (first && !stored) { const w = o.wetness, f: RacingLines = first; l = { ideal: own(track, spec, setup, f.ideal, w), defend: own(track, spec, setup, f.defend, w), attack: own(track, spec, setup, f.attack, w) }; }
    else l = await loadLines(track, spec, setup, { conditions: { wetness: o.wetness }, signal: o.signal, onPage: o.onPage, onProgress: f => o.onProgress?.((i + f) / all.length) });
    first ??= l; done.set(all[i], l); o.onProgress?.((i + 1) / all.length); await new Promise(r => setTimeout(r, 0)); o.signal?.throwIfAborted();
  }
  return keys.map(k => done.get(k)!);
}
