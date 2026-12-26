// Bodies with a bonnet, a greenhouse and four arches. A style hands in a Design (its character curves and details);
// this file turns it into surfaces, glass, openings, shut lines and the parts bolted on.
import * as THREE from 'three';
import { Em, M, MB, Pat, Shape2, add, bell, cl, curve, dot3, mat, mix, norm3, smax, smin, sstep, sub, tint, wing, type Curve, type Mat, type P2, type P3 } from './geom';
import { Skin, put, type Field, type Tris } from './skin';
import { emptyBuilt, type Built, type CockpitSpec, type Dim } from './common';
import { buildInterior } from './cockpit';
import type { WheelSpec } from './wheels';

export interface Cabin {
  /** Windscreen: x on the centreline as a function of height; `wsP`: how much it wraps back, m per m^2. */
  ws: Curve; wsP: number;
  roof: Curve; roofCrown: number;
  /** Half width at height yb, lean-in per metre, extra curvature. */
  zb: Curve; yb: number; tum: number; curv: number;
  /** Upright tail of the cabin (hatchbacks); fastbacks let the roof run down instead. */
  rear?: Curve; rearP?: number;
  kA: number; kR: number; kRear?: number; kJ: Curve;
}
export interface Design {
  plan: Curve; wy: Curve; up: Curve; lo: Curve; side?: (x: number, y: number) => number;
  deck: Curve; crown: Curve; fendZ: Curve; fendW: number; fendH: Curve; top?: (x: number, z: number) => number;
  nose: Curve; noseA: number; noseP: number; tail: Curve; tailA: number; tailP: number;
  bottom: Curve; kTop: Curve; kN: number; kT: number; kB: number;
  /** Arch lips: extra width right at the opening, how far it spreads, and tyre clearance. */
  lip: number; lipW: number; gap: number;
  cabin: Cabin;
  /** Shapes smoothly cut away (ducts, vents) or added. */
  carve?: (x: number, y: number, z: number, f: number) => number;
}
/** How far the cabin side leans in at u metres above its base; below the base it drops straight into the body. */
export const lean = (C: Cabin, u: number) => { const v = 0.5 * (u + Math.sqrt(u * u + 0.0016)); return C.tum * v + C.curv * v * v; };
export function closedField(d: Dim, g: Design): Field {
  const { xN, xF, xR, xT, yf, yr } = d, Rf = d.Rf + g.gap, Rr = d.Rr + g.gap, C = g.cabin;
  const hf = d.tf + d.wf / 2 + 0.008, hr = d.tr + d.wr / 2 + 0.008; // the body must cover the tyres
  const fixF = Math.max(0, hf - (g.plan(xF) - 0.02)), fixR = Math.max(0, hr - (g.plan(xR) - 0.02));
  return (x, y, z) => {
    const az = z < 0 ? -z : z;
    // sides
    const wy = g.wy(x), dy = y - wy; let w = g.plan(x) - (dy > 0 ? g.up(x) : g.lo(x)) * dy * dy; if (g.side) w += g.side(x, y);
    const rf = Math.hypot(x - xF, y - yf) - Rf, rr = Math.hypot(x - xR, y - yr) - Rr;
    if (rf < 0.7) { const q = rf < 0 ? 0 : rf; w += g.lip * bell(q, g.lipW) + fixF * bell(q, 0.22); } if (rr < 0.7) { const q = rr < 0 ? 0 : rr; w += g.lip * bell(q, g.lipW) + fixR * bell(q, 0.24); }
    // top
    let t = g.deck(x) - g.crown(x) * z * z + g.fendH(x) * bell(az - g.fendZ(x), g.fendW); if (g.top) t += g.top(x, az);
    let f = smax(az - w, (y - t) * 0.96, g.kTop(x));
    // ends
    const h = d.W / 2; if (x > xF - 0.2) f = smax(f, x - (xN + g.nose(y) - g.noseA * Math.pow(az / h, g.noseP)), g.kN); else if (x < xR + 0.2) f = smax(f, xT + g.tail(y) + g.tailA * Math.pow(az / h, g.tailP) - x, g.kT);
    f = smax(f, g.bottom(x) - y, g.kB); if (g.carve) f = g.carve(x, y, az, f);
    // greenhouse
    if (y > C.yb - 0.25) {
      const u = y - C.yb, s = (az - (C.zb(x) - lean(C, u))) * 0.93, r = y - (C.roof(x) - C.roofCrown * z * z); let c = smax(s, r, C.kR);
      c = smax(c, (x - (C.ws(y) - C.wsP * z * z)) * 0.52, C.kA); if (C.rear) c = smax(c, (C.rear(y) + (C.rearP ?? 0) * z * z - x) * 0.75, C.kRear ?? 0.1);
      else c = smax(c, xT + 0.16 + 0.1 * z * z + Math.max(0, y - C.yb) * 0.6 - x, 0.12);
      c = Math.max(c, C.yb - 0.2 - y); f = smin(f, c, Math.max(0.001, C.kJ(x) * sstep(C.yb - 0.25, C.yb - 0.04, y))); // the blend fades in from below, or its lower edge would leave a step in the flanks
    } return f;
  };
}

/** Projection of the car's corners: u runs outward and round the side, v is height. */
export class Proj {
  readonly s: number; readonly c: number; readonly x0: number; readonly e: number; readonly dir: P3;
  constructor(x0: number, end: 1 | -1, angle: number) { this.x0 = x0; this.e = end; this.s = Math.sin(angle); this.c = Math.cos(angle); this.dir = [end * this.c, 0, this.s]; }
  u(p: P3) { return Math.abs(p[2]) * this.c + (this.x0 - p[0]) * this.e * this.s; }
  region(sh: Shape2, lim = 1.3): (p: P3) => number { return p => ((this.x0 - p[0]) * this.e > lim ? 0.3 : sh.sd(this.u(p), p[1])); }
  cast(k: Skin, u: number, y: number): P3 | null { const o: P3 = [this.x0 - this.e * u * this.s + this.dir[0] * 1.2, y, u * this.c + this.dir[2] * 1.2]; return k.cast(o, [-this.dir[0] * 2.4, 0, -this.dir[2] * 2.4]); }
}
/** Local frame with +Z along `dir`. */
export const aim = (p: P3, dir: P3) => { const z = new THREE.Vector3(...norm3(dir)), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x); return new THREE.Matrix4().makeBasis(x, y, z).setPosition(...p); };

