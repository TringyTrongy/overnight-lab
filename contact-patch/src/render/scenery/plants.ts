// Shapes of everything that grows. Trunks are tubes, crowns are clusters of painted leaf cards with rounded normals.
// Geometry here is plain arrays (no three.js), painted leaves need a canvas.
import { Rng } from '../../core/rng';

export const LEAF = { bark: 0, birch: 1, broad: 2, spruce: 3, pine: 4, palm: 5, feather: 6, fern: 7, bush: 8, grass: 9, meadow: 10, dry: 11 } as const;
export const LEAF_LAYERS = 12;
type P = [number, number, number];
export class PlantGeo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; leaf: number[] = []; tint: number[] = []; idx: number[] = [];
  get tris() { return this.idx.length / 3; }
  v(p: P, n: P, u: number, v: number, layer: number, sway: number, c: number, sh: number): number {
    const l = Math.hypot(...n) || 1; this.pos.push(...p); this.nor.push(n[0] / l, n[1] / l, n[2] / l); this.uv.push(u, v); this.leaf.push(layer, 0, sway); this.tint.push((c >> 16) & 255, (c >> 8) & 255, c & 255, Math.max(0, Math.min(255, sh * 255))); return this.pos.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  /** Curved tapered tube through points. */
  limb(pts: P[], r0: number, r1: number, seg: number, c: number, layer = 0, vscale = 0.35, sh0 = 0.75, sh1 = 0.7) {
    let base = -1, dist = 0; const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], d: P = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
      const ref: P = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], u: P = [d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]], ul = Math.hypot(...u); u[0] /= ul; u[1] /= ul; u[2] /= ul; const w: P = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
      if (i) dist += Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]); const f = i / (n - 1), r = r0 + (r1 - r0) * f, st = this.pos.length / 3;
      for (let k = 0; k <= seg; k++) { const t = (k / seg) * 6.28318, ct = Math.cos(t), s = Math.sin(t), q: P = [u[0] * ct + w[0] * s, u[1] * ct + w[1] * s, u[2] * ct + w[2] * s]; this.v([p[0] + q[0] * r, p[1] + q[1] * r, p[2] + q[2] * r], q, k / seg, dist * vscale, layer, 0, c, sh0 + (sh1 - sh0) * f); }
      if (base >= 0) for (let k = 0; k < seg; k++) { const A = base + k, B = st + k; this.tri(A, B + 1, A + 1); this.tri(A, B, B + 1); } base = st;
    }
  }
  /** Flat leaf card centred at p, axes r (right) and u (up) are half sizes. Normals point away from `c`. */
  card(p: P, r: P, u: P, layer: number, n: P, c: number, shLow: number, shHigh: number, sway = 1, uv = [0, 0, 1, 1]) {
    const q = (i: number, j: number, sh: number) => { const o: P = [p[0] + r[0] * i + u[0] * j, p[1] + r[1] * i + u[1] * j, p[2] + r[2] * i + u[2] * j]; return this.v(o, [n[0] + (r[0] * i + u[0] * j) * 0.35, n[1] + (r[1] * i + u[1] * j) * 0.35, n[2] + (r[2] * i + u[2] * j) * 0.35], uv[i < 0 ? 0 : 2], uv[j < 0 ? 1 : 3], layer, sway, c, sh); };
    const a = q(-1, -1, shLow), b = q(1, -1, shLow), d = q(1, 1, shHigh), e = q(-1, 1, shHigh); this.tri(a, b, d); this.tri(a, d, e);
  }
  /** Branch or frond: a ribbon folded along its stem, from b along direction (dx, dz), length len, half width w, dropping by `droop`. */
  frond(b: P, dx: number, dz: number, len: number, w: number, rise: number, droop: number, fold: number, segs: number, layer: number, c: number, sh0: number, sh1: number, upN = 0.6, taper = 1) {
    const px = -dz, pz = dx; let prev: number[] | null = null;
    for (let i = 0; i <= segs; i++) {
      const f = i / segs, out = len * (f - 0.12 * f * f * Math.min(1, droop / len)), y = b[1] + rise * f - droop * f * f, x = b[0] + dx * out, z = b[2] + dz * out, hw = w * (taper + (1 - taper) * f), dn = fold * hw, sh = sh0 + (sh1 - sh0) * f, n = (s: number): P => [dx * 0.6 + px * s * 0.4, upN, dz * 0.6 + pz * s * 0.4];
      const row = [this.v([x + px * hw, y - dn, z + pz * hw], n(1), 0, f, layer, 0.4 + f, c, sh * 0.92), this.v([x, y, z], n(0), 0.5, f, layer, 0.3 + f * 0.8, c, sh), this.v([x - px * hw, y - dn, z - pz * hw], n(-1), 1, f, layer, 0.4 + f, c, sh * 0.92)];
      if (prev) for (const k of [0, 1]) { this.tri(prev[k], row[k + 1], prev[k + 1]); this.tri(prev[k], row[k], row[k + 1]); } prev = row;
    }
  }
  bounds() { let r = 0, h = 0, lo = 0; for (let i = 0; i < this.pos.length; i += 3) { r = Math.max(r, Math.hypot(this.pos[i], this.pos[i + 2])); h = Math.max(h, this.pos[i + 1]); lo = Math.min(lo, this.pos[i + 1]); } return { r, h, lo }; }
}
const col = (r: number, g: number, b: number) => ((Math.min(255, r) | 0) << 16) | ((Math.min(255, g) | 0) << 8) | (Math.min(255, b) | 0);
interface Blob { c: P; r: P; n: number }
/** Leaf cards over a set of ellipsoids that together make the crown. */
function crown(g: PlantGeo, r: Rng, blobs: Blob[], size: number, layer: number, tint: number, cross: boolean, whole: { c: P; ry: number }) {
  for (const b of blobs) for (let i = 0; i < b.n; i++) {
    const y = 1 - (2 * (i + 0.5)) / b.n, a = i * 2.39996 + r.range(-0.3, 0.3), q = Math.sqrt(Math.max(0, 1 - y * y)), k = r.range(0.62, 1.02), d: P = [Math.cos(a) * q, y, Math.sin(a) * q];
    const p: P = [b.c[0] + d[0] * b.r[0] * k, b.c[1] + d[1] * b.r[1] * k, b.c[2] + d[2] * b.r[2] * k], s = size * r.range(0.8, 1.2), hr = Math.max(0, Math.min(1, (p[1] - whole.c[1]) / whole.ry / 2 + 0.5));
    const n: P = [d[0] * 0.5 + (p[0] - whole.c[0]) / whole.ry * 0.75, d[1] * 0.5 + 0.35 + (p[1] - whole.c[1]) / whole.ry * 0.6, d[2] * 0.5 + (p[2] - whole.c[2]) / whole.ry * 0.75], sh = 0.42 + 0.5 * hr * (0.55 + 0.45 * k) + d[1] * 0.08;
    // The card faces outward, tilted at random
    const yaw = Math.atan2(d[0], d[2]) + r.range(-0.7, 0.7), pt = Math.asin(d[1]) * 0.6 + r.range(-0.35, 0.35), rl = r.range(-0.6, 0.6), cy = Math.cos(yaw), sy = Math.sin(yaw), R: P = [cy, 0, -sy], U: P = [-sy * Math.sin(pt), Math.cos(pt), -cy * Math.sin(pt)], cr = Math.cos(rl) * s, sr = Math.sin(rl) * s;
    g.card(p, [R[0] * cr + U[0] * sr, U[1] * sr, R[2] * cr + U[2] * sr], [U[0] * cr - R[0] * sr, U[1] * cr, U[2] * cr - R[2] * sr], layer, n, tint, sh * 0.82, sh, 1);
    if (cross) { const F: P = [sy * Math.cos(pt), Math.sin(pt), cy * Math.cos(pt)]; g.card(p, [F[0] * s * 0.9, F[1] * s * 0.9, F[2] * s * 0.9], [U[0] * s * 0.9, U[1] * s * 0.9, U[2] * s * 0.9], layer, n, tint, sh * 0.72, sh * 0.92, 1); }
  }
}
const lod = <T>(l: number, a: T, b: T) => (l === 0 ? a : b);

