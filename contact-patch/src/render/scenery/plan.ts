// Decides where everything stands. Pure data, seeded, no three.js: the same TrackDef always gives the same place.
import { clamp, lerp, mod, smoothstep, type V3 } from '../../core/math';
import { fbm2, noise2, Rng } from '../../core/rng';
import type { ThemeId, WallType } from '../../core/types';
import type { TrackModel } from '../../track/model';
import { generateTvCameras } from '../camera/tv';
import { Corridor } from '../corridor';
import { horizonRise } from '../terrain';
import type { Builder } from './builder';
import { Field, seaLevel, type Rect } from './field';
import { HEIGHT, type SpeciesId } from './plants';
import * as P from './props';
import { THEMES } from './themes';
import { LANDMARKS } from './views';

/** Something built. `rect` is its footprint on the ground. */
export interface Item { kind: string; rect: Rect; y: number; margin: number; draw: (b: Builder) => void }
/** Something that spans the road: `clear` metres of free height above the highest road point, legs beyond the barriers. */
export interface Span { kind: string; s: number; clear: number; legs: Rect[] }
/** A view that was composed on purpose: from the road at s, looking at x, y, z. */
export interface View { name: string; kind: string; s: number; x: number; y: number; z: number; dist: number }
/** How far built things reach up, metres, for the lines of sight. Anything not listed counts as 12. */
const TALL: Record<string, number> = { ad: 2.1, tyres: 1.2, stonewall: 0.9, bollard: 1, bench: 1, planter: 1.6, fence: 1.1, cow: 1.5, hay: 1.5, chevron: 1.8, solar: 2.2, parasol: 2.4, stall: 3, car: 1.5, truck: 4, tent: 5, camp: 4, marshal: 3.6, logs: 2, rock: 2.5, dune: 3, jetty: 1.5, street: 1.6, shelter: 2.6, kiosk: 2.7, hoarding: 6.4, camera: 8, screen: 8, house: 9, cabin: 7, bungalow: 7, cottages: 6, chalet: 10, pavilion: 9 };
/** Posts: they may stand in a TV picture, but not right in front of the lens. */
const THIN = new Set(['lamp', 'mast', 'camera']);
/** Per plant: x, y, z, scale, yaw, phase, tint, stretch, rank. */
export const PLANT = 9;
export interface Flag { x: number; y: number; z: number; yaw: number; color: number; w: number; h: number; marshal: boolean; sector: number; s: number }
export interface Lamp { x: number; y: number; z: number; size: number; color: number; kind: 'mast' | 'street' | 'small'; ax: number; az: number; reach: number }
export interface Plan {
  theme: ThemeId; sea: number | null; field: Field; items: Item[]; spans: Span[];
  plants: Map<SpeciesId, number[]>;
  /** Woods on the hills beyond the map, drawn as pictures only. Same layout as `plants`. */
  far: Map<SpeciesId, number[]>;
  /** Tea hedges: x, y, z, yaw, pitch, length, shade, random 0..1 + 1 if the far end is loose + 2 if the near end is. */
  rows: number[];
  /** Spectators: x, y, z, yaw, seed (0..1 seated, 1..2 standing, 3 marshal). */
  people: number[];
  flags: Flag[]; lamps: Lamp[];
  views: View[];
  /** Drawn with the skyline: far away, never culled by distance, no shadows. */
  distant: { x: number; z: number; draw: (b: Builder) => void }[];
  /** Wedges of sky kept free of skyline towers: from ex, ez to x, z, `r` metres to each side at the far end. */
  clearings: { ex: number; ez: number; x: number; z: number; r: number }[];
  /** x, z, yaw, kind, seed: boats float on the sea. */
  boats: number[];
  /** Mist banks: x, y, z, size. */
  mist: number[];
  /** Balloons: x, y, z, seed. Birds: flock centres x, y, z, radius, count. */
  balloons: number[]; birds: number[];
  startLights: { x: number; y: number; z: number; yaw: number } | null;
  ms: number;
}

