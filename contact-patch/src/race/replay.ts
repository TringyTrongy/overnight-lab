// Replays: every car of a session at about 30 Hz in fixed-size quantised records, so any moment can be read directly.
// Memory is bounded: when the limit is reached the oldest footage drops to half its frame rate, then again, and only then is it forgotten.
import { clamp, lerp, mod, TAU } from '../core/math';
import { lerpSnapshot, makeSnapshot } from '../core/snapshot';
import { Snap, type Environment, type SimEvent, type TrackDef } from '../core/types';
import type { CameraMode } from '../render/types';
import type { ReplayControl } from '../app/api';
import { sanitizeTrack } from '../track/validate';
import { CodecError, crc32 } from './codec';
import { hermite } from './ghost';

const S = Snap, M = TAU * 64;
// One car in one frame: 4 int32, 25 int16, 19 bytes + 3 spare
const REC = 88, I32 = 0, I16 = 8, U8 = 66;       // offsets: int32 index, int16 index (byte 16), byte index
const FRAMES = 300, MIN_HZ = 7;
export const REPLAY_BYTES_PER_CAR_FRAME = REC;
const POS = 2048, QT = 32767 / 0.7072, VEL = 256, LAT = 128, TRAVEL = 40000, OMEGA = 60, STEER = 20000, WST = 20000, SPIN = 65536 / M;
const i16 = (v: number) => { v = Math.round(v); return v > 32767 ? 32767 : v < -32768 ? -32768 : v === v ? v : 0; };
const u8 = (v: number) => { v = Math.round(v); return v > 255 ? 255 : v > 0 ? v : 0; };
const i32 = (v: number) => { v = Math.round(v); return v > 2147483647 ? 2147483647 : v < -2147483648 ? -2147483648 : v === v ? v : 0; };

interface Chunk { n: number; hz: number; t: Float64Array; i32: Int32Array; i16: Int16Array; u8: Uint8Array }
const makeChunk = (cars: number, frames: number, hz: number): Chunk => { const b = new ArrayBuffer(cars * frames * REC); return { n: 0, hz, t: new Float64Array(frames), i32: new Int32Array(b), i16: new Int16Array(b), u8: new Uint8Array(b) }; };
const chunkBytes = (c: Chunk) => c.u8.length + c.t.length * 8;

function pack(c: Chunk, r: number, s: Float32Array, a: number): void {
  const w = r * (REC / 4) + I32, h = r * (REC / 2) + I16, b = r * REC + U8;
  for (let k = 0; k < 3; k++) c.i32[w + k] = i32(s[a + k] * POS); c.i32[w + 3] = i32(s[a + S.S] * 1024);
  let q = 0; for (let k = 1; k < 4; k++) if (Math.abs(s[a + 3 + k]) > Math.abs(s[a + 3 + q])) q = k;
  const l = Math.hypot(s[a + 3], s[a + 4], s[a + 5], s[a + 6]) || 1, sg = (s[a + 3 + q] < 0 ? -1 : 1) / l; for (let k = 0, j = 0; k < 4; k++) if (k !== q) c.i16[h + j++] = i16(s[a + 3 + k] * sg * QT);
  for (let k = 0; k < 3; k++) c.i16[h + 3 + k] = i16(s[a + 7 + k] * VEL); c.i16[h + 6] = i16(s[a + S.LAT] * LAT); c.i16[h + 7] = i16(s[a + S.RPM]); c.i16[h + 8] = i16(s[a + S.STEER] * STEER);
  for (let k = 0; k < 4; k++) {
    const o = a + S.WHEELS + k * S.WHEEL_STRIDE; c.i16[h + 9 + k] = i16(s[o + S.W_TRAVEL] * TRAVEL); c.i16[h + 13 + k] = i16(s[o + S.W_OMEGA] * OMEGA); c.i16[h + 17 + k] = (mod(Math.round(s[o + S.W_SPIN] * SPIN), 65536) || 0) - 32768; c.i16[h + 21 + k] = i16(s[o + S.W_STEER] * WST);
    c.u8[b + k] = u8(s[o + S.W_SLIP] * 32); c.u8[b + 4 + k] = u8(s[o + S.W_SLIDE] * 6); c.u8[b + 8 + k] = u8(s[o + S.W_LOAD] / 100);
  }
  const sf = (k: number) => clamp(Math.round(s[a + S.WHEELS + k * S.WHEEL_STRIDE + S.W_SURFACE]) + 1, 0, 15) || 0;
  c.u8[b + 12] = sf(0) | (sf(1) << 4); c.u8[b + 13] = sf(2) | (sf(3) << 4); c.u8[b + 14] = u8(s[a + S.THROTTLE] * 255); c.u8[b + 15] = u8(s[a + S.BRAKE] * 255); c.u8[b + 16] = u8(s[a + S.BOOST] * 200); c.u8[b + 17] = u8(s[a + S.DAMAGE] * 255);
  c.u8[b + 18] = q | (s[a + S.LIMITER] > 0.5 ? 4 : 0) | ((clamp(Math.round(s[a + S.GEAR]) + 1, 0, 15) || 0) << 3);
}
function unpack(c: Chunk, r: number, o: Float32Array, a: number): void {
  const w = r * (REC / 4) + I32, h = r * (REC / 2) + I16, b = r * REC + U8, fl = c.u8[b + 18], q = fl & 3;
  for (let k = 0; k < 3; k++) o[a + k] = c.i32[w + k] / POS; o[a + S.S] = c.i32[w + 3] / 1024; let e = 0;
  for (let k = 0, j = 0; k < 4; k++) if (k !== q) { const v = c.i16[h + j++] / QT; o[a + 3 + k] = v; e += v * v; } o[a + 3 + q] = Math.sqrt(Math.max(1e-6, 1 - e)); if (e > 1) { const l = Math.sqrt(e + 1e-6); for (let k = 3; k < 7; k++) o[a + k] /= l; }
  for (let k = 0; k < 3; k++) o[a + 7 + k] = c.i16[h + 3 + k] / VEL; o[a + S.LAT] = c.i16[h + 6] / LAT; o[a + S.RPM] = c.i16[h + 7]; o[a + S.STEER] = c.i16[h + 8] / STEER;
  o[a + S.GEAR] = ((fl >> 3) & 15) - 1; o[a + S.LIMITER] = fl & 4 ? 1 : 0; o[a + S.THROTTLE] = c.u8[b + 14] / 255; o[a + S.BRAKE] = c.u8[b + 15] / 255; o[a + S.BOOST] = c.u8[b + 16] / 200; o[a + S.DAMAGE] = c.u8[b + 17] / 255;
  for (let k = 0; k < 4; k++) {
    const p = a + S.WHEELS + k * S.WHEEL_STRIDE; o[p + S.W_TRAVEL] = c.i16[h + 9 + k] / TRAVEL; o[p + S.W_OMEGA] = c.i16[h + 13 + k] / OMEGA; o[p + S.W_SPIN] = (c.i16[h + 17 + k] + 32768) / SPIN; o[p + S.W_STEER] = c.i16[h + 21 + k] / WST;
    o[p + S.W_SLIP] = c.u8[b + k] / 32; o[p + S.W_SLIDE] = c.u8[b + 4 + k] / 6; o[p + S.W_LOAD] = c.u8[b + 8 + k] * 100; o[p + S.W_SURFACE] = ((c.u8[b + 12 + (k >> 1)] >> ((k & 1) * 4)) & 15) - 1;
  }
}

