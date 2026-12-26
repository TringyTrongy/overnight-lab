// The racing line: where to put the car, and how fast.
// 1. Minimum curvature inside the road, as a sequence of banded least-squares problems.
// 2. Minimum lap time (mintime.ts), first on a coarse grid where big moves are cheap, then on the final one.
import { clamp, G, loopDelta, mod, smoothstep } from '../core/math';
import type { CarSetup, CarSpec, RacingLine, TrackDef } from '../core/types';
import type { TrackModel } from '../track/model';
import { periodicSpline } from '../track/spline';
import { BoxQP, CyclicBand } from './banded';
import { buildEnvelope, envAt, envV, pointMassEnvelope, type Envelope, type EnvelopeConditions } from './ggv';
import { LapSim, PathGrid } from './lapsim';
import { minimiseTime } from './mintime';

/** Bump when the solver changes enough that stored lines should be made again. */
export const LINE_VERSION = 2;

export interface LineBounds { lo: Float64Array; hi: Float64Array }
export interface LineOptions extends EnvelopeConditions {
  /** Target spacing of the samples, m. Default 3. */
  ds?: number;
  /** Room kept between the car's side and the edge it may use, m. Default 0.35. */
  margin?: number;
  /** Share of flat and ripple kerbs the car may use, 0..1. Default 0.2. */
  kerbs?: number;
  /** 'time' (default) or stop after the 'curvature' stage. */
  goal?: 'time' | 'curvature';
  /** Upper limit on optimiser steps per stage. Default 30. */
  maxIterations?: number;
  /** Stop when a step promises less than this many seconds. Default 0.003. */
  tolerance?: number;
  /** Use this envelope instead of building one from the car. */
  envelope?: Envelope;
  /** Narrower limits, for example to keep the line on one side of the road. Called with the default limits; edit them in place. */
  shape?: (bounds: LineBounds, path: PathGrid) => void;
  /** Start from this line instead of the minimum curvature one. */
  from?: RacingLine;
  /** Called now and then with 0..1 and the best lap time so far. Throw to stop. */
  onProgress?: (done: number, lapTime: number) => void;
  /** Filled with the lap time after every accepted step. */
  history?: { stage: 'curvature' | 'coarse' | 'fine'; lapTime: number }[];
}

export const nodesFor = (track: TrackModel, ds = 3): number => Math.max(48, Math.round(track.length / ds));

/** Limits for the car's centre: road half-width less half a car, plus some kerb. */
export function lineBounds(track: TrackModel, n: number, carWidth: number, margin = 0.35, kerbs = 0.2): LineBounds {
  const lo = new Float64Array(n), hi = new Float64Array(n), ds = track.length / n, room = carWidth / 2 + margin;
  for (let i = 0; i < n; i++) {
    const s = i * ds, kl = track.kerbAt(s, 'L'), kr = track.kerbAt(s, 'R'), c = track.interp(track.curvature, s);
    let l = -track.interp(track.wl, s) + room - (kl.type === 'sausage' ? 0 : kl.width * kerbs), h = track.interp(track.wr, s) - room + (kr.type === 'sausage' ? 0 : kr.width * kerbs);
    // Never near the centre of curvature, where track coordinates fold over
    if (c > 1e-4) l = Math.max(l, -0.7 / c); else if (c < -1e-4) h = Math.min(h, -0.7 / c);
    lo[i] = l; hi[i] = h;
  }
  // A car cannot follow a step: kerbs and changes of width open up gradually
  const st = 0.06 * ds; for (let r = 0; r < 2; r++) { for (let i = 0; i < n; i++) { const p = i === 0 ? n - 1 : i - 1; lo[i] = Math.max(lo[i], lo[p] - st); hi[i] = Math.min(hi[i], hi[p] + st); } for (let i = n - 1; i >= 0; i--) { const q = i + 1 === n ? 0 : i + 1; lo[i] = Math.max(lo[i], lo[q] - st); hi[i] = Math.min(hi[i], hi[q] + st); } }
  for (let i = 0; i < n; i++) if (hi[i] - lo[i] < 0.2) { const m = (lo[i] + hi[i]) / 2; lo[i] = m - 0.1; hi[i] = m + 0.1; }
  return { lo, hi };
}

