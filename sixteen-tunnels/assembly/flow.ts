// Two-dimensional lattice Boltzmann flow solver (D2Q9) in SIMD WebAssembly.
//
// Two-relaxation-time collision, a small Smagorinsky term for eddies finer than
// the grid, and Bouzidi interpolated bounce-back so that a wall can sit anywhere
// between cells. Populations are stored as differences from rest, which keeps
// single precision honest.
//
// Directions: 0 rest, 1 E, 2 N, 3 W, 4 S, 5 NE, 6 NW, 7 SW, 8 SE.
// Cell (x, y) is x + y * w, y up. Air enters on the left and leaves on the right.

let w: i32 = 0, h: i32 = 0, n: i32 = 0, stride: usize = 0;
let F: usize = 0, B: usize = 0; // current and next populations
let UX: usize = 0, UY: usize = 0, IN: usize = 0;
let TAU: usize = 0; // relaxation time by column, thicker near the outlet
let SOAK: usize = 0; // by column: how hard the ends of the tunnel pull back to a steady wind
let LINKS: usize = 0, links: i32 = 0; // k: i32, i: i32, q: f32, spare
let tau0: f32 = 0.6, cs: f32 = 0, belt: f32 = 0, roof: f32 = 0;
let U0: f32 = 0;
let fx: f64 = 0, fy: f64 = 0;

const CX: StaticArray<i32> = [0, 1, 0, -1, 0, 1, -1, -1, 1];
const CY: StaticArray<i32> = [0, 0, 1, 0, -1, 1, 1, -1, -1];
const BACK: StaticArray<i32> = [0, 3, 4, 1, 2, 7, 8, 5, 6];
const MAX_LINKS: i32 = 16384;

/** Reserve memory for a w by h tunnel. w must be a multiple of 4. */
export function init(width: i32, height: i32): void {
  w = width; h = height; n = w * h;
  stride = (<usize>n << 2);
  const start = (__heap_base + 15) & ~15;
  const total = start + stride * 20 + (<usize>h << 2) + (<usize>MAX_LINKS << 4) + (<usize>w << 3) + 64;
  const pages = <i32>((total + 0xffff) >>> 16);
  if (pages > memory.size()) memory.grow(pages - memory.size());
  F = start;
  B = F + stride * 9;
  UX = B + stride * 9;
  UY = UX + stride;
  LINKS = UY + stride;
  TAU = LINKS + (<usize>MAX_LINKS << 4);
  SOAK = TAU + (<usize>w << 2);
  IN = SOAK + (<usize>w << 2);
}

export function ptrF(i: i32): usize { return F + stride * i; }
export function ptrUx(): usize { return UX; }
export function ptrUy(): usize { return UY; }
export function ptrInflow(): usize { return IN; }
export function ptrLinks(): usize { return LINKS; }
export function maxLinks(): i32 { return MAX_LINKS; }
export function setLinks(count: i32): void { links = count; }

/** floor/ceiling are belt speeds; 0 is an ordinary wall. */
/** soak > 0 stops sound bouncing between the ends; only for a uniform wind of that speed. */
export function setup(viscosity: f32, smagorinsky: f32, floorSpeed: f32, ceilingSpeed: f32, soak: f32, wind: f32): void {
  tau0 = 3 * viscosity + 0.5;
  // the last stretch of tunnel is syrup, so eddies fade before they reach the exit
  const soft: i32 = 32;
  for (let x = 0; x < w; x++) {
    const t: f32 = <f32>max(0, x - (w - soft)) / <f32>soft;
    store<f32>(TAU + (<usize>x << 2), soak > 0 ? tau0 + max<f32>(0, 0.9 - tau0) * t * t : tau0);
    const a: f32 = max<f32>(0, 1 - <f32>x / 16);
    store<f32>(SOAK + (<usize>x << 2), soak * (t * t + a * a));
  }
  cs = 18 * <f32>1.41421356 * smagorinsky * smagorinsky;
  U0 = wind;
  belt = floorSpeed / 6;
  roof = ceilingSpeed / 6;
}

export function forceX(): f64 { return fx; }
export function forceY(): f64 { return fy; }
export function clearForce(): void { fx = 0; fy = 0; }

/** Advance a number of steps, adding up the force on the obstacle. */
export function run(steps: i32): void {
  for (let s = 0; s < steps; s++) { collide(); stream(); }
}

@inline function pull(f: v128, to: v128, by: v128): v128 { return f32x4.add(f, f32x4.mul(by, f32x4.sub(to, f))); }

