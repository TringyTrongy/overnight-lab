// What the car can do, and where: the road on the grid of the racing line, the limits of the car as it is right now
// (fuel, water, tyre state), and a short plan of path and speed ahead of the car.
import { clamp, G } from '../core/math';
import { Surface, type CarSpec, type CompoundId, type RacingLine, type TyreSpec } from '../core/types';
import type { Vehicle } from '../physics/vehicle';
import type { TrackModel } from '../track/model';
import { COMPOUNDS } from '../physics/tyre-compounds';
import { buildEnvelope, envAt, envV, gripLeft, type Envelope } from './ggv';

// ─────────────────────────────── The road
/** Fixed geometry of a circuit on the samples of a racing line. Shared by every driver on the circuit. */
export class Road {
  readonly track: TrackModel; readonly n: number; readonly ds: number; readonly length: number;
  readonly cx: Float64Array; readonly cz: Float64Array; readonly rx: Float64Array; readonly rz: Float64Array;
  readonly slope: Float64Array; readonly cosB: Float64Array; readonly sinB: Float64Array; readonly grade: Float64Array; readonly kc: Float64Array;
  /** Road edges and barriers as signed offsets: left negative, right positive. */
  readonly edgeL: Float64Array; readonly edgeR: Float64Array; readonly wallL: Float64Array; readonly wallR: Float64Array;
  /** Curvature of the centreline, left positive. */
  readonly k0: Float64Array;
  readonly banked: boolean; readonly reach: number;
  constructor(track: TrackModel, n: number) {
    this.track = track; this.n = n; this.length = track.length; const ds = (this.ds = track.length / n), A = () => new Float64Array(n);
    this.cx = A(); this.cz = A(); this.rx = A(); this.rz = A(); this.slope = A(); this.cosB = A(); this.sinB = A(); this.grade = A(); this.kc = A(); this.edgeL = A(); this.edgeR = A(); this.wallL = A(); this.wallR = A(); this.k0 = A();
    this.reach = Math.max(1, Math.round(6 / ds)); let banked = false;
    for (let i = 0; i < n; i++) {
      const s = i * ds, tx = track.interp(track.tx, s), tz = track.interp(track.tz, s), q = Math.hypot(tx, tz), b = track.interp(track.bank, s), c = 1 / Math.sqrt(1 + b * b), g = track.interp(track.grade, s);
      this.cx[i] = track.interp(track.x, s); this.cz[i] = track.interp(track.z, s); this.rx[i] = -tz / q; this.rz[i] = tx / q; this.slope[i] = b; this.cosB[i] = c; this.sinB[i] = b * c; this.grade[i] = g; if (b !== 0) banked = true;
      this.kc[i] = (track.interp(track.grade, s + 5) - track.interp(track.grade, s - 5)) / 10 / (1 + g * g) ** 1.5; this.k0[i] = track.interp(track.curvature, s);
      this.edgeL[i] = -track.interp(track.wl, s); this.edgeR[i] = track.interp(track.wr, s); this.wallL[i] = -track.interp(track.wallL, s); this.wallR[i] = track.interp(track.wallR, s);
    }
    this.banked = banked;
  }
}
const roads = new WeakMap<TrackModel, Map<number, Road>>();
export function roadFor(track: TrackModel, n: number): Road { let m = roads.get(track); if (!m) roads.set(track, (m = new Map())); let r = m.get(n); if (!r) m.set(n, (r = new Road(track, n))); return r; }

// ─────────────────────────────── The car's limits
const envelopes = new WeakMap<CarSpec, Map<string, Envelope>>();
const FUEL_STEP = 12, WET_STEP = 0.1;
/** Limits of the car as it is now: compound, water in steps of 0.1 and fuel in steps of 12 kg. Shared between equal cars; a new one takes a few ms. */
function envelopeFor(v: Vehicle, setupKey: string, compound: CompoundId, wet: number, fuel: number): Envelope {
  let m = envelopes.get(v.spec); if (!m) envelopes.set(v.spec, (m = new Map())); const key = `${setupKey}|${compound}|${wet}|${fuel}`; let e = m.get(key);
  if (!e) m.set(key, (e = buildEnvelope(v.spec, { ...v.setup, compound }, { wetness: wet * WET_STEP, fuel: fuel * FUEL_STEP }))); return e;
}