/** Weight (s m^3) on the square of curvature change along the lap. Costs about 0.02 s on a 110 s lap and keeps the steering from twitching. */
const SMOOTH = 60;

class Solver {
  readonly path: PathGrid; readonly sim: LapSim; readonly n: number; readonly H: CyclicBand; readonly qp: BoxQP; readonly J: Float64Array;
  e: Float64Array; private readonly g: Float64Array; private readonly lo: Float64Array; private readonly hi: Float64Array; private readonly t: Float64Array; private readonly row = new Float64Array(4);
  constructor(track: TrackModel, n: number, env: Envelope) { this.n = n; this.path = new PathGrid(track, n); this.sim = new LapSim(this.path, env); this.H = new CyclicBand(n, 3); this.qp = new BoxQP(n); this.J = new Float64Array(3 * n); this.e = new Float64Array(n); this.g = new Float64Array(n); this.lo = new Float64Array(n); this.hi = new Float64Array(n); this.t = new Float64Array(n); }

  /** Gauss-Newton on the integral of curvature squared. Each round linearises curvature about the last path. */
  minCurvature(b: LineBounds, rounds = 6): void {
    const { n, path, H, g, lo, hi, J, qp } = this, h = path.ds, d = new Float64Array(n);
    for (let r = 0; r < rounds; r++) {
      path.set(this.e); path.jacobian(J); H.a.fill(0); g.fill(0); const tiny = 1e-12 * h;
      for (let i = 0; i < n; i++) { const p = i === 0 ? n - 1 : i - 1, q = i + 1 === n ? 0 : i + 1, k = path.k[i]; this.row[0] = J[3 * i]; this.row[1] = J[3 * i + 1]; this.row[2] = J[3 * i + 2]; H.addRow(p, this.row, 3, 2 * h); g[p] += 2 * h * k * J[3 * i]; g[i] += 2 * h * k * J[3 * i + 1]; g[q] += 2 * h * k * J[3 * i + 2]; H.a[4 * i] += tiny; lo[i] = b.lo[i] - this.e[i]; hi[i] = b.hi[i] - this.e[i]; }
      d.fill(0); qp.solve(H, g, lo, hi, d, 1e-7); let move = 0; for (let i = 0; i < n; i++) { this.e[i] = clamp(this.e[i] + d[i], b.lo[i], b.hi[i]); move = Math.max(move, Math.abs(d[i])); } if (move < 0.01) break;
    }
  }
}

/** Moves a path inside its limits with the least added bending. Plain clamping would leave kinks. */
function fitInside(S: Solver, b: LineBounds): void {
  const { n, e, H, qp } = S, h = S.path.ds, lo = new Float64Array(n), hi = new Float64Array(n), d = new Float64Array(n), c = [1, -2, 1]; let out = false; H.a.fill(0);
  for (let i = 0; i < n; i++) { H.addRow(i, c, 3, 1 / (h * h * h)); H.a[4 * i] += 1e-7 * h; lo[i] = b.lo[i] - e[i]; hi[i] = b.hi[i] - e[i]; if (lo[i] > 0 || hi[i] < 0) out = true; }
  if (!out) return; qp.solve(H, new Float64Array(n), lo, hi, d, 1e-7, 40); for (let i = 0; i < n; i++) e[i] = clamp(e[i] + d[i], b.lo[i], b.hi[i]);
}

