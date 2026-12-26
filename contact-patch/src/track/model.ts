import { clamp, clamp01, lerp, mod, smoothstep, DEG, quatFromForwardUp, type Quat, type V3 } from '../core/math';
import { fbm2, noise2 } from '../core/rng';
import { Surface, type GroundSample, type KerbDef, type KerbType, type RunoffDef, type Side, type SurfaceId, type TrackDef, type WallType } from '../core/types';
import { periodicPchip, periodicSpline } from './spline';

export const makeGroundSample = (): GroundSample => ({ height: 0, nx: 0, ny: 1, nz: 0, surface: Surface.Asphalt, grip: 1, drag: 0.012, s: 0, lat: 0 });

/** Dry grip multiplier, rolling drag (fraction of load) and roughness (m) by surface. */
export const SURFACE_PROPS: Record<SurfaceId, { grip: number; drag: number; rough: number; wave: number }> = {
  [Surface.Asphalt]: { grip: 1.0, drag: 0.012, rough: 0.0022, wave: 3.1 },
  [Surface.Concrete]: { grip: 0.97, drag: 0.012, rough: 0.003, wave: 4 },
  [Surface.Kerb]: { grip: 0.93, drag: 0.014, rough: 0.001, wave: 2 },
  [Surface.Grass]: { grip: 0.48, drag: 0.075, rough: 0.022, wave: 2.6 },
  [Surface.Gravel]: { grip: 0.5, drag: 0.32, rough: 0.03, wave: 1.7 },
  [Surface.Sand]: { grip: 0.45, drag: 0.26, rough: 0.028, wave: 3 },
  [Surface.Paint]: { grip: 0.9, drag: 0.012, rough: 0.0015, wave: 3 },
  [Surface.RunoffTarmac]: { grip: 0.95, drag: 0.016, rough: 0.004, wave: 3 },
  [Surface.Snow]: { grip: 0.3, drag: 0.09, rough: 0.02, wave: 3 },
  [Surface.Dirt]: { grip: 0.6, drag: 0.06, rough: 0.018, wave: 2.4 },
};
export const THEME_GROUND: Record<TrackDef['theme'], SurfaceId> = { coast: Surface.Grass, teahills: Surface.Grass, desert: Surface.Sand, forest: Surface.Grass, alpine: Surface.Grass, city: Surface.Concrete };

export interface Corner { s0: number; apex: number; s1: number; dir: 1 | -1; radius: number; name: string }  // dir 1 = left
export interface KerbSpan { s0: number; s1: number; side: Side; type: KerbType; width: number }               // s1 may exceed length when wrapping
export interface PitLane {
  side: Side; sign: 1 | -1;
  /** Lane leaves the road at sEntry, is parallel from sLaneStart to sLaneEnd and rejoins at sExit. All in [0, length), may wrap. */
  sEntry: number; sLaneStart: number; sLaneEnd: number; sExit: number;
  halfWidth: number; boxDepth: number; speedLimit: number;
  boxS: number[];
}
const KT: KerbType[] = ['flat', 'ripple', 'sausage'];
const WT: WallType[] = ['armco', 'tyres', 'concrete', 'fence'];
export const LINE_WIDTH = 0.15;

/**
 * Geometry of a circuit, built from a TrackDef. Everything the physics, AI and renderer know about the ground comes from here,
 * so what you see is what the tyres feel.
 *
 * Track coordinates: `s` metres along the centreline from the start line, `lat` metres to the RIGHT of it.
 * Curvature is positive in LEFT turns. The circuit may not cross itself.
 */
