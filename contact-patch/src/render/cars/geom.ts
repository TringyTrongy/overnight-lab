// Geometry tools for the car builder. No DOM, runs in Node.
// Design space: X forward, Y up from the GROUND, Z right, metres, x = 0 at the CG.
import * as THREE from 'three';
import { lookup } from '../../core/math';

export type P3 = [number, number, number];
export type P2 = [number, number];
export const cl = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const sstep = (a: number, b: number, v: number) => { const t = cl((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Smooth maximum and minimum with C2 joins. k is the blend width. */
export const smax = (a: number, b: number, k: number) => { const d = a - b, h = k - (d < 0 ? -d : d); return (d > 0 ? a : b) + (h > 0 ? (h * h * h) / (6 * k * k) : 0); };
export const smin = (a: number, b: number, k: number) => { const d = a - b, h = k - (d < 0 ? -d : d); return (d < 0 ? a : b) - (h > 0 ? (h * h * h) / (6 * k * k) : 0); };
export const bell = (d: number, w: number) => Math.exp(-(d * d) / (w * w));
/** Soft-topped ridge, 1 at the crest and falling off over about w. */
export const ridge = (d: number, w: number) => Math.exp(-(Math.sqrt(d * d + 2.5e-5) - 0.005) / w);
export const add = (a: P3, b: P3, s = 1): P3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot3 = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm3 = (a: P3): P3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a: P3, b: P3, t: number): P3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export type Curve = (x: number) => number;
/** Smooth curve through [x, y] points (monotone cubic, then blurred over `blur` metres so highlights flow), tabulated for speed. */
export function curve(pts: P2[], blur = 0.06): Curve {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length;
  if (n === 1) { const v = p[0][1]; return () => v; }
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), d: number[] = [], m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i] || 1e-9));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) { const h0 = xs[i] - xs[i - 1], h1 = xs[i + 1] - xs[i], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  const raw = (x: number) => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0]); if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1]);
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
  const N = 256, a = xs[0], L = xs[n - 1] - a, st = L / N, T = new Float64Array(N + 3), K = 4;
  for (let i = 0; i < N + 3; i++) {
    const x = a + (i - 1) * st; if (blur <= 0) { T[i] = raw(x); continue; }
    let s = 0, w = 0; for (let k = -K; k <= K; k++) { const u = k / 2, g = Math.exp(-u * u * 0.5); s += g * raw(x + u * blur); w += g; } T[i] = s / w;
  }
  return x => {
    let f = (x - a) / st; const f0 = f; f = f < 0 ? 0 : f > N - 1e-6 ? N - 1e-6 : f; const i = f | 0, t = f - i, y0 = T[i], y1 = T[i + 1], y2 = T[i + 2], y3 = T[i + 3] ?? y2;
    const s1 = (y2 - y0) / 2, s2 = (y3 - y1) / 2; let v = y1 + t * (s1 + t * (3 * (y2 - y1) - 2 * s1 - s2 + t * (2 * (y1 - y2) + s1 + s2)));
    if (f0 < 0) v += f0 * (T[2] - T[0]) / 2; else if (f0 > N) v += (f0 - N) * (T[N + 2] - T[N]) / 2; return v;
  };
}
export const constant = (v: number): Curve => () => v;
export const table = (xs: number[], ys: number[]): Curve => x => lookup(xs, ys, x);