export interface Opening { f: (p: P3) => number; tris: Tris }
/** Helper with everything the styles use to detail a body. */
export class BodyKit {
  readonly o = emptyBuilt(); readonly skin: Skin; readonly d: Dim; readonly g: Design; readonly near: boolean; readonly F: Field;
  private regions: ((p: P3) => number)[] = [];
  constructor(d: Dim, g: Design, F: Field = closedField(d, g)) { this.d = d; this.g = g; this.F = F; this.near = d.lod === 0; this.skin = new Skin(F, { x0: d.xT - 0.12, x1: d.xN + 0.12, y0: 0.0, y1: d.H + 0.12, z1: d.W / 2 + 0.2, yc: Math.min(0.5, d.H * 0.38) }, d.grid); }
  /** Refines where the surface bends and round the outlines that will be cut. */
  prepare(regions: ((p: P3) => number)[]) {
    const l = this.d.lod; if (l === 0 && this.wsLow > 0) { const w = regions[0]; regions = [...regions, p => w(p) + 0.024]; } this.regions = regions; const tol = [0.0017, 0.007, 0.02][l], hm = [0.02, 0.06, 0.16][l], hc = [0.03, 0.075, 0.24][l];
    this.skin.refine((a, b, bend) => {
      const len = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (len < hm || (a[1] < this.g.bottom(a[0]) + 0.02 && b[1] < this.g.bottom(b[0]) + 0.02)) return 1; const phi = Math.sqrt(2 * Math.max(0, bend)); let w = phi > 0.03 ? Math.max(hm, (8 * tol) / phi) : 1; if (len > hc && l < 2) for (const f of regions) { const fa = f(a); if (Math.abs(fa) > len * 1.1) continue; const fb = f(b); if (fa * fb < 0 || Math.abs(fa) + Math.abs(fb) < len * 0.35) { w = Math.min(w, hc); break; } } return w;
    }, l ? 2 : 3);
  }
  /** Lines the mesh up with a character line, so its edge stays crisp and even. */
  crease(f: (p: P3) => number, off: number[] = [0, 0.012, -0.012, 0.03, -0.03, 0.06, -0.06]) { if (this.d.lod) off = this.d.lod === 1 ? [0] : []; this.skin.align(off.map(o => (p: P3) => f(p) - o)); }
  /** The same for the bulge round the wheel arches. */
  private archRings() { const { d, g } = this; if (this.near) this.crease(p => Math.min(Math.hypot(p[0] - d.xF, p[1] - d.yf) - d.Rf, Math.hypot(p[0] - d.xR, p[1] - d.yr) - d.Rr) - g.gap, [g.lipW * 0.45, g.lipW]); }
  arches() {
    this.archRings();
    const { d, g, skin } = this, o = this.o;
    for (const fr of [true, false]) {
      const xw = fr ? d.xF : d.xR, yw = fr ? d.yf : d.yr, R = (fr ? d.Rf : d.Rr) + g.gap, zi = (fr ? d.tf - d.wf / 2 : d.tr - d.wr / 2) - (fr ? 0.1 : 0.05), t = skin.take(p => Math.max(Math.hypot(p[0] - xw, p[1] - yw) - R, zi - p[2]));
      if (this.near) { o.trim.use(M.under, 0.55); skin.walls(o.trim, t, { by: [0, 0, -0.07], crease: 40 }); }
      const seg = this.d.lod === 0 ? 22 : 8, a0 = -0.6, a1 = Math.PI + 0.6, rim: [number, number, number][] = []; for (let j = 0; j <= seg; j++) { const a = mix(a0, a1, j / seg), x = Math.cos(a) * R, y = Math.max(Math.sin(a) * R, g.bottom(xw + x) - yw + 0.014), q = skin.onSide(xw + Math.cos(a) * (R + 0.012), yw + y); rim.push([x, y, Math.max(zi + 0.02, (q ? q[2] : zi) - (this.near ? 0.05 : 0.02))]); }
      o.trim.use(M.under, 0.4).both(() => { o.trim.push(new THREE.Matrix4().makeTranslation(xw, yw, 0)); o.trim.grid(1, seg, (i, j) => [rim[j][0], rim[j][1], i ? zi : rim[j][2]], { flip: true }); o.trim.grid(1, seg, (i, j) => (i ? [rim[j][0] * 1.01, rim[j][1] < 0 ? rim[j][1] : rim[j][1] * 1.01, zi] : [0, 0, zi])); o.trim.pop(); });
    }
  }
  /** The body's underside is replaced by a plain panel between the sills and wheel wells. */
  floor() {
    const { g, skin, o, d } = this; skin.take(p => p[1] - (g.bottom(p[0]) + 0.012)); const n = [22, 9, 5][d.lod], x0 = d.xT + 0.03, x1 = d.xN - 0.03, zi = (x: number) => { const f = Math.abs(x - d.xF) < d.Rf + g.gap + 0.02, r = Math.abs(x - d.xR) < d.Rr + g.gap + 0.02; return f ? d.tf - d.wf / 2 - 0.1 : r ? d.tr - d.wr / 2 - 0.05 : 9; };
    const st: P3[][] = []; for (let i = 0; i <= n; i++) { const x = mix(x1, x0, i / n), y = g.bottom(x) + 0.013, q = skin.onSide(x, y + 0.004), w = Math.min((q ? q[2] : 0.3) - 0.004, zi(x)); st.push([[x, y, -w], [x, y, 0], [x, y, w]]); } o.trim.use(M.under, 0.35); o.trim.loft(st, { open: true, crease: 60, flip: true });
  }
  /** Glazing with a black ceramic border. */
  glaze(f: (p: P3) => number, o: { hex?: number; alpha?: number; frit?: number; lens?: boolean; strip?: (p: P3) => number } = {}): Tris {
    const { skin, near } = this, t = skin.take(f); if (!t.length) return t; let clear = t;
    if (near) { this.o.trim.use(M.gloss, 0.8); skin.walls(this.o.trim, t, { off: -0.004 }); }
    if ((o.frit ?? 0.018) > 0 && this.d.lod < 2) { const s = skin.split(clear, p => f(p) + (o.frit ?? 0.018)); put(this.o.trim, skin, s.out, M.gloss, { off: near ? -0.003 : 0 }); if (near && o.lens !== false) put(this.o.inner, skin, s.out, M.black, { off: -0.008, flip: true, ao: 0.6 }); clear = s.in; }
    if (o.strip) { const s = skin.split(clear, o.strip); put(this.o.trim, skin, s.in, M.gloss, { off: near ? -0.003 : 0 }); if (near) put(this.o.inner, skin, s.in, M.black, { off: -0.03, flip: true, ao: 0.6 }); clear = s.out; }
    this.o.glass.use({ ...mat(o.hex ?? 0x0b0f10), r: o.alpha ?? 0.4, m: o.lens ? 1 : 0 }); clear = near ? skin.thin(clear, 0.0012, 0.16, 0.36, 4, 0.06) : skin.thin(clear, 0.006, 0.4, 0.7); skin.emit(this.o.glass, clear, { off: near ? -0.003 : 0, ao: 1 }); return clear;
  }
  /** An opening with a floor behind it. */
  pocket(f: (p: P3) => number, o: { by?: P3; off?: number; floor: Mat; wall?: Mat; cover?: { hex: number; alpha: number }; ao?: number; painted?: boolean }): Tris {
    const { skin } = this; let t = skin.take(f); if (!t.length) return t; const b = o.painted ? this.o.paint : this.o.trim; t = this.near ? skin.thin(t, 0.002, 0.3, 0.2) : skin.thin(t, 0.008, 0.6, 0.6);
    if (this.d.lod === 2) { put(b, skin, t, o.floor, { ao: 0.6 }); return t; }
    b.use(o.wall ?? M.black, 0.6); skin.walls(b, t, { by: o.by, off: o.off }); put(b, skin, t, o.floor, { by: o.by, off: o.off, ao: o.ao ?? 0.5 });
    if (o.cover) { this.o.glass.use({ ...mat(o.cover.hex), r: o.cover.alpha, m: 1 }); skin.emit(this.o.glass, t, { off: -0.0015, ao: 1 }); } return t;
  }
  /** Horizontal blades across an opening seen from the front (or rear). */
  slats(sh: Shape2, ys: number[], m: Mat, inset = 0.018, end: 1 | -1 = 1, h = 0.012, depth = 0.03) {
    if (!this.near) return; const { skin, o } = this;
    for (const y of ys) for (const [a, b] of sh.spans(y)) {
      const z0 = Math.max(a, 0), z1 = b; if (z1 - z0 < 0.03) continue; const n = Math.max(2, Math.round((z1 - z0) / 0.07)), R: P3[][] = [];
      for (let i = 0; i <= n; i++) { const z = mix(z0, z1, i / n), q = end > 0 ? skin.onFront(y, z) : skin.onRear(y, z); if (!q) continue; const x = q[0] - end * inset, e = end; R.push([[x, y - h * 0.2, z], [x - e * 0.004, y + h * 0.5, z], [x - e * depth, y + h * 0.4, z], [x - e * depth, y - h * 0.4, z], [x - e * 0.004, y - h * 0.5, z]]); }
      if (R.length > 1) o.trim.use(m, 0.8).both(() => o.trim.loft(R, { crease: 40, flip: end > 0 }));
    }
  }
  /** Lens or reflector unit set into a lamp pocket, facing `dir`. */
  projector(p: P3, dir: P3, r: number, ch: number, hex = 0) {
    const b = this.o.trim, seg = this.near ? 20 : 8, L = ch === Em.Head ? M.lampHead : ch === Em.Brake ? M.lampBrake : M.lampRev;
    b.both(() => { b.push(aim(p, dir)); b.use(M.chrome); b.lathe([[r * 0.8, -r * 0.5], [r * 0.92, 0], [r * 1.08, r * 0.12], [r * 1.12, -r * 0.1], [r * 1.12, -r * 0.9]], seg, { crease: 30 }); b.use(hex ? tint(L, hex) : L); b.lathe([[0.0005, r * 0.16], [r * 0.4, r * 0.09], [r * 0.68, -r * 0.08], [r * 0.84, -r * 0.3]], seg, { crease: 60 }); b.pop(); });
  }
  lamp(p: P3, n: P3, ch: number, size: number, pow = 3) { for (const s of [1, -1]) this.o.lamps.push({ p: [p[0], p[1], p[2] * s], n: norm3([n[0], n[1], n[2] * s]), ch, size, pow }); }
  /** Glowing line along a path of the projection, just under the cover. */
  strip(pr: Proj, pts: P2[], w: number, m: Mat, depth = 0.014, step = 0.03, both = true) { const q: (P3 | null)[] = []; for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = i ? 1 : 0; k <= n; k++) q.push(pr.cast(this.skin, mix(a[0], b[0], k / n), mix(a[1], b[1], k / n))); } this.o.trim.use(m); this.skin.ribbon(this.o.trim, q, w, -depth, false, both); }
  /** A shut line. Drawn with the glass, four times as wide as the gap, so the shader can blend it in with clean edges at any distance. */
  seam(kind: 'side' | 'top' | 'front' | 'rear', pts: P2[], w = 0.0044) { if (!this.near) return; this.o.glass.use(M.seam); let run: P3[] = []; const end = () => { if (run.length > 1) this.skin.ribbon(this.o.glass, run, w * 4, 0.0012, false, true, true); run = []; }; for (const q of this.skin.trace(kind, smooth(pts, 3, 0.11), 0.02)) { if (q && !this.regions.some(f => f(q) < 0.001)) run.push(q); else end(); } end(); }

  /** Door mirror: painted shell on a stalk with a glass in it. `at` is where the foot meets the car. */
  doorMirror(at: P3, o: { w?: number; h?: number; out?: number; up?: number; l?: number; carbon?: boolean; back?: number } = {}) {
    const w = o.w ?? 0.17, h = o.h ?? 0.115, out = o.out ?? 0.12, up = o.up ?? 0.07, l = o.l ?? 0.12, c: P3 = [at[0] - (o.back ?? 0.02), at[1] + up, at[2] + out], b = o.carbon ? this.o.trim : this.o.paint, n = this.near ? 18 : 8;
    const st: [number, number, number][] = [[l * 0.62, 0.3, 0.1], [l * 0.55, 0.62, 0.05], [l * 0.36, 0.86, 0.02], [l * 0.05, 1, 0], [-l * 0.3, 1.01, 0], [-l * 0.38, 0.97, 0]], ring = (x: number, k: number, dz: number, sc = 1) => { const q: P3[] = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, co = Math.cos(a), si = Math.sin(a), e = 2 / 2.7; q.push([c[0] + x + co * 0.012, c[1] + Math.sign(si) * Math.abs(si) ** e * h * 0.5 * k * sc * (1 - 0.12 * co), c[2] - dz * w * 2 + Math.sign(co) * Math.abs(co) ** e * w * 0.5 * k * sc]); } return q; };
    b.use(o.carbon ? M.carbon : M.white); b.both(() => { b.loft(st.map(s => ring(...s)), { cap: 'start', crease: 50 }); });
    this.o.trim.use(M.gloss); this.o.trim.both(() => { this.o.trim.loft([ring(-l * 0.38, 0.97, 0), ring(-l * 0.37, 0.9, 0), ring(-l * 0.3, 0.88, 0)], { crease: 20 }); const foot: P3 = [at[0], at[1] - 0.005, at[2] - 0.02], top: P3 = [c[0] + 0.012, c[1] - h * 0.3, c[2] - w * 0.25]; this.o.trim.use(o.carbon ? M.carbon : M.gloss); this.o.trim.tube([foot, lerpP(foot, top, 0.5, [0.006, -0.014, 0.008]), top], t => mix(0.046, 0.03, t), this.near ? 10 : 5, { smooth: this.near ? 6 : 2, flat: 0.3, up: [0, 1, 0] }); });
    // glass: turned a little toward the driver. uv: u right to left so the picture reads as a mirror
    if (this.d.lod < 2) for (const s of [1, -1]) { const m = this.o.mirror, r = ring(-l * 0.32, 0.9, 0), ux = -l * 0.32, id: number[] = []; void ux; const cz = c[2]; id.push(m.vert(c[0] - l * 0.31, c[1], cz * s, -1, 0, -0.1 * s, s > 0 ? 0.15 : 0.85, 0.5)); for (const q of r) { const du = (q[2] - cz) / w, dv = (q[1] - c[1]) / h; id.push(m.vert(c[0] - l * 0.31, q[1], q[2] * s, -1, 0, -0.1 * s, (s > 0 ? 0.15 : 0.85) - du * s * 0.28, 0.5 + dv * 0.5)); } for (let i = 1; i <= r.length; i++) { const a = id[i], e = id[(i % r.length) + 1]; if (s > 0) m.tri(id[0], a, e); else m.tri(id[0], e, a); } }
  }
  /** Flat blade under the nose that follows its outline. */
  splitter(o: { y: number; out: number; back: number; t?: number; m?: Mat; ends?: number }) {
    const { skin, d } = this, n = this.near ? 14 : 6, front: P2[] = [], zm = d.W / 2 - 0.035; let last: P3 | null = null;
    for (let i = 0; i <= n; i++) { const z = zm * Math.sin(((i / n) * Math.PI) / 2), q = skin.onFront(o.y + 0.03, Math.min(z, zm * 0.97)); if (!q) continue; if (last && last[0] - q[0] > 0.6) break; last = q; front.push([q[0] + o.out * (1 - 0.3 * (z / zm) ** 4), z]); }
    front.push([front[front.length - 1][0] - 0.12, front[front.length - 1][1] + 0.004]); const xb = o.back; const pts: P2[] = [...front, [xb, front[front.length - 1][1] - 0.01]]; const all: P2[] = [...pts, ...pts.map(([x, z]) => [x, -z] as P2).reverse()].filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-4);
    if (Math.abs(all[0][1]) < 1e-6 && Math.abs(all[all.length - 1][1]) < 1e-6) all.pop();
    this.o.trim.use(o.m ?? M.carbon); const t = o.t ?? 0.012; this.o.trim.extrude(all, (x, z, s) => [x - (s ? 0 : 0.004), o.y - (s ? 0 : t), z], { flip: true });
  }
  /** Floor kicking up behind the rear axle, with strakes. */
  diffuser(o: { x0: number; x1: number; y0: number; y1: number; w: number; n: number; m?: Mat; h?: number }) {
    const b = this.o.trim, w = o.w / 2, lip = 0.012; b.use(o.m ?? M.carbon, 0.7); const at = (t: number) => mix(o.y0, o.y1, t * t * 0.55 + t * 0.45);
    b.grid(6, 2, (i, j) => [mix(o.x0, o.x1, i / 6), at(i / 6), mix(-w, w, j / 2)], { flip: true }); b.grid(6, 2, (i, j) => [mix(o.x0, o.x1, i / 6), at(i / 6) + lip, mix(-w, w, j / 2)]);
    if (this.d.lod === 2) return; b.grid(1, 2, (i, j) => [o.x1, o.y1 + i * lip, mix(-w, w, j / 2)], { flip: true });
    b.push(new THREE.Matrix4().makeTranslation(o.x1 - 0.004, o.y1 + 0.004, 0)); b.rbox(0.016, 0.026, w * 2 + 0.012, 0.005); b.pop(); // turned-up lip
    // strakes: deepest under the axle, cut back at the tail so that they stay inside the outline of the floor
    const hh = Math.max(0, o.h ?? 0.02), deep = o.y0 - hh; for (let i = 0; i <= o.n; i++) {
      const z = mix(-w, w, i / o.n), end = i === 0 || i === o.n, k = end ? 0.34 : 0.5, P: [number, number, number][] = []; for (let q = 0; q <= 5; q++) P.push([mix(o.x0, o.x1 + 0.002, q / 5), at(q / 5) + 0.005, 1]);
      P.push([o.x1 + 0.002, mix(deep, o.y1, k), 0.35], [mix(o.x0, o.x1, 0.7), mix(deep, o.y1, k * 0.42), 0], [mix(o.x0, o.x1, 0.3), deep, 0], [o.x0, o.y0 - 0.003, 1]); b.extrude(new Shape2(P, this.near ? 2 : 1, 0.05).pts, (x, yy, s) => [x, yy, z + (s ? 0.003 : -0.003)]);
    }
  }
  exhaust(p: P3, r: number, len = 0.14, flat = 1) {
    const b = this.o.trim, n = this.near ? 22 : 8; this.o.exhausts.push([p[0] - 0.02, p[1], p[2]]); b.push(new THREE.Matrix4().makeScale(1, flat, 1).setPosition(p[0], p[1], p[2])); b.push(aim([0, 0, 0], [-1, 0, 0])); b.use(M.exhaust); b.lathe([[r * 0.93, -len], [r * 0.93, -0.012], [r * 0.97, 0], [r, -0.004], [r, -len]], n, { crease: 30 }); b.use(M.soot, 0.4); b.lathe([[0.0005, -len * 0.8], [r * 0.93, -len * 0.8]], n); b.use({ ...M.exhaust, r: 0.7, m: 0.5, c: M.dark.c.map(v => v * 0.4) as P3 }, 0.5); b.lathe([[r * 0.925, -len * 0.8], [r * 0.925, -0.01]], n, { crease: 50 }); b.pop(); b.pop();
  }
  /** Fabric recovery loop, on one side only. */
  towStrap(p: P3, end: 1 | -1) { if (!this.near) return; const b = this.o.trim; b.use(mat(0xc8201a, 0.8, 0, 3)); b.tube([[p[0] - end * 0.02, p[1] + 0.012, p[2]], [p[0] + end * 0.035, p[1] + 0.01, p[2]], [p[0] + end * 0.055, p[1] - 0.012, p[2]], [p[0] + end * 0.03, p[1] - 0.03, p[2]], [p[0] - end * 0.02, p[1] - 0.024, p[2]]], 0.014, 6, { smooth: 10, flat: 0.16 }); }
  /** Number plate with the car's own code on it, standing just off the panel. */
  plate(end: 1 | -1, y: number, off = 0.006, w = 0.46, h = 0.1) {
    if (this.d.lod === 2) return; const q = end > 0 ? this.skin.onFront(y, 0) : this.skin.onRear(y, 0); if (!q) return; const n = this.skin.normalAt(q), b = this.o.trim; b.push(aim([q[0] + n[0] * off, q[1] + n[1] * off, 0], n)); b.use(M.black); b.rbox(w + 0.014, h + 0.014, 0.008, 0.004); b.use(mat(0xe9e8e2, 0.45)); b.at(0, 0, 0.003); b.rbox(w, h, 0.006, 0.003);
    if (this.near) { b.use(M.black); const t = plateText(this.d.spec.name, this.d.spec.year), cw = Math.min(0.05, (w - 0.05) / t.length), ch = h * 0.62; [...t].forEach((c, i) => { const x0 = (i - (t.length - 1) / 2) * cw; for (const l of GLYPH[c] ?? []) for (let k = 0; k + 3 < l.length; k += 2) stroke2(b, x0 + (l[k] - 1) * cw * 0.32, (l[k + 1] / 4 - 0.5) * ch, x0 + (l[k + 2] - 1) * cw * 0.32, (l[k + 3] / 4 - 0.5) * ch, 0.0085, 0.0036); }); } b.pop(); b.pop();
  }
  handle(x: number, y: number, len = 0.17) { if (!this.near) return; const q = this.skin.onSide(x, y); if (!q) return; this.o.trim.use(M.soot, 0.5); this.skin.ribbon(this.o.trim, this.skin.trace('side', [[x + len * 0.5 + 0.003, y], [x - len * 0.5 - 0.003, y]], 0.03), 0.028); const n = this.skin.normalAt(q); this.o.paint.use(M.white); this.o.paint.both(() => { this.o.paint.push(aim([q[0], q[1], q[2] + 0.003], n)); this.o.paint.rbox(len, 0.022, 0.018, 0.009, 1); this.o.paint.pop(); }); }
  /** Wipers that can sweep: the same small mesh worked out at several angles, so that a sweep is only a blend of two of them. `side`: where the driver sits. */
  wipers(two = true, side: 1 | -1 = 1) {
    if (!this.near) return; const C = this.g.cabin, sk = this.skin, yb = this.wsLow + 0.006, yh = this.wsHigh - 0.03, sinr = (yh - yb) / Math.hypot(yh - yb, C.ws(yb) - C.ws(yh)), high = (yh - yb) / sinr, th0 = 0.035, th1 = two ? 1.62 : 2.15;
    const blades = two ? [[0.47, 0.14, Math.min(0.6, high * 0.97)], [-0.03, 0.12, Math.min(0.54, high * 0.95)]] : [[0.16, 0.16, Math.min(0.68, high * 0.98)]], P = 11, NB = 9, NA = 4, poses: Float32Array[] = [], norms: Float32Array[] = [], idx: number[] = [];
    for (let k = 0; k < P; k++) {
      const th = mix(th0, th1, k / (P - 1)), pos: number[] = [], nor: number[] = []; for (const [z0, r0, r1] of blades) {
        const at = (r: number, l: number): [P3, P3] => { const z = side * (z0 - Math.cos(th) * r), y = yb + Math.sin(th) * r * sinr, q = sk.onFront(y, Math.min(Math.abs(z), this.d.W * 0.36)) ?? [C.ws(y), y, Math.abs(z)], n = sk.normalAt(q as P3), s = z < 0 ? -1 : 1; return [[q[0] + n[0] * l, q[1] + n[1] * l, z + n[2] * l * s], [n[0], n[1], n[2] * s]]; };
        const strip = (n: number, f: (t: number) => [number, number, number, number]) => { for (let i = 0; i < n; i++) { const [r, l, w, h] = f(i / (n - 1)), [p, N] = at(r, l), e = at(r + 0.01, l)[0], T = norm3(sub(e, p)), B = norm3([N[1] * T[2] - N[2] * T[1], N[2] * T[0] - N[0] * T[2], N[0] * T[1] - N[1] * T[0]]); for (const [a, c] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { const v = c * 2 - 1; pos.push(p[0] + B[0] * a * w + N[0] * c * h, p[1] + B[1] * a * w + N[1] * c * h, p[2] + B[2] * a * w + N[2] * c * h); const m = norm3([B[0] * a + N[0] * v, B[1] * a + N[1] * v, B[2] * a + N[2] * v]); nor.push(...m); } } };
        strip(NB, t => [mix(r0, r1, t), 0.003, 0.0045, 0.012]); strip(NA, t => [mix(0, (r0 + r1) * 0.5, t), 0.012 + 0.014 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.15)), mix(0.011, 0.005, t), 0.009]);
      } poses.push(new Float32Array(pos)); norms.push(new Float32Array(nor));
    }
    let base = 0; for (const _ of blades) for (const n of [NB, NA]) { for (let i = 0; i < n - 1; i++) for (let c = 0; c < 4; c++) { const a = base + i * 4 + c, b = base + i * 4 + ((c + 1) % 4); idx.push(a, b, a + 4, b, b + 4, a + 4); } for (const [e, f] of [[0, 1], [n - 1, 0]]) { const a = base + e * 4; if (f) idx.push(a, a + 2, a + 1, a, a + 3, a + 2); else idx.push(a, a + 1, a + 2, a, a + 2, a + 3); } base += n * 4; }
    if (side < 0) for (let i = 0; i < idx.length; i += 3) { const q = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = q; }
    this.o.wiper = { poses, norms, idx, blades: blades as P3[], y0: yb, sinr, th0, th1, side };
  }
  wsLow = 0; wsHigh = 0; pillar = 0.07;
  /** Windscreen outline from the cabin curves. low/high: glass edges on the centreline. */
  windscreen(low: number, high: number, pillar: number): (p: P3) => number {
    const C = this.g.cabin; this.wsLow = low; this.wsHigh = high; this.pillar = pillar;
    return p => { const y = p[1], u = y - C.yb, zg = C.zb(p[0]) - lean(C, u); return smax(smax(low + 0.0 * p[2] - y, y - (high - 0.05 * p[2] * p[2]), 0.02), Math.max(p[2] - (zg - pillar), (C.ws(y) - C.wsP * p[2] * p[2] - 0.16 - p[0]) * 0.6, p[0] - (C.ws(y) - C.wsP * p[2] * p[2] + 0.1)), 0.09); };
  }
  /** Side glass outline: between the belt line and the roof rail, ends given as slanted lines x(y). */
  sideGlass(belt: Curve, rail: number, xf: (y: number) => number, xr: (y: number) => number, k = 0.07): (p: P3) => number {
    const C = this.g.cabin; return p => { const [x, y, z] = p; if (z < 0.25) return 0.3; return smax(smax(belt(x) - y, y - (C.roof(x) - rail - C.roofCrown * 0.3), 0.03), Math.max((x - xf(y)) * 0.8, (xr(y) - x) * 0.8), k); };
  }
  /** Rear glass lying in a fastback roof, from x0 (front) to x1 (rear). */
  backGlass(x0: number, x1: number, pillar: number, low: number, k = 0.1): (p: P3) => number { const C = this.g.cabin; return p => { const [x, y, z] = p, u = y - C.yb, zg = C.zb(x) - lean(C, u); return p[0] > x0 + 0.2 ? 0.3 : smax(smax(x - x0 + 0.1 * z * z, x1 - x + 0.12 * z * z, 0.03), Math.max(z - (zg - pillar), low - y), k); }; }
  sideR = (s: Shape2) => (p: P3) => (p[2] < this.d.W * 0.3 ? 0.3 : s.sd(p[0], p[1]));
  topR = (s: Shape2, y0 = 0.5) => (p: P3) => (p[1] < y0 ? 0.3 : s.sd(p[0], p[2]));
  frontR = (s: Shape2) => (p: P3) => (p[0] < this.d.xF ? 0.3 : s.sd(p[2], p[1]));
  rearR = (s: Shape2) => (p: P3) => (p[0] > this.d.xR ? 0.3 : s.sd(p[2], p[1]));
  /** Small curved dive planes on the nose corners. */
  canards(list: [x: number, y: number, len: number, w: number, rise: number][]) { if (this.d.lod === 2) return; const b = this.o.trim; b.use(M.carbon); for (const [x, y, len, w, rise] of list) { const n = this.near ? 7 : 3, R: P3[][] = []; for (let i = 0; i <= n; i++) { const t = i / n, xx = x - len * t, q = this.skin.onSide(xx, y + rise * t * t); if (!q) continue; const ww = w * Math.sin(Math.min(1, t * 1.6 + 0.12) * 1.5708), yy = q[1]; R.push([[xx, yy, q[2] - 0.02], [xx, yy + 0.003, q[2] + ww], [xx, yy + 0.016 * Math.min(1, t * 3), q[2] + ww + 0.002], [xx, yy + 0.016 * Math.min(1, t * 3), q[2] + ww + 0.005], [xx, yy - 0.003, q[2] + ww + 0.004], [xx, yy - 0.004, q[2] - 0.02]]); } if (R.length > 1) b.both(() => b.loft(R, { cap: true, crease: 30, flip: true })); } }
  /** Race wing across the tail. */
  wing(o: { x: number; y: number; span: number; chord: number; pitch: number; flap?: boolean; plate?: [number, number]; mounts?: number; mountX?: number; mountY?: number; swan?: boolean; m?: Mat; painted?: boolean; drop?: number }) {
    const b = o.painted ? this.o.paint : this.o.trim, n = this.near ? 9 : 4, h = o.span / 2, drop = o.drop ?? 0.02, st = [-1, -0.62, -0.3, 0, 0.3, 0.62, 1].map(s => ({ z: s * h, x: o.x, y: o.y - drop * (1 - s * s) * -1 + 0, chord: o.chord * (1 - 0.06 * s * s), pitch: o.pitch, camber: 0.075, thick: 0.115 })); b.use(o.painted ? M.white : (o.m ?? M.carbon)); wing(b, st, n);
    if (o.flap) wing(b, st.map(s => ({ ...s, x: s.x - o.chord * 0.93 * Math.cos(o.pitch), y: s.y + o.chord * 0.97 * Math.sin(o.pitch) + 0.014, chord: o.chord * 0.3, pitch: o.pitch + 0.42, thick: 0.12 })), n);
    const [pl, ph] = o.plate ?? [o.chord * 1.25, 0.24], P: P2[] = new Shape2([[o.x + 0.03, o.y + ph * 0.42, 0.5], [o.x + 0.06, o.y - ph * 0.35, 0.2], [o.x + 0.0, o.y - ph * 0.58, 0.4], [o.x - pl * 0.92, o.y - ph * 0.52, 0.5], [o.x - pl, o.y + ph * 0.5, 0.75], [o.x - pl * 0.5, o.y + ph * 0.47, 0]], this.near ? 2 : 1).pts;
    const e = o.painted ? this.o.paint : this.o.trim; for (const s of [1, -1]) { e.use(o.painted ? M.white : M.carbon); e.extrude(P, (x, y, k) => [x, y, s * h + (k ? 0.005 : -0.005)]); }
    if (o.mounts && this.d.lod < 2) this.o.trim.use(M.black).both(() => { const z = o.mounts!, x0 = o.mountX ?? o.x - 0.1, y0 = o.mountY ?? o.y - 0.3, q: P2[] = o.swan ? new Shape2([[x0 + 0.13, y0, 1], [x0 + 0.12, mix(y0, o.y, 0.6)], [o.x + 0.07, o.y + 0.075], [o.x - 0.14, o.y + 0.07], [o.x - 0.15, o.y + 0.015, 1], [o.x - 0.04, o.y + 0.014], [o.x + 0.035, o.y + 0.0], [x0 + 0.02, mix(y0, o.y, 0.5)], [x0 - 0.02, y0, 1]], this.near ? 2 : 1).pts : [[x0 + 0.08, y0], [o.x - 0.03, o.y - 0.012], [o.x - 0.15, o.y + 0.0], [x0 - 0.1, y0]]; this.o.trim.extrude(q, (x, y, k) => [x, y, z + (k ? 0.006 : -0.006)]); });
  }
  /** Finishes: paint, inner shells, interior. */
  finish(ck: CockpitSpec, o: { doors?: [number, number]; race: boolean; wheelF: WheelSpec; wheelR: WheelSpec; bulk: number; fire: number; open?: boolean; rearSeats?: boolean; roofLine?: number; cage?: number; classic?: boolean; mirrorAt?: P3; beltY: number; liveryAt: Built['liveryAt'] }): Built {
    // the camera sits a little ahead of the helmet: a real pair of eyes sees more than one lens
    const { skin, d, g } = this, B = this.o, C = g.cabin; ck.view ??= o.open ? [ck.eye[0] + 0.02, ck.eye[1] + 0.012, ck.eye[2]] : [ck.eye[0] + 0.05, ck.eye[1] + 0.024, ck.eye[2]]; const th = [[0.0006, 0.045, 0.16], [0.0055, 0.27, 0.45], [0.015, 0.5, 0.7]][d.lod]; skin.tris = skin.thin(skin.tris, th[0], th[1], th[2], d.lod ? 3 : 6, d.lod ? 1 : 0.0065); B.paint.use(M.white); skin.emit(B.paint, skin.tris);
    if (d.lod < 2) {
      // inside faces of roof, pillars and doors
      const cut = skin.split(skin.tris, p => Math.max(p[1] < o.beltY - 0.02 ? 1 : -1, o.beltY - p[1], p[0] - (C.ws(p[1]) + 0.35), (C.rear ? o.bulk - 0.25 : o.bulk - 0.05) - p[0]));
      if (this.near) { const hd = o.race ? mat(0x55595d, 0.6, 0, Pat.Carbon) : mat(0x6c6d70, 0.92, 0, 3); put(B.inner, skin, skin.thin(cut.in, 0.004, 0.3, 0.3, 4), hd, { off: -0.028, flip: true, ao: 0.75 }); B.inner.use(hd, 0.5); skin.walls(B.inner, cut.in, { from: -0.007, off: -0.028, out: true }); }
      if (this.near) { // door cards: a smooth panel inside the body side, with a ledge out to the window line
        const dm = o.race ? M.carbon : mat(0x2c2e31, 0.75, 0, 4), n = 16, m = 7, yb = g.bottom((d.xF + d.xR) / 2) + 0.06, z = (x: number, y: number) => { const q = skin.onSide(x, Math.min(y, o.beltY - 0.015)); return (q ? q[2] : d.W / 2 - 0.1) - 0.055 - 0.02 * sstep(0.45, 0.3, y); };
        B.inner.use(dm, 0.6).both(() => { B.inner.grid(n, m, (i, j) => { const x = mix(o.bulk, o.fire, i / n), yt = Math.min(o.beltY - 0.02, (skin.onTop(x, d.W * 0.44)?.[1] ?? 9) - 0.05, (skin.onTop(x, d.W * 0.36)?.[1] ?? 9) - 0.05), y = mix(yb, yt, Math.min(1, j / (m - 1))); if (j < m) return [x, y, z(x, y)]; const q = skin.onSide(x, y + 0.012); return [x, y + 0.012, Math.min(z(x, y) + 0.045, (q ? q[2] : 9) - 0.014)]; }, { crease: 50, flip: true }); if (!o.race) { B.inner.use(M.plastic, 0.7); const xa = ck.eye[0] - 0.02; B.inner.grid(8, 3, (i, j) => { const x = mix(xa - 0.22, xa + 0.42, i / 8), y0 = o.beltY - 0.24 - 0.02 * (i / 8); return [x, y0 + [0, 0.028, 0.03, 0.0][j], z(x, y0) - [0.0, 0.045, 0.02, 0.0][j] * Math.sin(Math.PI * cl(i / 8, 0.04, 0.96)) ** 0.4]; }, { crease: 60, flip: true }); } });
      }
      skin.tris = cut.in.concat(cut.out);
    }
    const mirrorEye: P3 = [C.ws(this.wsHigh - 0.05) - 0.075, this.wsHigh - 0.07, ck.eye[2] * 0.3];
    buildInterior(B, { d, ck, skin, race: o.race, fire: o.fire, bulk: o.bulk, floorY: g.bottom((d.xF + d.xR) / 2) + 0.05, beltY: o.beltY, halfW: x => C.zb(x) - 0.03, dashFront: C.ws(this.wsLow) - 0.0, dashY: this.wsLow, roof: x => C.roof(x) - 0.05, halfAt: (x, y) => { const u = y - C.yb; return C.zb(x) - lean(C, u); }, ws: C.ws, wsP: C.wsP, header: this.wsHigh, open: !!o.open, rearSeats: !!o.rearSeats, cage: o.cage ?? 0, classic: !!o.classic, mirror: mirrorEye });
    const hoodP = skin.onTop(C.ws(this.wsLow) + 0.32, 0) ?? [d.xF, 1, 0];
    return { ...B, cockpit: ck, skin, wheelF: o.wheelF, wheelR: o.wheelR, hood: [hoodP[0], hoodP[1] + 0.12, 0], bumper: [d.xN + 0.03, 0.42, 0], mirrorEye, liveryAt: o.liveryAt, charts: { x0: d.xT - 0.1, x1: d.xN + 0.1, y0: 0.05, y1: d.H + 0.06, w: d.W + 0.12 } };
  }
}
const lerpP = (a: P3, b: P3, t: number, o: P3): P3 => [mix(a[0], b[0], t) + o[0], mix(a[1], b[1], t) + o[1], mix(a[2], b[2], t) + o[2]];
/** Rounds the corners of an open polyline. */
export function smooth(p: P2[], n = 2, rad = 0.05): P2[] { let q = p; for (let r = 0; r < n; r++, rad *= 0.45) { const o: P2[] = [q[0]]; for (let i = 1; i < q.length - 1; i++) { const [a, b, c] = [q[i - 1], q[i], q[i + 1]], k = Math.min(0.42, rad / Math.max(0.01, Math.hypot(a[0] - b[0], a[1] - b[1]))), m = Math.min(0.42, rad / Math.max(0.01, Math.hypot(c[0] - b[0], c[1] - b[1]))); o.push([mix(b[0], a[0], k), mix(b[1], a[1], k)], [mix(b[0], c[0], m), mix(b[1], c[1], m)]); } o.push(q[q.length - 1]); q = o; } return q; }
export { add, sub, dot3, curve, sstep, cl };

