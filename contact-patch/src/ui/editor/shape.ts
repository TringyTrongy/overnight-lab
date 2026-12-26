// The road centreline sampled quickly for drawing and hit tests while something is being dragged.
// It uses the same splines and the same `u` rule as TrackModel (u runs evenly with arc length between two control points),
// but builds nothing else, so a 6 km circuit costs about a millisecond.
import { DEG, clamp, mod } from '../../core/math';
import type { TrackDef, TrackPoint } from '../../core/types';
import { periodicPchip, periodicSpline } from '../../track/spline';

export interface RoadHit { u: number; lat: number; dist: number; x: number; z: number; i: number }

export class Shape {
  readonly m: number; readonly n: number; readonly length: number;
  readonly x: Float64Array; readonly z: Float64Array; readonly y: Float64Array;
  readonly tx: Float64Array; readonly tz: Float64Array;
  /** Curvature, 1/m, left positive. */
  readonly k: Float64Array; readonly grade: Float64Array;
  readonly wl: Float64Array; readonly wr: Float64Array; readonly bank: Float64Array;
  /** Arc length from control point 0, and u, at every sample. */
  readonly a: Float64Array; readonly u: Float64Array;
  /** First sample of each control point (length m + 1, last = n). Control point i sits exactly on sample seg[i]. */
  readonly seg: Int32Array;
  /** Arc length at each control point (length m + 1). */
  readonly pa: Float64Array;