/** Keeps the envelope up to date and feels, through the tyres, how far the grip is from what the envelope expects. */
export class GripSense {
  env!: Envelope;
  /** Grip of the front and rear tyres relative to fresh, warm ones: heat, wear, pressure, rubber on the road. Slow average. */
  front = 1; rear = 1;
  private readonly key: string; private wet = -1; private fuel = -1; private comp: CompoundId | null = null;
  constructor(v: Vehicle) { const { fuel: _f, compound: _c, ...rest } = v.setup; this.key = JSON.stringify(rest); }
  /** A few times a second. */
  update(v: Vehicle, wetness: number, dt: number): boolean {
    const w = wetness / WET_STEP, f = Math.max(0, v.mass - v.spec.mass) / FUEL_STEP, c = v.setup.compound; let fresh = false;
    if (Math.abs(w - this.wet) > 0.65 || Math.abs(f - this.fuel) > 0.65 || c !== this.comp) { this.wet = Math.round(w); this.fuel = Math.round(f); this.comp = c; this.env = envelopeFor(v, this.key, c, this.wet, this.fuel); fresh = true; }
    const cp = COMPOUNDS[c], base = cp.mu * (cp.wetA + wetness * (cp.wetB + wetness * cp.wetC)); if (wetness > 0.45 && Math.abs(v.state.speed) > 28) return fresh; // aquaplaning is in the envelope already
    let a = 0, b = 0, la = 0, lb = 0;
    for (let i = 0; i < 4; i++) { const s = v.state.wheels[i], t = i < 2 ? v.spec.tyres.front : v.spec.tyres.rear; if (s.load < 100 || s.surface !== Surface.Asphalt) continue; const mu = v.tyreOut[i].muY / (Math.max(0.35 * t.pDy1, t.pDy1 + t.pDy2 * (s.load / t.fz0 - 1)) * base); if (i < 2) { a += mu * s.load; la += s.load; } else { b += mu * s.load; lb += s.load; } }
    const k = Math.min(1, dt / 1.2); if (la > 0) this.front += (clamp(a / la, 0.4, 1.15) - this.front) * k; if (lb > 0) this.rear += (clamp(b / lb, 0.4, 1.15) - this.rear) * k; return fresh;
  }
  /** The weaker end decides. */
  get level(): number { const a = this.front, b = this.rear; return 0.75 * Math.min(a, b) + 0.25 * Math.max(a, b); }
}

/** Slip as a share of slip at the peak, for a side force as a share of the peak: the Magic Formula curve turned round. */
export class SlipCurve {
  private readonly t = new Float64Array(66); private readonly kPeak: number; private readonly sp: TyreSpec;
  constructor(sp: TyreSpec) {
    this.sp = sp; const C = sp.pCy, E = sp.pEy, f = (x: number) => C * Math.atan(x - E * (x - Math.atan(x))); let lo = 0, hi = 1000; for (let k = 0; k < 60; k++) { const x = (lo + hi) / 2; if (f(x) < Math.PI / 2) lo = x; else hi = x; }
    const X = (lo + hi) / 2; this.kPeak = X * C; for (let i = 0; i <= 65; i++) { const y = Math.min(1, i / 64); let a = 0, b = 1; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (Math.sin(f(X * m)) < y) a = m; else b = m; } this.t[i] = (a + b) / 2; }
  }
  /** y in 0..1. */
  slip(y: number): number { const q = y * 64, i = q | 0; return this.t[i] + (this.t[i + 1] - this.t[i]) * (q - i); }
  /** Tangent of the slip angle at peak side force for a load and a friction coefficient. */
  peak(load: number, mu: number, stiff: number): number { const s = this.sp, x = load / (s.fz0 * s.pKy2); return (this.kPeak * mu * s.pKy2 * (1 + x * x)) / (2 * s.pKy1 * stiff); }
}

// ─────────────────────────────── Memory
/**
 * What a driver has learnt about each corner: a factor on grip for the way in (up to the slowest point) and for the way out.
 * Trouble costs a step down, a clean and unhurried passage earns a small step up.
 */
