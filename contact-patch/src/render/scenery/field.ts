// Where scenery may stand: distance to the barriers, sight lines through corners, and what is already occupied.
// No three.js here, so placement can be tested in Node.
import { clamp, mod, type V3 } from '../../core/math';
import type { TrackModel } from '../../track/model';

const CELL = 4;
/** Grid squares per block of the terrain mesh (terrain.ts). */
const BLOCK = 24;
/** Rectangle on the ground: centre, yaw (local +Z = front, yaw as in three.js rotation.y), half sizes. */
export interface Rect { x: number; z: number; yaw: number; hw: number; hd: number }

export class Field {
  readonly track: TrackModel;
  readonly x0: number; readonly z0: number; readonly nx: number; readonly nz: number;
  /** Metres beyond the nearest barrier, saturating at FAR (coarse, slightly pessimistic). */
  readonly clear: Float32Array;
  /** 1 = a tall object here would hide the road ahead. */
  readonly sight: Uint8Array;
  /** Bit 1 building or solid prop, bit 2 planted ground (tea, paving) where trees do not grow by themselves. */
  readonly occ: Uint8Array;
  /** Lowest sight line over each cell (world height): TV cameras to their stretch of road, and the composed views. Nothing may reach up to it. */
  readonly low: Float32Array;
  /** 1 = close in front of a lens, where even a lamp post is too much. */
  readonly lens: Uint8Array;
  readonly sea: number;
  /** Everything built, by 32 m square, for exact overlap tests. */
  private readonly rects = new Map<number, (Rect & { pad: number })[]>();
  /** Nearest road sample per cell close to the road (-1 elsewhere): a head start for exact projections. */
  private readonly idx: Int32Array;
  private readonly o = { s: 0, lat: 0 };

