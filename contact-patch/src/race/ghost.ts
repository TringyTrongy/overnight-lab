// Ghosts: one lap of one car, sampled at 30 Hz of lap time, kept as small integers in track coordinates.
import { clamp, lerp, loopDelta, mod, TAU } from '../core/math';
import { lerpSnapshot, makeSnapshot } from '../core/snapshot';
import { Snap, type LapRecord } from '../core/types';
import type { TrackModel } from '../track/model';
import { CodecError, IntModel, RangeDecoder, RangeEncoder, type Coder } from './codec';

export const GHOST_HZ = 30;
/** Longest lap a ghost holds: 15 minutes. */
export const GHOST_MAX_FRAMES = 15 * 60 * GHOST_HZ + 2;
export interface GhostMeta { trackId: string; carId: string; driver: string; time: number; sectors: number[]; valid: boolean; date: number; paint?: string; number?: number }
/** Quantised lap. Frame i is at lap time min(i / hz, meta.time). */
export interface Ghost { meta: GhostMeta; hz: number; n: number; trackLength: number; data: Int32Array }

// Channel table. `half` channels are stored at every second frame (15 Hz) and interpolated.
interface Ch { step: number; lo: number; hi: number; half: boolean }
const ch = (step: number, min: number, max: number, half = false): Ch => ({ step, lo: Math.round(min / step), hi: Math.round(max / step), half });
export const GH = { S: 0, LAT: 1, H: 2, QA: 3, QB: 4, QC: 5, QI: 6, RPM: 7, GEAR: 8, THR: 9, BRK: 10, STEER: 11, LIM: 12, BOOST: 13, DMG: 14, SURF: 15, TRAVEL: 19, WSTEER: 23, OMEGA: 25, SLIP: 29, SLIDE: 33, COUNT: 37 } as const;
const four = (c: Ch) => [c, c, c, c];
const CH: Ch[] = [
  ch(0.004, -1000, 60000), ch(0.004, -400, 400), ch(0.004, -400, 400),
  ch(1 / 8192, -0.75, 0.75), ch(1 / 8192, -0.75, 0.75), ch(1 / 8192, -0.75, 0.75), ch(1, 0, 3),
  ch(25, 0, 25000), ch(1, -1, 12), ch(1 / 50, 0, 1), ch(1 / 50, 0, 1), ch(1 / 200, -1.5, 1.5), ch(1, 0, 1), ch(1 / 16, 0, 2), ch(1 / 50, 0, 1),
  ...four(ch(1, -1, 9)),
  ...four(ch(0.002, -0.5, 0.5, true)), ch(0.004, -1.2, 1.2, true), ch(0.004, -1.2, 1.2, true),
  ...four(ch(0.5, -500, 500, true)), ...four(ch(1 / 8, 0, 6, true)), ...four(ch(0.5, 0, 40, true)),
];
const C = GH.COUNT, S = Snap;

// ─── track coordinates without the ground lookups of TrackModel.pointAt
function planar(t: TrackModel, s: number, lat: number, o: { x: number; z: number }): void {
  const q = mod(s, t.length) / t.ds, i = Math.floor(q) % t.n, u = q - Math.floor(q), k = (i + 1) % t.n; let tx = lerp(t.tx[i], t.tx[k], u), tz = lerp(t.tz[i], t.tz[k], u); const l = Math.hypot(tx, tz); tx /= l; tz /= l;
  o.x = lerp(t.x[i], t.x[k], u) - tz * lat; o.z = lerp(t.z[i], t.z[k], u) + tx * lat;
}
const pp = { x: 0, z: 0 }, pq = { x: 0, z: 0 };
/** Exact inverse of `planar`: starts at the projection and corrects it with Newton steps until under a tenth of a millimetre. */
function locate(t: TrackModel, x: number, z: number, hint: number, o: { s: number; lat: number }): number {
  const h = t.project(x, z, hint, o); let bs = o.s, bl = o.lat, be = Infinity;
  for (let k = 0; k < 8; k++) {
    planar(t, o.s, o.lat, pp); const ex = x - pp.x, ez = z - pp.z, e = Math.hypot(ex, ez); if (e < be) { be = e; bs = o.s; bl = o.lat; } if (e < 1e-4) break;
    const d = 0.02; planar(t, o.s + d, o.lat, pq); const ax = (pq.x - pp.x) / d, az = (pq.z - pp.z) / d; planar(t, o.s, o.lat + 1, pq); const bx = pq.x - pp.x, bz = pq.z - pp.z, det = ax * bz - az * bx; if (Math.abs(det) < 0.02) break;
    o.s = mod(o.s + clamp((ex * bz - ez * bx) / det, -2, 2), t.length); o.lat += clamp((ax * ez - az * ex) / det, -2, 2);
  }
  o.s = bs; o.lat = bl; return h;
}