/** Moves a path to another grid of the same circuit. Interpolates in the world, not in track coordinates, so the shape of the centreline between nodes does not leak in. */
export function resamplePath(from: PathGrid, e: ArrayLike<number>, to: PathGrid, out: Float64Array = new Float64Array(to.n)): Float64Array {
  if (from.n === to.n) { for (let i = 0; i < to.n; i++) out[i] = e[i]; return out; }
  const m = from.n, idx = Float64Array.from({ length: m }, (_, i) => i), X = periodicSpline(idx, m, from.cx.map((c, i) => c + e[i] * from.rx[i])), Z = periodicSpline(idx, m, from.cz.map((c, i) => c + e[i] * from.rz[i]));
  for (let i = 0; i < to.n; i++) {
    const tx = to.rz[i], tz = -to.rx[i]; let q = (i * m) / to.n;
    for (let r = 0; r < 6; r++) { const f = (X.at(q) - to.cx[i]) * tx + (Z.at(q) - to.cz[i]) * tz, d = X.d(q) * tx + Z.d(q) * tz; const st = f / d; q -= st; if (Math.abs(st) < 1e-9) break; }
    out[i] = (X.at(q) - to.cx[i]) * to.rx[i] + (Z.at(q) - to.cz[i]) * to.rz[i];
  }
  return out;
}
const toLine = (track: TrackModel, sim: LapSim, e: ArrayLike<number>): RacingLine => ({ ds: track.length / sim.path.n, n: sim.path.n, lat: Float32Array.from(e), curvature: Float32Array.from(sim.path.k), speed: Float32Array.from(sim.v), lapTime: sim.time });

/** Finds the fastest line for a car on any closed circuit. Deterministic. */
export function solveRacingLine(track: TrackModel, spec: CarSpec, setup: CarSetup, opts: LineOptions = {}): RacingLine {
  const env = opts.envelope ?? buildEnvelope(spec, setup, opts), n = nodesFor(track, opts.ds), n1 = Math.max(48, Math.round(n / 2)), max = opts.maxIterations ?? 30, tol = opts.tolerance ?? 0.003, say = opts.onProgress;
  const bounds = (m: number, S: Solver) => { const b = lineBounds(track, m, spec.body.width, opts.margin, opts.kerbs); opts.shape?.(b, S.path); for (let i = 0; i < m; i++) if (b.hi[i] - b.lo[i] < 0.1) { const c = (b.hi[i] + b.lo[i]) / 2; b.lo[i] = c - 0.05; b.hi[i] = c + 0.05; } return b; };
  const fine = new Solver(track, n, env), bf = bounds(n, fine);
  const log = (stage: 'curvature' | 'coarse' | 'fine', from: number, to: number) => (i: number, T: number) => { opts.history?.push({ stage, lapTime: T }); if (say) say(from + (to - from) * (1 - Math.exp(-i / 9)), T); };
  if (opts.from) { resamplePath(new PathGrid(track, opts.from.n), opts.from.lat, fine.path, fine.e); fitInside(fine, bf); }
  else fine.minCurvature(bf);
  fine.path.set(fine.e); const t0 = fine.sim.run(); opts.history?.push({ stage: 'curvature', lapTime: t0 }); say?.(0.05, t0);
  if (opts.goal === 'curvature') return toLine(track, fine.sim, fine.e);
  if (!opts.from) { // Big moves are found on a grid with half the nodes
    const c = new Solver(track, n1, env), bc = bounds(n1, c), start = Float64Array.from(fine.e); resamplePath(fine.path, fine.e, c.path, c.e); fitInside(c, bc);
    minimiseTime(c.sim, c.e, { ...bc, smooth: SMOOTH, maxIter: max, tol: 1.5 * tol, onStep: log('coarse', 0.05, 0.4) }); resamplePath(c.path, c.e, fine.path, fine.e); fitInside(fine, bf);
    fine.path.set(fine.e); if (fine.sim.run() > t0) fine.e.set(start);
  }
  minimiseTime(fine.sim, fine.e, { ...bf, smooth: SMOOTH, maxIter: max, tol, stiff: opts.from ? 200 : 3000, onStep: log('fine', 0.4, 1) }); say?.(1, fine.sim.time); return toLine(track, fine.sim, fine.e);
}

