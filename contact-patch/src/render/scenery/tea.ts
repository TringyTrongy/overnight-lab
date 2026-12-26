// Tea grows in hedges that follow the contour lines at an even distance from each other, with narrow picking paths between.
// Rows are streamlines of the contour direction, placed so that neighbours stay about one pitch apart.
import type { Planner } from './plan';

const PITCH = 2.75, STEP = 3.4, G = 1;
export function teaRows(p: Planner, field: (x: number, z: number) => boolean) {
  const F = p.f, t = p.track, r = p.rng, x0 = F.x0, z0 = F.z0, nx = Math.ceil(((F.nx - 1) * 4) / G), nz = Math.ceil(((F.nz - 1) * 4) / G);
  const used = new Uint16Array(nx * nz), ok = new Uint8Array(F.nx * F.nz).fill(2), rows = p.plan.rows; let id = 1;
  const can = (x: number, z: number) => { const c = F.cell(x, z); if (c < 0) return false; if (ok[c] === 2) ok[c] = !(F.occ[c] & 1) && F.slope(x, z) < 0.62 && p.h(x, z) > p.dry && field(x, z) ? 1 : 0; return ok[c] === 1; };
  /** Any other row closer than about `rad` cells? */
  const near = (x: number, z: number, own: number, rad: number) => { const i = Math.floor((x - x0) / G), j = Math.floor((z - z0) / G); for (let b = -rad; b <= rad; b++) for (let a = -rad; a <= rad; a++) { const I = i + a, J = j + b; if (I < 0 || J < 0 || I >= nx || J >= nz) return true; const u = used[J * nx + I]; if (u && u !== own) return true; } return false; };
  const mark = (x: number, z: number, own: number) => { const i = Math.floor((x - x0) / G), j = Math.floor((z - z0) / G); if (i >= 0 && j >= 0 && i < nx && j < nz) used[j * nx + i] = own; };
  const dir = (x: number, z: number, px: number, pz: number): [number, number] => { const e = 9, gx = t.terrainHeight(x + e, z) - t.terrainHeight(x - e, z), gz = t.terrainHeight(x, z + e) - t.terrainHeight(x, z - e), l = Math.hypot(gx, gz); if (l < 0.05) return [px || 1, pz]; let dx = -gz / l, dz = gx / l; if (dx * px + dz * pz < 0) { dx = -dx; dz = -dz; } const k = l < 0.5 ? l * 2 : 1; dx = dx * k + px * (1 - k); dz = dz * k + pz * (1 - k); const q = Math.hypot(dx, dz) || 1; return [dx / q, dz / q]; };
  const queue: number[] = [], max = 42000 * 8;
  const trace = (x: number, z: number, dx: number, dz: number, own: number) => {
    const shade = r.next(), first = rows.length; let open = 0; const end = () => { if (rows.length > first) rows[rows.length - 1] += 1; }; // the whole part of the last value marks loose ends: 1 far end, 2 near end
    for (let i = 0; i < 80; i++) {
      [dx, dz] = dir(x, z, dx, dz); const X = x + dx * STEP, Z = z + dz * STEP; if (!can(X, Z) || !can((x + X) / 2, (z + Z) / 2) || near(X, Z, own, 1) || (F.dist(X, Z) < 9 && (F.exact(X, Z) < 1.7 || F.exact((x + X) / 2, (z + Z) / 2) < 1.7))) return end(); const y0 = p.h(x, z), y1 = p.h(X, Z), L = Math.hypot(STEP, y1 - y0);
      rows.push((x + X) / 2, (y0 + y1) / 2, (z + Z) / 2, Math.atan2(dx, dz), Math.asin((y1 - y0) / L), L, shade * 0.4 + r.next() * 0.6, r.next() + open); open = 0; for (let q = 0; q <= 1; q += 0.34) mark(x + dx * STEP * q, z + dz * STEP * q, own); { const c = F.cell(X, Z); F.occ[c] |= 2; }
      if (i % 3 === 0) for (const s of [1, -1]) queue.push(X - dz * PITCH * s, Z + dx * PITCH * s, dx, dz); x = X; z = Z; if (r.next() < 0.018) { end(); open = 2; x += dx * 1.6; z += dz * 1.6; }
    } end();
  };
  // Seeds near the road first, then every row seeds its neighbours up and down the slope
  for (let s = 0; s < t.length && rows.length < max; s += 14) for (const sd of ['L', 'R'] as const) { const o = { x: 0, y: 0, z: 0, face: 0 }; F.beside(s, sd, 4 + r.range(0, 3), o); queue.push(o.x, o.z, Math.cos(o.face), -Math.sin(o.face)); }
  for (let h = 0; h < queue.length && rows.length < max; h += 4) { const x = queue[h], z = queue[h + 1]; if (!can(x, z) || near(x, z, -1, 1)) continue; if (++id > 65000) id = 1; mark(x, z, id); trace(x, z, queue[h + 2], queue[h + 3], id); trace(x, z, -queue[h + 2], -queue[h + 3], id); }
}