export interface ReplayCar { name: string; carId: string; paint: string; number: number; human: boolean }
export interface ReplayMeta { track: string | TrackDef; trackLength: number; cars: ReplayCar[]; title?: string; date?: number }
export interface ReplayEvent { t: number; e: SimEvent }
export type HighlightKind = 'start' | 'overtake' | 'contact' | 'fastest' | 'finish' | 'slide' | 'spin' | 'retire';
export interface Highlight { t: number; label: string; kind: HighlightKind; cars: number[]; score: number; duration: number }
const ENV_KEYS = ['timeOfDay', 'airTemp', 'trackTemp', 'wetness', 'rain', 'cloud', 'windX', 'windZ', 'rubber'] as const;
const EVENT_CAP = 30000, MINOR = new Set(['scrape', 'bottom', 'shift']);

export class Replay {
  readonly meta: ReplayMeta; readonly carCount: number; readonly hz: number; readonly maxBytes: number;
  readonly events: ReplayEvent[] = [];
  private chunks: Chunk[] = []; private used = 0; private lastT = -Infinity; private minor: Float64Array;
  private envT: number[] = []; private envV: number[] = [];
  // Two decoded frames. They only save work: what sample() returns never depends on what was read before.
  private A: Float32Array; private B: Float32Array; private ca: Chunk | null = null; private ia = -1; private cb: Chunk | null = null; private ib = -1; private spare: Chunk | null = null;
  constructor(meta: ReplayMeta, o: { hz?: number; maxBytes?: number } = {}) {
    this.meta = meta; this.carCount = meta.cars.length; this.hz = o.hz ?? 30; this.maxBytes = o.maxBytes ?? 60 * 1024 * 1024; this.minor = new Float64Array(this.carCount * 3).fill(-1); this.A = new Float32Array(this.carCount * S.SIZE); this.B = new Float32Array(this.carCount * S.SIZE);
  }
  get start() { return this.chunks.length ? this.chunks[0].t[0] : 0; }
  get end() { const c = this.chunks[this.chunks.length - 1]; return c ? c.t[c.n - 1] : 0; }
  get duration() { return this.end - this.start; }
  get bytes() { return this.used; }
  get frames() { let n = 0; for (const c of this.chunks) n += c.n; return n; }

