// Collects boxes, roofs, tubes and panels into one compact vertex buffer. All built scenery shares one material,
// so a whole village is one draw call. No three.js here.

/** How a face looks. `tex` names a painted layer (textures.ts). `tile` = metres per texture repeat (0 = stretch the texture over the face). */
export interface Mat {
  tex: string; color?: number; tile?: number;
  /** Night light: 0 none .. 1 bright. For facades the painted window mask decides where, and `seed` which windows are lit. */
  glow?: number; seed?: number;
  /** 0 matt .. 1 polished. */
  gloss?: number;
  /** Sub-rectangle of the texture when tile = 0: u0, v0, u1, v1 (v up). */
  uv?: [number, number, number, number];
}
export const FLOATS = 5; // position 3, uv 2
type P3 = [number, number, number];
/** Tints are written as ordinary sRGB hex and stored as linear light, which is what vertex colours are. */
const LIN = Uint8Array.from({ length: 256 }, (_, i) => { const v = i / 255; return Math.round((v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)) * 255); });

export class Builder {
  f = new Float32Array(1 << 14); b = new Uint8Array(1 << 14); idx = new Uint32Array(1 << 13);
  nv = 0; ni = 0;
  /** name -> layer index, shared by every builder of one scene. */
  readonly layers: Map<string, number>;
  private ox = 0; private oy = 0; private oz = 0; private c = 1; private s = 0; private sc = 1;
  minX = 1e9; maxX = -1e9; minY = 1e9; maxY = -1e9; minZ = 1e9; maxZ = -1e9;
  constructor(layers: Map<string, number>) { this.layers = layers; }
  /** Local frame: +Z is the front, +X to the right of someone looking AT the front, Y up. */
  at(x: number, y: number, z: number, yaw: number, scale = 1): this { this.ox = x; this.oy = y; this.oz = z; this.c = Math.cos(yaw) * scale; this.s = Math.sin(yaw) * scale; this.sc = scale; return this; }
  /** Runs f in a frame nested in the current one. */
  sub(x: number, y: number, z: number, yaw: number, f: () => void): void {
    const { ox, oy, oz, c, s, sc } = this, k = 1 / sc, a = Math.atan2(s * k, c * k); this.at(ox + x * c + z * s, oy + y * sc, oz - x * s + z * c, a + yaw, sc); f(); this.ox = ox; this.oy = oy; this.oz = oz; this.c = c; this.s = s; this.sc = sc;
  }
  private grow(v: number, i: number) {
    if ((this.nv + v) * FLOATS > this.f.length) { const n = new Float32Array(this.f.length * 2); n.set(this.f); this.f = n; }
    if ((this.nv + v) * 12 > this.b.length) { const n = new Uint8Array(this.b.length * 2); n.set(this.b); this.b = n; }
    if (this.ni + i > this.idx.length) { const n = new Uint32Array(this.idx.length * 2); n.set(this.idx); this.idx = n; }
  }
  private lastT = ''; private lastL = 0;
  private layer(t: string) { if (t === this.lastT) return this.lastL; let l = this.layers.get(t); this.lastT = t; if (l === undefined) this.layers.set(t, (l = this.layers.size)); return (this.lastL = l); }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, m: Mat, shade = 1): number {
    this.grow(1, 0); const i = this.nv++, F = this.f, B = this.b, p = i * FLOATS, q = i * 12, k = 1 / this.sc;
    const X = this.ox + x * this.c + z * this.s, Y = this.oy + y * this.sc, Z = this.oz - x * this.s + z * this.c, NX = (nx * this.c + nz * this.s) * k, NZ = (-nx * this.s + nz * this.c) * k;
    F[p] = X; F[p + 1] = Y; F[p + 2] = Z; F[p + 3] = u; F[p + 4] = v;
    if (X < this.minX) this.minX = X; if (X > this.maxX) this.maxX = X; if (Y < this.minY) this.minY = Y; if (Y > this.maxY) this.maxY = Y; if (Z < this.minZ) this.minZ = Z; if (Z > this.maxZ) this.maxZ = Z;
    const c = m.color ?? 0xffffff;
    B[q] = Math.round(NX * 127) & 255; B[q + 1] = Math.round(ny * 127) & 255; B[q + 2] = Math.round(NZ * 127) & 255; B[q + 3] = 0;
    B[q + 4] = LIN[(c >> 16) & 255] * shade; B[q + 5] = LIN[(c >> 8) & 255] * shade; B[q + 6] = LIN[c & 255] * shade; B[q + 7] = 255;
    B[q + 8] = this.layer(m.tex); B[q + 9] = (m.seed ?? 0) & 255; B[q + 10] = Math.round(Math.min(1, m.glow ?? 0) * 255); B[q + 11] = Math.round((m.gloss ?? 0) * 255);
    return i;
  }
  tri(a: number, b: number, c: number) { this.grow(0, 3); this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c; }
  /** Four corners counter-clockwise seen from the front: bottom-left, bottom-right, top-right, top-left. */
  quad(a: P3, b: P3, c: P3, d: P3, m: Mat, shade = 1, shadeTop = shade): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; let l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) { const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2]; nx = uy * wz - uz * wy; ny = uz * wx - ux * wz; nz = ux * wy - uy * wx; l = Math.hypot(nx, ny, nz) || 1; } nx /= l; ny /= l; nz /= l;
    let u0 = 0, v0 = 0, u1 = 1, v1 = 1; if (m.uv) [u0, v0, u1, v1] = m.uv; else if (m.tile) { u1 = Math.max(Math.hypot(ux, uy, uz), Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2])) / m.tile; v1 = Math.max(Math.hypot(vx, vy, vz), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2])) / m.tile; }
    const A = this.vert(a[0], a[1], a[2], nx, ny, nz, u0, v0, m, shade), B = this.vert(b[0], b[1], b[2], nx, ny, nz, u1, v0, m, shade), C = this.vert(c[0], c[1], c[2], nx, ny, nz, u1, v1, m, shadeTop), D = this.vert(d[0], d[1], d[2], nx, ny, nz, u0, v1, m, shadeTop);
    this.tri(A, B, C); this.tri(A, C, D);
  }
  /** Box standing on y, centred at x, z. Missing face materials skip that face; `side` covers all four walls. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, m: { side?: Mat | null; top?: Mat | null; front?: Mat | null; back?: Mat | null; left?: Mat | null; right?: Mat | null; bottom?: Mat | null }): void {
    const X0 = x - w / 2, X1 = x + w / 2, Z0 = z - d / 2, Z1 = z + d / 2, Y1 = y + h, S = m.side, g = (q: Mat | null | undefined) => (q === undefined ? S : q);
    const fr = g(m.front), ba = g(m.back), le = g(m.left), ri = g(m.right), sh = y < 0.3 ? 0.8 : 1;
    if (fr) this.quad([X0, y, Z1], [X1, y, Z1], [X1, Y1, Z1], [X0, Y1, Z1], fr, sh, 1);
    if (ba) this.quad([X1, y, Z0], [X0, y, Z0], [X0, Y1, Z0], [X1, Y1, Z0], ba, sh, 1);
    if (le) this.quad([X0, y, Z0], [X0, y, Z1], [X0, Y1, Z1], [X0, Y1, Z0], le, sh, 1);
    if (ri) this.quad([X1, y, Z1], [X1, y, Z0], [X1, Y1, Z0], [X1, Y1, Z1], ri, sh, 1);
    if (m.top !== null) { const t = m.top ?? S; if (t) this.quad([X0, Y1, Z1], [X1, Y1, Z1], [X1, Y1, Z0], [X0, Y1, Z0], t); }
    if (m.bottom) this.quad([X0, y, Z0], [X1, y, Z0], [X1, y, Z1], [X0, y, Z1], m.bottom, 0.6);
  }
  solid(x: number, y: number, z: number, w: number, h: number, d: number, m: Mat): void { this.box(x, y, z, w, h, d, { side: m, bottom: y > 0.5 ? m : null }); }
  /** Pitched roof, ridge along X, eaves at y. `over` = overhang. Gables filled with `gable`. */
  gable(x: number, y: number, z: number, w: number, d: number, rise: number, over: number, roof: Mat, gable: Mat | null, thick = 0.18): void {
    const k = rise / (d / 2), X0 = x - w / 2 - over, X1 = x + w / 2 + over, Zf = z + d / 2 + over, Zb = z - d / 2 - over, ye = y - over * k, yr = y + rise;
    this.quad([X0, ye + thick, Zf], [X1, ye + thick, Zf], [X1, yr + thick, z], [X0, yr + thick, z], roof); this.quad([X1, ye + thick, Zb], [X0, ye + thick, Zb], [X0, yr + thick, z], [X1, yr + thick, z], roof);
    const e: Mat = { tex: 'plain', color: 0x5a4a3c }, u: Mat = { tex: 'plain', color: 0x6b5b4b };
    this.quad([X0, ye, Zf], [X1, ye, Zf], [X1, ye + thick, Zf], [X0, ye + thick, Zf], e); this.quad([X1, ye, Zb], [X0, ye, Zb], [X0, ye + thick, Zb], [X1, ye + thick, Zb], e);
    for (const [q, s] of [[X1, 1], [X0, -1]] as const) for (const [zz, t] of [[Zf, 1], [Zb, -1]] as const) { const a: P3 = [q, ye, zz], b: P3 = [q, yr, z], c: P3 = [q, yr + thick, z], f: P3 = [q, ye + thick, zz]; if (s * t > 0) this.quad(a, b, c, f, e); else this.quad(b, a, f, c, e); }
    if (over > 0.15) { this.quad([X1, ye, Zf], [X0, ye, Zf], [X0, yr, z], [X1, yr, z], u, 0.55); this.quad([X0, ye, Zb], [X1, ye, Zb], [X1, yr, z], [X0, yr, z], u, 0.55); }
    if (gable) for (const s of [1, -1]) { const q = x + (s * w) / 2, a = [q, y, z + (s * d) / 2] as P3, b = [q, y, z - (s * d) / 2] as P3, t = [q, yr, z] as P3, T = gable.tile || 1; const A = this.vert(...a, s, 0, 0, 0, 0, gable), B = this.vert(...b, s, 0, 0, d / T, 0, gable), C = this.vert(...t, s, 0, 0, d / 2 / T, rise / T, gable); this.tri(A, B, C); }
  }
  /** Hipped roof with a ridge along X. */
  hip(x: number, y: number, z: number, w: number, d: number, rise: number, over: number, roof: Mat): void {
    const X0 = x - w / 2 - over, X1 = x + w / 2 + over, Z0 = z - d / 2 - over, Z1 = z + d / 2 + over, r = Math.max(0, (w - d) / 2), yr = y + rise, T = roof.tile || 1, k = 0.16;
    this.box(x, y - 0.02, z, w + 2 * over, k, d + 2 * over, { side: { tex: 'plain', color: 0x5a4a3c }, top: null, bottom: { tex: 'plain', color: 0x6b5b4b } }); y += k - 0.02;
    this.quad([X0, y, Z1], [X1, y, Z1], [x + r, yr, z], [x - r, yr, z], roof); this.quad([X1, y, Z0], [X0, y, Z0], [x - r, yr, z], [x + r, yr, z], roof);
    for (const s of [1, -1]) { const q = s > 0 ? X1 : X0, run = Math.hypot(q - (x + s * r), rise), nx = (s * rise) / run, ny = Math.abs(q - (x + s * r)) / run; const A = this.vert(q, y, s > 0 ? Z1 : Z0, nx, ny, 0, 0, 0, roof), B = this.vert(q, y, s > 0 ? Z0 : Z1, nx, ny, 0, (Z1 - Z0) / T, 0, roof), C = this.vert(x + s * r, yr, z, nx, ny, 0, (Z1 - Z0) / 2 / T, run / T, roof); this.tri(A, B, C); }
  }
  /** Tapered tube standing on y with smooth normals. */
  tube(x: number, y: number, z: number, r0: number, r1: number, h: number, seg: number, m: Mat, cap: Mat | null = null, turns = 1): void {
    const first = this.nv, sl = (r0 - r1) / h, nl = Math.hypot(1, sl), T = m.tile;
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), u = T ? (i / seg) * Math.max(1, Math.round((2 * Math.PI * Math.max(r0, r1)) / T)) : (i / seg) * turns; this.vert(x + c * r0, y, z - s * r0, c / nl, sl / nl, -s / nl, u, 0, m, y < 0.3 ? 0.8 : 1); this.vert(x + c * r1, y + h, z - s * r1, c / nl, sl / nl, -s / nl, u, T ? h / T : 1, m); }
    for (let i = 0; i < seg; i++) { const a = first + i * 2; this.tri(a, a + 2, a + 3); this.tri(a, a + 3, a + 1); }
    if (cap) { const c = this.vert(x, y + h, z, 0, 1, 0, 0.5, 0.5, cap); let p = -1; for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, q = this.vert(x + Math.cos(a) * r1, y + h, z - Math.sin(a) * r1, 0, 1, 0, 0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2, cap); if (p >= 0) this.tri(c, p, q); p = q; } }
  }
  /** Square bar between two points. */
  bar(a: P3, b: P3, t: number, m: Mat): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1, ax = dx / l, ay = dy / l, az = dz / l; let ux = -az, uy = 0, uz = ax; let ul = Math.hypot(ux, uz); if (ul < 0.05) { ux = 1; uz = 0; ul = 1; } ux /= ul; uz /= ul;
    const vx = ay * uz - az * uy, vy = az * ux - ax * uz, vz = ax * uy - ay * ux, h = t / 2, p = (q: P3, i: number, j: number): P3 => [q[0] + (ux * i + vx * j) * h, q[1] + (uy * i + vy * j) * h, q[2] + (uz * i + vz * j) * h];
    const S = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (let k = 0; k < 4; k++) { const [i, j] = S[k], [i2, j2] = S[(k + 1) % 4]; this.quad(p(a, i2, j2), p(a, i, j), p(b, i, j), p(b, i2, j2), m); }
  }
  /** Low ball. */
  ball(x: number, y: number, z: number, r: number, m: Mat, seg = 8, rings = 5, sy = 1): void {
    const f = this.nv; for (let j = 0; j <= rings; j++) { const v = (j / rings) * Math.PI, sv = Math.sin(v), cv = Math.cos(v); for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, nx = Math.cos(a) * sv, nz = -Math.sin(a) * sv; this.vert(x + nx * r, y - cv * r * sy, z + nz * r, nx, -cv, nz, i / seg, j / rings, m); } }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = f + j * (seg + 1) + i, b = a + seg + 1; if (j > 0) this.tri(a, a + 1, b + 1); if (j < rings - 1) this.tri(a, b + 1, b); }
  }
  get tris() { return this.ni / 3; }
}