export type SpeciesId = 'spruce' | 'larch' | 'pine' | 'umbrella' | 'oak' | 'birch' | 'silveroak' | 'palm' | 'shrub' | 'street' | 'cypress' | 'ghaf' | 'fern' | 'dwarf';
/** Height and crown radius at scale 1, metres, for the lines of sight. */
export const HEIGHT: Record<SpeciesId, [number, number]> = { spruce: [19.2, 3.2], larch: [16.2, 3], pine: [17, 3.6], umbrella: [10, 4.6], oak: [11.6, 4.2], birch: [13, 2.4], silveroak: [17, 2.6], palm: [9.6, 3.2], shrub: [1.8, 1.4], street: [8.4, 2.7], cypress: [11, 1], ghaf: [6, 3.2], fern: [1.2, 0.9], dwarf: [1.2, 0.8] };
/** Builds one species at a level of detail (0 near, 1 middle). Scale 1 is a full-size plant in metres. */
const CACHE = new Map<string, PlantGeo>();
export function buildSpecies(id: SpeciesId, l: number): PlantGeo { const k = id + l; let g = CACHE.get(k); if (!g) CACHE.set(k, (g = shape(id, l))); return g; }
function shape(id: SpeciesId, l: number): PlantGeo {
  const g = new PlantGeo(), r = new Rng(id + 'x');
  const conifer = (H: number, R: number, y0: number, lv: number, per: number, o: { c: number; droop: number; fold: number; pow: number; bark: number; thin?: number }) => {
    g.limb(l ? [[0, -0.4, 0], [0, H * 0.94, 0]] : [[0, -0.4, 0], [0.05, H * 0.4, 0.03], [0, H * 0.96, 0]], H * 0.018, 0.02, lod(l, 6, 3), o.bark, LEAF.bark, 0.3, 0.5, 0.35);
    for (let i = 0; i < lv; i++) {
      const f = Math.pow(i / (lv - 1), 0.92), y = H * (y0 + (0.965 - y0) * f), len = R * Math.pow(1 - f, o.pow) * r.range(0.88, 1.1) + 0.32, n = Math.max(3, Math.round(per * (1 - f * 0.45)));
      for (let k = 0; k < n; k++) { if (o.thin && r.next() < o.thin) continue; const a = (k / n) * 6.283 + i * 1.1 + r.range(-0.25, 0.25), L = len * r.range(0.8, 1.12), v = r.range(0.92, 1.08); g.frond([0, y + r.range(-0.2, 0.2), 0], Math.cos(a), Math.sin(a), L, L * lod(l, 0.4, 0.5) + 0.14, L * 0.12 * (1 - f) + L * f * 0.55, L * o.droop * (1.1 - f), o.fold, lod(l, 2, 1), LEAF.spruce, col(((o.c >> 16) & 255) * v, ((o.c >> 8) & 255) * v, (o.c & 255) * v), 0.26 + 0.14 * f, 0.72 + 0.28 * f, 0.55 + f * 0.3); }
    }
    for (const a of [0, 1.57]) g.card([0, H * 0.965, 0], [Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36], [0, 0.8, 0], LEAF.spruce, [0, 1, 0], o.c, 0.8, 1, 0.5);
  };
  const trunk = (H: number, r0: number, r1: number, lean: number, c: number, layer: number = LEAF.bark, sh = 0.7): P => { const top: P = [lean, H, lean * 0.4]; g.limb(l ? [[0, -0.4, 0], top] : [[0, -0.4, 0], [lean * 0.15, H * 0.33, lean * 0.2], [lean * 0.55, H * 0.68, lean * 0.1], top], r0, r1, lod(l, 7, 4), c, layer, 0.35, sh, sh * 0.8); return top; };
  switch (id) {
    case 'spruce': conifer(19, 3.5, 0.05, lod(l, 19, 13), lod(l, 7, 6), { c: 0x86a585, droop: 0.5, fold: 0.55, pow: 0.85, bark: 0x8a7562 }); break;
    case 'larch': conifer(16, 3.2, 0.14, lod(l, 16, 12), lod(l, 7, 6), { c: 0xf4d25e, droop: 0.3, fold: 0.6, pow: 0.75, bark: 0x9a7f68, thin: 0.12 }); break;
    case 'pine': { // tall forest pine, bare red trunk, open crown
      const t = trunk(13.5, 0.27, 0.13, 0.5, 0xc98d62); const bl: Blob[] = []; const n = lod(l, 8, 6); for (let i = 0; i < n; i++) { const a = i * 2.4, q = 1 - i / n, y = 9.6 + (i / n) * 7; bl.push({ c: [t[0] * 0.8 + Math.cos(a) * 2.1 * q, y, Math.sin(a) * 2.1 * q], r: [1.7 * (0.6 + q * 0.5), 0.75, 1.7 * (0.6 + q * 0.5)], n: lod(l, 14, 11) }); if (!l) g.limb([[t[0] * 0.7, y - 1.2, 0], bl[i].c], 0.09, 0.03, 3, 0x9a6f52, 0, 0.3, 0.5, 0.4); }
      g.limb([[t[0], 13.4, 0], [t[0] * 0.9, 16.4, 0]], 0.13, 0.03, 4, 0xb98360); crown(g, r, bl, lod(l, 0.95, 1.2), LEAF.pine, 0xd2e3bf, l === 0, { c: [0.4, 12.6, 0], ry: 4.2 }); break; }
    case 'umbrella': { // flat-topped seaside pine
      const t = trunk(6.4, 0.3, 0.19, 1.1, 0xb08a70), bl: Blob[] = [], n = lod(l, 10, 7); for (let i = 0; i < n; i++) { const a = i * 2.4, q = Math.sqrt((i + 0.4) / n) * 3.2; const c: P = [t[0] + Math.cos(a) * q, 8.5 - q * q * 0.09 + r.range(-0.2, 0.3), t[2] + Math.sin(a) * q]; bl.push({ c, r: [1.8, 1.15, 1.8], n: lod(l, 17, 13) }); g.limb([[t[0], 6.2, t[2]], [t[0] + (c[0] - t[0]) * 0.5, 7.3, t[2] + (c[2] - t[2]) * 0.5], [c[0], c[1] - 0.3, c[2]]].slice(l ? 1 : 0) as P[], 0.13, 0.04, 3, 0xa07d66, 0, 0.3, 0.45, 0.3); }
      crown(g, r, bl, lod(l, 0.85, 1.08), LEAF.pine, 0xc9dc9c, l === 0, { c: [t[0], 7.9, 0], ry: 1.9 }); break; }
    case 'oak': case 'street': case 'ghaf': case 'birch': case 'silveroak': {
      const S = { oak: { h: 4.2, t: 0.34, R: 3.5, cy: 7.6, ry: 3.6, k: 8, c: 0xf0ecd8, la: LEAF.broad, b: 0x8f7d6b, s: 1.0, n: 18 }, street: { h: 3, t: 0.17, R: 2.1, cy: 5.7, ry: 2.4, k: 5, c: 0xf2ffd8, la: LEAF.broad, b: 0x8a8076, s: 0.8, n: 15 }, ghaf: { h: 1.9, t: 0.2, R: 2.7, cy: 4, ry: 1.5, k: 6, c: 0xdde0b8, la: LEAF.feather, b: 0x8d7a64, s: 0.8, n: 12 }, birch: { h: 6.2, t: 0.15, R: 1.7, cy: 8.8, ry: 3.8, k: 7, c: 0xf4f59a, la: LEAF.broad, b: 0xffffff, s: 0.75, n: 11 }, silveroak: { h: 9, t: 0.2, R: 1.75, cy: 11.6, ry: 5, k: 9, c: 0xffffff, la: LEAF.feather, b: 0x8c8378, s: 0.95, n: 11 } }[id];
      const t = trunk(S.h, S.t, S.t * 0.62, id === 'ghaf' ? 0.7 : 0.25, S.b, id === 'birch' ? LEAF.birch : LEAF.bark, 0.8), bl: Blob[] = [], n = lod(l, S.k, Math.ceil(S.k * 0.8));
      if (id === 'birch' || id === 'silveroak') g.limb([t, [t[0] * 0.5, S.cy + S.ry * 0.8, 0]], S.t * 0.6, 0.03, lod(l, 5, 3), S.b, id === 'birch' ? LEAF.birch : LEAF.bark, 0.35, 0.6, 0.5);
      for (let i = 0; i < n; i++) { const y = ((i + 0.5) / n) * 2 - 1, a = i * 2.39996 + 0.7, w = Math.sqrt(Math.max(0.05, 1 - y * y * 0.9)) * 0.62, c: P = [t[0] + Math.cos(a) * S.R * w, S.cy + y * S.ry * 0.66, t[2] + Math.sin(a) * S.R * w], q = S.R * r.range(0.46, 0.62); bl.push({ c, r: [q, q * 0.82, q], n: lod(l, S.n, Math.ceil(S.n * 0.85)) }); if (!l && i < 6) g.limb([[t[0] * 0.9, Math.min(S.h - 0.1, c[1] - 0.5), t[2]], [(t[0] + c[0]) / 2, (S.h + c[1]) / 2, (t[2] + c[2]) / 2], c], S.t * 0.42, 0.03, 4, S.b, id === 'birch' ? LEAF.birch : LEAF.bark, 0.35, 0.6, 0.35); }
      crown(g, r, bl, S.s * lod(l, 1, 1.22), S.la, S.c, l === 0 && id !== 'oak', { c: [t[0], S.cy, t[2]], ry: S.ry }); break; }
    case 'cypress': { trunk(1.4, 0.16, 0.12, 0, 0x8b7765); const n = lod(l, 9, 5), bl: Blob[] = []; for (let i = 0; i < n; i++) { const f = i / (n - 1), q = 0.95 * Math.sin(Math.min(1, f * 1.15 + 0.32) * Math.PI * 0.86) + 0.14; bl.push({ c: [0, 1.4 + f * 8.4, 0], r: [q, 0.95, q], n: lod(l, 10, 7) }); } crown(g, r, bl, lod(l, 0.62, 0.95), LEAF.bush, 0x4c6048, false, { c: [0, 5.6, 0], ry: 5 }); break; }
    case 'palm': { const pts: P[] = lod<P[]>(l, [[0, -0.4, 0], [0.12, 2.4, 0], [0.4, 5, 0.05], [0.62, 7.6, 0.1]], [[0, -0.4, 0], [0.62, 7.6, 0.1]]); g.limb(pts, 0.27, 0.2, lod(l, 8, 4), 0xb79a78, 0, 1.3, 0.75, 0.6); const n = lod(l, 30, 17), t = pts[pts.length - 1];
      for (let i = 0; i < n; i++) { const f = i / n, a = i * 2.39996, L = r.range(2.9, 3.7), up = 2.5 * (1 - f * 1.5), dry = f > 0.86; g.frond(t, Math.cos(a), Math.sin(a), L * (0.7 + 0.3 * Math.min(1, f * 2 + 0.3)), 0.62, up, 1.5 + f * 1.9, 0.5, lod(l, 4, 2), LEAF.palm, dry ? 0xd8b070 : 0xffffff, 0.45, dry ? 0.7 : 1, 0.8); }
      if (!l) for (let i = 0; i < 4; i++) { const a = i * 1.7; g.card([t[0] + Math.cos(a) * 0.45, t[1] - 0.55, t[2] + Math.sin(a) * 0.45], [0.3 * Math.sin(a), 0, -0.3 * Math.cos(a)], [0, 0.45, 0], LEAF.bush, [Math.cos(a), 0, Math.sin(a)], 0xe8812c, 0.6, 0.8, 0.2); } break; }
    case 'shrub': crown(g, r, [{ c: [0, 0.75, 0], r: [1.15, 0.8, 1.15], n: lod(l, 20, 9) }, { c: [0.8, 0.5, 0.4], r: [0.7, 0.55, 0.7], n: lod(l, 9, 4) }, { c: [-0.7, 0.55, -0.5], r: [0.75, 0.6, 0.75], n: lod(l, 9, 4) }], lod(l, 0.55, 0.85), LEAF.bush, 0x8c9880, false, { c: [0, 0.6, 0], ry: 1 }); break;
    case 'dwarf': { const n = lod(l, 9, 5); for (let i = 0; i < n; i++) { const a = (i / n) * 3.1416, q = r.range(0.5, 0.75); g.card([r.range(-0.3, 0.3), q * 0.8, r.range(-0.3, 0.3)], [Math.cos(a) * q * 1.3, 0, Math.sin(a) * q * 1.3], [r.range(-0.1, 0.1), q * 0.85, r.range(-0.1, 0.1)], LEAF.dry, [0, 1, 0], 0xffffff, 0.45, 1, 1); } break; }
    case 'fern': { const n = lod(l, 9, 6); for (let i = 0; i < n; i++) { const a = i * 2.39996 + r.range(-0.2, 0.2), L = r.range(0.7, 1); g.frond([0, 0, 0], Math.cos(a), Math.sin(a), L, 0.2, 1.35, 1.1, 0.15, lod(l, 3, 2), LEAF.fern, 0xffffff, 0.4, 1, 0.9); } break; }
  }
  return g;
}