export class TrackModel {
  readonly def: TrackDef;
  readonly length: number; readonly n: number; readonly ds: number;
  // Centreline samples at s = i * ds
  readonly x: Float64Array; readonly y: Float64Array; readonly z: Float64Array;
  readonly tx: Float64Array; readonly tz: Float64Array;     // horizontal unit tangent; right = (-tz, tx)
  readonly grade: Float64Array;                              // dy/ds
  readonly curvature: Float64Array;                          // 1/m, left positive
  readonly bank: Float64Array;                               // tan of the bank angle, height = y - lat * bank (left side up)
  readonly wl: Float64Array; readonly wr: Float64Array;      // half-widths
  readonly wallL: Float64Array; readonly wallR: Float64Array; // barrier distance from the centreline, both positive
  readonly wallTypeL: Uint8Array; readonly wallTypeR: Uint8Array;
  readonly runL: Float64Array; readonly runR: Float64Array;  // width of the special runoff strip beyond the edge
  readonly runSurfL: Uint8Array; readonly runSurfR: Uint8Array;
  private readonly kerbWL: Float32Array; private readonly kerbWR: Float32Array; private readonly kerbTL: Uint8Array; private readonly kerbTR: Uint8Array;
  /** Where the verge starts to blend into the terrain and where the terrain takes over, metres beyond the road edge. */
  private readonly vergeL0: Float32Array; private readonly vergeL1: Float32Array; private readonly vergeR0: Float32Array; private readonly vergeR1: Float32Array;
  /** How far to the side of the centreline another stretch of road (or the inside of the same corner) becomes the nearer one. */
  private readonly midL: Float64Array; private readonly midR: Float64Array;
  readonly kerbs: KerbSpan[]; readonly corners: Corner[];
  readonly sectors: [number, number, number];                // s where sector 1, 2, 3 begin (first is 0)
  readonly pit: PitLane | null;
  readonly ground: SurfaceId;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number };
  // Terrain height grid
  readonly terrain: { x0: number; z0: number; cell: number; nx: number; nz: number; h: Float32Array };
  private readonly uKnots: Float64Array;                     // s of each control point
  // Spatial hash of centreline samples for global searches
  private readonly hash = new Map<number, number[]>(); private readonly hc = 40;

  constructor(def: TrackDef, opts: { terrain?: boolean; ds?: number } = {}) {
    this.def = def; this.ground = THEME_GROUND[def.theme];
    const P = def.points, m = P.length; if (m < 4) throw new Error('A track needs at least 4 points');
    const t = new Float64Array(m); let T = 0;
    for (let i = 0; i < m; i++) { t[i] = T; const q = P[(i + 1) % m]; T += Math.max(1, Math.hypot(q.x - P[i].x, q.z - P[i].z)); }
    const cx = periodicSpline(t, T, P.map(p => p.x)), cz = periodicSpline(t, T, P.map(p => p.z)), cy = periodicSpline(t, T, P.map(p => p.y));
    const cwl = periodicPchip(t, T, P.map(p => p.wl)), cwr = periodicPchip(t, T, P.map(p => p.wr)), cb = periodicPchip(t, T, P.map(p => Math.tan(p.bank * DEG)));
    // Arc length table over the spline parameter
    const F = Math.max(400, Math.ceil(T / 0.5)), dt = T / F, arc = new Float64Array(F + 1);
    const sp = (q: number) => Math.hypot(cx.d(q), cz.d(q));
    for (let i = 0; i < F; i++) arc[i + 1] = arc[i] + (dt / 6) * (sp(i * dt) + 4 * sp((i + 0.5) * dt) + sp((i + 1) * dt));
    const L = arc[F]; this.length = L;
    const tOfU = (u: number) => { u = mod(u, m); const i = Math.floor(u); return t[i] + (u - i) * ((i === m - 1 ? T : t[i + 1]) - t[i]); };
    const arcOfT = (q: number) => { q = mod(q, T) / dt; const i = Math.min(F - 1, Math.floor(q)); return lerp(arc[i], arc[i + 1], q - i); };
    const a0 = arcOfT(tOfU(def.startU));
    this.uKnots = Float64Array.from(P, (_, i) => mod(arcOfT(t[i]) - a0, L));
    const n = (this.n = Math.max(64, Math.round(L / (opts.ds ?? 1)))), ds = (this.ds = L / n);
    const F64 = () => new Float64Array(n);
    this.x = F64(); this.y = F64(); this.z = F64(); this.tx = F64(); this.tz = F64(); this.grade = F64(); this.curvature = F64(); this.bank = F64(); this.wl = F64(); this.wr = F64();
    this.wallL = F64(); this.wallR = F64(); this.wallTypeL = new Uint8Array(n); this.wallTypeR = new Uint8Array(n);
    this.runL = F64(); this.runR = F64(); this.runSurfL = new Uint8Array(n).fill(this.ground); this.runSurfR = new Uint8Array(n).fill(this.ground);
    this.kerbWL = new Float32Array(n); this.kerbWR = new Float32Array(n); this.kerbTL = new Uint8Array(n); this.kerbTR = new Uint8Array(n);
    this.vergeL0 = new Float32Array(n); this.vergeL1 = new Float32Array(n); this.vergeR0 = new Float32Array(n); this.vergeR1 = new Float32Array(n);
    let j = 0; const b = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9, minY: 1e9, maxY: -1e9 };
    for (let i = 0; i < n; i++) {
      const a = mod(a0 + i * ds, L); if (a < arc[j]) j = 0; while (j < F - 1 && arc[j + 1] <= a) j++;
      const q = (j + (a - arc[j]) / (arc[j + 1] - arc[j])) * dt, dx = cx.d(q), dz = cz.d(q), v = Math.hypot(dx, dz);
      this.x[i] = cx.at(q); this.z[i] = cz.at(q); this.y[i] = cy.at(q); this.tx[i] = dx / v; this.tz[i] = dz / v; this.grade[i] = cy.d(q) / v;
      this.curvature[i] = -(dx * cz.d2(q) - dz * cx.d2(q)) / (v * v * v);
      this.wl[i] = Math.max(2, cwl.at(q)); this.wr[i] = Math.max(2, cwr.at(q)); this.bank[i] = cb.at(q);
      b.minX = Math.min(b.minX, this.x[i]); b.maxX = Math.max(b.maxX, this.x[i]); b.minZ = Math.min(b.minZ, this.z[i]); b.maxZ = Math.max(b.maxZ, this.z[i]); b.minY = Math.min(b.minY, this.y[i]); b.maxY = Math.max(b.maxY, this.y[i]);
      const k = this.key(this.x[i], this.z[i]), c = this.hash.get(k); if (c) c.push(i); else this.hash.set(k, [i]);
    }
    this.bounds = b;
    this.corners = this.findCorners();
    this.sectors = [0, this.sOfU(def.sectors[0]), this.sOfU(def.sectors[1])];
    if (this.sectors[1] > this.sectors[2]) [this.sectors[1], this.sectors[2]] = [this.sectors[2], this.sectors[1]];
    for (const r of def.runoff) this.addRunoff(r);
    this.kerbs = [...(def.autoKerbs ? this.autoKerbs() : []), ...def.kerbs.map((k: KerbDef) => { const s0 = this.sOfU(k.from); let s1 = this.sOfU(k.to); if (s1 <= s0) s1 += L; return { s0, s1, side: k.side, type: k.type, width: k.width }; })];
    for (const k of this.kerbs) { // widths ramp over 3 m at both ends
      const W = k.side === 'L' ? this.kerbWL : this.kerbWR, Ty = k.side === 'L' ? this.kerbTL : this.kerbTR;
      for (let i = Math.ceil(k.s0 / ds); i * ds <= k.s1; i++) { const q = mod(i, n), e = Math.min(i * ds - k.s0, k.s1 - i * ds); const nw = k.width * clamp01(e / 3); if (nw >= W[q]) Ty[q] = KT.indexOf(k.type); W[q] = Math.max(W[q], nw); }
    }
    this.pit = this.buildPit();
    if (this.pit) { // no kerb across the mouth of the pit lane
      const p = this.pit, W = p.sign > 0 ? this.kerbWR : this.kerbWL, HW = p.sign > 0 ? this.wr : this.wl, near = (i: number) => { const o = this.pitOffset(mod(i, n) * ds); return o !== null && Math.abs(o) - p.halfWidth < HW[mod(i, n)] + 1.5; }, pad = Math.ceil(4 / ds);
      const cut: number[] = []; for (let i = 0; i < n; i++) if (W[i] > 0) { let d = pad + 1; for (let q = 0; q <= pad; q++) if (near(i - q) || near(i + q)) { d = q; break; } if (d <= pad) cut.push(i, d / pad); }
      for (let c = 0; c < cut.length; c += 2) W[cut[c]] *= cut[c + 1];
    }
    this.midL = this.halfWay(-1); this.midR = this.halfWay(1);
    this.buildWalls();
    this.buildVerges();
    this.terrain = opts.terrain === false ? { x0: 0, z0: 0, cell: 1, nx: 0, nz: 0, h: new Float32Array(0) } : this.buildTerrain();
  }

  // ─── coordinates
  sOfU(u: number): number { const m = this.uKnots.length; u = mod(u, m); const i = Math.floor(u), a = this.uKnots[i]; let b = this.uKnots[(i + 1) % m]; if (b <= a) b += this.length; return mod(lerp(a, b, u - i), this.length); }
  uOfS(s: number): number { const K = this.uKnots, m = K.length; s = mod(s, this.length); for (let i = 0; i < m; i++) { const a = K[i]; let b = K[(i + 1) % m], q = s; if (b <= a) { b += this.length; if (q < a) q += this.length; } if (q >= a && q < b) return i + (q - a) / (b - a); } return 0; }
  index(s: number): number { return Math.floor(mod(s, this.length) / this.ds) % this.n; }
  /** Linear interpolation of any per-sample array at s. */
  interp(a: ArrayLike<number>, s: number): number { const q = mod(s, this.length) / this.ds, i = Math.floor(q) % this.n; return lerp(a[i], a[(i + 1) % this.n], q - Math.floor(q)); }
  /** Centreline height at s (smooth cubic). */
  centreHeight(s: number): number { const q = mod(s, this.length) / this.ds, i = Math.floor(q) % this.n; return this.hy(i, q - Math.floor(q)); }
  private hy(i: number, u: number): number { const k = (i + 1) % this.n, a = this.y[i], b = this.y[k], m0 = this.grade[i] * this.ds, m1 = this.grade[k] * this.ds, d = b - a; return a + u * (m0 + u * (3 * d - 2 * m0 - m1 + u * (m0 + m1 - 2 * d))); }

  /** Projects (x, z) on the centreline. Returns the sample index to pass as `hint` next time, or -1 as a hint to search everywhere. */
  project(x: number, z: number, hint: number, out: { s: number; lat: number }): number {
    const n = this.n, X = this.x, Z = this.z, TX = this.tx, TZ = this.tz;
    let i = hint; if (i < 0 || i >= n) i = this.nearest(x, z);
    for (let pass = 0; pass < 2; pass++) {
      let f0 = (x - X[i]) * TX[i] + (z - Z[i]) * TZ[i];
      for (let g = 0; g < 80; g++) {
        const k = i + 1 === n ? 0 : i + 1, f1 = (x - X[k]) * TX[k] + (z - Z[k]) * TZ[k];
        if (f0 < 0) { i = i === 0 ? n - 1 : i - 1; f0 = (x - X[i]) * TX[i] + (z - Z[i]) * TZ[i]; if (f0 >= 0 && g > 0) { /* bracketed on the next turn */ } continue; }
        if (f1 >= 0) { i = k; f0 = f1; continue; }
        const u = f0 / (f0 - f1), px = X[i] + (X[k] - X[i]) * u, pz = Z[i] + (Z[k] - Z[i]) * u;
        let tx = TX[i] + (TX[k] - TX[i]) * u, tz = TZ[i] + (TZ[k] - TZ[i]) * u; const l = Math.sqrt(tx * tx + tz * tz); tx /= l; tz /= l;
        out.s = (i + u) * this.ds; if (out.s >= this.length) out.s -= this.length; out.lat = -(x - px) * tz + (z - pz) * tx; return i;
      }
      i = this.nearest(x, z);
    }
    // Beyond the centre of curvature: fall back to the closest sample
    out.s = i * this.ds; out.lat = -(x - X[i]) * TZ[i] + (z - Z[i]) * TX[i]; return i;
  }
  private key(x: number, z: number) { return (Math.floor(x / this.hc) + 4096) * 8192 + Math.floor(z / this.hc) + 4096; }
  /** Closest centreline sample to a point, searched globally. */
  nearest(x: number, z: number): number {
    const cx = Math.floor(x / this.hc), cz = Math.floor(z / this.hc); let best = -1, bd = Infinity;
    for (let r = 0; r < 60; r++) {
      for (let a = -r; a <= r; a++) for (let c = -r; c <= r; c++) { if (Math.max(Math.abs(a), Math.abs(c)) !== r) continue; const l = this.hash.get((cx + a + 4096) * 8192 + cz + c + 4096); if (l) for (const i of l) { const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } } }
      if (best >= 0 && bd <= (r * this.hc) ** 2) return best;
    }
    if (best >= 0) return best;
    for (let i = 0; i < this.n; i++) { const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } } return best;
  }
  /** World position of track coordinates, on the ground. */
  pointAt(s: number, lat: number, out: V3): V3 {
    const q = mod(s, this.length) / this.ds, i = Math.floor(q) % this.n, u = q - Math.floor(q), k = (i + 1) % this.n;
    let tx = lerp(this.tx[i], this.tx[k], u), tz = lerp(this.tz[i], this.tz[k], u); const l = Math.hypot(tx, tz); tx /= l; tz /= l;
    out.x = lerp(this.x[i], this.x[k], u) - tz * lat; out.z = lerp(this.z[i], this.z[k], u) + tx * lat; out.y = this.heightAt(s, lat, out.x, out.z); return out;
  }
  /** Horizontal unit direction of travel at s. */
  dirAt(s: number, out: V3): V3 { const q = mod(s, this.length) / this.ds, i = Math.floor(q) % this.n, u = q - Math.floor(q), k = (i + 1) % this.n; const tx = lerp(this.tx[i], this.tx[k], u), tz = lerp(this.tz[i], this.tz[k], u), l = Math.hypot(tx, tz); out.x = tx / l; out.y = 0; out.z = tz / l; return out; }

  // ─── ground
  /** Kerb height above the plane of the road, `d` metres beyond the road edge. */
  kerbHeight(type: number, w: number, d: number, s: number): number {
    if (w <= 0.05 || d <= 0 || d >= w) return 0;
    const q = d / w, plateau = smoothstep(0, 0.35, q) * (1 - smoothstep(0.9, 1, q));
    if (type === 0) return 0.022 * plateau;
    if (type === 1) return plateau * (0.03 + 0.011 * Math.sin((s * Math.PI * 2) / 0.62));
    return 0.03 * plateau + 0.075 * smoothstep(0.45, 0.6, q) * (1 - smoothstep(0.85, 0.98, q));
  }
  /** Ground height at track coordinates. x, z are the matching world position (needed for terrain). Without surface roughness. */
  heightAt(s: number, lat: number, x: number, z: number): number {
    const q = mod(s, this.length) / this.ds, i = Math.floor(q) % this.n, u = q - Math.floor(q), k = i + 1 === this.n ? 0 : i + 1;
    const yc = this.hy(i, u), bank = this.bank[i] + (this.bank[k] - this.bank[i]) * u, right = lat > 0, W = right ? this.wr : this.wl, w = W[i] + (W[k] - W[i]) * u, a = Math.abs(lat);
    if (a <= w) return yc - lat * bank;
    const d = a - w, KW = right ? this.kerbWR : this.kerbWL, kw = KW[i] + (KW[k] - KW[i]) * u, sg = right ? 1 : -1;
    // The banking fades out beyond the edge, then the verge blends into the terrain
    let h = yc - sg * bank * (w + 8 * (1 - Math.exp(-d / 8))); if (kw > 0.05 && d < kw) h += this.kerbHeight((right ? this.kerbTR : this.kerbTL)[i], kw, d, s);
    if (d < 1 || this.terrain === undefined || this.terrain.nx === 0) return h;
    const A = right ? this.vergeR0 : this.vergeL0, B = right ? this.vergeR1 : this.vergeL1, f = smoothstep(A[i] + (A[k] - A[i]) * u, B[i] + (B[k] - B[i]) * u, d); return f <= 0 ? h : lerp(h, this.terrainHeight(x, z), f);
  }
  surfaceAt(s: number, lat: number): SurfaceId {
    const i = this.index(s), right = lat > 0, w = right ? this.wr[i] : this.wl[i], a = Math.abs(lat);
    if (a <= w) return a > w - LINE_WIDTH ? Surface.Paint : Surface.Asphalt;
    const pl = this.pitOffset(s); if (pl !== null && Math.abs(lat - pl) <= this.pit!.halfWidth + (this.inPitStraight(s) && (lat - pl) * this.pit!.sign > 0 ? this.pit!.boxDepth : 0)) return Surface.Concrete;
    const d = a - w; if (d < (right ? this.kerbWR : this.kerbWL)[i]) return Surface.Kerb;
    if (d < (right ? this.runR : this.runL)[i]) return (right ? this.runSurfR : this.runSurfL)[i] as SurfaceId;
    return this.ground;
  }
  /** The query physics runs for every wheel at every step. Returns the hint for the next call. */
  sample(x: number, z: number, hint: number, out: GroundSample): number {
    const i = this.project(x, z, hint, out), s = out.s, lat = out.lat, surf = this.surfaceAt(s, lat), p = SURFACE_PROPS[surf];
    let h = this.heightAt(s, lat, x, z);
    if (p.rough > 0) h += p.rough * (noise2(x / p.wave, z / p.wave, 5) + 0.45 * noise2(x * 2.3 / p.wave, z * 2.3 / p.wave, 9));
    out.height = h; out.surface = surf; out.grip = p.grip; out.drag = p.drag;
    // Normal from the smooth shape (roughness acts through height only)
    const tx = this.tx[i], tz = this.tz[i], right = lat > 0, w = right ? this.wr[i] : this.wl[i];
    let gs: number, gl: number;
    if (Math.abs(lat) <= w) { gs = this.grade[i] + (this.grade[(i + 1) % this.n] - this.grade[i]) * (s / this.ds - i); gl = -this.bank[i]; }
    else { const e = 0.4, rx = -tz, rz = tx; gl = (this.heightAt(s, lat + e, x + rx * e, z + rz * e) - this.heightAt(s, lat - e, x - rx * e, z - rz * e)) / (2 * e); if (surf === Surface.Kerb) gl = clamp(gl, -0.12, 0.12); gs = (this.heightAt(s + e, lat, x + tx * e, z + tz * e) - this.heightAt(s - e, lat, x - tx * e, z - tz * e)) / (2 * e); if (surf === Surface.Kerb) gs = this.grade[i]; }
    const nx = -gs * tx + gl * tz, nz = -gs * tz - gl * tx, l = Math.sqrt(nx * nx + nz * nz + 1); out.nx = nx / l; out.ny = 1 / l; out.nz = nz / l;
    return i;
  }
  /** Barrier distance from the centreline at s on the given side (positive number). */
  wallAt(s: number, side: Side): number { return this.interp(side === 'L' ? this.wallL : this.wallR, s); }
  wallType(s: number, side: Side): WallType { return WT[(side === 'L' ? this.wallTypeL : this.wallTypeR)[this.index(s)]]; }
  kerbAt(s: number, side: Side): { width: number; type: KerbType } { const i = this.index(s); return side === 'L' ? { width: this.kerbWL[i], type: KT[this.kerbTL[i]] } : { width: this.kerbWR[i], type: KT[this.kerbTR[i]] }; }

  // ─── start grid
  /** Grid slot `k` (0 = pole): staggered 2 by 2, 8 m apart. Gives a pose with the car's nose at the slot line. */
  gridSlot(k: number, out: { pos: V3; quat: Quat; s: number; lat: number }): void {
    const s = mod(-6 - k * 8, this.length), first = this.nextCornerDir(0) === 1 ? 1 : -1; // pole on the outside of the first corner
    const i = this.index(s), lat = (k % 2 === 0 ? 1 : -1) * first * Math.min(2.6, (this.wl[i] + this.wr[i]) * 0.24) + (this.wr[i] - this.wl[i]) / 2;
    this.poseAt(s, lat, out); out.s = s; out.lat = lat;
  }
  /** Ground pose facing along the track. `pos` is ON the ground; add the CG height along up. */
  poseAt(s: number, lat: number, out: { pos: V3; quat: Quat }): void {
    this.pointAt(s, lat, out.pos); const i = this.index(s), tx = this.tx[i], tz = this.tz[i], g = this.grade[i], bk = this.bank[i];
    quatFromForwardUp(tx, g, tz, -g * tx - bk * tz, 1, -g * tz + bk * tx, out.quat);
  }
  nextCornerDir(s: number): 1 | -1 { let best: Corner | null = null, bd = Infinity; for (const c of this.corners) { const d = mod(c.apex - s, this.length); if (d < bd) { bd = d; best = c; } } return best ? best.dir : 1; }

  // ─── pit lane
  /** Signed lateral position of the pit lane centre at s, or null where there is no lane. */
  pitOffset(s: number): number | null {
    const p = this.pit; if (!p) return null; const L = this.length, a = mod(s - p.sEntry, L), total = mod(p.sExit - p.sEntry, L); if (a > total) return null;
    const a1 = mod(p.sLaneStart - p.sEntry, L), a2 = mod(p.sLaneEnd - p.sEntry, L), i = this.index(s), w = p.sign > 0 ? this.wr[i] : this.wl[i], full = w + this.def.pit!.offset, edge = w - p.halfWidth;
    const f = Math.min(smoothstep(0, a1, a), 1 - smoothstep(a2, total, a)); return p.sign * lerp(edge, full, f);
  }
  inPitStraight(s: number): boolean { const p = this.pit; return !!p && mod(s - p.sLaneStart, this.length) <= mod(p.sLaneEnd - p.sLaneStart, this.length); }
  private buildPit(): PitLane | null {
    const d = this.def.pit; if (!d) return null; const L = this.length, sEntry = this.sOfU(d.from), sExit = this.sOfU(d.to), total = mod(sExit - sEntry, L), ramp = clamp(total * 0.2, 40, 90);
    const sLaneStart = mod(sEntry + ramp, L), sLaneEnd = mod(sExit - ramp, L), lane = total - 2 * ramp, boxS: number[] = [], pitch = Math.min(14, (lane - 20) / d.boxes);
    for (let i = 0; i < d.boxes; i++) boxS.push(mod(sLaneStart + 10 + (lane - 20 - pitch * d.boxes) / 2 + pitch * (i + 0.5), L));
    return { side: d.side, sign: d.side === 'R' ? 1 : -1, sEntry, sExit, sLaneStart, sLaneEnd, halfWidth: 3, boxDepth: 4, speedLimit: d.speedLimit, boxS };
  }

  // ─── building
  private each(u0: number, u1: number, f: (i: number) => void) { const s0 = this.sOfU(u0); let s1 = this.sOfU(u1); if (s1 <= s0) s1 += this.length; for (let i = Math.ceil(s0 / this.ds); i * this.ds <= s1; i++) f(mod(i, this.n)); }
  private findCorners(): Corner[] {
    const n = this.n, ds = this.ds, w = Math.max(1, Math.round(8 / ds)), k = new Float64Array(n); let acc = 0;
    for (let i = -w; i <= w; i++) acc += this.curvature[mod(i, n)]; for (let i = 0; i < n; i++) { k[i] = acc / (2 * w + 1); acc += this.curvature[mod(i + w + 1, n)] - this.curvature[mod(i - w, n)]; }
    const TH = 1 / 360, on = (i: number) => Math.abs(k[mod(i, n)]) > TH, sg = (i: number) => Math.sign(k[mod(i, n)]), out: Corner[] = [];
    let st = 0; while (st < n && on(st)) st++; if (st === n) st = 0;
    for (let i = st; i < st + n; i++) {
      if (!on(i)) continue; let j = i, gap = 0, e = i; while (j < st + n && gap * ds < 12) { if (on(j) && sg(j) === sg(i)) { e = j; gap = 0; } else if (on(j)) break; else gap++; j++; }
      let ap = i, turn = 0; for (let q = i; q <= e; q++) { turn += Math.abs(k[mod(q, n)]) * ds; if (Math.abs(k[mod(q, n)]) > Math.abs(k[mod(ap, n)])) ap = q; }
      { let a = 0, c = 0; const top = Math.abs(k[mod(ap, n)]) * 0.97; for (let q = i; q <= e; q++) if (Math.abs(k[mod(q, n)]) >= top) { a += q; c++; } const md = Math.round(a / c); if (Math.abs(k[mod(md, n)]) >= top) ap = md; } // constant radius: the apex is the middle, not the largest rounding error
      if (turn > 0.14) out.push({ s0: mod(i, n) * ds, apex: mod(ap, n) * ds, s1: mod(e, n) * ds, dir: sg(ap) > 0 ? 1 : -1, radius: 1 / Math.abs(k[mod(ap, n)]), name: '' });
      i = e;
    }
    out.sort((a, c) => a.apex - c.apex); out.forEach((c, i) => (c.name = `Turn ${i + 1}`));
    for (const nm of this.def.corners ?? []) { const s = this.sOfU(nm.u); let b: Corner | null = null, bd = 80; for (const c of out) { const inside = mod(s - c.s0, this.length) <= mod(c.s1 - c.s0, this.length), d = inside ? 0 : Math.min(mod(c.apex - s, this.length), mod(s - c.apex, this.length)); if (d < bd) { bd = d; b = c; } } if (b) b.name = nm.name; }
    return out;
  }
  private autoKerbs(): KerbSpan[] {
    const L = this.length, out: KerbSpan[] = [];
    for (const c of this.corners) {
      const len = mod(c.s1 - c.s0, L); if (len < 12) continue; const ins: Side = c.dir > 0 ? 'L' : 'R', ous: Side = c.dir > 0 ? 'R' : 'L', type: KerbType = c.radius < 45 ? 'ripple' : 'flat', hw = Math.min(45, Math.max(9, len * 0.3));
      const add = (a: number, b: number, side: Side, t: KerbType, width: number) => { const s0 = mod(a, L); out.push({ s0, s1: s0 + (b - a), side, type: t, width }); };
      add(c.apex - hw, c.apex + hw, ins, type, 1.1); const e = c.s0 + len; add(e - Math.min(18, len * 0.25), e + clamp(c.radius * 0.35, 12, 34), ous, 'flat', 1.2);
      if (c.radius < 90) add(c.s0 - 26, c.s0 + 6, ous, 'flat', 0.9);
    }
    return out;
  }
  /**
   * Going sideways from sample i, the point at distance q is as close to sample j as to i when q = |d|^2 / (2 d.r), with d from i to j and r the unit normal.
   * The smallest such q over all j is where this stretch of road stops being the nearest one.
   */
  private halfWay(sgn: 1 | -1): Float64Array {
    const n = this.n, a = Math.max(1, Math.round(3 / this.ds)), out = new Float64Array(n).fill(1e9), X = this.x, Z = this.z, m = Math.floor(n / a), REACH = 240 * 240;
    for (let i = 0; i < n; i += a) {
      const x = X[i], z = Z[i], rx = -this.tz[i] * sgn, rz = this.tx[i] * sgn; let best = 1e9;
      for (let c = 0; c < m; c++) { const j = c * a; if (j === i) continue; const dx = X[j] - x, dz = Z[j] - z, d2 = dx * dx + dz * dz; if (d2 > REACH) { c += Math.max(0, Math.floor((Math.sqrt(d2) - 240) / (a * this.ds)) - 1); continue; } const h = dx * rx + dz * rz; if (h > 1e-3) { const q = d2 / (2 * h); if (q < best) best = q; } }
      for (let q = -a; q <= a; q++) { const e = mod(i + q, n); if (best < out[e]) out[e] = best; }
    }
    return out;
  }
  private buildWalls() {
    const n = this.n, ds = this.ds, d = this.def, D = d.defaultWall;
    for (const [side, W, Ty, HW, RW, sgn] of [['L', this.wallL, this.wallTypeL, this.wl, this.runL, -1], ['R', this.wallR, this.wallTypeR, this.wr, this.runR, 1]] as const) {
      for (let i = 0; i < n; i++) { W[i] = HW[i] + Math.max(D.offset, RW[i] + 1.5); Ty[i] = WT.indexOf(D.type); }
      for (const w of d.walls) if (w.side === side) this.each(w.from, w.to, i => { W[i] = HW[i] + Math.max(1, w.offset); Ty[i] = WT.indexOf(w.type); });
      const p = this.pit; if (p && p.side === side) for (let i = 0; i < n; i++) { const o = this.pitOffset(i * ds); if (o !== null) {
        // Along the boxes the wall is the garage front. At both ends it eases into whatever barrier was there, and never cuts the lane.
        const edge = HW[i] - p.halfWidth, f = clamp01((Math.abs(o) - edge) / Math.max(1, HW[i] + this.def.pit!.offset - edge)), lane = Math.abs(o) + p.halfWidth + 0.8;
        W[i] = Math.max(HW[i] + 1.5, lane, lerp(W[i], lane + p.boxDepth, f)); Ty[i] = WT.indexOf('concrete'); } }
      // Never past the centre of curvature, never into another part of the circuit
      const lim = new Float64Array(n).fill(1e9);
      for (let i = 0; i < n; i++) { const k = this.curvature[i] * -sgn; if (k > 1e-4) lim[i] = Math.max(HW[i] + 1, 0.62 / k); }
      const half = sgn < 0 ? this.midL : this.midR; for (let i = 0; i < n; i++) lim[i] = Math.min(lim[i], Math.max(HW[i] + 1, half[i] * 0.94 - 1.5));
      for (let i = 0; i < n; i++) W[i] = Math.min(W[i], lim[i]);
      // Limit how fast a barrier may close in, so no car meets a square end
      const sl = 0.28 * ds; for (let r = 0; r < 2; r++) { for (let i = 1; i <= n; i++) W[i % n] = Math.min(W[i % n], W[i - 1] + sl * 2); for (let i = n - 1; i >= 0; i--) W[i] = Math.min(W[i], W[(i + 1) % n] + sl); }
      // Round the bends in the barrier: lowest value nearby, then the average of those. Never further out than before.
      const w = Math.max(1, Math.round(6 / ds)), lo = new Float64Array(n); for (let i = 0; i < n; i++) { let a = 1e9; for (let q = -w; q <= w; q++) a = Math.min(a, W[mod(i + q, n)]); lo[i] = a; }
      let acc = 0; for (let q = -w; q <= w; q++) acc += lo[mod(q, n)]; for (let i = 0; i < n; i++) { W[i] = Math.max(HW[i] + 0.8, acc / (2 * w + 1)); acc += lo[mod(i + w + 1, n)] - lo[mod(i - w, n)]; }
      const out = (s: number) => (this.inPitStraight(s) ? 0 : Math.min(mod(p!.sLaneStart - s, this.length), mod(s - p!.sLaneEnd, this.length))); // metres to the boxes
      if (p && p.side === side) for (let i = 0; i < n; i++) { const o = this.pitOffset(i * ds); if (o !== null) W[i] = Math.max(W[i], Math.min(lim[i], Math.abs(o) + p.halfWidth + p.boxDepth * clamp01(1 - out(i * ds) / 12) + 0.8)); }
    }
  }
  /** Runoff strips widen and narrow over a taper instead of starting with a square end. Later definitions win where they are at full width. */
  private addRunoff(r: RunoffDef) {
    const L = this.length, ds = this.ds, R = r.side === 'R', W = R ? this.runR : this.runL, S = R ? this.runSurfR : this.runSurfL, s0 = this.sOfU(r.from); let s1 = this.sOfU(r.to); const full = r.from === r.to; if (s1 <= s0) s1 += L;
    const taper = full ? 0 : Math.min((s1 - s0) * 0.35, Math.max(6, r.width * 1.6));
    for (let i = Math.ceil(s0 / ds); i * ds <= s1; i++) { const q = mod(i, this.n), e = Math.min(i * ds - s0, s1 - i * ds), w = taper > 0 ? r.width * smoothstep(0, taper, e) : r.width; if (e < taper && w < W[q]) continue; W[q] = w; S[q] = r.surface; }
  }
  /**
   * How far the graded verge reaches. Runoff and the pit lane stay level with the road; then the ground blends into the terrain over 20 m,
   * or less where another part of the circuit (or the centre of the corner) is near, so the ground has no step half way between two roads.
   */
  private buildVerges() {
    const n = this.n, ds = this.ds, p = this.pit;
    for (const [side, A, B, HW, RW, sgn] of [['L', this.vergeL0, this.vergeL1, this.wl, this.runL, -1], ['R', this.vergeR0, this.vergeR1, this.wr, this.runR, 1]] as const) {
      const lim = new Float64Array(n), mid = sgn < 0 ? this.midL : this.midR;
      for (let i = 0; i < n; i++) { let a = Math.max(4, RW[i]); if (p && p.side === side) { const o = this.pitOffset(i * ds); if (o !== null) a = Math.max(a, Math.abs(o) - HW[i] + p.halfWidth + p.boxDepth + 14); } A[i] = a; }
      const up = 0.5 * ds; for (let i = 1; i <= 2 * n; i++) A[i % n] = Math.max(A[i % n], A[(i - 1) % n] - up); for (let i = 2 * n - 1; i >= 0; i--) A[i % n] = Math.max(A[i % n], A[(i + 1) % n] - up);
      for (let i = 0; i < n; i++) lim[i] = mid[i] - 0.5 - HW[i];
      for (let i = 1; i <= 2 * n; i++) lim[i % n] = Math.min(lim[i % n], lim[(i - 1) % n] + up); for (let i = 2 * n - 1; i >= 0; i--) lim[i % n] = Math.min(lim[i % n], lim[(i + 1) % n] + up);
      for (let i = 0; i < n; i++) { const e = Math.max(1.5, Math.min(A[i] + 20, lim[i])); B[i] = e; A[i] = Math.min(A[i], Math.max(1, e * 0.35, e - 20)); }
    }
  }
  private buildTerrain() {
    const d = this.def.terrain, b = this.bounds, M = 420, cell = 8, x0 = b.minX - M, z0 = b.minZ - M, nx = Math.ceil((b.maxX - b.minX + 2 * M) / cell) + 1, nz = Math.ceil((b.maxZ - b.minZ + 2 * M) / cell) + 1, h = new Float32Array(nx * nz);
    // Inverse-distance blend of the road height and rolling noise. Splatted per road sample, so cost follows the road, not the map.
    const wS = new Float32Array(nx * nz), hS = new Float32Array(nx * nz), st = Math.max(1, Math.round(14 / this.ds)), R = 260, rc = Math.ceil(R / cell);
    for (let i = 0; i < this.n; i += st) {
      const px = this.x[i], pz = this.z[i], py = this.y[i], ci = Math.round((px - x0) / cell), cj = Math.round((pz - z0) / cell);
      for (let j = Math.max(0, cj - rc); j <= Math.min(nz - 1, cj + rc); j++) for (let k = Math.max(0, ci - rc); k <= Math.min(nx - 1, ci + rc); k++) {
        const dx = x0 + k * cell - px, dz = z0 + j * cell - pz, q = dx * dx + dz * dz; if (q > R * R) continue; const f = 1 - q / (R * R), w = (f * f * 1e4) / (q * Math.sqrt(q) + 400); wS[j * nx + k] += w; hS[j * nx + k] += w * py;
      }
    }
    const WT0 = 0.012;
    for (let j = 0; j < nz; j++) for (let k = 0; k < nx; k++) { const c = j * nx + k, x = x0 + k * cell, z = z0 + j * cell, far = d.base + d.amplitude * fbm2(x / d.scale, z / d.scale, 5, d.seed); h[c] = (hS[c] + WT0 * far) / (wS[c] + WT0); }
    return { x0, z0, cell, nx, nz, h };
  }
  /** Height of the terrain grid (no road). Outside the grid it continues as pure noise. */
  terrainHeight(x: number, z: number): number {
    const t = this.terrain; if (t.nx === 0) return 0; const u = (x - t.x0) / t.cell, v = (z - t.z0) / t.cell;
    if (u < 0 || v < 0 || u >= t.nx - 1 || v >= t.nz - 1) { const d = this.def.terrain; return d.base + d.amplitude * fbm2(x / d.scale, z / d.scale, 5, d.seed); }
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, c = j * t.nx + i; return lerp(lerp(t.h[c], t.h[c + 1], a), lerp(t.h[c + t.nx], t.h[c + t.nx + 1], a), b);
  }
  /** Ground height anywhere in the world, road and verge included. Not for per-step physics (searches globally). */
  groundHeight(x: number, z: number): number { const o = { s: 0, lat: 0 }; this.project(x, z, -1, o); return this.heightAt(o.s, o.lat, x, z); }
}