  // ─── recording
  /** True when a frame is due. Ask before building snapshots. */
  wants(t: number): boolean { return t >= this.lastT + 1 / this.hz - 1e-6; }
  /** Stores all cars (carCount * Snap.SIZE floats from `at`). Ignored when no frame is due, unless forced (the last frame). */
  record(t: number, snaps: Float32Array, at = 0, force = false): void {
    if (!(force ? t > this.lastT : this.wants(t))) return;
    let c = this.chunks[this.chunks.length - 1]; if (!c || c.n === FRAMES || c.t.length < FRAMES) { c = makeChunk(this.carCount, FRAMES, this.hz); this.makeRoom(chunkBytes(c)); this.chunks.push(c); this.used += chunkBytes(c); }
    for (let i = 0; i < this.carCount; i++) pack(c, c.n * this.carCount + i, snaps, at + i * S.SIZE); c.t[c.n++] = t; this.lastT = t;
  }
  private makeRoom(add: number): void {
    while (this.chunks.length && this.used + add > this.maxBytes) {
      let best = -1; for (let i = 0; i < this.chunks.length; i++) if (this.chunks[i].hz >= MIN_HZ * 2 - 1 && (best < 0 || this.chunks[i].hz > this.chunks[best].hz)) best = i;
      if (best < 0) { this.used -= chunkBytes(this.chunks[0]); this.chunks.shift(); const t0 = this.start; let k = 0; while (k < this.events.length && this.events[k].t < t0) k++; this.events.splice(0, k); continue; }
      const c = this.chunks[best], n = Math.ceil(c.n / 2), d = makeChunk(this.carCount, n, c.hz / 2), w = this.carCount * REC; for (let i = 0; i < n; i++) { d.u8.set(c.u8.subarray(i * 2 * w, (i * 2 + 1) * w), i * w); d.t[i] = c.t[i * 2]; } d.n = n;
      this.used += chunkBytes(d) - chunkBytes(c); this.chunks[best] = d; this.ca = this.cb = null;
    }
  }
  /** Keeps an event. The object is stored: pass one that is not reused. */
  event(t: number, e: SimEvent): void {
    if (MINOR.has(e.type)) { if (this.events.length > EVENT_CAP * 0.7) return; const k = (e as { car: number }).car * 3 + (e.type === 'scrape' ? 0 : e.type === 'bottom' ? 1 : 2); if (e.type !== 'shift' && t - this.minor[k] < 0.1 && t >= this.minor[k]) return; this.minor[k] = t; }
    if (this.events.length >= EVENT_CAP) return; let i = this.events.length; while (i > 0 && this.events[i - 1].t > t) i--; this.events.splice(i, 0, { t, e });
  }
  /** Weather and light. Kept every 2 seconds at most. */
  environment(t: number, env: Environment): void { if (this.envT.length && t < this.envT[this.envT.length - 1] + 2) return; if (this.envT.length > 20000) return; this.envT.push(t); for (const k of ENV_KEYS) this.envV.push(env[k]); }

  // ─── reading
  private find(t: number): number { let lo = 0, hi = this.chunks.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.chunks[m].t[0] <= t) lo = m; else hi = m - 1; } return lo; }
  private load(slot: 0 | 1, c: Chunk, i: number): void {
    if (slot === 0 ? this.ca === c && this.ia === i : this.cb === c && this.ib === i) return;
    if (slot === 0 && this.cb === c && this.ib === i) { const x = this.A; this.A = this.B; this.B = x; this.spare = this.ca; const n = this.ia; this.ca = c; this.ia = i; this.cb = this.spare; this.ib = n; return; }
    const o = slot === 0 ? this.A : this.B; for (let k = 0; k < this.carCount; k++) unpack(c, i * this.carCount + k, o, k * S.SIZE); if (slot === 0) { this.ca = c; this.ia = i; } else { this.cb = c; this.ib = i; }
  }
  /** All cars at session time t, written as snapshots. Clamps to the recording. Does not allocate. */
  sample(t: number, out: Float32Array, at = 0): void {
    if (!this.chunks.length) return; t = clamp(t === t ? t : 0, this.start, this.end); const k = this.find(t), c = this.chunks[k]; let lo = 0, hi = c.n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c.t[m] <= t) lo = m; else hi = m - 1; }
    let d = c, j = lo + 1; if (j >= c.n) { if (k + 1 < this.chunks.length) { d = this.chunks[k + 1]; j = 0; } else j = lo; }
    this.load(0, c, lo); this.load(1, d, j); const A = this.A, B = this.B, h = d.t[j] - c.t[lo], u = h > 1e-9 ? clamp((t - c.t[lo]) / h, 0, 1) : 0;
    for (let i = 0; i < this.carCount; i++) {
      const a = i * S.SIZE, o = at + a; let far = 0; for (let q = 0; q < 3; q++) far += (B[a + q] - A[a + q] - ((A[a + 7 + q] + B[a + 7 + q]) / 2) * h) ** 2;
      if (far > 9 + 400 * h * h * h * h) { const src = u < 0.5 ? A : B; for (let q = 0; q < S.SIZE; q++) out[o + q] = src[a + q]; continue; } // picked up and put down elsewhere: cut, do not slide
      lerpSnapshot(A, B, u, out, this.meta.trackLength, a, a, o); if (h > 1e-9) hermite(A, B, a, a, u, h, out, o);
    }
  }
  envAt(t: number, out: Environment): Environment { const n = this.envT.length, W = ENV_KEYS.length; if (!n) return out; let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.envT[m] <= t) lo = m; else hi = m - 1; } const j = Math.min(n - 1, lo + 1), u = j > lo ? clamp((t - this.envT[lo]) / (this.envT[j] - this.envT[lo]), 0, 1) : 0; for (let k = 0; k < W; k++) out[ENV_KEYS[k]] = lerp(this.envV[lo * W + k], this.envV[j * W + k], u); return out; }
  /** Appends the events with t0 < t <= t1 to `out`. */
  eventsBetween(t0: number, t1: number, out: SimEvent[]): SimEvent[] { let lo = 0, hi = this.events.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.events[m].t <= t0) lo = m + 1; else hi = m; } for (; lo < this.events.length && this.events[lo].t <= t1; lo++) out.push(this.events[lo].e); return out; }

  // ─── file: 'CPRP', version, header, chunks, crc. Internal, see exportReplay / importReplay
  parts() { return { chunks: this.chunks, envT: this.envT, envV: this.envV }; }
  adopt(chunks: Chunk[], events: ReplayEvent[], envT: number[], envV: number[]): void { this.chunks = chunks; this.used = chunks.reduce((a, c) => a + chunkBytes(c), 0); this.events.length = 0; for (const e of events) this.events.push(e); this.envT = envT; this.envV = envV; this.lastT = this.end; }
}

