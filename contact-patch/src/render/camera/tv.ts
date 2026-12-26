import type { TrackModel } from '../../track/model';
import type { Side, WallType } from '../../core/types';
import { clamp, loopDelta, mod } from '../../core/math';
import { Rng } from '../../core/rng';

export type TvKind = 'ground' | 'low' | 'tower' | 'crane';
export interface TvCam {
  id: number; kind: TvKind; side: Side;
  /** Covers s0..s1 metres of track; s1 may pass the track length. */
  s0: number; s1: number;
  /** Lens position, world. A crane rises or sinks to y1 while the car crosses its range. */
  x: number; y: number; z: number; y1: number;
  /** Ground under it. */
  ground: number;
  /** Closest track position. */
  s: number;
  /** Share of the frame width a car should fill. */
  fill: number;
}
/** Heights the sight lines must clear, metres: what src/render/barriers.ts draws. Concrete and fence sections carry debris mesh, so lenses there stand on platforms above it. */
export const WALL_HEIGHT: Record<WallType, number> = { armco: 1.0, tyres: 1.1, concrete: 3.4, fence: 3.6 };
export const CAR_AIM = 0.4;

/** True when (x, z) lies between the barriers of any part of the circuit, or nearer than `margin` to them. */
export function insideCorridor(t: TrackModel, x: number, z: number, margin: number): boolean {
  const R = 90, step = 2;
  for (let i = 0; i < t.n; i += step) {
    const dx = x - t.x[i], dz = z - t.z[i]; if (dx > R || dx < -R || dz > R || dz < -R) continue;
    const al = dx * t.tx[i] + dz * t.tz[i]; if (Math.abs(al) > t.ds * step + 1) continue;
    const lat = -dx * t.tz[i] + dz * t.tx[i]; if (lat > 0 ? lat < t.wallR[i] + margin : -lat < t.wallL[i] + margin) return true;
  }
  return false;
}
const pr = { s: 0, lat: 0 };
/** Can the lens see a car at track position s? Checks ground and barriers. */
export function sees(t: TrackModel, x: number, y: number, z: number, s: number, aim = CAR_AIM): boolean {
  const q = { x: 0, y: 0, z: 0 }; t.pointAt(s, 0, q); const ty = q.y + aim, L = Math.hypot(q.x - x, q.z - z); let was = 0, wasLat = 0, hint = -1, k = 0;
  // The nearest piece of road is searched everywhere only now and then; in between, the search goes on from the last place
  for (let d = 0; d < L - 2; d += d < 24 ? 1.5 : 5, k++) {
    const u = d / L, px = x + (q.x - x) * u, pz = z + (q.z - z) * u, py = y + (ty - y) * u; hint = t.project(px, pz, k % 5 === 0 || Math.abs(wasLat) > 50 ? -1 : hint, pr);
    const h = t.heightAt(pr.s, pr.lat, px, pz); if (d > 0.5 && py < h + 0.25) return false;
    const side: Side = pr.lat > 0 ? 'R' : 'L', over = Math.abs(pr.lat) - t.wallAt(pr.s, side);
    if (d > 0 && over * was < 0 && Math.abs(pr.lat - wasLat) < 12 && py < h + WALL_HEIGHT[t.wallType(pr.s, side)] + 0.08) return false; was = over; wasLat = pr.lat;
  }
  return true;
}
const HEIGHTS: Record<TvKind, number> = { ground: 2.3, low: 1.45, tower: 6.5, crane: 3.4 };
const FILL: Record<TvKind, number> = { ground: 0.31, low: 0.42, tower: 0.25, crane: 0.21 };

/**
 * Places trackside cameras as a broadcaster would: outside each corner facing the cars as they arrive, one past the exit looking back,
 * and along the straights, always behind the barriers with a checked view of the road. Together they cover the whole lap.
 * Pure function of the track. Scenery can call it too, to keep trees out of the way.
 */