export class CornerBook {
  readonly count: number; private readonly seg: Int16Array; private readonly factor: Float64Array;
  private now = -1; private over = 0; private out = 0; private slide = 0; private used = 0; private busy = false;
  constructor(line: RacingLine) {
    // Corners are the lowest points of speed between rises of at least 2 m/s. Even segments run into a corner, odd ones out of it
    const n = line.n, v = line.speed; this.seg = new Int16Array(n); let st = 0; for (let i = 1; i < n; i++) if (v[i] > v[st]) st = i;
    const turns: number[] = []; let down = true, ext = st; for (let q = 1; q <= n; q++) { const i = (st + q) % n; if (down ? v[i] < v[ext] : v[i] > v[ext]) ext = i; else if (Math.abs(v[i] - v[ext]) > 2) { turns.push(ext); down = !down; ext = i; } } if (turns.length % 2) turns.push(st);
    const m = Math.max(1, turns.length); this.count = m; this.factor = new Float64Array(m).fill(1); if (!turns.length) return; let k = turns.length - 1, i = turns[k]; for (let q = 0; q < n; q++) { if (i === turns[(k + 1) % m]) k = (k + 1) % m; this.seg[i] = (k + 1) % m; i = i + 1 === n ? 0 : i + 1; }
  }
  at(i: number): number { return this.factor[this.seg[i]]; }
  /** Feeds one moment. True when the car has just come into the next segment. */
  watch(i: number, over: number, out: number, slide: number, use: number, busy: boolean, dt: number): boolean {
    const g = this.seg[i], fresh = g !== this.now; if (fresh) { this.settle(); this.now = g; this.over = this.out = this.slide = this.used = 0; this.busy = false; }
    if (over > this.over) this.over = over; if (out > this.out) this.out = out; this.slide += slide * dt; if (use > this.used) this.used = use; if (busy) this.busy = true; return fresh;
  }
  private settle(): void {
    if (this.now < 0 || this.busy) return; const bad = Math.max(0, this.out - 0.75) * 0.03 + Math.max(0, this.over - 2.2) * 0.008 + Math.max(0, this.slide - 0.03) * 0.15, f = this.factor;
    f[this.now] = clamp(f[this.now] + (bad > 0 ? -Math.min(0.035, 0.006 + bad) : this.used > 0.55 ? 0.007 : 0), 0.82, 1.07);
  }
}

// ─────────────────────────────── The plan
export const PLAN_MAX = 260;
/** A car is never driven over a crest or bump so fast that less than this share of its weight is left on the road (downforce not counted). */
/** Braking into a corner costs a little more grip than the steady-state limits say: the car also has to be turned. */
const BLEND = 1.1;
const MIN_WEIGHT = 0.42;
/** Path and speed for the next few hundred metres on the samples of the racing line. Entry 0 is sample `i0`. */
export class Plan {
  i0 = 0; count = 0;
  readonly lat = new Float64Array(PLAN_MAX); readonly px = new Float64Array(PLAN_MAX); readonly pz = new Float64Array(PLAN_MAX);
  /** Direction of the path, curvature (left positive), length to the next node. */
  readonly dx = new Float64Array(PLAN_MAX); readonly dz = new Float64Array(PLAN_MAX); readonly k = new Float64Array(PLAN_MAX); readonly l = new Float64Array(PLAN_MAX); readonly kv = new Float64Array(PLAN_MAX);
  /** Speed limit from cornering alone and target speed with room to brake. */
  readonly vLim = new Float64Array(PLAN_MAX); readonly v = new Float64Array(PLAN_MAX);
  /** Share of grip to use at each node. Set by the driver before speeds(). */
  readonly grip = new Float64Array(PLAN_MAX);
  /** Speed caps from bumps on the racing line, by sample of the road. */
  caps: Float64Array | null = null;
  readonly road: Road; constructor(road: Road) { this.road = road; }
  /** Standing water: how deep it counts, and the speed at which the tyres start to float. The envelope knows water at 40 m/s only. */
  private depth = 0; private float = 60; private base = 1;
  water(v: Vehicle, wetness: number): void {
    const d = Math.max(0, wetness - 0.45) / 0.55; this.depth = d * d * (2 - d); let low = 1e9; for (let i = 0; i < 4; i++) { const t = v.tyres[i], sp = i < 2 ? v.spec.tyres.front : v.spec.tyres.rear, share = i < 2 ? v.spec.frontWeight : 1 - v.spec.frontWeight, q = (v.mass * G * share * 0.5) / sp.fz0; low = Math.min(low, 1.76 * Math.sqrt(Math.max(30, t.pressure)) * (1 + (COMPOUNDS[t.compound].tread - 1) * (1 - 0.7 * t.wear)) * Math.sqrt(Math.sqrt(q))); }
    this.float = 0.93 * low; /* the tyres that braking or cornering unloads float earlier */ this.base = 1; this.base = this.wetAt(40);
  }
  /** Grip at a speed relative to what the envelope says. */
  private wetAt(v: number): number { if (this.depth === 0) return 1; const r = v / this.float, r4 = r * r * r * r; return (1 - (0.85 * this.depth * r4) / (1 + r4)) / this.base; }