const put = (d: Int32Array, at: number, c: number, v: number) => { const k = CH[c]; d[at + c] = clamp(Math.round((Number.isFinite(v) ? v : 0) / k.step), k.lo, k.hi); };
/** Packs `n` snapshots (30 Hz of lap time, the last one at the end of the lap) into a ghost. */
export function quantiseGhost(frames: Float32Array, n: number, track: TrackModel, meta: GhostMeta, hz = GHOST_HZ): Ghost {
  if (n < 2 || n > GHOST_MAX_FRAMES) throw new Error('A ghost needs a lap between 2 frames and 15 minutes');
  const d = new Int32Array(n * C), L = track.length, o = { s: 0, lat: 0 }; let hint = -1, un = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const a = i * S.SIZE, at = i * C; hint = locate(track, frames[a], frames[a + 2], hint, o);
    if (i === 0) un = o.s > L / 2 ? o.s - L : o.s; else un += loopDelta(prev, o.s, L); prev = o.s;
    put(d, at, GH.S, un); put(d, at, GH.LAT, o.lat); put(d, at, GH.H, frames[a + 1] - track.centreHeight(d[at] * CH[0].step));
    let bi = 0; for (let k = 1; k < 4; k++) if (Math.abs(frames[a + 3 + k]) > Math.abs(frames[a + 3 + bi])) bi = k;
    const sg = frames[a + 3 + bi] < 0 ? -1 : 1; for (let k = 0, j = 0; k < 4; k++) if (k !== bi) put(d, at, GH.QA + j++, frames[a + 3 + k] * sg);
    d[at + GH.QI] = bi;
    put(d, at, GH.RPM, frames[a + S.RPM]); put(d, at, GH.GEAR, frames[a + S.GEAR]); put(d, at, GH.THR, frames[a + S.THROTTLE]); put(d, at, GH.BRK, frames[a + S.BRAKE]); put(d, at, GH.STEER, frames[a + S.STEER]);
    put(d, at, GH.LIM, frames[a + S.LIMITER]); put(d, at, GH.BOOST, frames[a + S.BOOST]); put(d, at, GH.DMG, frames[a + S.DAMAGE]);
    for (let w = 0; w < 4; w++) {
      const b = a + S.WHEELS + w * S.WHEEL_STRIDE; put(d, at, GH.SURF + w, frames[b + S.W_SURFACE]); put(d, at, GH.TRAVEL + w, frames[b + S.W_TRAVEL]); if (w < 2) put(d, at, GH.WSTEER + w, frames[b + S.W_STEER]);
      put(d, at, GH.OMEGA + w, frames[b + S.W_OMEGA]); put(d, at, GH.SLIP + w, frames[b + S.W_SLIP]); put(d, at, GH.SLIDE + w, frames[b + S.W_SLIDE]);
    }
  }
  fillHalf(d, n); return { meta: cleanMeta(meta), hz, n, trackLength: L, data: d };
}
/** Odd frames of half-rate channels are always the mean of their neighbours, so a ghost is identical before and after packing. */
function fillHalf(d: Int32Array, n: number) { for (let c = 0; c < C; c++) if (CH[c].half) for (let i = 1; i < n; i += 2) d[i * C + c] = i + 1 < n ? Math.round((d[(i - 1) * C + c] + d[(i + 1) * C + c]) / 2) : d[(i - 1) * C + c]; }