/** Recomputes curvature, speed and lap time of a line for a car and conditions, without moving it. `cap` limits speed per sample. */
export function speedProfile(track: TrackModel, spec: CarSpec, setup: CarSetup, line: RacingLine, opts: EnvelopeConditions & { envelope?: Envelope; cap?: ArrayLike<number> } = {}): void {
  new PathEvaluator(track, opts.envelope ?? buildEnvelope(spec, setup, opts), line.n).fill(line, opts.cap ?? null);
}

/** Times any lateral path on one circuit cheaply (about 2 ms for 5 km). Keep one around to compare many paths. */
export class PathEvaluator {
  readonly path: PathGrid; readonly sim: LapSim;
  constructor(track: TrackModel, env: Envelope, n = nodesFor(track)) { this.path = new PathGrid(track, n); this.sim = new LapSim(this.path, env); }
  /** Lap time of the path. Speeds are in `sim.v`, curvature in `path.k`. */
  lapTime(lat: ArrayLike<number>, cap: ArrayLike<number> | null = null): number { this.path.set(lat); this.sim.cap = cap; return this.sim.run(); }
  fill(line: RacingLine, cap: ArrayLike<number> | null = null): void { line.lapTime = this.lapTime(line.lat, cap); line.speed.set(this.sim.v); line.curvature.set(this.path.k); }
}

// ─────────────────────────────── Braking points
export interface BrakingPoint {
  /** Where braking starts and where the lowest speed is reached, m from the start line. */
  s: number; sEnd: number;
  /** Line offset at the start of braking. */
  lat: number; vIn: number; vMin: number;
}
/** Braking zones of a line in driving order from the start line. Lifts and drops below `minDrop` m/s are left out. */
export function brakingPoints(line: RacingLine, minDrop = 3): BrakingPoint[] {
  const { n, ds, speed: v, lat } = line, out: BrakingPoint[] = [], dec = (i: number) => (v[i % n] ** 2 - v[(i + 1) % n] ** 2) / (2 * ds) > 2.5; let st = 0; while (st < n && dec(st)) st++; if (st === n) return out;
  for (let i = st; i < st + n; i++) {
    if (!dec(i)) continue; let e = i + 1, gap = 0; for (let j = i + 1; j < st + n && gap * ds < 15; j++) if (dec(j)) { e = j + 1; gap = 0; } else { if (v[(j + 1) % n] > v[j % n] + 0.4) break; gap++; }
    let m = e; for (let j = e; j < e + 30 / ds; j++) if (v[j % n] < v[m % n]) m = j; else if (v[j % n] > v[m % n] + 0.3) break;
    if (v[i % n] - v[m % n] >= minDrop) out.push({ s: (i % n) * ds, sEnd: (m % n) * ds, lat: lat[i % n], vIn: v[i % n], vMin: v[m % n] }); i = e;
  }
  return out.sort((a, b) => a.s - b.s);
}
/** The braking zone that is running at s, or the next one, and the distance to its start (negative inside it). */
export function nextBraking(points: BrakingPoint[], s: number, length: number): { point: BrakingPoint; distance: number } | null {
  let best: BrakingPoint | null = null, bd = Infinity; for (const p of points) { const into = mod(s - p.s, length), d = into <= mod(p.sEnd - p.s, length) ? -into : length - into; if (d < bd) { bd = d; best = p; } } return best && { point: best, distance: bd };
}
/** Distance needed to slow from v0 to v1 on a flat straight with this envelope. */
export function brakingDistance(env: Envelope, v0: number, v1: number): number { let d = 0; const N = 40, h = (v0 - v1) / N; if (h <= 0) return 0; for (let i = 0; i < N; i++) { const v = v1 + (i + 0.5) * h; d += (v * h) / (envAt(env, env.brake, v, G) + envV(env, env.drag, v) + env.roll * G); } return d; }

