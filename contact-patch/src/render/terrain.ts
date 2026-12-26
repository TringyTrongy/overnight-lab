import * as THREE from 'three';
import { clamp01, lerp, smoothstep } from '../core/math';
import { fbm2, noise2 } from '../core/rng';
import type { TrackModel } from '../track/model';
import type { Corridor } from './corridor';
import { MeshData } from './meshdata';

/** Smooth normal of the terrain grid, the same on the road's outer edge and on the terrain mesh. */
export function terrainNormal(t: TrackModel, x: number, z: number, o: THREE.Vector3): THREE.Vector3 {
  const e = t.terrain.cell || 8, gx = (t.terrainHeight(x + e, z) - t.terrainHeight(x - e, z)) / (2 * e), gz = (t.terrainHeight(x, z + e) - t.terrainHeight(x, z - e)) / (2 * e); return o.set(-gx, 1, -gz).normalize();
}
const CELLS = 24;

/** Shape of the land beyond the map, by theme: height added to the terrain's own noise at distance d from the map's edge. */
export function horizonRise(t: TrackModel, x: number, z: number, d: number): number {
  const seed = t.def.terrain.seed + 77, a = Math.atan2(z - (t.bounds.minZ + t.bounds.maxZ) / 2, x - (t.bounds.minX + t.bounds.maxX) / 2), side = noise2(Math.cos(a) * 1.3 + 9, Math.sin(a) * 1.3 + 4, seed), n = fbm2(x / 900, z / 900, 5, seed), ridge = 1 - Math.abs(fbm2(x / 1300, z / 1300, 5, seed + 5)) * 2.2, f = smoothstep(0, 1500, d);
  switch (t.def.theme) {
    case 'alpine': { const big = smoothstep(500, 3200, d), r2 = 1 - Math.abs(fbm2(x / 520 + 3, z / 520, 4, seed + 9)) * 2.4, m = Math.pow(clamp01(ridge * 0.72 + 0.2 * n + 0.14 * side), 1.7); return f * (60 + 760 * m * smoothstep(100, 3200, d) + (190 * r2 * m + 70 * r2) * big); }
    case 'teahills': return f * (40 + 330 * clamp01(0.45 + 0.7 * n + 0.35 * side) * smoothstep(0, 2600, d) + 60 * ridge);
    case 'desert': { const mesa = smoothstep(0.08, 0.17, n + 0.25 * side); return f * (18 * n + 130 * mesa * smoothstep(300, 1500, d) + 40 * smoothstep(0.3, 0.36, n) + 90 * smoothstep(2500, 5000, d) * clamp01(ridge)); }
    case 'coast': return f * lerp(-60, 190 * clamp01(0.5 + 0.6 * n) + 40, smoothstep(-0.12, 0.2, side)) * smoothstep(0, 1400, d);
    case 'forest': return f * (25 + 200 * clamp01(0.4 + 0.75 * n + 0.25 * side) * smoothstep(0, 2400, d));
    default: return f * (10 + 70 * clamp01(0.3 + n) * smoothstep(500, 3500, d));
  }
}