/** Plate letters as strokes on a 2 by 4 grid. */
const GLYPH: Record<string, number[][]> = { A: [[0, 0, 0, 3, 1, 4, 2, 3, 2, 0], [0, 1.7, 2, 1.7]], B: [[0, 0, 0, 4, 1.6, 4, 2, 3, 1.6, 2, 0, 2], [1.6, 2, 2, 1, 1.6, 0, 0, 0]], C: [[2, 4, 0, 4, 0, 0, 2, 0]], D: [[0, 0, 0, 4, 1.3, 4, 2, 3, 2, 1, 1.3, 0, 0, 0]], E: [[2, 4, 0, 4, 0, 0, 2, 0], [0, 2, 1.6, 2]], F: [[2, 4, 0, 4, 0, 0], [0, 2, 1.6, 2]], G: [[2, 4, 0, 4, 0, 0, 2, 0, 2, 2, 1, 2]], H: [[0, 0, 0, 4], [2, 0, 2, 4], [0, 2, 2, 2]], I: [[1, 0, 1, 4]], J: [[2, 4, 2, 0, 0, 0, 0, 1]], K: [[0, 0, 0, 4], [2, 4, 0, 2, 2, 0]], L: [[0, 4, 0, 0, 2, 0]], M: [[0, 0, 0, 4, 1, 2, 2, 4, 2, 0]], N: [[0, 0, 0, 4, 2, 0, 2, 4]], O: [[0, 0, 0, 4, 2, 4, 2, 0, 0, 0]], P: [[0, 0, 0, 4, 2, 4, 2, 2, 0, 2]], Q: [[0, 0, 0, 4, 2, 4, 2, 0, 0, 0], [1.2, 1, 2, 0]], R: [[0, 0, 0, 4, 2, 4, 2, 2, 0, 2], [0.8, 2, 2, 0]], S: [[2, 4, 0, 4, 0, 2, 2, 2, 2, 0, 0, 0]], T: [[0, 4, 2, 4], [1, 4, 1, 0]], U: [[0, 4, 0, 0, 2, 0, 2, 4]], V: [[0, 4, 1, 0, 2, 4]], W: [[0, 4, 0.4, 0, 1, 2.4, 1.6, 0, 2, 4]], X: [[0, 0, 2, 4], [0, 4, 2, 0]], Y: [[0, 4, 1, 2, 2, 4], [1, 2, 1, 0]], Z: [[0, 4, 2, 4, 0, 0, 2, 0]], '0': [[0, 0, 0, 4, 2, 4, 2, 0, 0, 0]], '1': [[0.3, 3.2, 1, 4, 1, 0]], '2': [[0, 4, 2, 4, 2, 2, 0, 2, 0, 0, 2, 0]], '3': [[0, 4, 2, 4, 2, 0, 0, 0], [0.4, 2, 2, 2]], '4': [[0, 4, 0, 1.6, 2, 1.6], [1.6, 3, 1.6, 0]], '5': [[2, 4, 0, 4, 0, 2, 2, 2, 2, 0, 0, 0]], '6': [[2, 4, 0, 4, 0, 0, 2, 0, 2, 2, 0, 2]], '7': [[0, 4, 2, 4, 0.8, 0]], '8': [[0, 0, 0, 4, 2, 4, 2, 0, 0, 0], [0, 2, 2, 2]], '9': [[2, 2, 0, 2, 0, 4, 2, 4, 2, 0, 0, 0]] };
export const plateText = (name: string, year: number) => { const a = name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().split(/ +/), n = String(year % 100).padStart(2, '0'); return `${a[0].slice(0, 4)} ${(a[1] ?? n).slice(0, 4)}`; };
/** Flat stroke in the XY plane at height z. */
function stroke2(b: MB, x0: number, y0: number, x1: number, y1: number, w: number, z: number) { const l = Math.hypot(x1 - x0, y1 - y0) || 1, dx = ((x1 - x0) / l) * w * 0.5, dy = ((y1 - y0) / l) * w * 0.5, a = b.vert(x0 - dx - dy, y0 - dy + dx, z, 0, 0, 1), c = b.vert(x0 - dx + dy, y0 - dy - dx, z, 0, 0, 1), e = b.vert(x1 + dx + dy, y1 + dy - dx, z, 0, 0, 1), f = b.vert(x1 + dx - dy, y1 + dy + dx, z, 0, 0, 1); b.tri(a, c, e); b.tri(a, e, f); }