// ─────────────────────────────── Lines for racing side by side
export interface RacingLines { /** Fastest. */ ideal: RacingLine; /** Covers the inside from the braking zone to the apex of every corner that needs brakes. */ defend: RacingLine; /** Stays outside until just past the apex: room to pass around, or to cut back underneath. */ attack: RacingLine }
/** Two more lines around a solved one. They follow the ideal line wherever no corner needs heavy braking. */
export function alternativeLines(track: TrackModel, spec: CarSpec, setup: CarSetup, ideal: RacingLine, opts: LineOptions = {}): Omit<RacingLines, 'ideal'> {
  const envelope = opts.envelope ?? buildEnvelope(spec, setup, opts), L = track.length, zones = overtakingZones(track, ideal);
  const make = (inside: boolean) => solveRacingLine(track, spec, setup, { ...opts, envelope, ds: L / ideal.n, from: ideal, maxIterations: opts.maxIterations ?? 14, history: undefined, shape: (b, P) => {
    const lo = b.lo.slice(), hi = b.hi.slice(), n = P.n, step = 0.13 * P.ds;
    for (const z of zones) { const left = (z.dir > 0) === inside, end = z.sApex + (inside ? 0 : 0.25 * (z.sExit - z.sApex)); for (let i = Math.ceil(z.sHold / P.ds); i * P.ds <= end; i++) { const q = i % n, w = b.hi[q] - b.lo[q]; if (left) hi[q] = Math.min(hi[q], b.lo[q] + w * 0.36); else lo[q] = Math.max(lo[q], b.hi[q] - w * 0.36); } }
    // Limits may only close in as fast as a car can move across
    const slope = (a: Float64Array, base: Float64Array, sg: 1 | -1) => { const r = base.slice(); for (let p = 0; p < 2; p++) { for (let i = 0; i < n; i++) { const h = (i + n - 1) % n; r[i] = sg > 0 ? Math.max(base[i], Math.min(a[i], r[h] + step)) : Math.min(base[i], Math.max(a[i], r[h] - step)); } }
      for (let p = 0; p < 2; p++) for (let i = n - 1; i >= 0; i--) { const j = (i + 1) % n; r[i] = sg > 0 ? Math.max(base[i], Math.min(r[i], r[j] + step)) : Math.min(base[i], Math.max(r[i], r[j] - step)); } a.set(r); };
    slope(lo, b.lo, 1); slope(hi, b.hi, -1); b.lo.set(lo); b.hi.set(hi);
  } });
  return { defend: make(true), attack: make(false) };
}
export interface OvertakingZone { /** m from the start line; may run past the length when the zone wraps. Order: sHold <= sBrake < sApex < sExit. */ sHold: number; sBrake: number; sApex: number; sExit: number; dir: 1 | -1; vIn: number; vMin: number }
/** Corners that need brakes: where one car can pass another. */
export function overtakingZones(track: TrackModel, line: RacingLine, minDrop = 8): OvertakingZone[] {
  const L = track.length, out: OvertakingZone[] = []; let prevEnd = -Infinity;
  for (const p of brakingPoints(line, minDrop)) {
    const c = track.corners.reduce((a, q) => (Math.abs(loopDelta(p.sEnd, q.apex, L)) < Math.abs(loopDelta(p.sEnd, a.apex, L)) ? q : a), track.corners[0]); if (!c || Math.abs(loopDelta(p.sEnd, c.apex, L)) > 90) continue;
    const sApex = p.s + mod(p.sEnd - p.s, L), sHold = Math.max(p.s - 40, prevEnd); if (sHold > p.s + 0.6 * (sApex - p.s)) continue;
    const sExit = sApex + Math.max(20, mod(c.s1 - p.sEnd, L) > L / 2 ? 0 : mod(c.s1 - p.sEnd, L)); out.push({ sHold: Math.max(0, sHold), sBrake: p.s, sApex, sExit, dir: c.dir, vIn: p.vIn, vMin: p.vMin }); prevEnd = sApex + 0.6 * (sExit - sApex);
  }
  return out;
}