  constructor(track: TrackModel, sea: number | null, margin = 420, sightReach = 1) {
    this.track = track; this.sea = sea ?? -1e9;
    const b = track.bounds; this.x0 = b.minX - margin; this.z0 = b.minZ - margin;
    const nx = (this.nx = Math.ceil((b.maxX - b.minX + 2 * margin) / CELL) + 1), nz = (this.nz = Math.ceil((b.maxZ - b.minZ + 2 * margin) / CELL) + 1);
    const c = (this.clear = new Float32Array(nx * nz).fill(1e6)); this.sight = new Uint8Array(nx * nz); this.occ = new Uint8Array(nx * nz); this.low = new Float32Array(nx * nz).fill(1e9); this.lens = new Uint8Array(nx * nz); const ix = (this.idx = new Int32Array(nx * nz).fill(-1)), nd = new Float32Array(nx * nz).fill(1e9);
    // Splat every road sample over a disc: distance minus barrier offset on that side
    const st = Math.max(1, Math.round(4 / track.ds)), R = 36, rc = Math.ceil(R / CELL);
    for (let i = 0; i < track.n; i += st) {
      const px = track.x[i], pz = track.z[i], tx = track.tx[i], tz = track.tz[i], WL = track.wallL[i], WR = track.wallR[i], ci = Math.round((px - this.x0) / CELL), cj = Math.round((pz - this.z0) / CELL);
      for (let j = cj - rc; j <= cj + rc; j++) for (let k = ci - rc; k <= ci + rc; k++) {
        const dx = this.x0 + k * CELL - px, dz = this.z0 + j * CELL - pz, d = Math.hypot(dx, dz); if (d > R) continue;
        const along = Math.abs(dx * tx + dz * tz), w = -dx * tz + dz * tx > 0 ? WR : WL, v = d - (along < 5 ? w : Math.min(w, d * 0.9 + 1) * 0.94), q = j * nx + k; if (v < c[q]) c[q] = v; if (d < nd[q]) { nd[q] = d; ix[q] = i; }
      }
    }
    // Chamfer distance for the rest of the map
    const D1 = CELL, D2 = CELL * Math.SQRT2;
    for (let j = 1; j < nz - 1; j++) for (let k = 1, q = j * nx + 1; k < nx - 1; k++, q++) c[q] = Math.min(c[q], c[q - 1] + D1, c[q - nx] + D1, c[q - nx - 1] + D2, c[q - nx + 1] + D2);
    for (let j = nz - 2; j > 0; j--) for (let k = nx - 2, q = j * nx + k; k > 0; k--, q--) c[q] = Math.min(c[q], c[q + 1] + D1, c[q + nx] + D1, c[q + nx + 1] + D2, c[q + nx - 1] + D2);
    // Sight lines: from the driver to the road 50 to 130 m ahead, as long as the road has not turned much more than a right angle
    const step = Math.max(1, Math.round(6 / track.ds)), n = track.n;
    for (let i = 0; i < n; i += step) for (const D of [40, 60, 85, 115, 140]) {
      const k = (i + Math.round((D * sightReach) / track.ds)) % n, dot = track.tx[i] * track.tx[k] + track.tz[i] * track.tz[k]; if (dot < 0.1) break;
      const ax = track.x[i], az = track.z[i], bx = track.x[k], bz = track.z[k], L = Math.hypot(bx - ax, bz - az), m = Math.ceil(L / 3);
      for (let q = 1; q < m; q++) { const e = this.cell(ax + ((bx - ax) * q) / m, az + ((bz - az) * q) / m); if (e >= 0) this.sight[e] = 1; }
    }
  }
  cell(x: number, z: number): number { const i = Math.round((x - this.x0) / CELL), j = Math.round((z - this.z0) / CELL); return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i; }
  /** Coarse metres beyond the barriers (negative inside). Large outside the map. */
  dist(x: number, z: number): number { const c = this.cell(x, z); return c < 0 ? 400 : this.clear[c]; }
  /** Exact metres beyond the barrier nearest to this point (negative inside). */
  exact(x: number, z: number): number { const o = this.o, c = this.cell(x, z); this.track.project(x, z, c < 0 ? -1 : this.idx[c], o); return Math.abs(o.lat) - this.track.wallAt(o.s, o.lat > 0 ? 'R' : 'L'); }
  /** Keeps a line of sight open from a to b, `hw` metres to each side. */
  keep(ax: number, ay: number, az: number, bx: number, by: number, bz: number, hw = 4): void {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 4)), k = Math.round(hw / CELL);
    for (let q = 0; q <= n; q++) { const u = q / n, y = ay + (by - ay) * u, i = Math.round((ax + (bx - ax) * u - this.x0) / CELL), j = Math.round((az + (bz - az) * u - this.z0) / CELL); for (let b = -k; b <= k; b++) for (let a = -k; a <= k; a++) { const I = i + a, J = j + b; if (I < 0 || J < 0 || I >= this.nx || J >= this.nz) continue; const e = J * this.nx + I; if (y < this.low[e]) this.low[e] = y; } }
  }
  /** Would something reaching up to `top` at this place cross a line of sight that is kept open? */
  crosses(x: number, z: number, top: number): boolean { const c = this.cell(x, z); return c >= 0 && this.low[c] < top; }
  /** Opens the view of the circuit's TV cameras: a fan from each lens to the road it covers, and room around the lens itself. */
  openTv(cams: readonly { x: number; y: number; z: number; s0: number; s1: number }[]): void {
    const t = this.track, q = { x: 0, y: 0, z: 0 }; for (const c of cams) {
      for (let s = c.s0; ; s += 7) { const e = Math.min(s, c.s1); t.pointAt(mod(e, t.length), 0, q); this.keep(c.x, c.y - 0.35, c.z, q.x, q.y + 0.35, q.z, 4); if (e >= c.s1) break; }
      t.pointAt(mod((c.s0 + c.s1) / 2, t.length), 0, q); const L = Math.hypot(q.x - c.x, q.z - c.z) || 1; const w = Math.ceil(28 / CELL); for (let b = -w; b <= w; b++) for (let a = -w; a <= w; a++) { const x = c.x + a * CELL, z = c.z + b * CELL, d = Math.hypot(a, b) * CELL, k = this.cell(x, z); if (k < 0) continue; const ahead = ((x - c.x) * (q.x - c.x) + (z - c.z) * (q.z - c.z)) / L; if (d < 28 && ahead > d * 0.55) this.lens[k] = 1; /* these are long lenses: a post 20 m off still fills a tenth of the picture */ if (d < 5 || (ahead > 0 && d < 13)) { this.low[k] = Math.min(this.low[k], c.y - 0.8); this.lens[k] = 1; } }
    }
  }
  sees(x: number, z: number): boolean { const c = this.cell(x, z); return c >= 0 && this.sight[c] === 1; }
  /** Height of the ground as it is drawn: the road's own mesh near the road, the terrain's triangles beyond. */
  ground(x: number, z: number): number {
    const c = this.cell(x, z); if (c < 0 || this.clear[c] > 48) return this.mesh(x, z); const o = this.o; this.track.project(x, z, this.idx[c], o); const d = this.drawn; if (!d) return this.track.heightAt(o.s, o.lat, x, z);
    return Math.abs(o.lat) > d.out(o.s, o.lat > 0) ? this.mesh(x, z) : d.height(o.s, o.lat, x, z);
  }
  /** The renderer's corridor: where the road's mesh ends and the height it has out there. */
  drawn: { height(s: number, lat: number, x: number, z: number): number; out(s: number, right: boolean): number; outL: Float32Array; outR: Float32Array } | null = null;
  private fine: Uint8Array | null = null;
  /** Blocks of the terrain mesh that are drawn at full resolution (they touch the road's mesh), as terrain.ts decides it. The others have every second grid point. */
  private blocks(): Uint8Array {
    const t = this.track, T = t.terrain, w = Math.ceil((T.nx - 1) / BLOCK), f = new Uint8Array(w * Math.ceil((T.nz - 1) / BLOCK)), dr = this.drawn, best = new Float32Array(T.nx * T.nz).fill(1e9), val = new Float32Array(T.nx * T.nz).fill(-1e9), R = Math.ceil(62 / T.cell), st = Math.max(1, Math.round(5 / t.ds)); if (!dr) return f.fill(1);
    for (let i = 0; i < t.n; i += st) { const a = Math.round((t.x[i] - T.x0) / T.cell), b = Math.round((t.z[i] - T.z0) / T.cell); for (let j = Math.max(0, b - R); j <= Math.min(T.nz - 1, b + R); j++) for (let k = Math.max(0, a - R); k <= Math.min(T.nx - 1, a + R); k++) { const dx = T.x0 + k * T.cell - t.x[i], dz = T.z0 + j * T.cell - t.z[i], d = Math.hypot(dx, dz), q = j * T.nx + k; if (d < best[q]) { best[q] = d; val[q] = (-dx * t.tz[i] + dz * t.tx[i] > 0 ? dr.outR : dr.outL)[i] - d; } } }
    for (let j = 0; j < T.nz; j++) for (let k = 0; k < T.nx; k++) if (val[j * T.nx + k] > -12) for (const bj of [Math.floor(j / BLOCK), Math.floor((j - 1) / BLOCK)]) for (const bk of [Math.floor(k / BLOCK), Math.floor((k - 1) / BLOCK)]) if (bj >= 0 && bk >= 0 && bk < w && bj * w + bk < f.length) f[bj * w + bk] = 1; return f;
  }
  /** Height of the terrain's triangles. A little different from terrainHeight(), which is smooth between grid points. */
  mesh(x: number, z: number): number {
    const T = this.track.terrain, u = (x - T.x0) / T.cell, v = (z - T.z0) / T.cell; if (T.nx === 0 || u < 0 || v < 0 || u >= T.nx - 1 || v >= T.nz - 1) return this.track.terrainHeight(x, z); const fine = (this.fine ??= this.blocks());
    const bi = Math.floor(u / BLOCK), bj = Math.floor(v / BLOCK), st = fine[bj * Math.ceil((T.nx - 1) / BLOCK) + bi] ? 1 : 2, i = bi * BLOCK + Math.floor((u - bi * BLOCK) / st) * st, j = bj * BLOCK + Math.floor((v - bj * BLOCK) / st) * st, I = Math.min(i + st, T.nx - 1), J = Math.min(j + st, T.nz - 1), a = (u - i) / (I - i), b = (v - j) / (J - j), h = T.h, h10 = h[j * T.nx + I], h01 = h[J * T.nx + i];
    if (a + b <= 1) { const o = h[j * T.nx + i]; return o + a * (h10 - o) + b * (h01 - o); } const o = h[J * T.nx + I]; return o + (1 - a) * (h01 - o) + (1 - b) * (h10 - o);
  }
  slope(x: number, z: number, e = 6): number { const t = this.track; return Math.hypot(t.terrainHeight(x + e, z) - t.terrainHeight(x - e, z), t.terrainHeight(x, z + e) - t.terrainHeight(x, z - e)) / (2 * e); }
  /** Calls f for points over the rectangle, edges included, about `step` apart. Stops when f returns false. */
  over(r: Rect, step: number, f: (x: number, z: number) => boolean): boolean {
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw), a = Math.max(1, Math.ceil((2 * r.hw) / step)), b = Math.max(1, Math.ceil((2 * r.hd) / step));
    for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) { const u = -r.hw + (2 * r.hw * i) / a, v = -r.hd + (2 * r.hd * j) / b; if (!f(r.x + u * c + v * s, r.z - u * s + v * c)) return false; }
    return true;
  }
  /** True when the rectangle lies at least `margin` beyond every barrier and on nothing already placed. */
  free(r: Rect, margin: number, opts: { sight?: boolean; occ?: number } = {}): boolean {
    const mask = (opts.occ ?? 1) & ~1; if (this.hits(r)) return false;
    return this.over(r, 3, (x, z) => {
      const c = this.cell(x, z); if (c < 0) return false;
      if (this.occ[c] & mask) return false; if (opts.sight && this.sight[c]) return false;
      return this.clear[c] > margin + 14 || this.exact(x, z) >= margin;
    });
  }
  private keys(r: Rect, pad: number, f: (k: number) => boolean | void): boolean { const e = Math.hypot(r.hw, r.hd) + pad, a = Math.floor((r.x - e) / 32), b = Math.floor((r.x + e) / 32), c = Math.floor((r.z - e) / 32), d = Math.floor((r.z + e) / 32); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) if (f((i + 2048) * 4096 + j + 2048)) return true; return false; }
  /** Does the rectangle touch anything built? */
  hits(r: Rect): boolean { return this.keys(r, 0, k => { const l = this.rects.get(k); if (l) for (const q of l) if (overlap(r, q, q.pad)) return true; }); }
  /** Marks ground as taken. Bit 1 also records the rectangle, with `grow` metres to keep free around it. */
  mark(r: Rect, bit = 1, grow = 0) {
    if (bit === 1) { const e = { ...r, pad: grow }; this.keys(r, grow, k => { const l = this.rects.get(k); if (l) l.push(e); else this.rects.set(k, [e]); }); } this.over({ ...r, hw: r.hw + grow, hd: r.hd + grow }, 2.5, (x, z) => { const c = this.cell(x, z); if (c >= 0) this.occ[c] |= bit; return true; });
  }
  /** Lowest and highest ground under a rectangle. */
  span(r: Rect): { lo: number; hi: number } { let lo = 1e9, hi = -1e9; this.over(r, 5, (x, z) => { const h = this.ground(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); return true; }); return { lo, hi }; }
  /** Position `off` metres beyond the barrier at s, with the yaw that faces the road and the yaw along it. */
  beside(s: number, side: 'L' | 'R', off: number, out: { x: number; y: number; z: number; face: number }): void {
    const t = this.track, sg = side === 'R' ? 1 : -1, p: V3 = out as V3, i = t.index(s), rx = -t.tz[i] * sg, rz = t.tx[i] * sg, w = t.wallAt(s, side) + off;
    t.pointAt(s, w * sg, p); out.face = Math.atan2(-rx, -rz);
  }
}