// ─────────────────────────────  Highlights
const clock = (t: number) => { const m = Math.floor(t / 60), s = (t - m * 60).toFixed(3); return `${m}:${s.padStart(6, '0')}`; };
/** Finds the moments worth watching again. `t` is a little before the moment so playback can start there. */
export function findHighlights(r: Replay, max = 20): Highlight[] {
  const out: Highlight[] = [], C = r.meta.cars, n = r.carCount, nm = (i: number) => (C[i]?.human ? 'You' : C[i]?.name ?? `Car ${i + 1}`), hum = (...c: number[]) => (c.some(i => C[i]?.human) ? 3 : 0), snap = new Float32Array(n * S.SIZE), v = (you: boolean, a: string, b: string) => (you ? a : b);
  const add = (t: number, lead: number, kind: HighlightKind, label: string, cars: number[], score: number, duration = 8) => out.push({ t: Math.max(r.start, t - lead), label, kind, cars, score: score + hum(...cars), duration });
  const pit = new Array<number>(n).fill(-1e9), inPit = new Array<boolean>(n).fill(false), gone = new Array<boolean>(n).fill(false); let green = -1e9; const E = r.events, fin: { t: number; car: number; pos: number }[] = []; let best: { t: number; car: number; time: number } | null = null; const hits: { t: number; a: number; b: number | null; j: number }[] = [];
  for (let i = 0; i < E.length; i++) {
    const { t, e } = E[i];
    if (e.type === 'go') { green = t; add(t, 3, 'start', 'The start', [], 5, 14); }
    else if (e.type === 'pit') { inPit[e.car] = e.phase !== 'exit'; pit[e.car] = t; }
    else if (e.type === 'retire') { gone[e.car] = true; add(t, 6, 'retire', `${nm(e.car)} ${v(!!C[e.car]?.human, 'retire', 'retires')}: ${e.reason}`, [e.car], 4); }
    else if (e.type === 'lap' && e.valid && e.sessionBest) best = { t, car: e.car, time: e.time };
    else if (e.type === 'finish') fin.push({ t, car: e.car, pos: e.position });
    else if (e.type === 'hit') { const h = hits.find(q => t - q.t < 3 && ((q.a === e.car && q.b === e.other) || (q.a === e.other && q.b === e.car))); if (h) { h.j = Math.max(h.j, e.impulse); h.t = t; } else hits.push({ t, a: e.car, b: e.other, j: e.impulse }); }
    else if (e.type === 'position' && e.to < e.from && t > green + 12 && !inPit[e.car] && !gone[e.car]) {
      // Who lost that place at the same moment? It must be a car beside, not one in the pits or parked.
      let o = -1; for (let k = Math.max(0, i - 24); k < Math.min(E.length, i + 24); k++) { const q = E[k]; if (Math.abs(q.t - t) < 0.3 && q.e.type === 'position' && q.e.car !== e.car && q.e.to > q.e.from && q.e.from <= e.to) { o = q.e.car; if (q.e.from === e.to) break; } }
      if (o < 0 || inPit[o] || gone[o] || t - pit[o] < 4) continue; r.sample(t, snap); const a = e.car * S.SIZE, b = o * S.SIZE; if (Math.hypot(snap[a] - snap[b], snap[a + 2] - snap[b + 2]) > 30) continue; if (Math.hypot(snap[b + 7], snap[b + 9]) < 8) continue;
      add(t, 5, 'overtake', `${nm(e.car)} ${v(!!C[e.car]?.human, 'pass', 'passes')} ${C[o]?.human ? 'you' : nm(o)} for P${e.to}`, [e.car, o], 3 + (e.to === 1 ? 3 : e.to <= 3 ? 1 : 0));
    }
  }
  for (const h of hits) if (h.b !== null ? h.j > 1200 : h.j > 3500) add(h.t, 5, 'contact', h.b !== null ? `Contact: ${nm(h.a)} and ${C[h.b]?.human ? 'you' : nm(h.b)}` : `${nm(h.a)} ${v(!!C[h.a]?.human, 'hit', 'hits')} the barrier`, h.b !== null ? [h.a, h.b] : [h.a], 2 + Math.min(4, h.j / 3000));
  if (best) add(best.t, Math.min(best.time, 25), 'fastest', `Fastest lap: ${nm(best.car)}, ${clock(best.time)}`, [best.car], 5, Math.min(best.time, 25) + 2);
  fin.sort((a, b) => a.t - b.t); const close = (i: number) => i < fin.length && fin[i].t - fin[i - 1].t < 0.5 && fin[i].pos === fin[i - 1].pos + 1; if (fin.length) { const w = fin[0]; add(w.t, 8, 'finish', `${nm(w.car)} ${v(!!C[w.car]?.human, 'win', 'wins')}${close(1) ? ` by ${(fin[1].t - w.t).toFixed(3)} s from ${C[fin[1].car]?.human ? 'you' : nm(fin[1].car)}` : ''}`, close(1) ? [w.car, fin[1].car] : [w.car], close(1) ? 10 : 7, 12); }
  for (let i = 2; i < fin.length; i++) { const g = fin[i].t - fin[i - 1].t; if (close(i)) add(fin[i].t, 8, 'finish', `${g.toFixed(3)} s between ${nm(fin[i - 1].car)} and ${C[fin[i].car]?.human ? 'you' : nm(fin[i].car)} at the line`, [fin[i - 1].car, fin[i].car], 5 + (0.5 - g) * 4, 10); }
  // Slides: the angle between where the car points and where it goes
  const from = new Float64Array(n).fill(-1), peak = new Float64Array(n), slides: { t: number; car: number; deg: number }[] = [];
  for (let t = r.start; t <= r.end; t += 0.1) { r.sample(t, snap); for (let i = 0; i < n; i++) {
    const a = i * S.SIZE, vx = snap[a + 7], vz = snap[a + 9], sp = Math.hypot(vx, vz), x = snap[a + 3], y = snap[a + 4], z = snap[a + 5], w = snap[a + 6], fx = 1 - 2 * (y * y + z * z), fz = 2 * (x * z - w * y), deg = sp > 1 ? (Math.acos(clamp((fx * vx + fz * vz) / (sp * Math.hypot(fx, fz) || 1), -1, 1)) * 180) / Math.PI : 0;
    if (from[i] < 0) { if (deg > 14 && sp > 13) { from[i] = t; peak[i] = deg; } } else if (deg > 9 && sp > 5) peak[i] = Math.max(peak[i], deg); else { if (t - from[i] >= 0.5 && peak[i] > 18 && !hits.some(h => (h.a === i || h.b === i) && h.t > from[i] - 2 && h.t < t)) slides.push({ t: from[i], car: i, deg: peak[i] }); from[i] = -1; }
  } }
  slides.sort((a, b) => b.deg + hum(b.car) * 10 - a.deg - hum(a.car) * 10); for (const s of slides.slice(0, 5)) add(s.t, 3, s.deg > 100 ? 'spin' : 'slide', s.deg > 100 ? `${nm(s.car)} ${v(!!C[s.car]?.human, 'spin', 'spins')}` : `${nm(s.car)} ${v(!!C[s.car]?.human, 'catch', 'catches')} a ${Math.round(s.deg)}° slide`, [s.car], 2 + Math.min(3, s.deg / 25), 7);
  // The best ones, not two of the same moment, in order of time
  out.sort((a, b) => b.score - a.score || a.t - b.t); const keep: Highlight[] = [];
  for (const h of out) if (keep.length < max && !keep.some(k => Math.abs(k.t - h.t) < 3 && k.kind === h.kind && (h.kind === 'finish' ? h.cars.every(c => k.cars.includes(c)) : k.cars.some(c => h.cars.includes(c))))) keep.push(h); return keep.sort((a, b) => a.t - b.t);
}