export class Planner {
  readonly track: TrackModel; readonly f: Field; readonly rng: Rng; readonly plan: Plan; readonly theme: ThemeId; readonly density: number; readonly seed: number;
  private readonly p: { x: number; y: number; z: number; face: number } = { x: 0, y: 0, z: 0, face: 0 };
  constructor(track: TrackModel, drawn?: Field['drawn']) {
    this.track = track; const d = track.def; this.theme = d.theme; this.seed = d.scenery.seed; this.density = clamp(d.scenery.density, 0.1, 2); this.rng = new Rng(d.scenery.seed * 7919 + 17);
    const sea = seaLevel(track); this.f = new Field(track, sea, 420, d.theme === 'city' ? 0.5 : 1);
    // Only the extents of the road's mesh are needed here, not the corridor's racing line, so its constructor is skipped
    if (!drawn) { const c = Object.create(Corridor.prototype) as any; c.track = track; c.outL = c.extent(-1); c.outR = c.extent(1); drawn = c; } this.f.drawn = drawn!;
    this.plan = { theme: d.theme, sea, field: this.f, items: [], spans: [], plants: new Map(), far: new Map(), rows: [], people: [], flags: [], lamps: [], boats: [], mist: [], balloons: [], birds: [], startLights: null, views: [], distant: [], clearings: [], ms: 0 };
    this.f.openTv(generateTvCameras(track));
  }
  get dry() { return this.f.sea + 0.7; }
  h(x: number, z: number) { return this.f.ground(x, z); }
  /** Puts a built thing down if its footprint is clear of barriers, sight lines and everything placed before. */
  put(kind: string, x: number, z: number, yaw: number, w: number, d: number, draw: (b: Builder, low: number) => void, o: { margin?: number; sight?: boolean; level?: 'mid' | 'hi' | 'centre'; maxDrop?: number; wet?: boolean; grow?: number; lift?: number; force?: boolean; tall?: number } = {}): Item | null {
    const rect: Rect = { x, z, yaw, hw: w / 2, hd: d / 2 }, margin = o.margin ?? 1.2; if (!this.f.free(rect, margin, { sight: o.sight ?? true, occ: 1 })) return null;
    const { lo, hi } = this.f.span(rect); if (!o.wet && lo < this.dry) return null; if (hi - lo > (o.maxDrop ?? 3.2)) return null;
    const y = (o.level === 'hi' || o.level === undefined ? hi : o.level === 'mid' ? (lo + hi) / 2 : this.h(x, z)) + (o.lift ?? 0), low = Math.min(0, lo - y);
    if (!o.force) { const f = this.f, top = y + (o.tall ?? TALL[kind] ?? 12), thin = THIN.has(kind); if (!f.over(rect, 3, (a, b) => { const c = f.cell(a, b); return c < 0 || (thin ? !f.lens[c] : f.low[c] >= top); })) return null; } const it: Item = { kind, rect, y, margin, draw: b => { b.at(x, y, z, yaw); draw(b, low); } }; this.plan.items.push(it); this.f.mark(rect, 1, o.grow ?? 1); return it;
  }
  /** Same, `off` metres (to its front face) beyond the barrier at s. */
  side(kind: string, s: number, sd: 'L' | 'R', off: number, w: number, d: number, draw: (b: Builder, low: number) => void, o: Parameters<Planner['put']>[7] & { turn?: number } = {}): Item | null { const p = this.p; this.f.beside(s, sd, off + d / 2, p); return this.put(kind, p.x, p.z, p.face + (o.turn ?? 0), w, d, draw, o); }
  plant(id: SpeciesId, x: number, z: number, scale: number, o: { margin?: number; tall?: boolean; tint?: number; stretch?: number; sink?: number; occ?: number; exact?: boolean } = {}): boolean {
    const f = this.f, m = o.margin ?? 2, c = f.cell(x, z); if (c >= 0) { if (f.occ[c] & (o.occ ?? 1)) return false; if (f.clear[c] < m + 14 && f.exact(x, z) < m) return false; if (o.tall !== false && f.sight[c]) return false; }
    const y = this.h(x, z); if (y < this.dry) return false; { const [H, R] = HEIGHT[id], top = y + H * scale * 1.05, e = R * scale * 0.8; if (f.crosses(x, z, top) || (R > 1.2 && (f.crosses(x + e, z, top) || f.crosses(x - e, z, top) || f.crosses(x, z + e, top) || f.crosses(x, z - e, top)))) return false; } const r = this.rng; let a = this.plan.plants.get(id); if (!a) this.plan.plants.set(id, (a = [])); a.push(x, y - (o.sink ?? 0.1) - (o.tall === false ? 0 : Math.min(0.5, this.f.slope(x, z, 3) * 0.7)), z, scale, r.range(0, 6.283), r.next(), o.tint ?? r.next(), o.stretch ?? r.range(0.92, 1.1), r.next()); return true;
  }
  /** Rows of trees standing evenly along the road. */
  avenue(id: SpeciesId, s0: number, len: number, sd: 'L' | 'R', off: number, gap: number, scale: number) { for (let q = 0; q < len; q += gap) { const p = this.p; this.f.beside(mod(s0 + q, this.track.length), sd, off, p); this.plant(id, p.x, p.z, scale * this.rng.range(0.94, 1.06), { margin: Math.min(off, 2.5) }); } }
  /**
   * Fills the map with plants on a jittered grid. `f` receives position, distance beyond the barriers and returns what grows there.
   * The grid gets coarser away from the road, where only the outline of a wood matters.
   */
  grow(cell: number, reach: number, f: (x: number, z: number, d: number) => { id: SpeciesId; s: number; p: number; o?: Parameters<Planner['plant']>[4] } | null) {
    const F = this.f, r = this.rng, W = (F.nx - 1) * 4, H = (F.nz - 1) * 4; cell /= Math.sqrt(this.density);
    for (let z = 0; z < H; z += cell) for (let x = 0; x < W; x += cell) {
      const px = F.x0 + x + r.range(0.08, 0.92) * cell, pz = F.z0 + z + r.range(0.08, 0.92) * cell, d = F.dist(px, pz); if (d < 1 || d > reach) continue;
      // Thin out with distance, but grow the survivors so that the wood stays closed
      const thin = d < 70 ? 1 : lerp(1, 0.3, smoothstep(70, 260, d)); if (r.next() > thin) continue; const q = f(px, pz, d); if (!q || r.next() > q.p) continue;
      this.plant(q.id, px, pz, q.s * (d < 70 ? 1 : lerp(1, 1.28, smoothstep(70, 260, d))), q.o);
    }
  }
  /** Looks for flat, free, dry places near the road. Best first, at least `sep` apart. */
  sites(n: number, o: { size: number; dMin: number; dMax: number; sep: number; tries?: number; score?: (x: number, z: number, d: number, slope: number) => number; sight?: boolean }): { x: number; z: number; y: number; face: number; d: number; s: number }[] {
    const t = this.track, c: { x: number; z: number; y: number; face: number; d: number; s: number; q: number }[] = [], out = { s: 0, lat: 0 };
    for (let i = 0; i < (o.tries ?? 160); i++) {
      const s = this.rng.range(0, t.length), sg = this.rng.next() < 0.5 ? 1 : -1, off = this.rng.range(o.dMin, o.dMax) + o.size / 2, k = t.index(s), W = t.wallAt(s, sg > 0 ? 'R' : 'L') + off, x = t.x[k] - t.tz[k] * sg * W, z = t.z[k] + t.tx[k] * sg * W, d = this.f.dist(x, z); if (d < o.dMin) continue;
      const y = this.h(x, z); if (y < this.dry + 0.3 || !this.f.free({ x, z, yaw: 0, hw: o.size / 2, hd: o.size / 2 }, 2, { sight: o.sight ?? true })) continue; const sl = this.f.slope(x, z, o.size / 2);
      t.project(x, z, -1, out); const e = t.index(out.s); c.push({ x, z, y, d, s: out.s, face: Math.atan2(t.x[e] - x, t.z[e] - z), q: sl * 6 - (o.score ? o.score(x, z, d, sl) : 0) });
    }
    c.sort((a, b) => a.q - b.q); const res: typeof c = []; for (const e of c) { if (res.length >= n) break; if (res.every(r => Math.hypot(r.x - e.x, r.z - e.z) > o.sep)) res.push(e); } return res;
  }
  /**
   * Composes a view: finds the best place for a landmark in the picture a driver has at s, builds it there and keeps the line of sight open
   * from `run` metres of road. Prefers what stands high, big and near the middle of the picture, clear of hills and buildings.
   */
  vista(name: string, kind: string, s: number, w: number, d: number, h: number, draw: (b: Builder, low: number, x: number, z: number, yaw: number, y: number) => void, o: { min?: number; max?: number; arc?: number; run?: number; margin?: number; maxDrop?: number; turn?: number; wet?: boolean; wood?: boolean; score?: (x: number, z: number, y: number) => number; level?: 'mid' | 'hi' | 'centre'; aim?: number } = {}): Item | null {
    const t = this.track, F = this.f, run = o.run ?? 130, eyes = [0, 0.3, 0.6, 0.9].map(k => { const q = mod(s + run * k, t.length), e: V3 = { x: 0, y: 0, z: 0 }, i = t.index(q); t.pointAt(q, 0, e); return { x: e.x, y: e.y + 1.2, z: e.z, tx: t.tx[i], tz: t.tz[i] }; });
    const c: { x: number; z: number; q: number; see: boolean[] }[] = [], arc = o.arc ?? 0.3, lo = o.min ?? 70, hi = o.max ?? 330, m = eyes[1];
    const open = (e: (typeof eyes)[0], x: number, y: number, z: number) => { const L = Math.hypot(x - e.x, z - e.z); for (let a = 14; a < L - Math.max(w, d) * 0.6; a += 9) { const u = a / L, X = e.x + (x - e.x) * u, Z = e.z + (z - e.z) * u, k = F.cell(X, Z); let g = t.terrainHeight(X, Z); if (k >= 0 && F.clear[k] < 48) g = F.clear[k] < 1 ? F.ground(X, Z) + 0.9 : g; if (k >= 0 && F.occ[k] & 1) g += 9; if (e.y + (y - e.y) * u < g + 0.3) return false; } return true; };
    for (let a = -arc; a <= arc + 1e-6; a += arc / 9) for (let D = lo; D <= hi; D += Math.max(8, D * 0.06)) {
      const co = Math.cos(a), sn = Math.sin(a), dx = m.tx * co - m.tz * sn, dz = m.tz * co + m.tx * sn, x = m.x + dx * D, z = m.z + dz * D, k = F.cell(x, z); if (k < 0 || F.clear[k] < Math.min(w, d) / 2 + 2) continue; const y = this.h(x, z); if (!o.wet && y < this.dry + 0.3) continue;
      const see = eyes.map(e => { const L = Math.hypot(x - e.x, z - e.z), f = ((x - e.x) * e.tx + (z - e.z) * e.tz) / L; return f > 0.8 && open(e, x, y + h * (o.aim ?? 0.35), z); }), n = see.filter(Boolean).length; if (!n) continue;
      c.push({ x, z, see, q: n * 0.55 + Math.min(1.7, (h / D) * 7 + (w / D) * 2) + clamp((y - m.y) / D, -0.1, 0.25) * 4 - (Math.abs(a) / arc) * 0.5 + (o.score?.(x, z, y) ?? 0) });
    }
    c.sort((a, b) => b.q - a.q); let tried = 0; for (const e of c) { if (++tried > 260) break; const yaw = Math.atan2(m.x - e.x, m.z - e.z) + (o.turn ?? 0), at = { x: 0, y: 0 }; let it = this.put(kind, e.x, e.z, yaw, w, d, () => {}, { margin: o.margin ?? 4, maxDrop: o.maxDrop ?? 5, tall: h, grow: 4, wet: o.wet, level: o.level }); void at; if (!it) continue;
      it.draw = b => { b.at(e.x, it!.y, e.z, yaw); draw(b, Math.min(0, F.span(it!.rect).lo - it!.y), e.x, e.z, yaw, it!.y); };
      const D = Math.hypot(e.x - m.x, e.z - m.z), k0 = e.see[1] ? 0.3 : [0, 0.3, 0.6, 0.9][e.see.indexOf(true)], eye = eyes[Math.round(k0 / 0.3)]; this.plan.clearings.push({ ex: eye.x, ez: eye.z, x: e.x + (e.x - eye.x) * 3, z: e.z + (e.z - eye.z) * 3, r: w * 1.6 }); this.plan.views.push({ name, kind, s: mod(s + run * k0, t.length), x: e.x, y: it.y + h * 0.5, z: e.z, dist: D });
      // The line of sight: open from the building's foot upwards, as wide as the building. In a wood that cuts a ride through the trees
      const foot = it.y + h * (o.wood ? 0.45 : 0.22); eyes.forEach((q, i) => { if (!e.see[i]) return; const L = Math.hypot(e.x - q.x, e.z - q.z), rx = -(e.z - q.z) / L, rz = (e.x - q.x) / L, W = w * 0.5 + 2; for (let k = -W; k <= W + 0.01; k += Math.max(3.5, (2 * W) / Math.ceil((2 * W) / 6))) F.keep(q.x, q.y - 0.2, q.z, e.x + rx * k, foot, e.z + rz * k, 4); }); return it;
    } return null;
  }
  /** Keeps a wide view open from the road at s toward a point on the horizon (the sea, a valley): `half` is half the angle. */
  window(name: string, s: number, run: number, angle: number, half: number, reach: number, rise = 0) {
    const t = this.track, p: V3 = { x: 0, y: 0, z: 0 }; for (let q = 0; q <= run; q += 22) { const S = mod(s + q, t.length), i = t.index(S), i0 = t.index(mod(s + run / 2, t.length)); t.pointAt(S, 0, p); for (let a = angle - half; a <= angle + half + 1e-6; a += 0.035) { const c = Math.cos(a), n = Math.sin(a), dx = t.tx[i0] * c - t.tz[i0] * n, dz = t.tz[i0] * c + t.tx[i0] * n; this.f.keep(p.x, p.y + 1.6, p.z, p.x + dx * reach, p.y + 1.6 + rise, p.z + dz * reach, 4); if (q === 0 && Math.abs(a - angle) < 0.018) this.plan.views.push({ name, kind: 'window', s: S, x: p.x + dx * reach, y: p.y, z: p.z + dz * reach, dist: reach }); } void i; }
  }
  flag(x: number, y: number, z: number, yaw: number, color: number, w = 1.5, h = 1, m?: { sector: number; s: number }) { this.plan.flags.push({ x, y, z, yaw, color, w, h, marshal: !!m, sector: m?.sector ?? 0, s: m?.s ?? 0 }); }
  crowdOn(x: number, y: number, z: number, yaw: number, stand = 1) { this.plan.people.push(x, y, z, yaw, this.rng.next() * 0.99 + stand); }
  /** A loose group of standing people. */
  crowd(cx: number, cz: number, n: number, rad: number, face: number, margin = 1) { for (let i = 0; i < n; i++) { const a = this.rng.range(0, 6.283), q = Math.sqrt(this.rng.next()) * rad, x = cx + Math.cos(a) * q, z = cz + Math.sin(a) * q, c = this.f.cell(x, z); if (c < 0 || this.f.occ[c] & 1 || this.f.exact(x, z) < margin) continue; const y = this.h(x, z); if (y > this.dry) this.crowdOn(x, y, z, face + this.rng.range(-0.5, 0.5)); } }
  lamp(x: number, y: number, z: number, size: number, color: number, kind: Lamp['kind'], ax = x, az = z, reach = 0) { this.plan.lamps.push({ x, y, z, size, color, kind, ax, az, reach }); }