// ───────────────────────────── 2D shapes (signed distance, negative inside)
export class Shape2 {
  pts: P2[]; minX = 1e9; maxX = -1e9; minY = 1e9; maxY = -1e9;
  /** `round`: number of corner-cutting passes, `radius`: how far from a corner the first cut starts; points given as [x, y, 1] stay sharp. */
  constructor(pts: (P2 | [number, number, number])[], round = 3, radius = 0.05) {
    let p = pts.map(q => [q[0], q[1], (q as number[])[2] ?? 0]);
    for (let r = 0; r < round; r++) {
      const o: number[][] = [];
      for (let i = 0; i < p.length; i++) {
        const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length], s = b[2];
        if (s >= 1) { o.push(b); continue; }
        // cut each corner relative to the edge length, but at most 1/4 (Chaikin)
        const la = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, lc = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, f = Math.min(r ? 0.25 : 0.42, radius / la) * (1 - s), g = Math.min(r ? 0.25 : 0.42, radius / lc) * (1 - s); o.push([mix(b[0], a[0], f), mix(b[1], a[1], f), 0], [mix(b[0], c[0], g), mix(b[1], c[1], g), 0]);
      }
      p = o; radius *= 0.42;
    }
    this.pts = p.map(q => [q[0], q[1]] as P2);
    for (const q of this.pts) { this.minX = Math.min(this.minX, q[0]); this.maxX = Math.max(this.maxX, q[0]); this.minY = Math.min(this.minY, q[1]); this.maxY = Math.max(this.maxY, q[1]); }
  }
  sd(x: number, y: number): number {
    const ox = Math.max(this.minX - x, x - this.maxX), oy = Math.max(this.minY - y, y - this.maxY);
    if (ox > 0.25 || oy > 0.25) return Math.max(ox, oy);
    const v = this.pts, n = v.length; let d = 1e18, s = 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ex = v[j][0] - v[i][0], ey = v[j][1] - v[i][1], wx = x - v[i][0], wy = y - v[i][1], t = cl((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-12), 0, 1), bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by);
      const c1 = y >= v[i][1], c2 = y < v[j][1], c3 = ex * wy > ey * wx; if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  }
  /** Horizontal spans [x0, x1] inside the shape at height y. */
  spans(y: number): P2[] {
    const xs: number[] = [], v = this.pts; for (let i = 0, j = v.length - 1; i < v.length; j = i++) if ((v[i][1] > y) !== (v[j][1] > y)) xs.push(v[i][0] + ((y - v[i][1]) * (v[j][0] - v[i][0])) / (v[j][1] - v[i][1]));
    xs.sort((a, b) => a - b); const o: P2[] = []; for (let i = 0; i + 1 < xs.length; i += 2) o.push([xs[i], xs[i + 1]]); return o;
  }
  /** Same shape grown (d > 0) or shrunk. */
  grow(d: number): (x: number, y: number) => number { return (x, y) => this.sd(x, y) - d; }
}
export const roundRect = (x0: number, y0: number, x1: number, y1: number, r = 0.3) => { const s = 1 - r; return new Shape2([[x0, y0, s], [x1, y0, s], [x1, y1, s], [x0, y1, s]], 3); };

// ───────────────────────────── Materials carried per vertex
/** Emissive channels, driven by uniforms. */
export const Em = { None: 0, Head: 1, Tail: 2, Brake: 3, Reverse: 4, Drl: 5, Dash: 6, Amber: 7 } as const;
/** Procedural patterns of the trim shader. */
export const Pat = { None: 0, Carbon: 1, Mesh: 2, Fabric: 3, Leather: 4, Slat: 5, Lens: 6, Brushed: 7 } as const;
export interface Mat { c: P3; r: number; m: number; p: number; e: number }
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** Vertex material from an sRGB hex colour. */
export const mat = (hex: number, r = 0.6, m = 0, p = 0, e = 0): Mat => ({ c: [lin(((hex >> 16) & 255) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255)], r, m, p, e });
export const M = {
  black: mat(0x101113, 0.62), gloss: mat(0x08090a, 0.16), rubber: mat(0x0b0b0c, 0.85), under: mat(0x0c0c0d, 0.9), plastic: mat(0x26282a, 0.72), grey: mat(0x3a3d40, 0.6),
  carbon: mat(0x15171a, 0.38, 0, Pat.Carbon), mesh: mat(0x111214, 0.5, 0.3, Pat.Mesh), slat: mat(0x121315, 0.4, 0.2, Pat.Slat), chrome: mat(0xd9dcdf, 0.09, 1), alu: mat(0xa9adb0, 0.34, 1), alu2: mat(0x7d8184, 0.42, 1), steel: mat(0x6c6f72, 0.38, 1), dark: mat(0x2a2c2f, 0.45, 0.85), exhaust: mat(0x8c857c, 0.24, 1), soot: mat(0x050505, 0.95),
  fabric: mat(0x2a2c2f, 0.95, 0, Pat.Fabric), leather: mat(0x332f2c, 0.6, 0, Pat.Leather), cage: mat(0xb8bcc0, 0.4), belt: mat(0xa3151b, 0.8, 0, Pat.Fabric), white: mat(0xe8e8e6, 0.5), glove: mat(0x202226, 0.85, 0, Pat.Fabric), suit: mat(0x262a31, 0.9, 0, Pat.Fabric), skin: mat(0x8a5a3c, 0.6),
  seam: { ...mat(0x050506, 1), e: 8 }, reflector: mat(0xc9ccd0, 0.14, 1), bucket: mat(0x0d0e10, 0.3), lampHead: mat(0xf4f7ff, 0.2, 0, Pat.Lens, Em.Head), lampDrl: mat(0xf4f7ff, 0.3, 0, 0, Em.Drl), lampTail: mat(0x8c0a0a, 0.25, 0, 0, Em.Tail), lampBrake: mat(0x7a0808, 0.25, 0, Pat.Lens, Em.Brake), lampRev: mat(0xd8d8d8, 0.3, 0, Pat.Lens, Em.Reverse), lampAmber: mat(0xc26a08, 0.3, 0, 0, Em.Amber),
};
export const tint = (m: Mat, hex: number): Mat => ({ ...m, c: mat(hex).c });

