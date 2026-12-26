// Getting lines at run time: stored ones for the built-in circuits, solved in a worker for everything else.
import type { CarClassId, CarSetup, CarSpec, RacingLine, TrackDef } from '../core/types';
import type { TrackModel } from '../track/model';
import { buildEnvelope, type EnvelopeConditions } from './ggv';
import { alternativeLines, lineHash, PathEvaluator, solveRacingLine, type LineOptions, type RacingLines } from './raceline';

export type { RacingLines } from './raceline';
export type LineName = keyof RacingLines;
/** One file per circuit in src/data/lines, written by tools/line-build.ts. */
export interface StoredLines { hash: string; n: number; /** Fastest line of each car in its default setup. */ cars: Record<string, { lapTime: number; ideal: string }>; /** The other two lines, for the quickest car of each class. */ classes: Partial<Record<CarClassId, { car: string; defend: string; attack: string }>> }

// ─── packing: 3 bytes per sample in steps of 10 micrometres, base64. Coarser steps would show up as noise in the curvature.
const UNIT = 1e-5, MID = 1 << 23, B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function packOffsets(lat: ArrayLike<number>): string { let o = ''; for (let i = 0; i < lat.length; i++) { const v = Math.round(lat[i] / UNIT) + MID; if (v < 0 || v >= 1 << 24) throw new Error('Offset out of range'); o += B64[v >> 18] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63] + B64[v & 63]; } return o; }
export function unpackOffsets(s: string, n: number): Float32Array { if (s.length !== 4 * n) throw new Error('Stored line has the wrong length'); const o = new Float32Array(n), c = (i: number) => B64.indexOf(s[i]); for (let i = 0; i < n; i++) o[i] = (((c(4 * i) << 18) | (c(4 * i + 1) << 12) | (c(4 * i + 2) << 6) | c(4 * i + 3)) - MID) * UNIT; return o; }

const files = import.meta.glob<{ default: StoredLines }>('../data/lines/*.json');
/** Stored lines with speeds worked out for this very car, or null when the circuit has none or has changed since. About 0.1 s of work. */
export async function storedLines(track: TrackModel, spec: CarSpec, setup: CarSetup, cond: EnvelopeConditions = {}): Promise<RacingLines | null> {
  const load = files[`../data/lines/${track.def.id}.json`]; if (!load) return null;
  let f: StoredLines; try { f = (await load()).default; } catch { return null; }
  const c = f.classes[spec.class]; if (!c || !f.cars[c.car] || f.hash !== lineHash(track.def)) return null;
  const E = new PathEvaluator(track, buildEnvelope(spec, setup, cond), f.n), make = (packed: string): RacingLine => { const l: RacingLine = { ds: track.length / f.n, n: f.n, lat: unpackOffsets(packed, f.n), curvature: new Float32Array(f.n), speed: new Float32Array(f.n), lapTime: 0 }; E.fill(l); return l; };
  return { ideal: make((f.cars[spec.id] ?? f.cars[c.car]).ideal), defend: make(c.defend), attack: make(c.attack) };
}

/** Everything the worker needs. Options must be plain data. */
export interface LineRequest { def: TrackDef; spec: CarSpec; setup: CarSetup; options?: Omit<LineOptions, 'onProgress' | 'shape' | 'history' | 'envelope' | 'from'>; /** Also work out the defending and attacking lines (about twice the time). Default true. */ all?: boolean }
export type LineReply = { type: 'progress'; done: number; lapTime: number } | { type: 'done'; lines: RacingLines } | { type: 'error'; message: string };
/** The work itself, on whatever thread calls it. */
export function solveLines(track: TrackModel, r: Omit<LineRequest, 'def'>, onProgress?: (done: number, lapTime: number) => void): RacingLines {
  const share = r.all === false ? 1 : 0.6, envelope = buildEnvelope(r.spec, r.setup, r.options), ideal = solveRacingLine(track, r.spec, r.setup, { ...r.options, envelope, onProgress: onProgress && ((d, t) => onProgress(d * share, t)) }); if (r.all === false) return { ideal, defend: ideal, attack: ideal };
  const alt = alternativeLines(track, r.spec, r.setup, ideal, { ...r.options, envelope }); onProgress?.(1, ideal.lapTime); return { ideal, ...alt };
}
export interface LineJob { promise: Promise<RacingLines>; /** Stops the work. The promise then rejects with an AbortError. */ cancel(): void }
/** Solves in a background worker, so the page stays smooth. */
/** The browser would not start a background worker, as on some pages with strict rules. The work can still be done on the page. */
export class NoWorker extends Error { override name = 'NoWorker'; }
export function solveInWorker(request: LineRequest, onProgress?: (done: number, lapTime: number) => void): LineJob {
  let w: Worker; try { w = new Worker(new URL('./line-worker.ts', import.meta.url), { type: 'module' }); } catch (e) { return { promise: Promise.reject(new NoWorker(String(e))), cancel() {} }; } let heard = false, stop: (e: Error) => void = () => {};
  const promise = new Promise<RacingLines>((resolve, reject) => {
    stop = e => { w.terminate(); reject(e); };
    w.onmessage = (m: MessageEvent<LineReply>) => { const r = m.data; heard = true; if (r.type === 'progress') onProgress?.(r.done, r.lapTime); else if (r.type === 'done') { w.terminate(); resolve(r.lines); } else stop(new Error(r.message)); };
    w.onerror = e => stop(heard || e.message ? new Error(e.message || 'The line worker stopped') : new NoWorker('The line worker could not start'));
    w.postMessage(request);
  });
  return { promise, cancel: () => stop(Object.assign(new Error('Cancelled'), { name: 'AbortError' })) };
}
/** Lines for any circuit and car: stored if possible, otherwise solved in the background. `signal` cancels. */
export async function loadLines(track: TrackModel, spec: CarSpec, setup: CarSetup, opts: { conditions?: EnvelopeConditions; onProgress?: (done: number, lapTime: number) => void; signal?: AbortSignal; /** Work on the page itself when there are no workers: seconds of standstill, so only behind a loading screen. Default true. */ onPage?: boolean } = {}): Promise<RacingLines> {
  const s = await storedLines(track, spec, setup, opts.conditions); opts.signal?.throwIfAborted(); if (s) { opts.onProgress?.(1, s.ideal.lapTime); return s; }
  const here = async () => { if (opts.onPage === false) throw new NoWorker('No background workers here'); await new Promise(r => setTimeout(r, 30)); opts.signal?.throwIfAborted(); return solveLines(track, { spec, setup, options: opts.conditions }, opts.onProgress); }; if (typeof Worker === 'undefined') return here();
  const job = solveInWorker({ def: track.def, spec, setup, options: opts.conditions }, opts.onProgress), stop = () => job.cancel(); opts.signal?.addEventListener('abort', stop, { once: true });
  try { return await job.promise; } catch (e) { if (!(e instanceof NoWorker)) throw e; } finally { opts.signal?.removeEventListener('abort', stop); }
  return here();
}