// ───────────────────────────── painted leaves
type C2 = CanvasRenderingContext2D;
const hsl = (h: number, s: number, l: number) => `hsl(${h | 0} ${s | 0}% ${l | 0}%)`;
function leaf(c: C2, x: number, y: number, len: number, w: number, a: number, h: number, s: number, l: number, rib = true) {
  c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = hsl(h, s, l); c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * 0.45, -w, len, 0); c.quadraticCurveTo(len * 0.45, w, 0, 0); c.fill();
  if (rib) { c.fillStyle = hsl(h, s, l * 0.8); c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * 0.45, w, len, 0); c.closePath(); c.fill(); } c.restore();
}
const line = (c: C2, x0: number, y0: number, x1: number, y1: number, w: number, st: string) => { c.strokeStyle = st; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
const S = 512, H = 256;
const PAINTERS: ((c: C2, r: Rng) => void)[] = [
  // bark
  (c, r) => { c.fillStyle = '#a89a8b'; c.fillRect(0, 0, S, S); for (let i = 0; i < 260; i++) { const x = r.range(0, S), v = r.range(70, 215); c.strokeStyle = `rgba(${v},${v * 0.92},${v * 0.84},.5)`; c.lineWidth = r.range(2, 9); c.beginPath(); let y = r.range(-60, S); c.moveTo(x, y); for (let k = 0; k < 4; k++) c.lineTo(x + r.range(-9, 9), (y += r.range(20, 60))); c.stroke(); } },
  // birch
  (c, r) => { c.fillStyle = '#e8e4da'; c.fillRect(0, 0, S, S); for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(40,36,34,${r.range(0.3, 0.9)})`; const w = r.range(20, 110); c.beginPath(); c.ellipse(r.range(0, S), r.range(0, S), w / 2, r.range(1.5, 6), 0, 0, 7); c.fill(); } },
  // broad leaves on twigs
  (c, r) => { for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28 + r.range(-0.3, 0.3); line(c, H, H, H + Math.cos(a) * 165, H + Math.sin(a) * 165, 4, '#4d3f2f'); } for (let i = 0; i < 330; i++) { const f = i / 330, q = Math.sqrt(r.next()) * 205 * (1 - f * 0.1), a = r.range(0, 6.28), sp = 0.72 + 0.2 * Math.sin(a * 5 + 1) + 0.13 * Math.sin(a * 11 + 2); if (q > 90 && Math.sin(a * 7) * Math.sin(q * 0.05) > 0.72) continue; leaf(c, H + Math.cos(a) * q * sp, H + Math.sin(a) * q * sp, r.range(30, 48), r.range(11, 17), a + r.range(-1.1, 1.1), r.range(74, 104), r.range(24, 40), 15 + f * 19 + r.range(-3, 5)); } },
  // conifer branch: stem from the bottom edge to the top, separate twigs with air between them
  (c, r) => { const nd = (x: number, y: number, a: number, L: number, d: number, n0 = 17) => { line(c, x, y, x + Math.cos(a) * L, y + Math.sin(a) * L, 4, '#3d3526'); for (let q = 0; q < L; q += 3) { const f = q / L, px = x + Math.cos(a) * q, py = y + Math.sin(a) * q, n = (n0 + r.range(-3, 4)) * (1 - f * 0.55); for (const s of [-1, 1]) line(c, px, py, px + Math.cos(a + s * 0.7) * n, py + Math.sin(a + s * 0.7) * n, 2.8, hsl(r.range(88, 124), r.range(14, 26), d + 9 + f * 9 + r.range(-4, 6))); } };
    for (let i = 0; i < 11; i++) { const f = i / 11, y = S - 14 - f * 448, L = (1 - Math.pow(f, 1.9)) * 232 * r.range(0.78, 1.04) + 20; for (const s of [-1, 1]) { const y1 = y - (s > 0 ? 18 : 0), a = -Math.PI / 2 + s * r.range(0.98, 1.16) * (1 - f * 0.4); nd(H, y1, a, L, 14 + f * 6, 19); for (const e of [0.3, 0.52, 0.72]) for (const u of [-1, 1]) if (r.next() < 0.75) nd(H + Math.cos(a) * L * e, y1 + Math.sin(a) * L * e, a + u * 0.62, L * 0.24 * (1.2 - e * 0.6), 17 + f * 6, 11); } } line(c, H, S, H, 40, 8, '#4a3b2c'); nd(H, 80, -Math.PI / 2, 70, 22); },
  // pine puffs
  (c, r) => { for (let k = 0; k < 17; k++) { const f = k / 17, q = k < 5 ? k * 14 : 95 + r.next() * 75, a = r.range(0, 6.28), x = H + Math.cos(a) * q, y = H + Math.sin(a) * q; for (let i = 0; i < 62; i++) { const b = r.range(0, 6.28), L = r.range(34, 76); line(c, x, y, x + Math.cos(b) * L, y + Math.sin(b) * L - 8, 2.4, hsl(r.range(78, 118), r.range(24, 40), 13 + f * 18 + r.range(-3, 7))); } } },
  // palm frond
  (c, r) => { for (let i = 0; i < 62; i++) { const f = i / 62, y = S - 6 - f * 470, L = 238 * Math.sin(Math.min(1, f * 1.6 + 0.35) * Math.PI * 0.62) * (1 - Math.pow(f, 4) * 0.75); for (const s of [-1, 1]) leaf(c, H, y, L * r.range(0.9, 1.03), 7.5, -Math.PI / 2 + s * (1.08 - f * 0.5) + r.range(-0.05, 0.05), r.range(74, 96), r.range(28, 42), 25 + r.range(-6, 9)); } line(c, H, S, H, 24, 8, '#a89a5a'); },
  // feathery, grey-green
  (c, r) => { for (let k = 0; k < 44; k++) { const f = k / 44, a = r.range(0, 6.28), q = Math.sqrt(r.next()) * 110, x = H + Math.cos(a) * q, y = H + Math.sin(a) * q, b = a + r.range(-0.6, 0.6), L = r.range(80, 125); for (let i = 0; i < 15; i++) { const t = i / 15, px = x + Math.cos(b) * L * t, py = y + Math.sin(b) * L * t; for (const s of [-1, 1]) leaf(c, px, py, 32 * (1 - t * 0.55), 4.6, b + s * 0.85, r.range(78, 112), r.range(14, 28), 20 + f * 20 + r.range(-3, 6), false); } line(c, x, y, x + Math.cos(b) * L, y + Math.sin(b) * L, 2, '#5c5a44'); } },
  // fern frond
  (c, r) => { for (let i = 0; i < 36; i++) { const f = i / 36, y = S - 20 - f * 470, L = 215 * Math.sin(Math.min(1, f + 0.22) * Math.PI * 0.86) + 10; for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * 1.15; for (let q = 0; q < L; q += 9) { const x = H + Math.cos(a) * q, yy = y + Math.sin(a) * q; for (const e of [-1, 1]) leaf(c, x, yy, 17 * (1 - (q / L) * 0.7), 5, a + e * 1, r.range(82, 104), r.range(40, 54), 27 + r.range(-5, 8), false); } } } line(c, H, S, H, 20, 5, '#7c8a3c'); },
  // dense small leaves (shrubs, tea, cypress)
  (c, r) => { for (let i = 0; i < 640; i++) { const f = i / 640, q = Math.sqrt(r.next()) * 212, a = r.range(0, 6.28); leaf(c, H + Math.cos(a) * q, H + Math.sin(a) * q, r.range(20, 34), r.range(6, 10), -Math.PI / 2 + r.range(-1.3, 1.3), r.range(72, 104), r.range(24, 40), 19 + f * 26 + r.range(-3, 7)); } },
  // grass
  (c, r) => { for (let i = 0; i < 120; i++) { const x = H + r.gauss() * 78, L = r.range(170, 470), b = r.range(-0.42, 0.42) + (x - H) / 420, w = r.range(5, 10); c.fillStyle = hsl(r.range(48, 80), r.range(6, 16), 52 + (i / 120) * 26 + r.range(-9, 9)); c.beginPath(); c.moveTo(x - w / 2, S); c.quadraticCurveTo(x + b * L * 0.3, S - L * 0.6, x + b * L, S - L); c.quadraticCurveTo(x + b * L * 0.3 + w, S - L * 0.6, x + w / 2, S); c.fill(); } },
  // meadow: grass with flowers
  (c, r) => { for (let i = 0; i < 80; i++) { const x = H + r.gauss() * 90, L = r.range(150, 380), b = r.range(-0.4, 0.4); c.fillStyle = hsl(r.range(74, 98), r.range(26, 40), 26 + r.range(0, 16)); c.beginPath(); c.moveTo(x - 4, S); c.quadraticCurveTo(x + b * L * 0.3, S - L * 0.6, x + b * L, S - L); c.quadraticCurveTo(x + b * L * 0.3 + 8, S - L * 0.6, x + 4, S); c.fill(); } for (let i = 0; i < 26; i++) { const x = r.range(50, S - 50), y = r.range(30, 330), p = r.pick(['#ffffff', '#ffd83a', '#e8559a', '#8a62e0', '#ffffff', '#ff8a3a']), q = r.range(9, 17); line(c, x, y, H + (x - H) * 0.7, S, 2.5, '#5f7a3a'); c.fillStyle = p; for (let k = 0; k < 6; k++) { c.beginPath(); c.arc(x + Math.cos(k * 1.047) * q * 0.8, y + Math.sin(k * 1.047) * q * 0.8, q * 0.55, 0, 7); c.fill(); } c.fillStyle = '#e8b020'; c.beginPath(); c.arc(x, y, q * 0.45, 0, 7); c.fill(); } },
  // dry scrub
  (c, r) => { for (let i = 0; i < 95; i++) { const a = -Math.PI / 2 + r.range(-0.95, 0.95), L = r.range(200, 440), x = H + r.range(-30, 30); let px = x, py = S, b = a; const h = r.range(40, 62), l = r.range(30, 52); for (let k = 0; k < 5; k++) { const nx = px + Math.cos(b) * L / 5, ny = py + Math.sin(b) * L / 5; line(c, px, py, nx, ny, 5 - k * 0.7, hsl(h, 22, l * 0.75)); if (k > 1) for (let q = 0; q < 5; q++) leaf(c, nx, ny, 20, 5, b + r.range(-1.4, 1.4), h + 12, 26, l, false); px = nx; py = ny; b += r.range(-0.25, 0.25); } } },
];
/** Paints the leaf layers used. Transparent pixels carry the average leaf colour so distant mips do not darken at the edges. */
export function paintLeaves(size: number, used: Set<number>, seed = 7): Uint8Array {
  const out = new Uint8Array(size * size * 4 * LEAF_LAYERS), cv = document.createElement('canvas'); cv.width = cv.height = size; const c = cv.getContext('2d', { willReadFrequently: true })!;
  for (const l of used) {
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, size, size); c.setTransform(size / S, 0, 0, size / S, 0, 0); PAINTERS[l](c, new Rng(seed + l * 101)); const d = c.getImageData(0, 0, size, size).data;
    let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 28) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } r = r / n | 0; g = g / n | 0; b = b / n | 0;
    const base = l * size * size * 4; for (let y = 0; y < size; y++) { let o = base + (size - 1 - y) * size * 4, i = y * size * 4; for (let x = 0; x < size; x++, i += 4, o += 4) { const a = d[i + 3]; if (a < 24) { out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a; } else { out[o] = d[i]; out[o + 1] = d[i + 1]; out[o + 2] = d[i + 2]; out[o + 3] = a; } } }
  }
  return out;
}