// ─────────────────────────────  Playback
/** Drives a replay: time runs at any speed, backwards too. The app calls advance() once per frame and draws from `snaps`. */
export class ReplayPlayer implements ReplayControl {
  readonly replay: Replay; playing = true; speed = 1; focus = 0; camera: CameraMode = 'tv'; readonly highlights: Highlight[]; readonly snaps: Float32Array; private now: number; private fired: SimEvent[] = [];
  constructor(replay: Replay) { this.replay = replay; this.now = replay.start; this.snaps = new Float32Array(replay.carCount * S.SIZE); this.highlights = findHighlights(replay).map(h => ({ ...h, t: h.t - replay.start })); this.focus = Math.max(0, replay.meta.cars.findIndex(c => c.human)); replay.sample(this.now, this.snaps); }
  /** Seconds since the beginning of the recording. */
  get time() { return this.now - this.replay.start; } set time(t: number) { this.seek(t); }
  get duration() { return this.replay.duration; }
  /** Session time, for FrameInput.time. */
  get sessionTime() { return this.now; }
  seek(t: number): void { this.now = clamp(this.replay.start + (Number.isFinite(t) ? t : 0), this.replay.start, this.replay.end); this.fired.length = 0; this.replay.sample(this.now, this.snaps); }
  set(p: Partial<{ playing: boolean; speed: number; focus: number; camera: CameraMode }>): void { if (p.playing !== undefined) { this.playing = p.playing; if (p.playing && this.speed > 0 && this.now >= this.replay.end) this.seek(0); } if (p.speed !== undefined && Number.isFinite(p.speed)) this.speed = clamp(p.speed, -16, 16); if (p.focus !== undefined) this.focus = mod(Math.round(p.focus) || 0, this.replay.carCount); if (p.camera !== undefined) this.camera = p.camera; }
  /** Moves on by `dt` real seconds and returns the events passed on the way (none when running backwards or faster than 4x). The array is reused. */
  advance(dt: number): readonly SimEvent[] {
    this.fired.length = 0; if (this.playing && this.speed !== 0) { const a = this.now, b = clamp(a + dt * this.speed, this.replay.start, this.replay.end); this.now = b; if (this.speed > 0 && this.speed <= 4) this.replay.eventsBetween(a, b, this.fired); if (b === a || (this.speed > 0 ? b >= this.replay.end : b <= this.replay.start)) this.playing = false; }
    this.replay.sample(this.now, this.snaps); return this.fired;
  }
}