/** Separating axis test of two ground rectangles, the second grown by `pad`. */
export function overlap(a: Rect, b: Rect, pad = 0): boolean {
  const dx = b.x - a.x, dz = b.z - a.z; for (const [p, q, pp, qp] of [[a, b, 0, pad], [b, a, pad, 0]] as const) {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), e = q.yaw - p.yaw, ce = Math.abs(Math.cos(e)), se = Math.abs(Math.sin(e)), u = Math.abs(dx * c - dz * s), v = Math.abs(dx * s + dz * c), hw = q.hw + qp, hd = q.hd + qp;
    if (u > p.hw + pp + hw * ce + hd * se || v > p.hd + pp + hw * se + hd * ce) return false;
  } return true;
}
/** Sea level for the coast theme, or null. Guarantees that there is a sea to look at and that it never reaches the road. */
export function seaLevel(track: TrackModel): number | null {
  if (track.def.theme !== 'coast' || track.terrain.nx === 0) return null;
  const h = track.terrain.h, top = track.bounds.minY - 1.6, want = Math.min(0, top); let below = 0, c = 0; const smp: number[] = [];
  for (let i = 0; i < h.length; i += 37) { c++; if (h[i] < want - 0.5) below++; smp.push(h[i]); }
  if (below / c >= 0.16) return want;
  smp.sort((a, b) => a - b); return clamp(smp[Math.floor(smp.length * 0.2)] + 0.5, want, top);
}
export const side = (sg: number): 'L' | 'R' => (sg > 0 ? 'R' : 'L');
export { mod };