  /** Works out positions and curvature from `lat`, which holds count entries. */
  shape(): void {
    const { road: R, i0, count: m, lat, px, pz, dx, dz, k, l, kv } = this, n = R.n;
    for (let j = 0, i = i0; j < m; j++) { px[j] = R.cx[i] + lat[j] * R.rx[i]; pz[j] = R.cz[i] + lat[j] * R.rz[i]; if (++i === n) i = 0; }
    for (let j = 0; j < m - 1; j++) { const x = px[j + 1] - px[j], z = pz[j + 1] - pz[j]; l[j] = Math.sqrt(x * x + z * z); } l[m - 1] = l[m - 2];
    for (let j = 1, i = i0 + 1 === n ? 0 : i0 + 1; j < m - 1; j++) {
      const ax = px[j] - px[j - 1], az = pz[j] - pz[j - 1], bx = px[j + 1] - px[j], bz = pz[j + 1] - pz[j], cx = ax + bx, cz = az + bz, d = Math.sqrt(cx * cx + cz * cz); dx[j] = cx / d; dz[j] = cz / d; k[j] = (-2 * (ax * bz - az * bx)) / (l[j - 1] * l[j] * d); kv[j] = R.kc[i]; if (++i === n) i = 0;
    }
    k[0] = k[1]; dx[0] = dx[1]; dz[0] = dz[1]; kv[0] = kv[1]; const e = m - 1; k[e] = k[e - 1]; dx[e] = dx[e - 1]; dz[e] = dz[e - 1]; kv[e] = kv[e - 1];
    if (R.banked) { const r = R.reach, f = 1 / (r * r * R.ds * R.ds); for (let j = r; j < m - r; j++) { const i = (i0 + j) % n, a = (i + n - r) % n, b = (i + r) % n; kv[j] -= (lat[j - r] * R.slope[a] - 2 * lat[j] * R.slope[i] + lat[j + r] * R.slope[b]) * f; } }
  }

  /** Speeds for the path: what every corner allows, then room to brake for it. `end` caps the last node. `hold` limits braking effort (1 = all of it). */
  speeds(E: Envelope, end: number, hold: number): void {
    hold *= 1 - 0.14 * this.depth;
    const { road: R, i0, count: m, k, l, kv, vLim, v, grip, caps } = this, n = R.n, top = E.vMax;
    for (let j = 0, i = i0; j < m; j++) { let q = cornerSpeed(E, k[j], R.cosB[i], R.sinB[i], kv[j], grip[j], top); if (this.depth > 0) for (let t = 0; t < 3; t++) q = 0.5 * (q + cornerSpeed(E, k[j], R.cosB[i], R.sinB[i], kv[j], grip[j] * this.wetAt(q), top)); const lift = k[j] * R.sinB[i] - kv[j]; if (lift > 1e-4) { const h = Math.sqrt((G * R.cosB[i] * (1 - MIN_WEIGHT) + 0.6 * pressed(E, q)) / lift); if (h < q) q = h; } if (caps && caps[i] < q) q = caps[i]; vLim[j] = q; if (++i === n) i = 0; }
    let w = Math.min(vLim[m - 1], end); v[m - 1] = w;
    for (let j = m - 2, i = (i0 + m - 2) % n; j >= 0; j--) {
      const u = w * w, c = R.cosB[i], s = R.sinB[i], km = 0.5 * (k[j] + k[j + 1]), g = this.depth > 0 ? grip[j] * this.wetAt(w) : grip[j]; let N = G * c + u * (0.5 * (kv[j] + kv[j + 1]) - km * s); if (N < 0) N = 0;
      const ay = Math.abs(u * km * c + G * s), x = Math.min(1, ay / (envAt(E, E.lat, w, N) * g + 1e-6)), a = envAt(E, E.brake, w, N) * g * hold * gripLeft(E.leftBrake, Math.min(1, x * BLEND)) + envV(E, E.drag, w) + E.roll * N + E.scrub * ay * x + G * R.grade[i];
      const q = Math.sqrt(Math.max(1, u + 2 * a * l[j])); w = q < vLim[j] ? q : vLim[j]; v[j] = w; i = i === 0 ? n - 1 : i - 1;
    }
  }
}
/** Downforce per kilogram, read out of the cornering limits. */
export function pressed(E: Envelope, v: number): number { const a = envAt(E, E.lat, v, 1), b = envAt(E, E.lat, v, 3.5); return Math.max(0, (2.5 * a) / Math.max(1e-3, b - a) - 1); }
/**
 * Speed cap per sample so that bumps, crests and changes of banking along a line do not throw the car off the road.
 * The body bounces on its springs, so a hump arriving in step with the bounce lifts it more than its shape alone would.
 */