const cleanText = (v: unknown, max: number, dflt: string) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, max) : '') || dflt;
const num = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : dflt);
export function cleanMeta(m: Partial<GhostMeta>): GhostMeta {
  const o: GhostMeta = { trackId: cleanText(m.trackId, 80, 'unknown'), carId: cleanText(m.carId, 80, 'unknown'), driver: cleanText(m.driver, 32, 'Driver'), time: num(m.time, 0.1, 900, 0.1), sectors: Array.isArray(m.sectors) ? m.sectors.slice(0, 3).map(v => num(v, 0, 900, 0)) : [], valid: m.valid !== false, date: num(m.date, 0, 8.64e15, 0) };
  if (typeof m.paint === 'string' && /^#[0-9a-f]{6}$/i.test(m.paint)) o.paint = m.paint; if (typeof m.number === 'number') o.number = Math.round(num(m.number, 0, 999, 0)); return o;
}
export const ghostToRecord = (g: Ghost, id: string): LapRecord => ({ id, trackId: g.meta.trackId, carId: g.meta.carId, driver: g.meta.driver, time: g.meta.time, sectors: [...g.meta.sectors], valid: g.meta.valid, date: g.meta.date });

// ─── binary form: u16 meta length, meta JSON, u8 hz, u16 n, f32 track length, order table, range-coded channels
const predict = (d: Int32Array, i: number, st: number, c: number, o: number): number => {
  const k = i * C + c, w = st * C, j = i / st; if (j === 0 || o === 0) return 0; const a = d[k - w]; if (j === 1 || o === 1) return a; const b = d[k - 2 * w]; if (j === 2 || o === 2) return 2 * a - b; return 3 * a - 3 * b + d[k - 3 * w];
};
/** Wheels run alike: what is left over after prediction is close to the leftover of the wheel before, so it is coded against that. */
const refOf = (c: number) => ((c > GH.OMEGA && c < GH.OMEGA + 4) || c === GH.WSTEER + 1 ? c - 1 : -1);
export function encodeGhost(g: Ghost): Uint8Array {
  const { n, data: d } = g, meta = new TextEncoder().encode(JSON.stringify(cleanMeta(g.meta))), e = new RangeEncoder(n * 12 + 256), c: Coder = { e, d: null }, orders = new Uint8Array(C), res = new Int32Array(n), last = new Int32Array(n);
  for (let k = 0; k < C; k++) {
    const st = CH[k].half ? 2 : 1, ref = refOf(k); let best = 0, bc = Infinity;
    for (let o = 0; o < 4; o++) for (let r = 0; r < (ref >= 0 ? 2 : 1); r++) { let cost = 0; for (let i = 0; i < n; i += st) cost += Math.log2(1 + 2 * Math.abs(d[i * C + k] - predict(d, i, st, k, o) - (r ? last[i] : 0))); if (cost < bc) { bc = cost; best = o + 4 * r; } }
    orders[k] = best; const m = new IntModel(), o = best & 3, r = best >> 2;
    for (let i = 0; i < n; i += st) { res[i] = d[i * C + k] - predict(d, i, st, k, o); m.run(c, clamp(res[i] - (r ? last[i] : 0), -0x3fffffff, 0x3fffffff)); }
    last.set(res);
  }
  const body = e.finish(), o = new Uint8Array(2 + meta.length + 7 + C + body.length), v = new DataView(o.buffer); let p = 0;
  v.setUint16(p, meta.length); p += 2; o.set(meta, p); p += meta.length; v.setUint8(p, g.hz); v.setUint16(p + 1, n); v.setFloat32(p + 3, g.trackLength); p += 7; o.set(orders, p); p += C; o.set(body, p); return o;
}
export function decodeGhost(b: Uint8Array): Ghost {
  const bad = (): never => { throw new CodecError('The ghost is damaged'); };
  if (b.length < 2 + 2 + 7 + C) bad(); const v = new DataView(b.buffer, b.byteOffset, b.length), ml = v.getUint16(0); if (ml > 2048 || b.length < 2 + ml + 7 + C) bad();
  let raw: unknown; try { raw = JSON.parse(new TextDecoder().decode(b.subarray(2, 2 + ml))); } catch { bad(); } if (!raw || typeof raw !== 'object') bad();
  const meta = cleanMeta(raw as Partial<GhostMeta>); let p = 2 + ml; const hz = v.getUint8(p), n = v.getUint16(p + 1), trackLength = v.getFloat32(p + 3); p += 7;
  if (hz < 5 || hz > 60 || n < 2 || n > GHOST_MAX_FRAMES || !(trackLength > 50 && trackLength < 60000)) bad();
  // The frames must be what a lap of that time needs, so the length cannot be inflated
  if (Math.abs(ghostFrames(meta.time, hz) - n) > 1) bad();
  // 1 bit of code never yields more than a few hundred values here: refuse sizes the data cannot back
  if ((b.length - p - C) * 400 < n) bad();
  const orders = b.subarray(p, p + C); p += C; for (const o of orders) if (o > 7) bad();
  const d = new Int32Array(n * C), c: Coder = { e: null, d: new RangeDecoder(b, p) }, res = new Int32Array(n), last = new Int32Array(n);
  for (let k = 0; k < C; k++) {
    const { half, lo, hi } = CH[k], st = half ? 2 : 1, o = orders[k] & 3, r = orders[k] >> 2, m = new IntModel();
    for (let i = 0; i < n; i += st) { const q = predict(d, i, st, k, o), x = clamp(m.run(c, 0) + (r ? last[i] : 0) + q, lo, hi); d[i * C + k] = x; res[i] = x - q; }
    last.set(res);
  }
  fillHalf(d, n); return { meta, hz, n, trackLength, data: d };
}
/** Frames of a lap: one every 1/hz from 0, plus one at the finish line. */
export const ghostFrames = (time: number, hz = GHOST_HZ) => Math.ceil(time * hz - 1e-6) + 1;

/** Records the car it is fed. Works at any call rate; frames land exactly on the 30 Hz grid of lap time. */
export class GhostRecorder {
  readonly hz: number; private buf = new Float32Array(GHOST_HZ * 60 * S.SIZE); private n = 0; private start = NaN; private loop: number;
  private last = makeSnapshot(); private lastT = NaN; private prev = makeSnapshot(); private prevT = NaN; private full = false;
  constructor(trackLength: number, hz = GHOST_HZ) { this.loop = trackLength; this.hz = hz; }
  get recording() { return !Number.isNaN(this.start); }
  /** Forget everything (car reset, new session). */
  cancel(): void { this.start = NaN; this.n = 0; this.lastT = NaN; this.prevT = NaN; }
  /** Session time and the car's snapshot. Call every physics step or every frame. */
  push(time: number, snap: Float32Array, at = 0): void {
    if (time <= this.lastT) return;
    const t = this.prev; this.prev = this.last; this.prevT = this.lastT; this.last = t; for (let k = 0; k < S.SIZE; k++) t[k] = snap[at + k]; this.lastT = time; this.emit();
  }
  /** The car crossed the line at `time`, which may lie slightly before the last push. Ends the lap being recorded and starts the next. Returns the snapshots of the finished lap (valid until the next call), or null. */
  line(time: number): { frames: Float32Array; n: number } | null {
    let out: { frames: Float32Array; n: number } | null = null;
    if (this.recording && !this.full && time > this.start) { while (this.n > 0 && this.start + (this.n - 1) / this.hz >= time - 1e-6 / this.hz) this.n--; if (this.write(time)) out = { frames: this.buf.slice(0, this.n * S.SIZE), n: this.n }; }
    this.n = 0; this.full = false; this.start = time; this.emit(); return out;
  }
  private emit(): void { if (!this.recording) return; while (!this.full) { const t = this.start + this.n / this.hz; if (t > this.lastT || Number.isNaN(this.lastT)) return; this.write(t); } }
  private write(t: number): boolean {
    if (this.n >= GHOST_MAX_FRAMES) { this.full = true; return false; }
    if ((this.n + 1) * S.SIZE > this.buf.length) { const b = new Float32Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
    const u = Number.isNaN(this.prevT) ? 1 : clamp((t - this.prevT) / (this.lastT - this.prevT), 0, 1); lerpSnapshot(this.prev, this.last, u, this.buf, this.loop, 0, 0, this.n * S.SIZE); this.n++; return true;
  }
}

/** Plays a ghost. Keyframes are unpacked once; sample() does not allocate. */
export class GhostPlayer {
  readonly ghost: Ghost; readonly time: number; private f: Float32Array; private loop: number;
  constructor(ghost: Ghost, track: TrackModel) {
    this.ghost = ghost; this.time = ghost.meta.time; this.loop = track.length; const { n, data: d, hz } = ghost, f = (this.f = new Float32Array(n * S.SIZE)), o = { x: 0, z: 0 }, M = TAU * 64;
    // A ghost from a slightly different version of the circuit is stretched to fit
    const k = track.length / ghost.trackLength, g = (i: number, c: number) => d[i * C + c] * CH[c].step;
    for (let i = 0; i < n; i++) {
      const a = i * S.SIZE, s = g(i, GH.S) * (Math.abs(k - 1) < 1e-4 ? 1 : k), lat = g(i, GH.LAT); planar(track, s, lat, o); f[a] = o.x; f[a + 1] = track.centreHeight(s) + g(i, GH.H); f[a + 2] = o.z;
      const qi = d[i * C + GH.QI]; let q = 0; for (let c = 0, j = 0; c < 4; c++) if (c !== qi) { const v = g(i, GH.QA + j++); f[a + 3 + c] = v; q += v * v; } f[a + 3 + qi] = Math.sqrt(Math.max(1e-6, 1 - q)); const l = Math.hypot(f[a + 3], f[a + 4], f[a + 5], f[a + 6]); for (let c = 3; c < 7; c++) f[a + c] /= l;
      f[a + S.RPM] = g(i, GH.RPM); f[a + S.GEAR] = g(i, GH.GEAR); f[a + S.THROTTLE] = g(i, GH.THR); f[a + S.BRAKE] = g(i, GH.BRK); f[a + S.STEER] = g(i, GH.STEER); f[a + S.LIMITER] = g(i, GH.LIM); f[a + S.BOOST] = g(i, GH.BOOST); f[a + S.DAMAGE] = g(i, GH.DMG); f[a + S.S] = mod(s, track.length); f[a + S.LAT] = lat;
      for (let w = 0; w < 4; w++) {
        const b = a + S.WHEELS + w * S.WHEEL_STRIDE, sf = g(i, GH.SURF + w), om = g(i, GH.OMEGA + w); f[b + S.W_TRAVEL] = g(i, GH.TRAVEL + w); f[b + S.W_STEER] = w < 2 ? g(i, GH.WSTEER + w) : 0; f[b + S.W_SLIP] = g(i, GH.SLIP + w); f[b + S.W_SLIDE] = g(i, GH.SLIDE + w); f[b + S.W_SURFACE] = sf; f[b + S.W_LOAD] = sf < 0 ? 0 : 3200; f[b + S.W_OMEGA] = om;
        // Wheel angle: the sum of wheel speed, since only the speed is stored
        f[b + S.W_SPIN] = i === 0 ? 0 : (f[b - S.SIZE + S.W_SPIN] + (om + f[b - S.SIZE + S.W_OMEGA]) * 0.5 * (this.at(i) - this.at(i - 1))) % M;
      }
    }
    for (let i = 0; i < n; i++) { // velocity from position; the short step at the finish line is too noisy to use
      const p = i === n - 1 && n > 2 && this.at(i) - this.at(i - 1) < 0.4 / hz ? i - 2 : Math.max(0, i - 1), q = Math.min(n - 1, i + 1), h0 = this.at(i) - this.at(p), h1 = this.at(q) - this.at(i);
      for (let c = 0; c < 3; c++) { const x = f[i * S.SIZE + c], a = h0 > 0.4 / hz ? (x - f[p * S.SIZE + c]) / h0 : NaN, b = h1 > 0.4 / hz ? (f[q * S.SIZE + c] - x) / h1 : NaN; f[i * S.SIZE + 7 + c] = Number.isNaN(a) ? (Number.isNaN(b) ? 0 : b) : Number.isNaN(b) ? a : (a * h1 + b * h0) / (h0 + h1); }
    }
  }
  private at(i: number) { return Math.min(i / this.ghost.hz, this.time); }
  /** State of the ghost `t` seconds into its lap. Clamps at both ends; with `loopLap` it starts over. */
  sample(t: number, out: Float32Array, o = 0, loopLap = false): void {
    if (loopLap) t = mod(t, this.time); t = clamp(Number.isFinite(t) ? t : 0, 0, this.time); const n = this.ghost.n; let i = Math.min(n - 2, Math.floor(t * this.ghost.hz)); const t0 = this.at(i), h = Math.max(1e-6, this.at(i + 1) - t0), u = clamp((t - t0) / h, 0, 1), a = i * S.SIZE;
    lerpSnapshot(this.f, this.f, u, out, this.loop, a, a + S.SIZE, o); hermite(this.f, this.f, a, a + S.SIZE, u, h, out, o);
  }
}
/** Cubic position and matching velocity between two snapshots, from their positions and velocities. */
export function hermite(A: Float32Array, B: Float32Array, a: number, b: number, u: number, h: number, out: Float32Array, o: number): void {
  const u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = (u3 - 2 * u2 + u) * h, h01 = 3 * u2 - 2 * u3, h11 = (u3 - u2) * h, d = (6 * u2 - 6 * u) / h, d0 = 3 * u2 - 4 * u + 1, d1 = 3 * u2 - 2 * u;
  for (let c = 0; c < 3; c++) { const p0 = A[a + c], p1 = B[b + c], v0 = A[a + 7 + c], v1 = B[b + 7 + c]; out[o + c] = h00 * p0 + h10 * v0 + h01 * p1 + h11 * v1; out[o + 7 + c] = d * (p0 - p1) + d0 * v0 + d1 * v1; }
}