// ─────────────────────────────  Files
const FILE_MAX_RAW = 200 * 1024 * 1024;
/** Latest session time and longest recording a file may hold, s. Everything that walks through a replay by time counts on these. */
const FILE_MAX_TIME = 1e6, FILE_MAX_DURATION = 6 * 3600;
/** Neighbouring frames are nearly equal: store second differences of positions and first differences of the rest, sorted by byte, which packs far better. */
function planes(c: Chunk, cars: number): Uint8Array {
  const n = c.n, N = n * cars, out = new Uint8Array(N * REC); let p = 0;
  for (let k = 0; k < cars; k++) {
    for (let f = 0; f < 4; f++) for (let i = 0, a = 0, d = 0; i < n; i++) { const v = c.i32[(i * cars + k) * (REC / 4) + f], e = (v - a) | 0, x = (e - d) | 0; a = v; d = e; const z = (x << 1) ^ (x >> 31); out[p + i] = z; out[p + n + i] = z >> 8; out[p + 2 * n + i] = z >> 16; out[p + 3 * n + i] = z >> 24; if (i === n - 1) p += 4 * n; }
    for (let f = 0; f < 25; f++) { for (let i = 0, a = 0; i < n; i++) { const v = c.i16[(i * cars + k) * (REC / 2) + I16 + f], x = ((v - a) << 16) >> 16; a = v; const z = (x << 1) ^ (x >> 15); out[p + i] = z; out[p + n + i] = z >> 8; } p += 2 * n; }
    for (let f = U8; f < REC; f++) { for (let i = 0, a = 0; i < n; i++) { const v = c.u8[(i * cars + k) * REC + f]; out[p + i] = v - a; a = v; } p += n; }
  }
  return out;
}
function unplanes(b: Uint8Array, c: Chunk, cars: number): void {
  const n = c.n; let p = 0;
  for (let k = 0; k < cars; k++) {
    for (let f = 0; f < 4; f++) { for (let i = 0, a = 0, d = 0; i < n; i++) { const z = b[p + i] | (b[p + n + i] << 8) | (b[p + 2 * n + i] << 16) | (b[p + 3 * n + i] << 24), x = (z >>> 1) ^ -(z & 1); d = (d + x) | 0; a = (a + d) | 0; c.i32[(i * cars + k) * (REC / 4) + f] = a; } p += 4 * n; }
    for (let f = 0; f < 25; f++) { for (let i = 0, a = 0; i < n; i++) { const z = b[p + i] | (b[p + n + i] << 8), x = (z >>> 1) ^ -(z & 1); a = ((a + x) << 16) >> 16; c.i16[(i * cars + k) * (REC / 2) + I16 + f] = a; } p += 2 * n; }
    for (let f = U8; f < REC; f++) { for (let i = 0, a = 0; i < n; i++) { a = (a + b[p + i]) & 255; c.u8[(i * cars + k) * REC + f] = a; } p += n; }
  }
}
const canDeflate = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
async function pipe(b: Uint8Array, s: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const w = s.writable.getWriter(); w.write(b as Uint8Array<ArrayBuffer>).catch(() => {}); w.close().catch(() => {}); const r = s.readable.getReader(), parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > limit) { r.cancel().catch(() => {}); throw new CodecError('The replay file is damaged'); } parts.push(value); }
  const o = new Uint8Array(n); n = 0; for (const q of parts) { o.set(q, n); n += q.length; } return o;
}
export async function exportReplay(r: Replay): Promise<Uint8Array> {
  const { chunks, envT, envV } = r.parts(), pack = canDeflate(), head = new TextEncoder().encode(JSON.stringify({ meta: r.meta, hz: r.hz, packed: pack, chunks: chunks.map(c => [c.n, c.hz]), env: { t: envT, v: envV.map(x => Math.round(x * 1e4) / 1e4) }, events: r.events })), hz = pack ? await pipe(head, new CompressionStream('deflate-raw'), Infinity) : head;
  const parts: Uint8Array[] = [], u32 = (...v: number[]) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(i * 4, x)); parts.push(b); };
  parts.push(new Uint8Array([67, 80, 82, 80, 1, pack ? 1 : 0, 0, 0])); u32(head.length, hz.length); parts.push(hz);
  for (const c of chunks) { const raw = new Uint8Array(c.n * (8 + r.carCount * REC)); const dv = new DataView(raw.buffer); for (let i = 0; i < c.n; i++) dv.setFloat64(i * 8, c.t[i]); raw.set(planes(c, r.carCount), c.n * 8); const z = pack ? await pipe(raw, new CompressionStream('deflate-raw'), Infinity) : raw; u32(z.length); parts.push(z); }
  let n = 4; for (const p of parts) n += p.length; const out = new Uint8Array(n); n = 0; for (const p of parts) { out.set(p, n); n += p.length; } new DataView(out.buffer).setUint32(n, crc32(out, 0, n)); return out;
}
export const replayBlob = async (r: Replay): Promise<Blob> => new Blob([(await exportReplay(r)) as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' });
/** Reads a replay file. Every size is checked before memory is taken; throws CodecError on anything odd. */
export async function importReplay(src: Uint8Array | Blob): Promise<Replay> {
  const bad = (m = 'The replay file is damaged'): never => { throw new CodecError(m); };
  if (src instanceof Blob) { if (src.size > FILE_MAX_RAW) bad('The replay file is too large'); src = new Uint8Array(await src.arrayBuffer()); }
  const b = src, d = new DataView(b.buffer, b.byteOffset, b.length); if (b.length < 24 || b[0] !== 67 || b[1] !== 80 || b[2] !== 82 || b[3] !== 80) bad('That is not a replay file'); if (b[4] !== 1) bad('This replay was made by another version of the game'); if (b.length > FILE_MAX_RAW) bad('The replay file is too large');
  if (d.getUint32(b.length - 4) !== crc32(b, 0, b.length - 4)) bad(); const packed = b[5] === 1; if (packed && !canDeflate()) bad('This browser cannot open packed replays');
  const read = async (at: number, size: number, raw: number) => { if (at + size > b.length - 4) bad(); const z = b.subarray(at, at + size); let o: Uint8Array = z; if (packed) try { o = await pipe(z, new DecompressionStream('deflate-raw'), raw); } catch { bad(); } if (o.length !== raw) bad(); return o; };
  const hl = d.getUint32(8), hz = d.getUint32(12); if (hl > 24e6) bad(); let p = 16; let H: any; const hb = await read(p, hz, hl); p += hz; try { H = JSON.parse(new TextDecoder().decode(hb)); } catch { bad(); }
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v), cars = H?.meta?.cars; if (!Array.isArray(cars) || cars.length < 1 || cars.length > 64 || !Array.isArray(H.chunks) || H.chunks.length > 20000 || !num(H.meta.trackLength) || H.meta.trackLength <= 0 || !num(H.hz) || !(typeof H.meta.track === 'string' || (H.meta.track && typeof H.meta.track === 'object'))) bad();
  const txt = (v: unknown, m: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>\u202a-\u202e]/g, '').slice(0, m) : '');
  let where: string | TrackDef = ''; try { where = typeof H.meta.track === 'string' ? txt(H.meta.track, 120) : sanitizeTrack(H.meta.track); } catch { bad(); }
  const meta: ReplayMeta = { track: where, trackLength: H.meta.trackLength, cars: cars.map((c: any) => ({ name: txt(c?.name, 40) || 'Driver', carId: txt(c?.carId, 80), paint: /^#[0-9a-f]{6}$/i.test(c?.paint) ? c.paint : '#808080', number: num(c?.number) ? clamp(Math.round(c.number), 0, 999) : 0, human: c?.human === true })) }; if (H.meta.title) meta.title = txt(H.meta.title, 80); if (num(H.meta.date)) meta.date = H.meta.date;
  const n = cars.length, R = new Replay(meta, { hz: clamp(H.hz, 5, 60) }), chunks: Chunk[] = []; let total = 0, last = -Infinity;
  for (const c of H.chunks) { if (!Array.isArray(c) || !Number.isInteger(c[0]) || c[0] < 1 || c[0] > FRAMES || !num(c[1])) bad(); total += c[0] * (8 + n * REC); if (total > FILE_MAX_RAW) bad('The replay file is too large'); }
  for (const [cn, chz] of H.chunks as [number, number][]) {
    if (p + 4 > b.length - 4) bad(); const z = d.getUint32(p); p += 4; const raw = await read(p, z, cn * (8 + n * REC)); p += z; const c = makeChunk(n, cn, chz), dv = new DataView(raw.buffer, raw.byteOffset, raw.length); c.n = cn;
    for (let i = 0; i < cn; i++) { const t = dv.getFloat64(i * 8); if (!(t > last) || t < 0 || t > FILE_MAX_TIME) bad(); c.t[i] = last = t; } unplanes(raw.subarray(cn * 8), c, n); chunks.push(c);
  }
  if (!chunks.length || last - chunks[0].t[0] > FILE_MAX_DURATION) bad(); const ev: ReplayEvent[] = [];
  if (Array.isArray(H.events)) for (const q of H.events.slice(0, EVENT_CAP)) { const e = cleanEvent(q?.e, n, txt); if (e && num(q?.t) && (ev.length === 0 || q.t >= ev[ev.length - 1].t)) ev.push({ t: q.t, e }); }
  const eT: number[] = Array.isArray(H.env?.t) ? H.env.t : [], eV: number[] = Array.isArray(H.env?.v) ? H.env.v : [], envOk = eT.length <= 20001 && eV.length === eT.length * ENV_KEYS.length && eT.every(num) && eV.every(num) && eT.every((t, i) => i === 0 || t > eT[i - 1]); R.adopt(chunks, ev, envOk ? eT : [], envOk ? eV : []); return R;
}
/** What each event holds: a car, a car or null, a number, a number or null, true or false, text, or one of a few words. '?' = may be missing. */
type FieldRule = 'car' | 'car0' | 'num' | 'num0' | 'bool' | 'text' | readonly string[];
const AT = { x: 'num', y: 'num', z: 'num' } as const, EVENT_FIELDS: Record<SimEvent['type'], Record<string, FieldRule>> = {
  hit: { car: 'car', other: 'car0', impulse: 'num', ...AT, nx: 'num', nz: 'num', 'wall?': ['armco', 'tyres', 'concrete', 'fence'] }, scrape: { car: 'car', strength: 'num', ...AT }, bottom: { car: 'car', strength: 'num', ...AT }, shift: { car: 'car', gear: 'num' },
  lights: { count: 'num' }, go: {}, sector: { car: 'car', sector: 'num', time: 'num', delta: 'num0' }, lap: { car: 'car', lap: 'num', time: 'num', valid: 'bool', personalBest: 'bool', sessionBest: 'bool' }, offtrack: { car: 'car', on: 'bool' }, position: { car: 'car', from: 'num', to: 'num' },
  penalty: { car: 'car', seconds: 'num', reason: 'text' }, flag: { flag: ['green', 'yellow', 'blue', 'white', 'chequered'], car: 'car0', sector: 'num0' }, pit: { car: 'car', phase: ['enter', 'box', 'leave', 'exit'] }, finish: { car: 'car', position: 'num', time: 'num' }, retire: { car: 'car', reason: 'text' },
};
/** A copy with the known fields only, or null when one of them is not what it should be. */
function cleanEvent(v: unknown, cars: number, txt: (v: unknown, m: number) => string): SimEvent | null {
  const e = v as Record<string, unknown> | null; if (!e || typeof e !== 'object' || typeof e.type !== 'string' || !Object.hasOwn(EVENT_FIELDS, e.type)) return null; const out: Record<string, unknown> = { type: e.type };
  for (const [key, rule] of Object.entries(EVENT_FIELDS[e.type as SimEvent['type']])) {
    const opt = key.endsWith('?'), k = opt ? key.slice(0, -1) : key, x = Object.hasOwn(e, k) ? e[k] : undefined; if (x === undefined && opt) continue; const nr = typeof x === 'number' && Number.isFinite(x), car = nr && Number.isInteger(x) && (x as number) >= 0 && (x as number) < cars;
    if (typeof rule !== 'string' ? !rule.includes(x as string) : rule === 'car' ? !car : rule === 'car0' ? !car && x !== null : rule === 'num' ? !nr : rule === 'num0' ? !nr && x !== null : rule === 'bool' ? typeof x !== 'boolean' : typeof x !== 'string') return null; out[k] = rule === 'text' ? txt(x, 120) : x;
  } return out as unknown as SimEvent;
}