  constructor(P: readonly TrackPoint[], step = 4) {
    const m = (this.m = P.length), t = new Float64Array(m), h = new Float64Array(m); let T = 0;
    for (let i = 0; i < m; i++) { t[i] = T; const q = P[(i + 1) % m]; T += h[i] = Math.max(1, Math.hypot(q.x - P[i].x, q.z - P[i].z)); }
    const cx = periodicSpline(t, T, P.map(p => p.x)), cz = periodicSpline(t, T, P.map(p => p.z)), cy = periodicSpline(t, T, P.map(p => p.y));
    const cl = periodicPchip(t, T, P.map(p => p.wl)), cr = periodicPchip(t, T, P.map(p => p.wr)), cb = periodicPchip(t, T, P.map(p => Math.tan(p.bank * DEG)));
    const seg = (this.seg = new Int32Array(m + 1)); let n = 0;
    for (let i = 0; i < m; i++) { seg[i] = n; n += clamp(Math.ceil(h[i] / step), 2, 400); } seg[m] = n; this.n = n;
    const F = () => new Float64Array(n);
    this.x = F(); this.z = F(); this.y = F(); this.tx = F(); this.tz = F(); this.k = F(); this.grade = F(); this.wl = F(); this.wr = F(); this.bank = F(); this.a = F(); this.u = F();
    this.pa = new Float64Array(m + 1); let acc = 0;
    // One cubic per stretch and per channel: value, slope, and the two higher coefficients
    const C = new Float64Array(m * 24), ch = [cx, cz, cy, cl, cr, cb]; for (let e = 0; e < 6; e++) { const V = ch[e], y = new Float64Array(m), g = new Float64Array(m); for (let i = 0; i < m; i++) { y[i] = V.at(t[i]); g[i] = V.d(t[i]); } for (let i = 0; i < m; i++) { const j = (i + 1) % m, hi = h[i], q = (y[j] - y[i]) / hi, o = i * 24 + e * 4; C[o] = y[i]; C[o + 1] = g[i]; C[o + 2] = (3 * q - 2 * g[i] - g[j]) / hi; C[o + 3] = (g[i] + g[j] - 2 * q) / (hi * hi); } }
    const { x: X, z: Z, y: Y, tx: TX, tz: TZ, k: K, grade: G, wl: WL, wr: WR, bank: BK, a: A, u: U } = this;
    for (let i = 0; i < m; i++) {
      this.pa[i] = acc; const c = seg[i + 1] - seg[i], d = h[i] / c, o = i * 24, x1 = C[o + 1], x2 = C[o + 2], x3 = C[o + 3], z1 = C[o + 5], z2 = C[o + 6], z3 = C[o + 7]; let v0 = Math.sqrt(x1 * x1 + z1 * z1) || 1e-6;
      for (let j = 0; j < c; j++) {
        const e = seg[i] + j, q = j * d, dx = x1 + q * (2 * x2 + 3 * q * x3), dz = z1 + q * (2 * z2 + 3 * q * z3), v = v0;
        X[e] = C[o] + q * (x1 + q * (x2 + q * x3)); Z[e] = C[o + 4] + q * (z1 + q * (z2 + q * z3)); Y[e] = C[o + 8] + q * (C[o + 9] + q * (C[o + 10] + q * C[o + 11])); TX[e] = dx / v; TZ[e] = dz / v; G[e] = (C[o + 9] + q * (2 * C[o + 10] + 3 * q * C[o + 11])) / v;
        K[e] = -(dx * (2 * z2 + 6 * q * z3) - dz * (2 * x2 + 6 * q * x3)) / (v * v * v); WL[e] = Math.max(2, C[o + 12] + q * (C[o + 13] + q * (C[o + 14] + q * C[o + 15]))); WR[e] = Math.max(2, C[o + 16] + q * (C[o + 17] + q * (C[o + 18] + q * C[o + 19]))); BK[e] = C[o + 20] + q * (C[o + 21] + q * (C[o + 22] + q * C[o + 23]));
        A[e] = acc; const n1 = q + d / 2, n2 = q + d, mx = x1 + n1 * (2 * x2 + 3 * n1 * x3), mz = z1 + n1 * (2 * z2 + 3 * n1 * z3), ex = x1 + n2 * (2 * x2 + 3 * n2 * x3), ez = z1 + n2 * (2 * z2 + 3 * n2 * z3); v0 = Math.sqrt(ex * ex + ez * ez) || 1e-6; acc += (d / 6) * (v + 4 * Math.sqrt(mx * mx + mz * mz) + v0);
      }
      const L = acc - this.pa[i] || 1; for (let j = 0; j < c; j++) U[seg[i] + j] = i + (A[seg[i] + j] - this.pa[i]) / L;
    }
    this.pa[m] = acc; this.length = acc;
  }
  /** Arc length from control point 0. */
  aOfU(u: number): number { u = mod(u, this.m); const i = Math.min(this.m - 1, Math.floor(u)); return this.pa[i] + (u - i) * (this.pa[i + 1] - this.pa[i]); }
  uOfA(a: number): number {
    a = mod(a, this.length); let lo = 0, hi = this.m; while (hi - lo > 1) { const c = (lo + hi) >> 1; if (this.pa[c] <= a) lo = c; else hi = c; }
    return Math.min(lo + (a - this.pa[lo]) / (this.pa[lo + 1] - this.pa[lo] || 1), this.m - 1e-9);
  }
  /** Metres from u0 forward to u1. */
  dist(u0: number, u1: number): number { return mod(this.aOfU(u1) - this.aOfU(u0), this.length); }
  /** Sample index and fraction for an arc length. */
  private loc(a: number): [number, number, number] {
    a = mod(a, this.length); let lo = 0, hi = this.n; while (hi - lo > 1) { const c = (lo + hi) >> 1; if (this.a[c] <= a) lo = c; else hi = c; }
    const j = (lo + 1) % this.n, e = j === 0 ? this.length : this.a[j]; return [lo, j, clamp((a - this.a[lo]) / (e - this.a[lo] || 1), 0, 1)];
  }
  /** Any per-sample array at u. */
  at(arr: Float64Array, u: number): number { const [i, j, f] = this.loc(this.aOfU(u)); return arr[i] + (arr[j] - arr[i]) * f; }
  /** World position at u, `lat` metres to the right. */
  pos(u: number, lat = 0): { x: number; z: number; y: number; tx: number; tz: number } {
    const [i, j, f] = this.loc(this.aOfU(u)), g = (A: Float64Array) => A[i] + (A[j] - A[i]) * f; let tx = g(this.tx), tz = g(this.tz); const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    return { x: g(this.x) - tz * lat, z: g(this.z) + tx * lat, y: g(this.y), tx, tz };
  }
  /** Closest place on the centreline. Searches everything (about 10 microseconds per kilometre). */
  nearest(x: number, z: number): RoadHit {
    let b = 0, bd = Infinity; for (let i = 0; i < this.n; i++) { const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; b = i; } }
    let best: RoadHit = { u: this.u[b], lat: 0, dist: Infinity, x: this.x[b], z: this.z[b], i: b };
    for (const i of [(b + this.n - 1) % this.n, b]) {
      const j = (i + 1) % this.n, ex = this.x[j] - this.x[i], ez = this.z[j] - this.z[i], f = clamp(((x - this.x[i]) * ex + (z - this.z[i]) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      const px = this.x[i] + ex * f, pz = this.z[i] + ez * f, d = Math.hypot(x - px, z - pz); if (d >= best.dist) continue;
      const a0 = this.a[i], a1 = j === 0 ? this.length : this.a[j], side = Math.sign(-(x - px) * this.tz[i] + (z - pz) * this.tx[i]) || 1;
      best = { u: this.uOfA(a0 + (a1 - a0) * f), lat: side * d, dist: d, x: px, z: pz, i };
    }
    return best;
  }
  /** Sample indexes covering the range from u0 forward to u1 (whole lap when equal), at most one sample outside each end. */
  span(u0: number, u1: number): { i0: number; count: number } {
    const a0 = this.aOfU(u0), len = mod(this.aOfU(u1) - a0, this.length) || this.length, [i0] = this.loc(a0); let c = 1; while (c <= this.n) { const i = (i0 + c) % this.n; if (mod(this.a[i] - a0, this.length) >= len || c === this.n) break; c++; } return { i0, count: Math.min(c + 1, this.n + 1) };
  }
}

/** Arc length of every segment between control points (periodic). */
export function segmentLengths(P: readonly TrackPoint[]): Float64Array { const s = new Shape(P, 6), o = new Float64Array(s.m); for (let i = 0; i < s.m; i++) o[i] = s.pa[i + 1] - s.pa[i]; return o; }

export interface Crossing { ua: number; ub: number; x: number; z: number }
/** Places where the centreline crosses itself. Uses a grid, so cost follows the length of the road. */
export function crossings(s: Shape, max = 20): Crossing[] {
  const C = 30, grid = new Map<number, number[]>(), out: Crossing[] = [], n = s.n, key = (a: number, b: number) => (a + 5000) * 10007 + b + 5000, seen = new Set<number>();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, x0 = Math.min(s.x[i], s.x[j]), x1 = Math.max(s.x[i], s.x[j]), z0 = Math.min(s.z[i], s.z[j]), z1 = Math.max(s.z[i], s.z[j]);
    for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) {
      const k = key(a, b), l = grid.get(k); if (!l) { grid.set(k, [i]); continue; }
      for (const o of l) { const gap = Math.min(mod(i - o, n), mod(o - i, n)); if (gap < 2) continue; const id = Math.min(o, i) * n + Math.max(o, i); if (seen.has(id)) continue; const h = cut(s, o, i); if (h) { seen.add(id); out.push(h); if (out.length >= max) return out; } }
      l.push(i);
    }
  }
  return out;
}
function cut(s: Shape, i: number, j: number): Crossing | null {
  const n = s.n, i1 = (i + 1) % n, j1 = (j + 1) % n, ax = s.x[i], az = s.z[i], bx = s.x[i1] - ax, bz = s.z[i1] - az, cx = s.x[j], cz = s.z[j], dx = s.x[j1] - cx, dz = s.z[j1] - cz, D = bx * dz - bz * dx;
  if (Math.abs(D) < 1e-9) return null; const p = ((cx - ax) * dz - (cz - az) * dx) / D, q = ((cx - ax) * bz - (cz - az) * bx) / D;
  if (p < 0 || p >= 1 || q < 0 || q >= 1) return null; const U = (i: number, j: number, f: number) => { const a1 = j === 0 ? s.length : s.a[j]; return s.uOfA(s.a[i] + (a1 - s.a[i]) * f); };
  return { ua: U(i, i1, p), ub: U(j, j1, q), x: ax + bx * p, z: az + bz * p };
}
/** Smallest corner radius over the lap, and where. */
export function tightest(s: Shape): { radius: number; u: number } { let b = 0; for (let i = 0; i < s.n; i++) if (Math.abs(s.k[i]) > Math.abs(s.k[b])) b = i; return { radius: 1 / Math.max(1e-6, Math.abs(s.k[b])), u: s.u[b] }; }
/** The inner edge of the road folds over itself where the radius is not clearly larger than the half-width; also anything under `min` metres. */
export const isTight = (s: Shape, i: number, min = MIN_RADIUS) => { const k = s.k[i], r = 1 / Math.max(1e-6, Math.abs(k)); return r < Math.max(min, (k > 0 ? s.wl[i] : s.wr[i]) + 4); };
export const MIN_RADIUS = 11.8;
export const shapeOf = (d: TrackDef, step?: number) => new Shape(d.points, step);