export function generateTvCameras(t: TrackModel): TvCam[] {
  const L = t.length, out: TvCam[] = [], rng = new Rng(t.def.id + '/tv');
  const blocked = (s: number, side: Side) => { // paddock buildings and grandstands stand here
    const p = t.pit; if (p && p.side === side && mod(s - p.sEntry, L) <= mod(p.sExit - p.sEntry, L)) return true;
    for (const g of t.def.scenery.grandstands) if (g.side === side && Math.abs(loopDelta(t.sOfU(g.u), s, L)) < g.length / 2 + 14) return true; return false;
  };
  const P = { x: 0, y: 0, z: 0 };
  /** Tries places around s; keeps the one that sees most of [a, b]. */
  const place = (s: number, side: Side, kind: TvKind, a: number, b: number, minSpan: number, force = false): boolean => {
    let best: TvCam | null = null, bs = 0; const sg = side === 'R' ? 1 : -1;
    const cs0 = (ds: number) => mod(s + ds, L);
    for (const ds of [0, 14, -14, 30, -30, 50, -50]) for (const extra of force ? [2.2, 5, 9, 14] : [2.2, 4.5, 8]) for (const lift of force ? [0, 3, 7, 12] : WALL_HEIGHT[t.wallType(cs0(ds), side)] > 2 ? [0, 1.6, 4] : [0, 1.6]) {
      if (kind === 'low' && lift > 0) continue; const cs = cs0(ds); if (blocked(cs, side)) continue;
      const wt = t.wallType(cs, side); if (kind === 'low' && (WALL_HEIGHT[wt] > 2 || extra > 3)) continue;
      const lat = sg * (t.wallAt(cs, side) + extra); t.pointAt(cs, lat, P); if (insideCorridor(t, P.x, P.z, 1.2)) continue;
      const g = t.groundHeight(P.x, P.z), y = Math.max(g + HEIGHTS[kind], g + WALL_HEIGHT[wt] + (kind === 'low' ? 0.42 : WALL_HEIGHT[wt] > 2 ? 1.3 : 0.9)) + lift, near = loopDelta(a, cs, L);
      // Longest unbroken view around the closest point (or the middle of the range)
      const st = 12, c0 = clamp(near, 0, b - a); let lo = c0, hi = c0; const ok = (q: number) => { t.pointAt(mod(a + q, L), 0, P); const d = Math.hypot(P.x - X, P.z - Z); return d < 330 && d > 3 && sees(t, X, y, Z, mod(a + q, L)); };
      const X = P.x, Z = P.z; if (!ok(c0)) continue; while (lo - st >= 0 && ok(lo - st)) lo -= st; while (hi + st <= b - a && ok(hi + st)) hi += st;
      const span = hi - lo, score = span - extra * 1.5 - lift * 4 - Math.abs(ds) * 0.25; if (span >= minSpan && score > bs) { bs = score; best = { id: 0, kind, side, s0: mod(a + lo, L), s1: mod(a + lo, L) + span, x: X, y, z: Z, y1: kind === 'crane' ? y + 5.5 : y, ground: g, s: cs, fill: FILL[kind] * rng.range(0.88, 1.12) }; }
      if (best && bs > (b - a) * 0.93) break;
    }
    if (best) out.push(best); return !!best;
  };
  const other = (s: Side): Side => (s === 'L' ? 'R' : 'L');
  t.corners.forEach((c, i) => {
    const outer: Side = c.dir > 0 ? 'R' : 'L', len = mod(c.s1 - c.s0, L), a = c.s0 - 190, b = c.s0 + len + 70;
    const k1: TvKind = (['tower', 'ground', 'crane', 'ground'] as const)[i % 4]; place(c.apex - Math.min(20, len * 0.2), outer, k1, a, b, 90) || place(c.apex, other(outer), 'tower', a, b, 90);
    place(c.s0 + len + 34, outer, i % 2 ? 'low' : 'ground', c.apex - 60, c.s0 + len + 170, 80) || place(c.s0 + len + 40, other(outer), 'ground', c.apex - 60, c.s0 + len + 170, 80);
    if (i % 3 === 0) place(c.s0 - 40, outer, 'low', c.s0 - 200, c.apex + 20, 80);
  });
  // Straights
  for (let i = 0; i < t.corners.length; i++) {
    const c = t.corners[i], d = t.corners[(i + 1) % t.corners.length], gap = mod(d.s0 - c.s1, L); if (gap < 220) continue;
    const m = Math.max(1, Math.round(gap / 330)); for (let j = 0; j < m; j++) { const s = c.s1 + (gap * (j + 0.5)) / m, side: Side = (i + j) % 2 ? 'L' : 'R', k = (['ground', 'tower', 'low', 'crane'] as const)[(i * 2 + j) % 4]; place(s, side, k, s - 200, s + 200, 120) || place(s, other(side), k === 'low' ? 'ground' : k, s - 200, s + 200, 120); }
  }
  // Fill what nobody sees yet
  const seen = new Uint8Array(Math.ceil(L / 10)), mark = (c: TvCam) => { for (let s = Math.ceil(c.s0 / 10) * 10; s <= c.s1; s += 10) seen[Math.floor(mod(s, L) / 10) % seen.length] = 1; }; out.forEach(mark);
  for (let k = 0; k < seen.length; k++) if (!seen[k]) { const s = k * 10 + 5, n = out.length; for (const side of ['R', 'L'] as const) { if (place(s + 30, side, 'tower', s - 60, s + 220, 50, true) || place(s, side, 'tower', s - 30, s + 120, 20, true)) break; } if (out.length > n) mark(out[out.length - 1]); }
  out.sort((p, q) => p.s0 - q.s0); out.forEach((c, i) => (c.id = i)); return out;
}
/** Metres of coverage left ahead of s, or -1 when the camera does not cover s. */
export function coverage(c: TvCam, s: number, L: number): number { const q = mod(s - c.s0, L); return q <= c.s1 - c.s0 ? c.s1 - c.s0 - q : -1; }