// ─────────────────────────────── Pit lane
export interface PitPath {
  /** A whole closed lap on the samples of the base line: the base line, except from sLeave to sJoin where it runs through the pit lane. Speeds keep to the limiter. */
  line: RacingLine;
  /** Where the path leaves the base line, where the limiter starts and ends, and where the base line is met again. m from the start line. */
  sLeave: number; sLimitStart: number; sLimitEnd: number; sJoin: number; speedLimit: number;
  /** Place to stop, when a box was asked for. */
  box: { index: number; s: number; lat: number } | null;
}
/** Path through the pit lane, or null when the circuit has none. Give a car for speeds that match it. */
export function pitPath(track: TrackModel, base: RacingLine | null = null, opts: { box?: number; spec?: CarSpec; setup?: CarSetup; envelope?: Envelope } = {}): PitPath | null {
  const pit = track.pit; if (!pit) return null; const L = track.length, n = base?.n ?? nodesFor(track), ds = L / n, lat = new Float32Array(n), cap = new Float64Array(n).fill(1e3);
  const inLane = mod(pit.sExit - pit.sEntry, L), room = L - inLane, before = Math.min(140, room * 0.3), after = Math.min(170, room * 0.35), sg = pit.sign, limA = mod(pit.sLaneStart - pit.sEntry, L), limB = mod(pit.sLaneEnd - pit.sEntry, L);
  const env = opts.envelope ?? (opts.spec && opts.setup ? buildEnvelope(opts.spec, opts.setup) : pointMassEnvelope({ mu: 1.1 }));
  const b = opts.box === undefined || !pit.boxS.length ? null : clamp(opts.box, 0, pit.boxS.length - 1), boxS = b === null ? 0 : pit.boxS[b], boxOff = sg * (pit.halfWidth + pit.boxDepth / 2);
  const edge = (s: number) => sg * ((sg > 0 ? track.interp(track.wr, s) : track.interp(track.wl, s)) - pit.halfWidth);
  for (let i = 0; i < n; i++) {
    const s = i * ds, a = mod(s - pit.sEntry, L), own = base ? base.lat[i] : 0;
    if (a <= inLane) {
      let q = track.pitOffset(s) ?? edge(s); if (b !== null) { const d = loopDelta(boxS, s, L); q += boxOff * (d < 0 ? smoothstep(-17, -3, d) : 1 - smoothstep(3, 17, d)); } lat[i] = q;
      if (a >= limA - ds && a <= limB) cap[i] = pit.speedLimit; if (b !== null && Math.abs(loopDelta(boxS, s, L)) <= ds) cap[i] = 1.5;
    } else { const f = a - inLane < after ? 1 - smoothstep(30, after, a - inLane) : smoothstep(before, 0, L - a); lat[i] = own + (edge(s) - own) * clamp(f, 0, 1); }
  }
  const line: RacingLine = { ds, n, lat, curvature: new Float32Array(n), speed: new Float32Array(n), lapTime: 0 }; new PathEvaluator(track, env, n).fill(line, cap);
  return { line, sLeave: mod(pit.sEntry - before, L), sLimitStart: pit.sLaneStart, sLimitEnd: pit.sLaneEnd, sJoin: mod(pit.sExit + after, L), speedLimit: pit.speedLimit, box: b === null ? null : { index: b, s: boxS, lat: (track.pitOffset(boxS) ?? 0) + boxOff } };
}

/** Fingerprint of everything about a circuit that moves the line. Stored lines with another fingerprint are not used. */
export function lineHash(def: TrackDef): string {
  const r = (v: number) => Math.round(v * 1000), text = JSON.stringify([LINE_VERSION, def.points.map(p => [r(p.x), r(p.z), r(p.y), r(p.wl), r(p.wr), r(p.bank)]), r(def.startU), def.autoKerbs, def.kerbs.map(k => [r(k.from), r(k.to), k.side, k.type, r(k.width)])]);
  let a = 0x811c9dc5, b = 0x1505; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) ^ c) | 0; } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