  /** Scatters woods over the land beyond the map: `rise` is the renderer's horizon shape, `f` says what grows where. */
  beyond(n: number, dMax: number, f: (x: number, z: number, y: number, d: number) => { id: SpeciesId; s: number } | null) {
    // Same rings and border steps as the horizon mesh in render/terrain.ts, so that trees stand on its flat facets
    const T = this.track.terrain, t = this.track, X0 = T.x0, Z0 = T.z0, X1 = X0 + (T.nx - 1) * T.cell, Z1 = Z0 + (T.nz - 1) * T.cell, mx = (X0 + X1) / 2, mz = (Z0 + Z1) / 2, fine = this.theme === 'alpine' || this.theme === 'teahills', R = fine ? [0, 60, 140, 240, 360, 500, 660, 840, 1040, 1260, 1500, 1750, 2000, 2250, 2500] : [0, 60, 140, 250, 400, 600, 850, 1150, 1500, 1950, 2500], B: [number, number][] = [], r = this.rng; // the same rings as terrain.ts, so that trees stand on its triangles
    for (const [ax, az, bx, bz] of [[X0, Z0, X1, Z0], [X1, Z0, X1, Z1], [X1, Z1, X0, Z1], [X0, Z1, X0, Z0]]) { const k = Math.max(2, Math.round(Math.hypot(bx - ax, bz - az) / (fine ? 44 : 64))); for (let i = 0; i < k; i++) B.push([lerp(ax, bx, i / k), lerp(az, bz, i / k)]); }
    const V = (i: number, q: number): [number, number, number] => { const b = B[i % B.length], dx = b[0] - mx, dz = b[1] - mz, l = Math.hypot(dx, dz), k = (l + R[q]) / l, x = mx + dx * k, z = mz + dz * k; return [x, t.terrainHeight(x, z) + (R[q] > 0 ? horizonRise(t, x, z, R[q]) : 0), z]; };
    let put = 0; for (let e = 0; e < n * 8 && put < n; e++) { const i = Math.floor(r.next() * B.length), w = Math.pow(r.next(), 0.75) * dMax; let q = 0; while (q < R.length - 2 && R[q + 1] < w) q++; const a = V(i, q), b = V(i + 1, q), c = V(i, q + 1), d = V(i + 1, q + 1); const wood = noise2((a[0] + c[0]) / 700, (a[2] + c[2]) / 700, this.seed + 21); if (wood < -0.1 && r.next() < 0.8) continue;
      for (let m = 0; m < 5; m++) { let u = r.next(), v = r.next(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const flip = r.next() < 0.5, P = flip ? [d, c, b] : [a, b, c], x = P[0][0] + (P[1][0] - P[0][0]) * u + (P[2][0] - P[0][0]) * v, y = P[0][1] + (P[1][1] - P[0][1]) * u + (P[2][1] - P[0][1]) * v, z = P[0][2] + (P[1][2] - P[0][2]) * u + (P[2][2] - P[0][2]) * v; const o = y > this.dry ? f(x, z, y, w) : null; if (!o) continue; let l = this.plan.far.get(o.id); if (!l) this.plan.far.set(o.id, (l = [])); l.push(x, y - 0.6, z, o.s, r.range(0, 6.28), r.next(), r.next(), r.range(0.8, 1.05), r.next()); put++; } }
  }
  /** Ground of the country beyond the map, for the few buildings out there. */
  farGround(x: number, z: number): number {
    const T = this.track.terrain, X0 = T.x0, Z0 = T.z0, X1 = X0 + (T.nx - 1) * T.cell, Z1 = Z0 + (T.nz - 1) * T.cell, mx = (X0 + X1) / 2, mz = (Z0 + Z1) / 2, dx = x - mx, dz = z - mz, k = Math.max(Math.abs(dx) / ((X1 - X0) / 2), Math.abs(dz) / ((Z1 - Z0) / 2)), d = Math.hypot(dx, dz) * (1 - 1 / Math.max(1, k)); return this.track.terrainHeight(x, z) + (d > 0 ? horizonRise(this.track, x, z, d) : 0);
  }
  /** Lights and roofs of a village on the far slopes, in the direction `a` (radians, as atan2(z, x)) from the middle of the map. */
  farVillage(a: number, d: number, n: number, wall: number[], roof: number[], spire = true) {
    const b = this.track.bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, r = this.rng, half = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2, D = half + d; for (let tr = 0; tr < 14; tr++) {
      const A = a + (tr % 2 ? 1 : -1) * tr * 0.09, X = cx + Math.cos(A) * D, Z = cz + Math.sin(A) * D; if (this.farGround(X, Z) < this.dry + 3 || this.f.cell(X, Z) >= 0) continue;
      const q: number[][] = []; for (let i = 0; i < n; i++) { const u = r.gauss() * 46, v = r.gauss() * 34, x = X + u, z = Z + v, y = this.farGround(x, z); if (y > this.dry + 1) q.push([x, y, z, Math.atan2(cx - x, cz - z) + r.range(-0.5, 0.5), r.range(9, 15), r.range(5, 9), r.int(1, 120), r.pick(wall), r.pick(roof)]); } const y0 = this.farGround(X, Z);
      this.plan.distant.push({ x: X, z: Z, draw: g => { for (const [x, y, z, yaw, w, h, sd, wl, rf] of q) { g.at(x, y, z, yaw); g.box(0, -5, 0, w, h + 5, w * 0.75, { side: { tex: 'fOld', tile: 14, color: wl, glow: 0.9, seed: sd }, top: null }); g.gable(0, h, 0, w, w * 0.75, w * 0.28, 0.4, { tex: 'plain', color: rf }, { tex: 'plain', color: wl }); } if (spire) { g.at(X, y0, Z, 0); g.box(0, -4, 0, 6, 26, 6, { side: { tex: 'plain', color: wall[0] }, top: null }); g.tube(0, 22, 0, 4.2, 0.1, 13, 4, { tex: 'plain', color: roof[0] }); } } }); return;
    }
  }
  // ───────────────────────────── what every circuit has
  common(landmarks: () => void) { this.pits(); this.startGantry(); this.stands(); landmarks(); this.bridges(); this.marshals(); this.corners(); this.boards(); this.paddock(); }
  private pits() {
    const t = this.track, pit = t.pit; if (!pit) return; const n = pit.boxS.length, D = 13, up = this.theme === 'city' || this.theme === 'desert' ? 2 : 1, pitch = n > 1 ? Math.abs(mod(pit.boxS[1] - pit.boxS[0] + t.length / 2, t.length) - t.length / 2) : 12, bays: { x: number; z: number; yaw: number; y: number; w: number }[] = [];
    const p = this.p; for (let k = 0; k < n; k++) { this.f.beside(pit.boxS[k], pit.side, 2.8 + D / 2, p); /* the gantry leg stands in front */ bays.push({ x: p.x, z: p.z, yaw: p.face, y: 0, w: pitch }); }
    let put = 0; bays.forEach((b, k) => { const it = this.put('pit', b.x, b.z, b.yaw, b.w - 0.1, D, (g, low) => P.pitBay(g, b.w + 0.05, D, low, k, n, this.theme, up), { margin: 0.25, sight: false, maxDrop: 6, grow: 0, level: 'centre', force: true }); if (it) { put++; if (k % 2 === 0) { const c = Math.cos(b.yaw), s = Math.sin(b.yaw); this.flag(b.x + s * 6, it.y + 4.4 + up * 3.2 + 0.8, b.z + c * 6, b.yaw + 1.2, [0xd9362b, 0x2a6fb8, 0xf2b52a, 0x2f8a62][k % 4], 1.6, 1.05); } } }); void put;
    const e = pit.boxS[pit.sign > 0 ? 0 : 0]; const ts = mod(e - pitch * 0.5 - 5.5, t.length); this.side('tower', ts, pit.side, 2.8, 9, 9, (b, low) => P.controlTower(b, low, this.seed), { margin: 0.3, sight: false, maxDrop: 5, level: 'centre', force: true });
  }
  private startGantry() {
    const t = this.track, s = 24, i = t.index(s), wl = t.wallAt(s, 'L') + 1.2, wr = t.wallAt(s, 'R') + 1.2, clear = 6.6; let top = -1e9; for (let l = -t.wl[i]; l <= t.wr[i]; l += 1) top = Math.max(top, t.heightAt(s, l, t.x[i] - t.tz[i] * l, t.z[i] + t.tx[i] * l));
    const yaw = Math.atan2(-t.tx[i], -t.tz[i]), a: V3 = { x: 0, y: 0, z: 0 }, b: V3 = { x: 0, y: 0, z: 0 }; t.pointAt(s, -wl, a); t.pointAt(s, wr, b); const y = top; // facing the grid, local +X points to the driver's right
    const legs: Rect[] = [{ x: a.x, z: a.z, yaw, hw: 0.8, hd: 0.8 }, { x: b.x, z: b.z, yaw, hw: 0.8, hd: 0.8 }]; for (const l of legs) this.f.mark(l, 1, 1); this.plan.spans.push({ kind: 'gantry', s, clear, legs });
    const cx = (t.wr[i] - t.wl[i]) / 2; this.plan.items.push({ kind: 'gantry', rect: { x: t.x[i], z: t.z[i], yaw, hw: 0, hd: 0 }, y, margin: -1e9, draw: g => { g.at(t.x[i], y, t.z[i], yaw); P.gantry(g, -wl, wr, a.y - y, b.y - y, clear, cx, t.wl[i] + t.wr[i]); } });
    const c = Math.cos(yaw), sn = Math.sin(yaw); this.plan.startLights = { x: t.x[i] + cx * c + 1.14 * sn, y: y + clear + 0.12, z: t.z[i] - cx * sn + 1.14 * c, yaw };
  }
  private stands() {
    const t = this.track, list: { s: number; side: 'L' | 'R'; len: number }[] = t.def.scenery.grandstands.map(g => ({ s: t.sOfU(g.u), side: g.side, len: g.length })), pit = t.pit;
    if (!list.length) { // main straight opposite the pits, then the outside of the slowest corners
      const sd = pit ? (pit.side === 'R' ? 'L' : 'R') : 'L'; list.push({ s: mod(-30, t.length), side: sd, len: 90 }, { s: 60, side: sd, len: 60 }); for (const c of [...t.corners].sort((a, b) => a.radius - b.radius).slice(0, 3)) list.push({ s: mod(c.apex + 14, t.length), side: c.dir > 0 ? 'R' : 'L', len: 40 });
    }
    list.forEach((g, gi) => {
      const rows = g.len >= 50 ? 13 : 9, D = P.standDepth(rows), parts = Math.max(1, Math.round(g.len / 30)), L = clamp(g.len / parts, 12, 40), roofed = g.len >= 45 || gi === 0; let ok = 0;
      for (let k = 0; k < parts; k++) {
        const s = mod(g.s + (k - (parts - 1) / 2) * L, t.length); let it: Item | null = null; for (const force of [false, true]) { for (const off of [3, 4.5, 7, 10, 14]) { it = this.side('stand', s, g.side, off, L - 0.3, D, (b, low) => P.grandstand(b, L - 0.3, rows, low, this.seed + gi * 7, roofed), { margin: 1.5, sight: false, maxDrop: 9, level: 'mid', force }); if (it) break; } if (it) break; } if (!it) continue; ok++;
        const { x, z, yaw } = it.rect, c = Math.cos(yaw), sn = Math.sin(yaw), fill = this.rng.range(0.55, 0.85), it2 = it; P.standSeats(L - 0.3, rows, (lx, ly, lz) => { if (this.rng.next() < fill * (0.75 + 0.35 * noise2(lx * 0.3 + gi * 9, lz * 0.5, 3))) this.crowdOn(x + lx * c + lz * sn, it2.y + ly, z - lx * sn + lz * c, yaw, 0); });
        for (const q of [-0.5, 0.5]) { const lx = q * (L - 2), lz = -D / 2 + 0.3; this.flag(x + lx * c + lz * sn, it.y + 1.7 + rows * 0.46 + (roofed ? 4.6 : 1.4), z - lx * sn + lz * c, yaw + 0.9, [0xd9362b, 0xf2b52a, 0x2a6fb8, 0xffffff][(gi + k) % 4], 2.1, 1.3); }
        if (roofed) this.lamp(x + sn * D * 0.2, it.y + 11, z + c * D * 0.2, 5, 0xfff0d0, 'small');
      } void ok;
      this.side('screen', mod(g.s + g.len / 2 + 14, t.length), g.side, 6, 9.4, 4.5, (b, low) => P.videoWall(b, low, gi), { maxDrop: 3 });
    });
  }
  private spanAt(s: number): { clear: number; wl: number; wr: number; top: number; i: number } | null {
    const t = this.track, i = t.index(s), pit = t.pit; if (pit && t.pitOffset(s) !== null) return null; const wl = t.wallAt(s, 'L') + 1.6, wr = t.wallAt(s, 'R') + 1.6; if (wl + wr > 62) return null; let top = -1e9; for (let l = -t.wl[i] - 1; l <= t.wr[i] + 1; l += 1) for (const e of [-3, 0, 3]) { const k = t.index(s + e); top = Math.max(top, t.heightAt(mod(s + e, t.length), l, t.x[k] - t.tz[k] * l, t.z[k] + t.tx[k] * l)); } return { clear: 6.4, wl, wr, top, i };
  }
  private bridges() {
    const t = this.track, want = clamp(Math.round(t.length / 1700), 1, 4), used: number[] = [24]; const cand: { s: number; q: number }[] = [];
    for (let s = 150; s < t.length - 120; s += 22) { const e = this.spanAt(s); if (!e) continue; let k = 0; for (let q = -40; q <= 40; q += 10) k += Math.abs(t.curvature[t.index(s + q)]); cand.push({ s, q: k * 40 + (e.wl + e.wr) * 0.12 + Math.abs(t.grade[e.i]) * 6 + this.rng.next() * 1.2 }); }
    cand.sort((a, b) => a.q - b.q); let n = 0;
    for (const c of cand) {
      if (n >= want) break; if (used.some(u => { const d = Math.abs(u - c.s); return Math.min(d, t.length - d) < t.length / (want + 1.6); })) continue; const e = this.spanAt(c.s)!, a: V3 = { x: 0, y: 0, z: 0 }, b: V3 = { x: 0, y: 0, z: 0 }; t.pointAt(c.s, -e.wl, a); t.pointAt(c.s, e.wr, b); const yaw = Math.atan2(-t.tx[e.i], -t.tz[e.i]), rx = -t.tz[e.i], rz = t.tx[e.i], ST = 9;
      if (Math.max(a.y, b.y) - e.top > 3.2) continue; const legs: Rect[] = [{ x: a.x - rx * ST / 2, z: a.z - rz * ST / 2, yaw, hw: ST / 2, hd: 2 }, { x: b.x + rx * ST / 2, z: b.z + rz * ST / 2, yaw, hw: ST / 2, hd: 2 }]; if (!legs.every(l => this.f.free(l, 0.2) && this.f.span(l).lo > this.dry)) continue;
      for (const l of legs) this.f.mark(l, 1, 1.5); this.plan.spans.push({ kind: 'bridge', s: c.s, clear: e.clear, legs }); const y = e.top, ya = a.y - y, yb = b.y - y, k = n * 4 + 1; this.plan.items.push({ kind: 'bridge', rect: { x: t.x[e.i], z: t.z[e.i], yaw, hw: 0, hd: 0 }, y, margin: -1e9, draw: g => { g.at(t.x[e.i], y, t.z[e.i], yaw); P.bridge(g, -e.wl, e.wr, ya, yb, e.clear, k, this.theme); } });
      for (let q = 0; q < 9; q++) { const l = this.rng.range(-e.wl + 1, e.wr - 1), side = this.rng.next() < 0.5 ? 1 : -1; this.crowdOn(t.x[e.i] + rx * l + t.tx[e.i] * side * 1.1, y + e.clear + 0.56, t.z[e.i] + rz * l + t.tz[e.i] * side * 1.1, yaw + (side > 0 ? Math.PI : 0)); }
      used.push(c.s); n++;
    }
  }
  private marshals() {
    const t = this.track, n = Math.max(6, Math.round(t.length / 280)); for (let k = 0; k < n; k++) {
      const s0 = ((k + 0.5) / n) * t.length; let c = null as (typeof t.corners)[0] | null; for (const q of t.corners) { const d = mod(q.apex - s0 + t.length / 2, t.length) - t.length / 2; if (Math.abs(d) < 110) { c = q; break; } }
      const s = c ? mod(c.s0 - 12, t.length) : s0, sd: 'L' | 'R' = c ? (c.dir > 0 ? 'R' : 'L') : k % 2 ? 'L' : 'R'; let it: Item | null = null; for (const [ds, e] of [[0, sd], [-18, sd], [16, sd], [0, sd === 'L' ? 'R' : 'L'], [-30, sd === 'L' ? 'R' : 'L']] as const) { it = this.side('marshal', mod(s + ds, t.length), e, 0.9, 3.2, 3, (b, low) => P.marshalHut(b, low, this.theme, k * 3 + 1), { margin: 0.7, sight: false, maxDrop: 1.8, level: 'hi' }); if (it) break; } if (!it) continue;
      const { x, z, yaw } = it.rect, co = Math.cos(yaw), sn = Math.sin(yaw), o = { s: 0, lat: 0 }; t.project(x, z, -1, o); const sec = o.s < t.sectors[1] ? 0 : o.s < t.sectors[2] ? 1 : 2, px = x + 1.25 * co + 1.1 * sn, pz = z - 1.25 * sn + 1.1 * co; this.flag(px, it.y + 2.1, pz, yaw, 0xffffff, 1.05, 0.8, { sector: sec, s: o.s }); this.crowdOn(x + 0.9 * co + 0.95 * sn, it.y + 0.84, z - 0.9 * sn + 0.95 * co, yaw); this.plan.people[this.plan.people.length - 1] = 3;
    }
  }
  private corners() {
    const t = this.track; t.corners.forEach((c, k) => {
      const out: 'L' | 'R' = c.dir > 0 ? 'R' : 'L', len = mod(c.s1 - c.s0, t.length), type: WallType = t.wallType(c.apex, out);
      if (c.radius < 130) { if (this.theme !== 'city') for (const q of [-9, 0, 9]) this.side('chevron', mod(c.apex - Math.min(20, len * 0.2) + q, t.length), out, 0.7, 4, 0.4, (b, low) => P.chevrons(b, 4, low, c.dir > 0 ? -1 : 1), { margin: 0.25, sight: false, grow: 0, maxDrop: 1 }); }
      if (type !== 'tyres' && c.radius < 90) for (let q = 0; q < Math.min(6, len / 7); q++) this.side('tyres', mod(c.apex + 6 + q * 5.4, t.length), out, 0.3, 4.9, 1.4, b => P.tyreStack(b, 7, 2, this.seed + q + k * 9), { margin: 0.15, sight: false, grow: 0, maxDrop: 1.2, level: 'centre' });
      if (k % 2 === 0) for (const ds of [30, 50, -40]) if (this.side('camera', mod(c.apex + ds, t.length), out, 3.5, 2.8, 2.8, (b, low) => P.cameraTower(b, low, 5.5 + (k % 3)), { sight: false, maxDrop: 1.8 })) break;
    });
  }
  private boards() {
    const t = this.track, L = t.length, r = this.rng; let k = r.int(0, 11), s = 60;
    while (s < L - 40) { // runs of boards with gaps, so that they read as sponsored places and not as wallpaper
      const sd: 'L' | 'R' = r.next() < 0.5 ? 'L' : 'R', n = r.int(4, 9), same = r.next() < 0.5, w = 7.2; k++; for (let i = 0; i < n; i++) { const b = same ? k : k + i; this.side('ad', mod(s + i * (w + 0.4), L), sd, 0.55, w, 0.9, (g, low) => P.board(g, w, b, low), { margin: 0.35, sight: false, grow: 0, maxDrop: 1.1, level: 'mid' }); } s += n * 7.6 + r.range(60, 190) * (this.theme === 'city' ? 0.7 : 1.15);
    }
    for (const c of this.track.corners) if (c.radius < 150 && r.next() < 0.75) { const b = r.int(0, 11); for (const off of [12, 18, 26]) if (this.side('hoarding', mod(c.apex - 8, L), c.dir > 0 ? 'R' : 'L', off, 13, 3, (g, low) => P.hoarding(g, 12, b, low, 3.2), { maxDrop: 2.8 })) break; }
  }
  private paddock() {
    const t = this.track, pit = t.pit, r = this.rng; if (!pit) return; const s0 = pit.boxS[0], span = mod(pit.boxS[pit.boxS.length - 1] - s0, t.length); const cols = [0xc7352b, 0x2a64a8, 0xf0f0ec, 0x23282d, 0x2f7f5c, 0xe39a2b];
    for (let q = 0; q <= span; q += 5.2) this.side('truck', mod(s0 + q, t.length), pit.side, 27, 3.2, 14.4, (b, low) => P.truck(b, low, Math.floor(q / 5.2), cols[Math.floor(q / 15) % 6]), { maxDrop: 1.6, sight: false, grow: 0, turn: Math.PI });
    for (let q = 6; q <= span; q += 26) this.side('tent', mod(s0 + q, t.length), pit.side, 50, 20, 7, (b, low) => P.marquee(b, 20, 7, low, cols[Math.floor(q / 26) % 6]), { maxDrop: 2, sight: false });
    for (let q = 0; q <= span; q += 3.1) for (const off of [66, 73]) if (r.next() < 0.8) { const c = r.pick([0xd8dcdc, 0x23272b, 0x8a9298, 0xa8322a, 0x2a4f82, 0x5b6a58, 0xe8e4da]); this.side('car', mod(s0 + q, t.length), pit.side, off, 1.9, 4.4, b => P.parkedCar(b, c), { maxDrop: 0.7, sight: false, grow: 0, turn: r.next() < 0.5 ? 0 : Math.PI, level: 'mid' }); }
    const p = this.p; for (let q = 0; q < 8; q++) { this.f.beside(mod(s0 + r.range(0, span), t.length), pit.side, r.range(18, 48), p); this.crowd(p.x, p.z, 7, 3, p.face, 14); }
  }
}

/** `drawn` = the road part's corridor when it exists already (same numbers, saves computing them twice). */
export function planScenery(track: TrackModel, drawn?: Field['drawn']): Plan {
  const t0 = typeof performance === 'undefined' ? 0 : performance.now(), p = new Planner(track, drawn); p.common(() => LANDMARKS[p.theme](p)); THEMES[p.theme](p); p.plan.ms = typeof performance === 'undefined' ? 0 : performance.now() - t0; return p.plan;
}
export { fbm2, noise2 };