export function buildTerrain(c: Corridor): { chunks: MeshData[]; horizon: MeshData } {
  /** Squares of terrain are drawn in blocks of BLOCK x BLOCK: fewer draw calls, and still small enough to be left out when out of sight. */
  const BLOCK = 3, blocks = new Map<number, MeshData>(), t = c.track, T = t.terrain, { nx, nz, cell, x0, z0 } = T, chunks: MeshData[] = [], horizon = new MeshData({ aA: 4, aG: 4 }), N = new THREE.Vector3();
  if (nx === 0) return { chunks, horizon };
  // Signed depth inside the road's own mesh, at grid points near the circuit: > 0 is covered by it
  const depth = new Float32Array(nx * nz).fill(-1e3), near = new Uint8Array(nx * nz), R = Math.ceil(62 / cell), st = Math.max(1, Math.round(10 / t.ds));
  for (let i = 0; i < t.n; i += st) { const a = Math.round((t.x[i] - x0) / cell), b = Math.round((t.z[i] - z0) / cell); for (let j = Math.max(0, b - R); j <= Math.min(nz - 1, b + R); j++) near.fill(1, j * nx + Math.max(0, a - R), j * nx + Math.min(nx, a + R + 1)); }
  const inside = (x: number, z: number) => { const i = t.nearest(x, z), dx = x - t.x[i], dz = z - t.z[i], l = -dx * t.tz[i] + dz * t.tx[i], d = Math.hypot(dx, dz); return (l > 0 ? c.outR : c.outL)[i] - d; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (near[j * nx + i]) depth[j * nx + i] = inside(x0 + i * cell, z0 + j * cell);
  const CUT = 0.9; // the terrain runs this far under the road mesh's edge, at the same height
  for (let cj = 0; cj < nz - 1; cj += CELLS) for (let ci = 0; ci < nx - 1; ci += CELLS) {
    const ie = Math.min(nx - 1, ci + CELLS), je = Math.min(nz - 1, cj + CELLS), m = new MeshData({ aA: 4, aG: 4 }), ids = new Map<number, number>(); let touch = false;
    for (let j = cj; j <= je && !touch; j++) for (let i = ci; i <= ie; i++) if (depth[j * nx + i] > -12) { touch = true; break; }
    const add = (x: number, z: number, drop = 0) => { terrainNormal(t, x, z, N); m.pos.push(x, t.terrainHeight(x, z) - drop, z); m.nor.push(N.x, N.y, N.z); m.extra.aA.data.push(0, 60, 0, 1); m.extra.aG.data.push(0, 0, 0, 0); return m.count - 1; };
    const grid = (i: number, j: number) => { const k = j * nx + i; let v = ids.get(k); if (v === undefined) { v = add(Math.min(x0 + i * cell, x0 + (nx - 1) * cell - 1e-3), Math.min(z0 + j * cell, z0 + (nz - 1) * cell - 1e-3)); ids.set(k, v); } return v; };
    if (!touch) { // open country: half resolution, with a skirt against its finer neighbours
      const I: number[] = [], J: number[] = []; for (let i = ci; i < ie; i += 2) I.push(i); I.push(ie); for (let j = cj; j < je; j += 2) J.push(j); J.push(je);
      for (let b = 0; b + 1 < J.length; b++) for (let a = 0; a + 1 < I.length; a++) { const p = grid(I[a], J[b]), q = grid(I[a + 1], J[b]), r = grid(I[a], J[b + 1]), s = grid(I[a + 1], J[b + 1]); m.idx.push(p, r, q, q, r, s); }
      const wall = (L: [number, number][], flip: boolean) => { let pu = -1, pl = -1; for (const [i, j] of L) { const u = grid(i, j), l = add(m.pos[u * 3], m.pos[u * 3 + 2], 2.5); if (pu >= 0) { if (flip) m.idx.push(pu, l, u, pu, pl, l); else m.idx.push(pu, u, l, pu, l, pl); } pu = u; pl = l; } };
      wall(I.map(i => [i, cj]), false); wall(I.map(i => [i, je]), true); wall(J.map(j => [ci, j]), true); wall(J.map(j => [ie, j]), false);
    } else {
      const cut = new Map<number, number>();
      /** Vertex where the edge between two grid points crosses the road mesh's border. */
      const cross = (ai: number, aj: number, bi: number, bj: number) => { let a = aj * nx + ai, b = bj * nx + bi; if (a > b) { [a, b] = [b, a]; [ai, bi] = [bi, ai]; [aj, bj] = [bj, aj]; } const k = a * 4 + (bi - ai + 1) + (bj - aj > 0 ? (bi - ai === 0 ? 0 : 1) : 0) * 0 + (b - a === 1 ? 0 : 1); const key = a * 100003 + (b - a); void k; let v = cut.get(key); if (v !== undefined) return v;
        let lo = 0, hi = 1; const ax = x0 + ai * cell, az = z0 + aj * cell, bx = x0 + bi * cell, bz = z0 + bj * cell, up = depth[b] > CUT; for (let q = 0; q < 7; q++) { const f = (lo + hi) / 2; if (inside(lerp(ax, bx, f), lerp(az, bz, f)) > CUT === up) hi = f; else lo = f; } const f = (lo + hi) / 2; v = add(lerp(ax, bx, f), lerp(az, bz, f)); cut.set(key, v); return v; };
      const tri = (P: [number, number][]) => { const on = P.map(([i, j]) => depth[j * nx + i] <= CUT), k = +on[0] + +on[1] + +on[2]; if (k === 0) return; if (k === 3) { m.idx.push(grid(...P[0]), grid(...P[1]), grid(...P[2])); return; } const o: number[] = []; for (let e = 0; e < 3; e++) { const a = P[e], b = P[(e + 1) % 3]; if (on[e]) o.push(grid(...a)); if (on[e] !== on[(e + 1) % 3]) o.push(cross(a[0], a[1], b[0], b[1])); } for (let e = 1; e + 1 < o.length; e++) m.idx.push(o[0], o[e], o[e + 1]); };
      for (let j = cj; j < je; j++) for (let i = ci; i < ie; i++) { tri([[i, j], [i, j + 1], [i + 1, j]]); tri([[i + 1, j], [i, j + 1], [i + 1, j + 1]]); }
    }
    if (m.idx.length) { const k = Math.floor(cj / CELLS / BLOCK) * 1000 + Math.floor(ci / CELLS / BLOCK), b = blocks.get(k); if (b) b.append(m); else blocks.set(k, m); }
  }
  chunks.push(...blocks.values());
  // ── Horizon: rings that start on the map's border and grow outward to 7 km
  const X1 = x0 + (nx - 1) * cell, Z1 = z0 + (nz - 1) * cell, border: [number, number, number, number][] = [], fine = t.def.theme === 'alpine' || t.def.theme === 'teahills', stepB = fine ? 44 : 64;
  const side = (ax: number, az: number, bx: number, bz: number) => { const l = Math.hypot(bx - ax, bz - az), k = Math.max(2, Math.round(l / stepB)); for (let i = 0; i < k; i++) border.push([lerp(ax, bx, i / k), lerp(az, bz, i / k), 0, 0]); };
  side(x0, z0, X1, z0); side(X1, z0, X1, Z1); side(X1, Z1, x0, Z1); side(x0, Z1, x0, z0); const mx = (x0 + X1) / 2, mz = (z0 + Z1) / 2, B = border.length, rings = fine ? [-6, 0, 60, 140, 240, 360, 500, 660, 840, 1040, 1260, 1500, 1750, 2000, 2250, 2500, 2750, 3000, 3300, 3650, 4050, 4500, 5100, 5900, 7000] : [-6, 0, 60, 140, 250, 400, 600, 850, 1150, 1500, 1950, 2500, 3200, 4100, 5300, 7000], V = (x: number, z: number, d: number) => t.terrainHeight(x, z) + (d > 0 ? horizonRise(t, x, z, d) : 0) - (d < 0 ? 1.2 : 0);
  rings.forEach((d, r) => { for (const b of border) { const dx = b[0] - mx, dz = b[1] - mz, l = Math.hypot(dx, dz), k = (l + d) / l, x = mx + dx * k, z = mz + dz * k, y = V(x, z, d), e = 8 + Math.max(0, d) * 0.02; N.set(-(V(x + e, z, d) - V(x - e, z, d)) / (2 * e), 1, -(V(x, z + e, d) - V(x, z - e, d)) / (2 * e)); const rad = (horizonRise(t, mx + dx * (k + e / l), mz + dz * (k + e / l), Math.max(0, d) + e) - horizonRise(t, x, z, Math.max(0, d))) / e; N.x -= (dx / l) * rad * 0.7; N.z -= (dz / l) * rad * 0.7; N.normalize(); horizon.pos.push(x, y, z); horizon.nor.push(N.x, N.y, N.z); horizon.extra.aA.data.push(0, 60, 0, 1); horizon.extra.aG.data.push(0, 0, 0, 0); } void r; });
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < B; i++) { const j = (i + 1) % B, a = r * B + i, b = r * B + j, p = a + B, q = b + B; horizon.idx.push(a, b, p, b, q, p); }
  return { chunks, horizon };
}