// ───────────────────────────── Mesh builder
export class MB {
  pos: number[] = []; nor: number[] = []; col: number[] = []; mat: number[] = []; uv: number[] = []; idx: number[] = [];
  m: Mat = M.black; ao = 1;
  private x: THREE.Matrix4 | null = null; private nx = new THREE.Matrix3(); private flip = false; private stack: (THREE.Matrix4 | null)[] = [];
  private v = new THREE.Vector3();
  get tris() { return this.idx.length / 3; } get verts() { return this.pos.length / 3; }
  use(m: Mat, ao = 1): this { this.m = m; this.ao = ao; return this; }
  push(x: THREE.Matrix4): this { this.stack.push(this.x); this.x = this.x ? new THREE.Matrix4().multiplyMatrices(this.x, x) : x.clone(); this.sync(); return this; }
  pop(): this { this.x = this.stack.pop() ?? null; this.sync(); return this; }
  private sync() { if (this.x) { this.nx.getNormalMatrix(this.x); this.flip = this.x.determinant() < 0; } else this.flip = false; }
  at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1): this { return this.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YZX')), new THREE.Vector3(s, s, s))); }
  /** Runs `f` twice: as is, and mirrored across the car's centre plane. */
  both(f: (side: 1 | -1) => void): this { f(1); this.push(new THREE.Matrix4().makeScale(1, 1, -1)); f(-1); this.pop(); return this; }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, w = 0, ao = this.ao): number {
    if (this.x) { this.v.set(x, y, z).applyMatrix4(this.x); x = this.v.x; y = this.v.y; z = this.v.z; this.v.set(nx, ny, nz).applyMatrix3(this.nx); nx = this.v.x; ny = this.v.y; nz = this.v.z; }
    { const l = Math.hypot(nx, ny, nz); if (l > 1e-9) { nx /= l; ny /= l; nz /= l; } else ny = 1; }
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); const m = this.m; this.col.push(m.c[0], m.c[1], m.c[2], ao); this.mat.push(m.r, m.m, m.p, m.e); this.uv.push(u, w); return this.pos.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) { if (this.flip) this.idx.push(a, c, b); else this.idx.push(a, b, c); }
  /** Triangle soup with shared points; normals are smoothed across edges flatter than `crease` degrees. */
  poly(P: ArrayLike<number>, T: ArrayLike<number>, crease = 40, uv?: ArrayLike<number>): this {
    const nv = P.length / 3, weld = new Int32Array(nv), key = new Map<string, number>();
    for (let i = 0; i < nv; i++) { const k = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)}`; let w = key.get(k); if (w === undefined) key.set(k, (w = i)); weld[i] = w; }
    const nt = T.length / 3, fn = new Float64Array(nt * 3), adj: number[][] = Array.from({ length: nv }, () => []);
    for (let t = 0; t < nt; t++) {
      const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; fn[t * 3] = x; fn[t * 3 + 1] = y; fn[t * 3 + 2] = z;
      if (x * x + y * y + z * z > 1e-18) for (let k = 0; k < 3; k++) adj[weld[T[t * 3 + k]]].push(t);
    }
    const cosC = Math.cos((crease * Math.PI) / 180), made = new Map<string, number>();
    for (let t = 0; t < nt; t++) {
      const x = fn[t * 3], y = fn[t * 3 + 1], z = fn[t * 3 + 2], l = Math.hypot(x, y, z); if (l < 1e-9) continue;
      const ids: number[] = [];
      for (let k = 0; k < 3; k++) {
        const i = T[t * 3 + k], w = weld[i]; let sx = 0, sy = 0, sz = 0;
        for (const f of adj[w]) { const fx = fn[f * 3], fy = fn[f * 3 + 1], fz = fn[f * 3 + 2], fl = Math.hypot(fx, fy, fz); if ((fx * x + fy * y + fz * z) / (fl * l) >= cosC) { sx += fx; sy += fy; sz += fz; } }
        const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
        const mk = `${uv ? i : w}|${Math.round(sx * 200)},${Math.round(sy * 200)},${Math.round(sz * 200)}`; let id = made.get(mk);
        if (id === undefined) { id = this.vert(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], sx, sy, sz, uv ? uv[i * 2] : 0, uv ? uv[i * 2 + 1] : 0); made.set(mk, id); } ids.push(id);
      }
      if (ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2]) this.tri(ids[0], ids[1], ids[2]);
    }
    return this;
  }
  /** Grid of points fn(i, j), i along, j across. */
  grid(ni: number, nj: number, fn: (i: number, j: number) => P3, o: { crease?: number; flip?: boolean; loopJ?: boolean; loopI?: boolean; uv?: (i: number, j: number) => P2 } = {}): this {
    const P: number[] = [], T: number[] = [], U: number[] = [];
    for (let i = 0; i <= ni; i++) for (let j = 0; j <= nj; j++) { P.push(...fn(o.loopI && i === ni ? 0 : i, o.loopJ && j === nj ? 0 : j)); if (o.uv) U.push(...o.uv(i, j)); }
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { const a = i * (nj + 1) + j, b = a + 1, c = a + nj + 1, d = c + 1; if (o.flip) T.push(a, b, c, b, d, c); else T.push(a, c, b, b, c, d); }
    return this.poly(P, T, o.crease ?? 40, o.uv ? U : undefined);
  }
  /** Skin over a list of closed rings with the same point count. `cap` closes the ends. */
  loft(rings: P3[][], o: { crease?: number; cap?: boolean | 'start' | 'end'; open?: boolean; flip?: boolean } = {}): this {
    const n = rings[0].length, P: number[] = [], T: number[] = [], tri = (a: number, b: number, c: number) => { if (o.flip) T.push(a, c, b); else T.push(a, b, c); };
    for (const r of rings) for (const p of r) P.push(p[0], p[1], p[2]);
    const J = o.open ? n - 1 : n;
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < J; j++) { const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n; tri(a, b, c); tri(b, d, c); }
    if (o.cap) for (const e of [0, rings.length - 1]) {
      if ((e === 0 && o.cap === 'end') || (e !== 0 && o.cap === 'start')) continue;
      const r = rings[e], f = this.capTris(r); for (let k = 0; k < f.length; k += 3) { const a = e * n + f[k], b = e * n + f[k + 1], c = e * n + f[k + 2]; if (e === 0) tri(a, c, b); else tri(a, b, c); }
    }
    return this.poly(P, T, o.crease ?? 40);
  }
  /** Triangulates a planar-ish ring, keeping the ring's winding. */
  private capTris(r: P3[]): number[] {
    let nx = 0, ny = 0, nz = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const n = norm3([nx, ny, nz]), u = norm3(Math.abs(n[0]) > 0.8 ? cross3([0, 1, 0], n) : cross3([1, 0, 0], n)), v = cross3(n, u);
    const q = r.map(p => new THREE.Vector2(dot3(p, u), dot3(p, v))), f = THREE.ShapeUtils.triangulateShape(q, []); const o: number[] = [];
    for (const t of f) { const A = q[t[0]], B = q[t[1]], C = q[t[2]]; if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) > 0) o.push(t[0], t[1], t[2]); else o.push(t[0], t[2], t[1]); }
    return o;
  }
  /** Box with rounded edges, centred. */
  rbox(w: number, h: number, d: number, r = 0.01, seg = 1): this {
    const H = [w / 2, h / 2, d / 2]; r = Math.min(r, H[0], H[1], H[2]);
    const st: [number, number][] = []; // corner arc angle -1..1 and which side of the box it belongs to
    for (let i = 0; i <= seg; i++) st.push([-1 + i / seg, -1]); for (let i = 0; i <= seg; i++) st.push([i / seg, 1]);
    const k = st.length;
    for (const [a, b, c, s] of [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]]) {
      const m0 = this.verts;
      for (const [u, su] of st) for (const [v, sv] of st) {
        const n = [0, 0, 0], p = [0, 0, 0]; n[a] = s; n[b] = Math.tan((u * Math.PI) / 4); n[c] = Math.tan((v * Math.PI) / 4); const l = Math.hypot(n[0], n[1], n[2]); n[0] /= l; n[1] /= l; n[2] /= l;
        p[a] = s * (H[a] - r) + n[a] * r; p[b] = su * (H[b] - r) + n[b] * r; p[c] = sv * (H[c] - r) + n[c] * r; this.vert(p[0], p[1], p[2], n[0], n[1], n[2]);
      }
      for (let i = 0; i < k - 1; i++) for (let j = 0; j < k - 1; j++) { const A = m0 + i * k + j, B = A + k, C = A + 1, D = B + 1; if (s > 0) { this.tri(A, B, C); this.tri(B, D, C); } else { this.tri(A, C, B); this.tri(B, C, D); } }
    }
    return this;
  }
  /** Revolves [r, z] points about the local Z axis. Faces look outward when the points run from the +Z face's centre out to the rim and then toward -Z; `flip` swaps. */
  lathe(prof: P2[], seg = 32, o: { crease?: number; flip?: boolean; a0?: number; a1?: number; uv?: (i: number, j: number) => P2 } = {}): this {
    const a0 = o.a0 ?? 0, a1 = o.a1 ?? Math.PI * 2, full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
    return this.grid(prof.length - 1, seg, (i, j) => { const a = a0 + ((a1 - a0) * j) / seg; return [Math.cos(a) * prof[i][0], Math.sin(a) * prof[i][0], prof[i][1]]; }, { crease: o.crease ?? 40, flip: o.flip, loopJ: full, uv: o.uv });
  }
  /** Round (or flattened) tube along points. */
  tube(path: P3[], r: number | ((t: number) => number), seg = 8, o: { smooth?: number; cap?: boolean; flat?: number; up?: P3 } = {}): this {
    let p = path; if (o.smooth) { const c = new THREE.CatmullRomCurve3(path.map(q => new THREE.Vector3(...q)), false, 'centripetal'); p = c.getPoints(o.smooth).map(v => [v.x, v.y, v.z] as P3); }
    const rings: P3[][] = []; let up: P3 = o.up ?? [0, 1, 0];
    for (let i = 0; i < p.length; i++) {
      const d = norm3(sub(p[Math.min(i + 1, p.length - 1)], p[Math.max(i - 1, 0)])); if (Math.abs(dot3(d, up)) > 0.95) up = Math.abs(d[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1];
      const s = norm3(cross3(d, up)), u = cross3(s, d); if (!o.up) up = u; const R = typeof r === 'number' ? r : r(i / (p.length - 1)), ring: P3[] = [];
      for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2, c = Math.cos(a) * R, e = Math.sin(a) * R * (o.flat ?? 1); ring.push([p[i][0] + s[0] * c + u[0] * e, p[i][1] + s[1] * c + u[1] * e, p[i][2] + s[2] * c + u[2] * e]); } rings.push(ring);
    }
    return this.loft(rings, { cap: o.cap ?? true, crease: 50, flip: true });
  }
  /** Extrudes a closed 2D outline by `place(x, y, side)`; side 0 and 1 are the two faces. Bevel shrinks the faces a little. */
  extrude(pts: P2[], place: (x: number, y: number, side: number) => P3, o: { holes?: P2[][]; crease?: number; flip?: boolean } = {}): this {
    const area = (q: P2[]) => { let s = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };
    const out = area(pts) < 0 ? [...pts].reverse() : pts, holes = (o.holes ?? []).map(h => (area(h) > 0 ? [...h].reverse() : h)), all = [out, ...holes].flat(), P: number[] = [], T: number[] = [], n = all.length;
    for (const s of [0, 1]) for (const q of all) P.push(...place(q[0], q[1], s));
    const tri = (a: number, b: number, c: number) => { if (o.flip) T.push(a, c, b); else T.push(a, b, c); };
    const f = THREE.ShapeUtils.triangulateShape(out.map(q => new THREE.Vector2(q[0], q[1])), holes.map(h => h.map(q => new THREE.Vector2(q[0], q[1]))));
    for (const t of f) { const A = all[t[0]], B = all[t[1]], C = all[t[2]], ccw = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0, [a, b, c] = ccw ? t : [t[0], t[2], t[1]]; tri(n + a, n + b, n + c); tri(a, c, b); }
    let off = 0; for (const l of [out, ...holes]) { for (let i = 0; i < l.length; i++) { const a = off + i, b = off + ((i + 1) % l.length); tri(a, b, n + a); tri(b, n + b, n + a); } off += l.length; }
    return this.poly(P, T, o.crease ?? 35);
  }
  /** Copies another builder's triangles in, through the current transform. */
  merge(o: MB): this {
    const b = this.verts, keep = this.m; for (let i = 0; i < o.verts; i++) { this.m = { c: [o.col[i * 4], o.col[i * 4 + 1], o.col[i * 4 + 2]], r: o.mat[i * 4], m: o.mat[i * 4 + 1], p: o.mat[i * 4 + 2], e: o.mat[i * 4 + 3] }; this.vert(o.pos[i * 3], o.pos[i * 3 + 1], o.pos[i * 3 + 2], o.nor[i * 3], o.nor[i * 3 + 1], o.nor[i * 3 + 2], o.uv[i * 2], o.uv[i * 2 + 1], o.col[i * 4 + 3]); }
    for (let i = 0; i < o.idx.length; i += 3) this.tri(b + o.idx[i], b + o.idx[i + 1], b + o.idx[i + 2]); this.m = keep; return this;
  }
  /** Packs into a BufferGeometry, shifted down by `dy` (design space has its floor at 0, the car's origin is the CG). */
  build(dy = 0, uv = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.verts, P = new Float32Array(this.pos), N = new Int16Array(n * 4), C = new Uint16Array(n * 4), A = new Uint8Array(n * 4);
    if (dy) for (let i = 1; i < P.length; i += 3) P[i] -= dy;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { N[i * 4 + k] = Math.round(cl(this.nor[i * 3 + k], -1, 1) * 32767); C[i * 4 + k] = Math.round(cl(this.col[i * 4 + k], 0, 1) * 65535); } C[i * 4 + 3] = Math.round(cl(this.col[i * 4 + 3], 0, 1) * 65535);
      A[i * 4] = Math.round(cl(this.mat[i * 4], 0, 1) * 255); A[i * 4 + 1] = Math.round(cl(this.mat[i * 4 + 1], 0, 1) * 255); A[i * 4 + 2] = this.mat[i * 4 + 2]; A[i * 4 + 3] = this.mat[i * 4 + 3];
    }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(C, 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(A, 4, false));
    if (uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
/** Closed ring of a superellipse in the YZ plane at x, for lofted pods and mirrors. Loft them from nose to tail (falling x) for outward faces. */
export function superRing(x: number, yc: number, zc: number, h: number, w: number, n: number, seg: number): P3[] {
  const o: P3[] = []; for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / n; o.push([x, yc + Math.sign(s) * Math.abs(s) ** e * h, zc + Math.sign(c) * Math.abs(c) ** e * w]); } return o;
}
/** Wing section outline: chord along -x from the leading edge at 0, camber positive = pushes the car DOWN (belly out below). Returns [x, y] pairs, closed. */
export function airfoil(chord: number, thick: number, camber: number, n = 10): P2[] {
  const o: P2[] = [], t = (x: number) => 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4), c = (x: number) => -4 * camber * x * (1 - x);
  for (let i = 0; i <= n; i++) { const x = (1 - Math.cos((Math.PI * i) / n)) / 2; o.push([-x * chord, (c(x) + t(x)) * chord]); }
  for (let i = n - 1; i > 0; i--) { const x = (1 - Math.cos((Math.PI * i) / n)) / 2; o.push([-x * chord, (c(x) - t(x)) * chord]); } return o;
}
/** Wing element lofted across z through stations. pitch in rad, positive lifts the trailing edge. */
export function wing(b: MB, st: { z: number; x: number; y: number; chord: number; pitch: number; camber?: number; thick?: number }[], n = 9): void {
  const rings = st.map(s => airfoil(s.chord, s.thick ?? 0.1, s.camber ?? 0.07, n).map(([x, y]) => { const c = Math.cos(s.pitch), k = Math.sin(s.pitch); return [s.x + x * c + y * k, s.y - x * k + y * c, s.z] as P3; }));
  b.loft(rings, { cap: true, crease: 45, flip: st[st.length - 1].z < st[0].z });
}