function collide(): void {
  const p0 = F, p1 = F + stride, p2 = p1 + stride, p3 = p2 + stride, p4 = p3 + stride;
  const p5 = p4 + stride, p6 = p5 + stride, p7 = p6 + stride, p8 = p7 + stride;
  const one = f32x4.splat(1), half = f32x4.splat(0.5), three = f32x4.splat(3);
  const c15 = f32x4.splat(1.5), c45 = f32x4.splat(4.5), c49 = f32x4.splat(4.0 / 9.0);
  const c9 = f32x4.splat(1.0 / 9.0), c36 = f32x4.splat(1.0 / 36.0), two = f32x4.splat(2);
  const smag = f32x4.splat(cs);
  const row: usize = <usize>w << 2;
  const magic = f32x4.splat(3.0 / 16.0);
  // populations of the undisturbed wind
  const uu: f32 = U0 * U0;
  const r0 = f32x4.splat(<f32>(-2.0 / 3.0) * uu), r2 = f32x4.splat(<f32>(-1.0 / 6.0) * uu);
  const r1 = f32x4.splat(U0 / 3 + uu / 3), r3 = f32x4.splat(-U0 / 3 + uu / 3);
  const r5 = f32x4.splat(U0 / 12 + uu / 12), r6 = f32x4.splat(-U0 / 12 + uu / 12);
  let col: usize = 0;
  for (let k: usize = 0; k < stride; k += 16) {
    const t0 = v128.load(TAU + col), t02 = f32x4.mul(t0, t0), z = v128.load(SOAK + col);
    col += 16;
    if (col === row) col = 0;
    const a0 = v128.load(p0 + k), a1 = v128.load(p1 + k), a2 = v128.load(p2 + k), a3 = v128.load(p3 + k), a4 = v128.load(p4 + k);
    const a5 = v128.load(p5 + k), a6 = v128.load(p6 + k), a7 = v128.load(p7 + k), a8 = v128.load(p8 + k);
    // half sums and differences of opposite populations
    const s13 = f32x4.mul(half, f32x4.add(a1, a3)), d13 = f32x4.mul(half, f32x4.sub(a1, a3));
    const s24 = f32x4.mul(half, f32x4.add(a2, a4)), d24 = f32x4.mul(half, f32x4.sub(a2, a4));
    const s57 = f32x4.mul(half, f32x4.add(a5, a7)), d57 = f32x4.mul(half, f32x4.sub(a5, a7));
    const s86 = f32x4.mul(half, f32x4.add(a8, a6)), d86 = f32x4.mul(half, f32x4.sub(a8, a6));
    const dr = f32x4.add(a0, f32x4.mul(two, f32x4.add(f32x4.add(s13, s24), f32x4.add(s57, s86))));
    const rho = f32x4.add(one, dr);
    const r = f32x4.div(one, rho);
    const u = f32x4.mul(f32x4.mul(two, r), f32x4.add(d13, f32x4.add(d57, d86)));
    const v = f32x4.mul(f32x4.mul(two, r), f32x4.add(d24, f32x4.sub(d57, d86)));
    v128.store(UX + k, u);
    v128.store(UY + k, v);
    const sq = f32x4.mul(c15, f32x4.add(f32x4.mul(u, u), f32x4.mul(v, v)));
    const p = f32x4.add(u, v), m = f32x4.sub(u, v);
    const w1 = f32x4.mul(rho, c9), w2 = f32x4.mul(rho, c36);
    const dr9 = f32x4.mul(dr, c9), dr36 = f32x4.mul(dr, c36);
    // non-equilibrium parts, even and odd
    const e0 = f32x4.mul(c49, f32x4.sub(dr, f32x4.mul(rho, sq)));
    const n13 = f32x4.sub(s13, f32x4.add(dr9, f32x4.mul(w1, f32x4.sub(f32x4.mul(c45, f32x4.mul(u, u)), sq))));
    const n24 = f32x4.sub(s24, f32x4.add(dr9, f32x4.mul(w1, f32x4.sub(f32x4.mul(c45, f32x4.mul(v, v)), sq))));
    const n57 = f32x4.sub(s57, f32x4.add(dr36, f32x4.mul(w2, f32x4.sub(f32x4.mul(c45, f32x4.mul(p, p)), sq))));
    const n86 = f32x4.sub(s86, f32x4.add(dr36, f32x4.mul(w2, f32x4.sub(f32x4.mul(c45, f32x4.mul(m, m)), sq))));
    const o13 = f32x4.sub(d13, f32x4.mul(three, f32x4.mul(w1, u)));
    const o24 = f32x4.sub(d24, f32x4.mul(three, f32x4.mul(w1, v)));
    const o57 = f32x4.sub(d57, f32x4.mul(three, f32x4.mul(w2, p)));
    const o86 = f32x4.sub(d86, f32x4.mul(three, f32x4.mul(w2, m)));
    // local strain rate sets the eddy viscosity
    const diag = f32x4.add(n57, n86);
    const pxx = f32x4.mul(two, f32x4.add(n13, diag)), pyy = f32x4.mul(two, f32x4.add(n24, diag));
    const pxy = f32x4.mul(two, f32x4.sub(n57, n86));
    const q = f32x4.sqrt(f32x4.add(f32x4.add(f32x4.mul(pxx, pxx), f32x4.mul(pyy, pyy)), f32x4.mul(two, f32x4.mul(pxy, pxy))));
    const tau = f32x4.mul(half, f32x4.add(t0, f32x4.sqrt(f32x4.add(t02, f32x4.mul(smag, f32x4.mul(q, r))))));
    const wp = f32x4.div(one, tau);
    const wm = f32x4.div(one, f32x4.add(f32x4.div(magic, f32x4.sub(tau, half)), half));
    v128.store(p0 + k, pull(f32x4.sub(a0, f32x4.mul(wp, f32x4.sub(a0, e0))), r0, z));
    let e = f32x4.mul(wp, n13), o = f32x4.mul(wm, o13);
    v128.store(p1 + k, pull(f32x4.sub(a1, f32x4.add(e, o)), r1, z)); v128.store(p3 + k, pull(f32x4.sub(a3, f32x4.sub(e, o)), r3, z));
    e = f32x4.mul(wp, n24); o = f32x4.mul(wm, o24);
    v128.store(p2 + k, pull(f32x4.sub(a2, f32x4.add(e, o)), r2, z)); v128.store(p4 + k, pull(f32x4.sub(a4, f32x4.sub(e, o)), r2, z));
    e = f32x4.mul(wp, n57); o = f32x4.mul(wm, o57);
    v128.store(p5 + k, pull(f32x4.sub(a5, f32x4.add(e, o)), r5, z)); v128.store(p7 + k, pull(f32x4.sub(a7, f32x4.sub(e, o)), r6, z));
    e = f32x4.mul(wp, n86); o = f32x4.mul(wm, o86);
    v128.store(p8 + k, pull(f32x4.sub(a8, f32x4.add(e, o)), r5, z)); v128.store(p6 + k, pull(f32x4.sub(a6, f32x4.sub(e, o)), r6, z));
  }
}