export function bumpCaps(R: Road, line: RacingLine, v: Vehicle, E: Envelope): Float64Array {
  const n = R.n, out = new Float64Array(n).fill(1e3), kv = new Float64Array(n), sp = Float64Array.from(line.speed), p = v.phys, S = v.spec.tyres, ser = (a: number, b: number) => (a * b) / (a + b), m = v.mass, r = R.reach, f = 1 / (r * r * R.ds * R.ds);
  for (let i = 0; i < n; i++) { const a = (i + n - r) % n, b = (i + r) % n; kv[i] = R.kc[i] - (line.lat[a] * R.slope[a] - 2 * line.lat[i] * R.slope[i] + line.lat[b] * R.slope[b]) * f - line.curvature[i] * R.sinB[i]; }
  const w2 = (2 * (ser(p.springFront, S.front.verticalRate) + ser(p.springRear, S.rear.verticalRate))) / m, c = (0.7 * (p.bumpFront + p.reboundFront + p.bumpRear + p.reboundRear)) / m, low = 0.46 * G, ahead = 0.3;
  for (let round = 0; round < 4; round++) {
    let x = 0, xd = 0;
    for (let q = -Math.min(n, 120); q < n; q++) {
      const i = (q + n) % n, u = Math.min(sp[i], out[i]), dt = R.ds / u, road = u * u * kv[i], N = 8, h = dt / N; let a = 0; for (let k = 0; k < N; k++) { a = -w2 * x - c * xd; xd += (a - road) * h; x += xd * h; }
      const weight = G + a, need = low - 0.6 * pressed(E, u); if (q < 0 || weight >= need || kv[i] > 0) continue;
      const cut = u * Math.sqrt(Math.max(0.3, (G - need) / (G - weight))); for (let k = 0; k * R.ds < ahead * u; k++) { const e = (i + n - k) % n; if (cut < out[e]) out[e] = cut; }
    }
  }
  return out;
}
/** Highest speed at which a path of curvature k (left positive) can be held with a share g of the grip. */
export function cornerSpeed(E: Envelope, k: number, c: number, s: number, kv: number, g: number, top: number): number {
  let b = top * top, fb = cornerMargin(E, b, k, c, s, kv, g); if (fb >= 0) return top; let a = 4, fa = cornerMargin(E, a, k, c, s, kv, g); if (fa <= 0) return 2; let side = 0;
  for (let q = 0; q < 14; q++) { const u = (a * fb - b * fa) / (fb - fa), x = cornerMargin(E, u, k, c, s, kv, g); if (x < 0.02 && x > -0.02) return Math.sqrt(u); if (x > 0) { a = u; fa = x; fb *= side === 1 ? 0.5 : 1; side = 1; } else { b = u; fb = x; fa *= side === 2 ? 0.5 : 1; side = 2; } }
  return Math.sqrt(a);
}
function cornerMargin(E: Envelope, u: number, k: number, c: number, s: number, kv: number, g: number): number { return envAt(E, E.lat, Math.sqrt(u), G * c + u * (kv - k * s)) * g - Math.abs(u * k * c + G * s); }
/** Reads a line array at a fractional sample. */
export const ringAt = (a: ArrayLike<number>, q: number, n: number): number => { const i = Math.floor(q), f = q - i, p = ((i % n) + n) % n; return a[p] + (a[p + 1 === n ? 0 : p + 1] - a[p]) * f; };
export type { RacingLine };
