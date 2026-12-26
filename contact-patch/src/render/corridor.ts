// Numbers shared by the road, the terrain and the barriers: how far the road's own mesh reaches on each side, the height it has
// out there, and per-sample hints for the look (racing line, braking zones, low spots). No three.js.
import { clamp, clamp01, lerp, mod, smoothstep } from '../core/math';
import { Surface } from '../core/types';
import { TrackModel } from '../track/model';

export const HARD_RUNOFF: number[] = [Surface.RunoffTarmac, Surface.Concrete, Surface.Asphalt];

export class Corridor {
  readonly track: TrackModel;
  /** Outer end of the road's own mesh, metres from the centreline, per sample. The terrain mesh begins there, at the same height. */
  readonly outL: Float32Array; readonly outR: Float32Array;
  /** Likely racing line (lat), how hard cars brake (0..1), and how badly water drains (0..1). */
  readonly line: Float32Array; readonly heavy: Float32Array; readonly low: Float32Array;
  constructor(track: TrackModel) {
    this.track = track; const n = track.n; this.outL = this.extent(-1); this.outR = this.extent(1);
    this.line = new Float32Array(n); this.heavy = new Float32Array(n); this.low = new Float32Array(n); this.buildLine(); this.buildLow();
  }
  private extent(sg: 1 | -1): Float32Array {
    const t = this.track, n = t.n, ds = t.ds, L = t.length, HW = sg > 0 ? t.wr : t.wl, W = sg > 0 ? t.wallR : t.wallL, o = new Float32Array(n), step = Math.max(1, Math.round(4 / ds)), pit = t.pit;
    for (let i = 0; i < n; i++) {
      let start = 4; if (pit && pit.sign === sg) { const pl = t.pitOffset(i * ds); if (pl !== null) start = Math.max(4, Math.abs(pl) - HW[i] + pit.halfWidth + pit.boxDepth + 14); }
      let e = HW[i] + start + 20.5; const k = t.curvature[i] * -sg; if (k > 1e-4) e = Math.min(e, Math.max(0.9 / k, W[i] + 0.4)); o[i] = e;
    }
    for (let i = 0; i < n; i += step) { // stop half way to another part of the circuit
      const rx = -t.tz[i] * sg, rz = t.tx[i] * sg; let hit = 1e9;
      for (let q = Math.max(HW[i] + 1, W[i] - 2); q < o[i] + 1; q += 1.5) { const j = t.nearest(t.x[i] + rx * q, t.z[i] + rz * q), g = mod((j - i) * ds, L); if (Math.min(g, L - g) > 60) { hit = q - 0.75; break; } }
      if (hit < 1e8) for (let q = -step; q <= step; q++) { const j = mod(i + q, n); o[j] = Math.min(o[j], Math.max(W[j] + 0.4, hit)); }
    }
    const sl = 0.6 * ds; for (let r = 0; r < 2; r++) { for (let i = 1; i <= n; i++) o[i % n] = Math.min(o[i % n], o[i - 1] + sl); for (let i = n - 1; i >= 0; i--) o[i] = Math.min(o[i], o[(i + 1) % n] + sl); }
    for (let i = 0; i < n; i++) o[i] = Math.max(o[i], W[i] + 0.4); return o;
  }
  private buildLine() {
    // An elastic band pulled tight inside the road, on a coarse grid. Good enough to say where the rubber goes.
    const t = this.track, m = Math.max(24, Math.round(t.length / 6)), h = t.length / m, a = new Float64Array(m), b = new Float64Array(m), lo = new Float64Array(m), hi = new Float64Array(m), k = new Float64Array(m);
    for (let i = 0; i < m; i++) { const s = i * h; lo[i] = -t.interp(t.wl, s) + 1.35; hi[i] = t.interp(t.wr, s) - 1.35; k[i] = t.interp(t.curvature, s); }
    const P = (i: number, l: number, o: number[]) => { const s = mod(i, m) * h, tx = t.interp(t.tx, s), tz = t.interp(t.tz, s); o[0] = t.interp(t.x, s) - tz * l; o[1] = t.interp(t.z, s) + tx * l; };
    const X = new Float64Array(m), Z = new Float64Array(m), NX = new Float64Array(m), NZ = new Float64Array(m), p = [0, 0]; for (let i = 0; i < m; i++) { P(i, 0, p); X[i] = p[0]; Z[i] = p[1]; NX[i] = -t.interp(t.tz, i * h); NZ[i] = t.interp(t.tx, i * h); }
    for (const g of [8, 4, 2, 1]) for (let it = 0; it < 160; it++) for (let i = 0; i < m; i++) { // minimise bending: each point moves toward the cubic through its neighbours
      const q = [i - 2 * g, i - g, i + g, i + 2 * g].map(v => mod(v, m)), px = (4 * (X[q[1]] + NX[q[1]] * a[q[1]] + X[q[2]] + NX[q[2]] * a[q[2]]) - (X[q[0]] + NX[q[0]] * a[q[0]] + X[q[3]] + NX[q[3]] * a[q[3]])) / 6, pz = (4 * (Z[q[1]] + NZ[q[1]] * a[q[1]] + Z[q[2]] + NZ[q[2]] * a[q[2]]) - (Z[q[0]] + NZ[q[0]] * a[q[0]] + Z[q[3]] + NZ[q[3]] * a[q[3]])) / 6;
      a[i] = clamp(lerp(a[i], (px - X[i]) * NX[i] + (pz - Z[i]) * NZ[i], 0.7), lo[i], hi[i]);
    }
    // A point mass on that line: where it must slow down, tyres leave rubber
    for (let i = 0; i < m; i++) { const j = (i + 1) % m, g = mod(i - 1, m), x0 = X[g] + NX[g] * a[g], z0 = Z[g] + NZ[g] * a[g], x1 = X[i] + NX[i] * a[i], z1 = Z[i] + NZ[i] * a[i], x2 = X[j] + NX[j] * a[j], z2 = Z[j] + NZ[j] * a[j]; k[i] = (2 * Math.abs((x1 - x0) * (z2 - z1) - (z1 - z0) * (x2 - x1))) / (Math.hypot(x1 - x0, z1 - z0) * Math.hypot(x2 - x1, z2 - z1) * Math.hypot(x2 - x0, z2 - z0) + 1e-9); }
    const v = b; for (let i = 0; i < m; i++) v[i] = Math.min(78, Math.sqrt(15 / Math.max(k[i], 1e-4))); const lim = Float64Array.from(v);
    for (let r = 0; r < 2; r++) { for (let i = 0; i < m; i++) { const j = (i + 1) % m; v[j] = Math.min(v[j], Math.sqrt(v[i] * v[i] + 2 * 5.5 * h)); } }
    const free = Float64Array.from(v); for (let r = 0; r < 2; r++) for (let i = m - 1; i >= 0; i--) { const j = (i + 1) % m; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * 13 * h)); }
    const hv = new Float64Array(m); for (let i = 0; i < m; i++) { const j = (i + 1) % m, dec = (v[i] * v[i] - v[j] * v[j]) / (2 * h); hv[i] = Math.max(clamp01(dec / 12), clamp01((k[i] * v[i] * v[i]) / 15 - 0.25) * 0.55); }
    for (let r = 0; r < 3; r++) for (let i = 0; i < m; i++) hv[i] = Math.max(hv[i], 0.5 * hv[i] + 0.25 * (hv[mod(i - 1, m)] + hv[(i + 1) % m]));
    void lim; void free;
    for (let i = 0; i < t.n; i++) { const q = (i * t.ds) / h, j = Math.floor(q) % m, f = q - Math.floor(q), e = (j + 1) % m; this.line[i] = lerp(a[j], a[e], f); this.heavy[i] = lerp(hv[j], hv[e], f); }
  }
  private buildLow() { // flat, level or dipping road holds water
    const t = this.track, n = t.n, w = Math.max(1, Math.round(25 / t.ds));
    for (let i = 0; i < n; i++) { const dip = (t.y[mod(i - w, n)] + t.y[(i + w) % n]) / 2 - t.y[i], fall = Math.hypot(t.bank[i], t.grade[i]); this.low[i] = clamp01(0.55 * (1 - smoothstep(0.004, 0.045, fall)) + 0.6 * smoothstep(-0.05, 0.35, dip)); }
  }
  /** Replaces the guessed line by a real one (any spacing). */
  setLine(lat: ArrayLike<number>, ds: number) { const t = this.track, m = lat.length; for (let i = 0; i < t.n; i++) { const q = (i * t.ds) / ds, j = Math.floor(q); this.line[i] = lerp(lat[mod(j, m)], lat[mod(j + 1, m)], q - j); } }

  out(s: number, right: boolean): number { return this.track.interp(right ? this.outR : this.outL, s); }
  /** Drawn ground height. Inside the barriers it IS the physics height. Behind them it eases into the terrain, so meshes meet. */
  height(s: number, lat: number, x: number, z: number): number {
    const t = this.track, right = lat > 0, a = Math.abs(lat), w = t.interp(right ? t.wallR : t.wallL, s) + 0.35, h = t.heightAt(s, lat, x, z); if (a <= w) return h;
    const e = this.out(s, right), f = e - w < 0.05 ? 1 : smoothstep(w, e, a); return f <= 0 ? h : lerp(h, t.terrainHeight(x, z), f);
  }
}
