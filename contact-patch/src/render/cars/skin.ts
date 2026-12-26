// Body surfaces. A car's outer shape is an implicit field F(x, y, z) (negative inside) built from character curves
// joined with smooth maxima and minima. Rays from a box around the car find its outermost surface on a regular grid
// (half a car, z >= 0), the mesh is refined where it bends, then cut EXACTLY along region outlines (glass, lamps,
// grilles, wheel arches). Normals always come from the field, so highlights do not depend on the triangles.
import { MB, bell, cl, cross3, norm3, type Mat, type P2, type P3 } from './geom';

export type Field = (x: number, y: number, z: number) => number;
export type Tris = number[];
export interface SkinBox { x0: number; x1: number; y0: number; y1: number; z1: number; yc: number; sy?: number; sz?: number; ex?: number }

export class Skin {
  readonly p: number[] = []; readonly F: Field; tris: Tris = [];
  private lock: number[] = []; private n: number[] = [];
  /** Offset of the finite differences behind the normals: larger = softer creases. */
  eps = 0.004;
  constructor(F: Field, box: SkinBox, h: number) {
    this.F = F; const { x0, x1, y0, y1, z1, yc } = box, sy = box.sy ?? 0.36, sz = box.sz ?? 0.45, ex = box.ex ?? 0.18;
    const nx = Math.max(8, Math.round((x1 - x0) / h)), ny = Math.max(4, Math.round((y1 - y0) / h)), nz = Math.max(3, Math.round(z1 / h)), xc = (x0 + x1) / 2, hl = (x1 - x0) / 2;
    const map = new Map<number, number>();
    // rays aim at a spine that rises and falls with the car's centreline, so low noses and tall cabins are both met squarely
    const tops: number[] = []; for (let i = 0; i <= nx; i++) { const q = this.cast([x0 + ((x1 - x0) * i) / nx, y1, 0], [0, y0 - y1, 0]); tops.push(q ? q[1] : NaN); } for (let i = 0; i <= nx; i++) if (Number.isNaN(tops[i])) { let a = i, b = i; while (a > 0 && Number.isNaN(tops[a])) a--; while (b < nx && Number.isNaN(tops[b])) b++; tops[i] = Number.isNaN(tops[a]) ? tops[b] : tops[a]; }
    const spine = tops.map((_, i) => { let q = 0, w = 0; for (let k = -4; k <= 4; k++) { const v = tops[cl(i + k, 0, nx)], g = Math.exp(-k * k / 6); q += v * g; w += g; } return q / w; });
    // and sideways they must end inside the body, or rays past a slim nose hit nothing and leave stray flaps
    const wide = spine.map((_, i) => { const x = x0 + ((x1 - x0) * i) / nx, t = (x - xc) / hl, q = this.cast([xc + hl * (t - ex * t ** 5), y0 + (Math.min(spine[i], tops[i] * 1.05) - y0) * 0.5, z1], [0, 0, -z1]); return q ? q[2] : 0; }), slim = wide.map((_, i) => { let m = 1e9; for (let k = -2; k <= 2; k++) m = Math.min(m, wide[cl(i + k, 0, nx)] || 1e9); return m > 1e8 ? 0 : m; });
    const lows = spine.map((_, i) => { const x = x0 + ((x1 - x0) * i) / nx, t = (x - xc) / hl, q = this.cast([xc + hl * (t - ex * t ** 5), y0, 0], [0, y1 - y0, 0]); return q ? q[1] : y0; }); for (let i = 1; i <= nx; i++) if (lows[i] === y0) lows[i] = lows[i - 1]; for (let i = nx - 1; i >= 0; i--) if (lows[i] === y0) lows[i] = lows[i + 1];
    const vert = (i: number, j: number, k: number) => {
      const key = (i * 512 + j) * 512 + k, got = map.get(key); if (got !== undefined) return got;
      const ox = x0 + ((x1 - x0) * i) / nx, oy = y0 + ((y1 - y0) * j) / ny, oz = (z1 * k) / nz, t = (ox - xc) / hl;
      const ix = xc + hl * (t - ex * t * t * t * t * t), yt = Math.min(spine[i], tops[i] * 1.05), lo = lows[i], ym = Math.max(yt * 0.44, lo + 0.35 * (yt - lo)), u = (oy - yc) / (oy > yc ? y1 - yc : yc - y0), iy = ym + (u > 0 ? u * sy * 1.3 * (yt - ym) : u * Math.min(sy * 1.3 * (ym - y0), 0.75 * (ym - lo))), iz = Math.min(oz * sz, (oz / z1) * slim[i] * 0.72), q = this.cast([ox, oy, oz], [ix - ox, iy - oy, iz - oz], 1.4) ?? [ix, iy, iz];
      if (k === 0) q[2] = 0; const id = this.push(q[0], q[1], q[2]); map.set(key, id); return id;
    };
    const quad = (a: number, b: number, c: number, d: number) => { // a b / c d with a-b-d-c counter-clockwise; split along the shorter diagonal
      const l1 = this.dist(a, d), l2 = this.dist(b, c); if (l1 <= l2) this.tris.push(a, b, d, a, d, c); else this.tris.push(a, b, c, b, d, c);
    };
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { quad(vert(i, ny, k), vert(i, ny, k + 1), vert(i + 1, ny, k), vert(i + 1, ny, k + 1)); quad(vert(i, 0, k), vert(i + 1, 0, k), vert(i, 0, k + 1), vert(i + 1, 0, k + 1)); }
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) quad(vert(i, j, nz), vert(i + 1, j, nz), vert(i, j + 1, nz), vert(i + 1, j + 1, nz));
    for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { quad(vert(nx, j, k), vert(nx, j + 1, k), vert(nx, j, k + 1), vert(nx, j + 1, k + 1)); quad(vert(0, j, k), vert(0, j, k + 1), vert(0, j + 1, k), vert(0, j + 1, k + 1)); }
    this.tris = this.clean(this.tris);
  }
  private push(x: number, y: number, z: number) { this.p.push(x, y, z); this.lock.push(0); this.n.push(NaN, 0, 0); return this.p.length / 3 - 1; }
  private dist(a: number, b: number) { const p = this.p; return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); }
  private clean(t: Tris): Tris { const o: Tris = []; for (let i = 0; i < t.length; i += 3) if (t[i] !== t[i + 1] && t[i + 1] !== t[i + 2] && t[i] !== t[i + 2]) o.push(t[i], t[i + 1], t[i + 2]); return o; }
  /** First hit of the ray o + d * t, 0..tMax, or null. */
  cast(o: P3, d: P3, tMax = 1): P3 | null {
    const F = this.F, l = Math.hypot(d[0], d[1], d[2]); let t = 0, f = F(o[0], o[1], o[2]); if (f <= 0) return [o[0], o[1], o[2]];
    for (let i = 0; i < 90; i++) {
      const s = Math.max(0.004, Math.min(f * 0.62, 0.12)) / l, t1 = t + s; if (t > tMax) return null; const f1 = F(o[0] + d[0] * t1, o[1] + d[1] * t1, o[2] + d[2] * t1);
      if (f1 <= 0) {
        let a = t, b = t1, fa = f, fb = f1; for (let k = 0; k < 14; k++) { const m = k & 1 ? (a + b) / 2 : cl(a + ((b - a) * fa) / (fa - fb || 1e-12), a, b), fm = F(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m); if (fm > 0) { a = m; fa = fm; } else { b = m; fb = fm; } if ((b - a) * l < 1e-6) break; }
        const m = (a + b) / 2; return [o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m];
      } t = t1; f = f1;
    } return null;
  }
  grad(x: number, y: number, z: number, e = this.eps): P3 { const F = this.F; return [F(x + e, y, z) - F(x - e, y, z), F(x, y + e, z) - F(x, y - e, z), F(x, y, z + e) - F(x, y, z - e)]; }
  normalAt(q: P3): P3 { const g = this.grad(q[0], q[1], q[2]); if (Math.abs(q[2]) < 1e-9) g[2] = 0; return norm3(g); }
  normal(i: number): P3 { const n = this.n, k = i * 3; if (Number.isNaN(n[k])) { const g = this.normalAt([this.p[k], this.p[k + 1], this.p[k + 2]]); n[k] = g[0]; n[k + 1] = g[1]; n[k + 2] = g[2]; } return [n[k], n[k + 1], n[k + 2]]; }
  point(i: number): P3 { return [this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]]; }
  private project(q: P3, onPlane: boolean): P3 {
    for (let i = 0; i < 4; i++) { const f = this.F(q[0], q[1], q[2]); if (Math.abs(f) < 2e-6) break; const g = this.grad(q[0], q[1], q[2], 0.001), g2 = (g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) / 4e-6; if (g2 < 1e-6) break; const s = cl(f / g2, -0.03, 0.03) / 0.002; q[0] -= g[0] * s; q[1] -= g[1] * s; q[2] = onPlane ? 0 : q[2] - g[2] * s; } return q;
  }
  /** Surface points hit by rays along an axis. */
  onSide(x: number, y: number): P3 | null { return this.cast([x, y, 1.6], [0, 0, -1.6]); }
  onTop(x: number, z: number): P3 | null { return this.cast([x, 2.4, z], [0, -2.4, 0]); }
  onFront(y: number, z: number): P3 | null { return this.cast([4.2, y, z], [-4.2, 0, 0]); }
  onRear(y: number, z: number): P3 | null { return this.cast([-4.2, y, z], [4.2, 0, 0]); }

  /** Splits edges longer than `want(midpoint, bend, a, b)` until none is left. `bend` = 1 - cos of the angle between end normals. */
  refine(want: (a: P3, b: P3, bend: number) => number, passes = 3): this {
    for (let s = 0; s < passes; s++) {
      const mid = new Map<number, number>(), t = this.tris, P = this.p, N = this.n;
      const edge = (a: number, b: number) => {
        if (a > b) { const c = a; a = b; b = c; } const k = a * 4194304 + b; const got = mid.get(k); if (got !== undefined) return got; mid.set(k, -1); if (this.lock[a] && this.lock[b]) return -1;
        const l = this.dist(a, b), i = a * 3, j = b * 3; if (N[i] !== N[i]) this.normal(a); if (N[j] !== N[j]) this.normal(b); const A = this.point(a), B = this.point(b); if (l <= want(A, B, 1 - (N[i] * N[j] + N[i + 1] * N[j + 1] + N[i + 2] * N[j + 2]))) return -1;
        const pl = A[2] === 0 && B[2] === 0, q = this.project([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2], pl), id = this.push(q[0], q[1], q[2]); mid.set(k, id); return id;
      };
      const o: Tris = []; let any = false;
      for (let i = 0; i < t.length; i += 3) {
        let a = t[i], b = t[i + 1], c = t[i + 2], ab = edge(a, b), bc = edge(b, c), ca = edge(c, a); const n = +(ab >= 0) + +(bc >= 0) + +(ca >= 0);
        if (!n) { o.push(a, b, c); continue; } any = true;
        if (n === 3) { o.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca); continue; }
        if (n === 1) { while (ab < 0) { [a, b, c] = [b, c, a]; [ab, bc, ca] = [bc, ca, ab]; } o.push(a, ab, c, ab, b, c); continue; }
        while (ca >= 0) { [a, b, c] = [b, c, a]; [ab, bc, ca] = [bc, ca, ab]; } // now ca is the whole edge
        o.push(ab, b, bc); if (this.dist(a, bc) < this.dist(ab, c)) o.push(a, ab, bc, a, bc, c); else o.push(a, ab, c, ab, bc, c);
      }
      this.tris = o; if (!any) break;
    } return this;
  }
  /** Cuts `list` along f = 0. Returns the triangles with f < 0; `rest` gets the others. */
  split(list: Tris, f: (p: P3) => number, snap = 0.22): { in: Tris; out: Tris } {
    // Called dozens of times per body on every triangle: values sit in a flat array, and most triangles are passed on without a closer look
    let fv = new Float64Array(this.p.length / 3 + 4096).fill(NaN); const val = (i: number) => { const v = fv[i]; return v === v ? v : (fv[i] = f(this.point(i))); }, put = (i: number, v: number) => { if (i >= fv.length) { const g = new Float64Array(fv.length * 2).fill(NaN); g.set(fv); fv = g; } fv[i] = v; };
    let hit = false; for (let i = 0; i < list.length; i++) if (val(list[i]) < 0) { hit = true; break; } if (!hit) return { in: [], out: list };
    const root = (a: number, b: number): P3 => { // point on the surface and on f = 0 between a and b
      const A = this.point(a), B = this.point(b), pl = A[2] === 0 && B[2] === 0; let ta = 0, tb = 1, fa = val(a), fb = val(b), q: P3 = A;
      for (let k = 0; k < 7; k++) { const t = k > 3 ? (ta + tb) / 2 : ta + ((tb - ta) * fa) / (fa - fb); q = this.project([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t], pl); const v = f(q); if (Math.abs(v) < 2e-5) break; if (v > 0 === fa > 0) { ta = t; fa = v; } else { tb = t; fb = v; } } return q;
    };
    // move vertices that lie very close to the cut onto it, to avoid slivers
    const best = new Map<number, [number, number]>();
    for (let i = 0; i < list.length; i += 3) { const v0 = val(list[i]), v1 = val(list[i + 1]), v2 = val(list[i + 2]); if ((v0 > 0 && v1 > 0 && v2 > 0) || (v0 < 0 && v1 < 0 && v2 < 0)) continue; for (let e = 0; e < 3; e++) { const a = list[i + e], b = list[i + ((e + 1) % 3)], fa = val(a), fb = val(b); if (fa * fb >= 0) continue; const t = fa / (fa - fb); for (const [u, w, s] of [[a, b, t], [b, a, 1 - t]] as const) { if (s > snap || (this.p[u * 3 + 2] === 0 && this.p[w * 3 + 2] !== 0)) continue; const g = best.get(u); if (!g || s < g[1]) best.set(u, [w, s]); } } }
    const moved: [number, P3][] = []; for (const [u, [w]] of best) { if (this.lock[u]) { if (Math.abs(val(u)) < 0.0015) put(u, 0); continue; } moved.push([u, root(u, w)]); }
    for (const [u, q] of moved) { this.p[u * 3] = q[0]; this.p[u * 3 + 1] = q[1]; this.p[u * 3 + 2] = q[2]; this.n[u * 3] = NaN; put(u, 0); this.lock[u] = 1; }
    const cut = new Map<number, number>(), at = (a: number, b: number) => { const lo = Math.min(a, b), hi = Math.max(a, b), k = lo * 4194304 + hi; let id = cut.get(k); if (id === undefined) { const q = root(lo, hi); id = this.push(q[0], q[1], q[2]); this.lock[id] = 1; put(id, 0); cut.set(k, id); } return id; };
    const I: Tris = [], O: Tris = [];
    for (let i = 0; i < list.length; i += 3) {
      let a = list[i], b = list[i + 1], c = list[i + 2]; const fa = val(a), fb = val(b), fc = val(c), neg = +(fa < 0) + +(fb < 0) + +(fc < 0), pos = +(fa > 0) + +(fb > 0) + +(fc > 0);
      if (!pos) { (neg ? I : O).push(a, b, c); continue; } if (!neg) { O.push(a, b, c); continue; }
      if (neg + pos === 2) { while (val(a) !== 0) [a, b, c] = [b, c, a]; const m = at(b, c), [p, q] = val(b) < 0 ? [I, O] : [O, I]; p.push(a, b, m); q.push(a, m, c); continue; }
      const lone = neg === 1; while (val(a) < 0 !== lone) [a, b, c] = [b, c, a]; const u = at(a, b), w = at(a, c), [p, q] = lone ? [I, O] : [O, I]; p.push(a, u, w); if (this.dist(u, c) < this.dist(b, w)) q.push(u, b, c, u, c, w); else q.push(u, b, w, b, c, w);
    }
    return { in: this.clean(I), out: this.clean(O) };
  }
  /** `shade`: how far (rad) the shading may drift at a removed vertex. Reflections on flat panels show errors of a hundredth.
   *  Removes vertices the surface does not need: each goes into a neighbour if that moves the surface less than `tol` and turns its normal less than `ang` (rad). Outlines stay. */
  thin(t: Tris, tol: number, ang: number, maxLen: number, passes = 3, shade = 1): Tris {
    const p = this.p, ca = Math.cos(ang), edge = new Map<number, number>(); let T = t.slice();
    for (let i = 0; i < T.length; i += 3) for (let e = 0; e < 3; e++) { const a = T[i + e], b = T[i + ((e + 1) % 3)], k = Math.min(a, b) * 4194304 + Math.max(a, b); edge.set(k, (edge.get(k) ?? 0) + 1); }
    const fixed = new Set<number>(); for (const [k, n] of edge) if (n !== 2) { fixed.add(Math.floor(k / 4194304)); fixed.add(k % 4194304); }
    for (let s = 0; s < passes; s++) {
      const ring = new Map<number, number[]>(); for (let i = 0; i < T.length; i += 3) for (let e = 0; e < 3; e++) { let r = ring.get(T[i + e]); if (!r) ring.set(T[i + e], (r = [])); r.push(i); }
      const busy = new Set<number>(); let done = 0;
      for (const [v, r] of ring) {
        if (this.lock[v] || p[v * 3 + 2] === 0 || fixed.has(v) || r.some(i => busy.has(i))) continue; const nv = this.normal(v), V = this.point(v); let best = -1, bl = maxLen;
        const near = new Set<number>(); for (const i of r) for (let e = 0; e < 3; e++) if (T[i + e] !== v) near.add(T[i + e]);
        for (const u of near) {
          const l = this.dist(u, v); if (l >= bl) continue; const nu = this.normal(u); if (nu[0] * nv[0] + nu[1] * nv[1] + nu[2] * nv[2] < ca) continue; let ok = true, err = 9; const U = this.point(u);
          for (const i of r) {
            const a = T[i], b = T[i + 1], c = T[i + 2]; if (a === u || b === u || c === u) continue; const A = a === v ? U : this.point(a), B = b === v ? U : this.point(b), C = c === v ? U : this.point(c), n = cross3([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]), L = Math.hypot(n[0], n[1], n[2]);
            const e2 = Math.max((B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2 + (B[2] - A[2]) ** 2, (C[0] - B[0]) ** 2 + (C[1] - B[1]) ** 2 + (C[2] - B[2]) ** 2, (A[0] - C[0]) ** 2 + (A[1] - C[1]) ** 2 + (A[2] - C[2]) ** 2);
            if (L < 0.12 * e2 || e2 > maxLen * maxLen || (n[0] * nv[0] + n[1] * nv[1] + n[2] * nv[2]) / L < Math.min(0.985, ca) || Math.abs((V[0] - A[0]) * n[0] + (V[1] - A[1]) * n[1] + (V[2] - A[2]) * n[2]) / L > tol) { ok = false; break; }
            if (shade < 1) { // the normal the new triangle would give where the old vertex was
              const w1 = tripleN(V, B, C, nv), w2 = tripleN(A, V, C, nv), w3 = tripleN(A, B, V, nv), W = w1 + w2 + w3, lo = Math.min(w1, w2, w3) / W; if (lo > -0.02) { const p1 = this.normal(a === v ? u : a), p2 = this.normal(b === v ? u : b), p3 = this.normal(c === v ? u : c), ix = p1[0] * w1 + p2[0] * w2 + p3[0] * w3, iy = p1[1] * w1 + p2[1] * w2 + p3[1] * w3, iz = p1[2] * w1 + p2[2] * w2 + p3[2] * w3, il = Math.hypot(ix, iy, iz) || 1; err = Math.min(err, Math.hypot(ix / il - nv[0], iy / il - nv[1], iz / il - nv[2])); }
            }
          } if (ok && (shade >= 1 || err < shade)) { best = u; bl = l; }
        }
        if (best < 0) continue; for (const i of r) busy.add(i); for (const i of ring.get(best)!) busy.add(i); for (const i of r) for (let e = 0; e < 3; e++) if (T[i + e] === v) T[i + e] = best; done++;
      } T = this.clean(T); if (done < 20) break;
    } return T;
  }
  /** Cuts a region out of the main skin and returns it. */
  take(f: (p: P3) => number): Tris { const r = this.split(this.tris, f); this.tris = r.out; return r.in; }
  /** Cuts along lines without holding on to their points afterwards: only to line triangles up with a feature. */
  align(cuts: ((p: P3) => number)[]) { const was = new Set<number>(); this.lock.forEach((v, i) => { if (v) was.add(i); }); for (const f of cuts) { const r = this.split(this.tris, f, 0.3); this.tris = r.in.concat(r.out); } this.lock.forEach((v, i) => { if (v && !was.has(i)) this.lock[i] = 0; }); }
  ao(q: P3, n: P3): number { let o = 0; for (const [d, w] of [[0.03, 0.3], [0.09, 0.4], [0.22, 0.5]]) o += w * cl((d - this.F(q[0] + n[0] * d, q[1] + n[1] * d, q[2] + n[2] * d)) / d, 0, 1); return cl(1 - o, 0.15, 1) * cl(1 + n[1] * 0.35 * bell(q[1], 0.6), 0.3, 1); }

  /** Writes triangles (both halves of the car) into a builder, optionally moved along the normal or by a vector. */
  emit(b: MB, t: Tris, o: { off?: number; by?: P3; flip?: boolean; ao?: number; uv?: boolean } = {}): void {
    for (const s of [1, -1]) {
      const ids = new Map<number, number>();
      const v = (i: number) => { let id = ids.get(i); if (id === undefined) { const q = this.point(i), n = this.normal(i), d = o.off ?? 0, by = o.by ?? [0, 0, 0], k = o.flip ? -1 : 1, a = o.ao ?? this.ao(q, n); id = b.vert(q[0] + n[0] * d + by[0], q[1] + n[1] * d + by[1], (q[2] + n[2] * d + by[2]) * s, n[0] * k, n[1] * k, n[2] * k * s, 0, 0, a); ids.set(i, id); } return id; };
      for (let i = 0; i < t.length; i += 3) { const x = v(t[i]), y = v(t[i + 1]), z = v(t[i + 2]); if ((s < 0) !== !!o.flip) b.tri(x, z, y); else b.tri(x, y, z); }
    }
  }
  /** Outline edges of a triangle set (without the mirror plane), each with the set on its left. */
  edges(t: Tris): [number, number][] {
    const c = new Map<number, [number, number] | null>(); for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) { const a = t[i + e], b = t[i + ((e + 1) % 3)], k = Math.min(a, b) * 4194304 + Math.max(a, b); c.set(k, c.has(k) ? null : [a, b]); }
    const o: [number, number][] = []; for (const e of c.values()) if (e && !(this.p[e[0] * 3 + 2] === 0 && this.p[e[1] * 3 + 2] === 0)) o.push(e); return o;
  }
  /** Joins outline edges that lie in a line to within `tol`. */
  private runs(e: [number, number][], tol: number): [number, number][] {
    const next = new Map<number, number>(), into = new Map<number, number>(); for (const [a, b] of e) { next.set(a, next.has(a) ? -1 : b); into.set(b, (into.get(b) ?? 0) + 1); } if (e.length < 4) return e; const o: [number, number][] = [], used = new Set<number>(), solo = (v: number) => (next.get(v) ?? -1) >= 0 && into.get(v) === 1;
    const walk = (s: number, first: number) => { let a = s, b = first; const skip: number[] = []; for (;;) { used.add(skip.length ? skip[skip.length - 1] : a); const c = solo(b) && !used.has(b) ? next.get(b)! : -1; let ok = c >= 0 && c !== a && this.dist(a, c) < 0.14; if (ok) { const A = this.point(a), C = this.point(c), d = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]; for (const m of [...skip, b]) { const q = this.point(m), t = ((q[0] - A[0]) * d[0] + (q[1] - A[1]) * d[1] + (q[2] - A[2]) * d[2]) / l2; if (Math.hypot(q[0] - A[0] - d[0] * t, q[1] - A[1] - d[1] * t, q[2] - A[2] - d[2] * t) > tol) { ok = false; break; } } } if (ok) { skip.push(b); b = c; continue; } o.push([a, b]); if (c < 0) return; used.add(b); a = b; b = c; skip.length = 0; } };
    for (const [a, b] of e) if (!solo(a)) walk(a, b); for (const [a, b] of e) if (solo(a) && !used.has(a)) walk(a, b); return o;
  }
  /** Walls round the hole left by `t`, from the surface inward (by a depth along the normal or a vector). */
  walls(b: MB, t: Tris, o: { off?: number; by?: P3; from?: number; crease?: number; out?: boolean; tol?: number }): void {
    const P: number[] = [], T: number[] = [], id = new Map<number, number>(), v = (i: number) => { let k = id.get(i); if (k === undefined) { const q = this.point(i), n = this.normal(i), d = o.off ?? 0, by = o.by ?? [0, 0, 0], f = o.from ?? 0; k = P.length / 3; P.push(q[0] + n[0] * f, q[1] + n[1] * f, q[2] + n[2] * f, q[0] + n[0] * d + by[0], q[1] + n[1] * d + by[1], q[2] + n[2] * d + by[2]); id.set(i, k); } return k; };
    for (const [i, j] of this.runs(this.edges(t), o.tol ?? 0.0005)) { const a = v(i), c = v(j); if (o.out) T.push(a, c + 1, c, a, a + 1, c + 1); else T.push(a, c, c + 1, a, c + 1, a + 1); }
    if (T.length) b.both(() => b.poly(P, T, o.crease ?? 38));
  }
  /** Thin strip that follows the surface: shut lines, trim, seams. */
  ribbon(b: MB, pts: (P3 | null)[], w: number, lift = 0.0009, closed = false, both = true, across = false): void {
    const m0 = b.m, mL = across ? { ...m0, m: 0 } : m0, mR = across ? { ...m0, m: 1 } : m0;
    const p = pts.filter((q): q is P3 => !!q), n = p.length; if (n < 2) return;
    const run = (s: number) => {
      let pa = -1, pb = -1, fa = -1, fb = -1;
      for (let i = 0; i < n; i++) {
        const q = p[i], N = this.normalAt(q), A = p[i ? i - 1 : closed ? n - 1 : 0], B = p[i < n - 1 ? i + 1 : closed ? 0 : n - 1], d = norm3([B[0] - A[0], B[1] - A[1], B[2] - A[2]]), c = norm3(cross3(N, d)), h = w / 2, tl = 0.55, ao = this.ao(q, N);
        b.m = mL; const L = b.vert(q[0] + N[0] * lift + c[0] * h, q[1] + N[1] * lift + c[1] * h, (q[2] + N[2] * lift + c[2] * h) * s, N[0] - c[0] * tl, N[1] - c[1] * tl, (N[2] - c[2] * tl) * s, 0, 0, ao); b.m = mR; const R = b.vert(q[0] + N[0] * lift - c[0] * h, q[1] + N[1] * lift - c[1] * h, (q[2] + N[2] * lift - c[2] * h) * s, N[0] + c[0] * tl, N[1] + c[1] * tl, (N[2] + c[2] * tl) * s, 0, 0, ao);
        if (pa >= 0) { if (s > 0) { b.tri(pa, pb, R); b.tri(pa, R, L); } else { b.tri(pa, R, pb); b.tri(pa, L, R); } } else { fa = L; fb = R; } pa = L; pb = R;
      }
      if (closed) { if (s > 0) { b.tri(pa, pb, fb); b.tri(pa, fb, fa); } else { b.tri(pa, fb, pb); b.tri(pa, fa, fb); } }
    }; run(1); if (both) run(-1); b.m = m0;
  }
  /** Follows a 2D polyline on the surface through one of the axis projections. */
  trace(kind: 'side' | 'top' | 'front' | 'rear', pts: P2[], step = 0.045): (P3 | null)[] {
    const o: (P3 | null)[] = [], at = (a: number, c: number) => (kind === 'side' ? this.onSide(a, c) : kind === 'top' ? this.onTop(a, c) : kind === 'front' ? this.onFront(a, c) : this.onRear(a, c));
    for (let i = 0; i < pts.length - 1; i++) { const [a, c] = pts[i], [d, e] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(d - a, e - c) / step)); for (let k = i ? 1 : 0; k <= n; k++) o.push(at(a + ((d - a) * k) / n, c + ((e - c) * k) / n)); } return o;
  }
}
/** Twice the area of a b c seen along n. */
const tripleN = (a: P3, b: P3, c: P3, n: P3) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; return (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2]; };
/** Material helper so styles can write `put(b, skin, tris, M.black)`. */
export const put = (b: MB, s: Skin, t: Tris, m: Mat, o?: Parameters<Skin['emit']>[2]) => { b.use(m); s.emit(b, t, o); };