@inline function at(base: usize, i: i32, k: i32): usize { return base + stride * i + (<usize>k << 2); }

function stream(): void {
  // shift whole arrays; the edges are repaired afterwards
  memory.copy(B, F, stride);
  for (let i = 1; i < 9; i++) {
    const s = unchecked(CX[i]) + unchecked(CY[i]) * w;
    if (s > 0) memory.copy(at(B, i, s), at(F, i, 0), stride - (<usize>s << 2));
    else memory.copy(at(B, i, 0), at(F, i, -s), stride - (<usize>(-s) << 2));
  }

  // the obstacle
  let sx: f64 = 0, sy: f64 = 0;
  for (let l = 0, p = LINKS; l < links; l++, p += 16) {
    const k = load<i32>(p), i = load<i32>(p, 4);
    const q = load<f32>(p, 8);
    const b = unchecked(BACK[i]), cx = unchecked(CX[i]), cy = unchecked(CY[i]);
    const out = load<f32>(at(F, i, k));
    let back: f32;
    if (q < 0.5) back = 2 * q * out + (1 - 2 * q) * load<f32>(at(F, i, k - cx - cy * w));
    else back = (out + (2 * q - 1) * load<f32>(at(F, b, k))) / (2 * q);
    store<f32>(at(B, b, k), back);
    const push = <f64>out + <f64>back + (i < 5 ? 2.0 / 9.0 : 1.0 / 18.0);
    sx += push * cx; sy += push * cy;
  }
  fx += sx; fy += sy;

  // floor and ceiling: half-way bounce back off a belt, moving or not
  const top = (h - 1) * w;
  for (let x = 0; x < w; x++) {
    store<f32>(at(B, 2, x), load<f32>(at(F, 4, x)));
    store<f32>(at(B, 5, x), load<f32>(at(F, 7, x)) + belt);
    store<f32>(at(B, 6, x), load<f32>(at(F, 8, x)) - belt);
    const k = top + x;
    store<f32>(at(B, 4, k), load<f32>(at(F, 2, k)));
    store<f32>(at(B, 7, k), load<f32>(at(F, 5, k)) - roof);
    store<f32>(at(B, 8, k), load<f32>(at(F, 6, k)) + roof);
  }

  // inflow: fixed velocity (Zou-He). outflow: copy the column before it
  for (let y = 0; y < h; y++) {
    const k = y * w;
    const u = load<f32>(IN + (<usize>y << 2));
    const g2 = load<f32>(at(B, 2, k)), g3 = load<f32>(at(B, 3, k)), g4 = load<f32>(at(B, 4, k));
    const g6 = load<f32>(at(B, 6, k)), g7 = load<f32>(at(B, 7, k));
    const rho: f32 = (1 + load<f32>(at(B, 0, k)) + g2 + g4 + 2 * (g3 + g6 + g7)) / (1 - u);
    const d: f32 = 0.5 * (g2 - g4), ru: f32 = rho * u;
    store<f32>(at(B, 1, k), g3 + ru * <f32>(2.0 / 3.0));
    store<f32>(at(B, 5, k), g7 - d + ru / 6);
    store<f32>(at(B, 8, k), g6 + d + ru / 6);
    const e = k + w - 1;
    store<f32>(at(B, 3, e), load<f32>(at(B, 3, e - 1)));
    store<f32>(at(B, 6, e), load<f32>(at(B, 6, e - 1)));
    store<f32>(at(B, 7, e), load<f32>(at(B, 7, e - 1)));
  }
  const swap = F; F = B; B = swap;
}
