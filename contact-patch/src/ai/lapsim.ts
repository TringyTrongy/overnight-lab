// Quasi-steady lap simulation over a path, and its exact gradient.
// The car is always at one of its limits: corner speed, full throttle or full braking, all inside the friction ellipse.
import { G } from '../core/math';
import type { TrackModel } from '../track/model';
import { envAt, envV, gripLeft, type Envelope } from './ggv';

/** Nodes evenly spaced along the centreline. A path is one lateral offset per node (right positive), so it is described by a single array. */
export class PathGrid {
  readonly n: number; readonly ds: number;
  readonly cx: Float64Array; readonly cz: Float64Array; readonly rx: Float64Array; readonly rz: Float64Array;
  readonly y: Float64Array; readonly slope: Float64Array;                   // height = y - lat * slope
  readonly cosB: Float64Array; readonly sinB: Float64Array; readonly kv: Float64Array; // bank, vertical curvature of the path (dip positive)
  private readonly kc: Float64Array; private readonly banked: boolean; private readonly r: number; // vertical curvature of the centreline; nodes in half a car-and-a-bit
  // Filled by set(): world path, curvature (left positive), horizontal length and climb of the segment to the next node
  readonly px: Float64Array; readonly pz: Float64Array; readonly k: Float64Array; readonly l: Float64Array; readonly dy: Float64Array;
  constructor(track: TrackModel, n: number) {
    this.n = n; this.ds = track.length / n; const A = () => new Float64Array(n);
    this.cx = A(); this.cz = A(); this.rx = A(); this.rz = A(); this.y = A(); this.slope = A(); this.cosB = A(); this.sinB = A(); this.kv = A(); this.kc = A(); this.r = Math.max(1, Math.round(6 / this.ds)); this.px = A(); this.pz = A(); this.k = A(); this.l = A(); this.dy = A();
    for (let i = 0; i < n; i++) {
      const s = i * this.ds, tx = track.interp(track.tx, s), tz = track.interp(track.tz, s), q = Math.hypot(tx, tz), w = 5; // vertical curvature over 10 m, about what the suspension lets through
      this.cx[i] = track.interp(track.x, s); this.cz[i] = track.interp(track.z, s); this.rx[i] = -tz / q; this.rz[i] = tx / q; this.y[i] = track.centreHeight(s);
      const b = track.interp(track.bank, s), c = 1 / Math.sqrt(1 + b * b); this.slope[i] = b; this.cosB[i] = c; this.sinB[i] = b * c;
      const g = track.interp(track.grade, s); this.kv[i] = this.kc[i] = (track.interp(track.grade, s + w) - track.interp(track.grade, s - w)) / (2 * w) / (1 + g * g) ** 1.5;
    }
    this.banked = this.slope.some(b => b !== 0);
  }
  set(e: ArrayLike<number>): void {
    const { n, cx, cz, rx, rz, px, pz, k, l, dy, y, slope } = this;
    for (let i = 0; i < n; i++) { px[i] = cx[i] + e[i] * rx[i]; pz[i] = cz[i] + e[i] * rz[i]; }
    for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1; l[i] = Math.hypot(px[j] - px[i], pz[j] - pz[i]); dy[i] = y[j] - e[j] * slope[j] - y[i] + e[i] * slope[i]; }
    if (this.banked) { const { kv, kc, r } = this, f = 1 / (r * r * this.ds * this.ds); for (let i = 0; i < n; i++) { const a = (i + n - r) % n, b = (i + r) % n; kv[i] = kc[i] - (e[a] * slope[a] - 2 * e[i] * slope[i] + e[b] * slope[b]) * f; } } // where banking starts or ends, a car off the centre is lifted or dropped
    for (let i = 0; i < n; i++) {
      const h = i === 0 ? n - 1 : i - 1, j = i + 1 === n ? 0 : i + 1, ax = px[i] - px[h], az = pz[i] - pz[h], bx = px[j] - px[i], bz = pz[j] - pz[i];
      k[i] = (-2 * (ax * bz - az * bx)) / (l[h] * l[i] * Math.hypot(px[j] - px[h], pz[j] - pz[h]));
    }
  }
  /** d(curvature i) / d(offset i-1, i, i+1), three numbers per node. */
  jacobian(J: Float64Array): void {
    const { n, rx, rz, px, pz, k, l } = this;
    for (let i = 0; i < n; i++) {
      const h = i === 0 ? n - 1 : i - 1, j = i + 1 === n ? 0 : i + 1, ax = px[i] - px[h], az = pz[i] - pz[h], bx = px[j] - px[i], bz = pz[j] - pz[i], dx = ax + bx, dz = az + bz, D = Math.hypot(dx, dz), f = -2 / (l[h] * l[i] * D), a2 = k[i] / (l[h] * l[h]), b2 = k[i] / (l[i] * l[i]), d2 = k[i] / (D * D);
      const kax = f * bz - a2 * ax, kaz = -f * bx - a2 * az, kbx = -f * az - b2 * bx, kbz = f * ax - b2 * bz, kdx = -d2 * dx, kdz = -d2 * dz;
      J[3 * i] = -(kax + kdx) * rx[h] - (kaz + kdz) * rz[h]; J[3 * i + 1] = (kax - kbx) * rx[i] + (kaz - kbz) * rz[i]; J[3 * i + 2] = (kbx + kdx) * rx[j] + (kbz + kdz) * rz[j];
    }
  }
}

export class LapSim {
  readonly path: PathGrid; env: Envelope;
  /** Upper speed at each node from cornering alone, and the driven speed. */
  readonly vLim: Float64Array; readonly v: Float64Array;
  /** Optional speed cap per node (pit limiter, traffic). */
  cap: ArrayLike<number> | null = null;
  time = 0;
  private readonly v1: Float64Array; private readonly fwd: Uint8Array; private readonly bwd: Uint8Array; private start = 0;
  // Reverse-mode storage
  private readonly gv: Float64Array; private readonly gl: Float64Array; private readonly gk: Float64Array; private readonly gd: Float64Array; private readonly g1: Float64Array;
  constructor(path: PathGrid, env: Envelope) {
    this.path = path; this.env = env; const n = path.n, A = () => new Float64Array(n);
    this.vLim = A(); this.v = A(); this.v1 = A(); this.fwd = new Uint8Array(n); this.bwd = new Uint8Array(n); this.gv = A(); this.gl = A(); this.gk = A(); this.gd = A(); this.g1 = A();
  }
  /** Lateral grip left over (positive) or missing at speed^2 = u. */
  private margin(u: number, k: number, c: number, s: number, kv: number): number { const n = G * c + u * (kv - k * s); return envAt(this.env, this.env.lat, Math.sqrt(u), n) - Math.abs(u * k * c + G * s); }
  /** Highest speed at which the path can be held. */
  cornerSpeed(k: number, c: number, s: number, kv: number): number {
    const top = this.env.vMax * this.env.vMax; let b = top, fb = this.margin(b, k, c, s, kv); if (fb >= 0) return this.env.vMax;
    let a = 1, fa = this.margin(a, k, c, s, kv); if (fa <= 0) return 1;
    let side = 0;
    for (let q = 0; q < 40; q++) { // Illinois: bracketed secant
      const u = (a * fb - b * fa) / (fb - fa), f = this.margin(u, k, c, s, kv); if (Math.abs(f) < 1e-7 || b - a < 1e-7 * b) return Math.sqrt(u);
      if (f > 0) { a = u; fa = f; fb *= side === 1 ? 0.5 : 1; side = 1; } else { b = u; fb = f; fa *= side === 2 ? 0.5 : 1; side = 2; }
    }
    return Math.sqrt(a);
  }
  // From the last call of seg(): net tyre + drag acceleration, share of lateral grip in use, and how sharply the ellipse bends there (0 when the engine is the limit)
  private acc = 0; private use = 0; private bend = 0; private top = 1;
  /** Speed at the far end of segment i. dir 1: full throttle from node i. dir -1: speed at node i that full braking brings down to v at i + 1. */
  private seg(i: number, dir: 1 | -1, v: number, k: number, l3: number, dy: number): number {
    const P = this.path, E = this.env, j = i + 1 === P.n ? 0 : i + 1, c = 0.5 * (P.cosB[i] + P.cosB[j]), s = 0.5 * (P.sinB[i] + P.sinB[j]), kv = 0.5 * (P.kv[i] + P.kv[j]), u = v * v;
    let n = G * c + u * (kv - k * s); if (n < 0) n = 0; const ay = Math.abs(u * k * c + G * s), top = envAt(E, E.lat, v, n), x = Math.min(1, ay / top), r = gripLeft(dir > 0 ? E.leftDrive : E.leftBrake, x);
    const res = envV(E, E.drag, v) + E.roll * n + E.scrub * ay * x;
    const long = envAt(E, dir > 0 ? E.drive : E.brake, v, n), a = long * r, eng = dir > 0 ? envV(E, E.engine, v) : Infinity;
    this.acc = dir > 0 ? Math.min(a, eng) - res : a + res; this.use = x; this.top = top; this.bend = a < eng ? long : 0;
    const w = u + 2 * this.acc * l3 - 2 * dir * G * dy; return w > 1 ? Math.sqrt(w) : 1;
  }
  /** Runs one closed lap on the current path. Returns the lap time. */
  run(): number {
    const P = this.path, n = P.n, { vLim, v1, v, fwd, bwd } = this, { k, l, dy, cosB, sinB, kv } = P; let st = 0;
    for (let i = 0; i < n; i++) { let q = this.cornerSpeed(k[i], cosB[i], sinB[i], kv[i]); if (this.cap && this.cap[i] < q) q = this.cap[i]; vLim[i] = q; if (q < vLim[st]) st = i; }
    this.start = st; let vs = vLim[st];
    for (let lap = 0; lap < 6; lap++) {
      v1[st] = vs; fwd[st] = 0; let i = st;
      for (let q = 1; q < n; q++) { const j = i + 1 === n ? 0 : i + 1, l3 = Math.sqrt(l[i] * l[i] + dy[i] * dy[i]), w = this.seg(i, 1, v1[i], 0.5 * (k[i] + k[j]), l3, dy[i]); if (w < vLim[j]) { v1[j] = w; fwd[j] = 1; } else { v1[j] = vLim[j]; fwd[j] = 0; } i = j; }
      const w = this.seg(i, 1, v1[i], 0.5 * (k[i] + k[st]), Math.sqrt(l[i] * l[i] + dy[i] * dy[i]), dy[i]); if (w >= vs - 1e-3) break; vs = w; // power-limited all the way round: settle on the steady state
    }
    v[st] = v1[st]; bwd[st] = 0; let j = st;
    for (let q = 1; q < n; q++) { const i = j === 0 ? n - 1 : j - 1, l3 = Math.sqrt(l[i] * l[i] + dy[i] * dy[i]), w = this.seg(i, -1, v[j], 0.5 * (k[i] + k[j]), l3, dy[i]); if (w < v1[i]) { v[i] = w; bwd[i] = 1; } else { v[i] = v1[i]; bwd[i] = 0; } j = i; }
    let T = 0; for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1; T += (2 * Math.sqrt(l[i] * l[i] + dy[i] * dy[i])) / (v[i] + v[j]); }
    return (this.time = T);
  }
  /** d(lap time) / d(lateral offset of each node), for the lap just run. Reverse-mode differentiation through both passes. */
  gradient(out: Float64Array, J: Float64Array): void {
    const P = this.path, n = P.n, { v, v1, vLim, fwd, bwd, gv, gl, gk, gd, g1, start: st } = this, { k, l, dy, cosB, sinB, kv } = P; gv.fill(0); gl.fill(0); gk.fill(0); gd.fill(0); g1.fill(0);
    for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1, s = v[i] + v[j], l3 = Math.sqrt(l[i] * l[i] + dy[i] * dy[i]), f = (-2 * l3) / (s * s); gv[i] += f; gv[j] += f; gl[i] += 2 / s; }
    // gl holds d/d(3D length) until the end
    const back = (i: number, j: number, dir: 1 | -1, from: number, to: number, bar: number): number => { // returns bar of the input speed
      const km = 0.5 * (k[i] + k[j]), l3 = Math.sqrt(l[i] * l[i] + dy[i] * dy[i]); this.seg(i, dir, from, km, l3, dy[i]); const a = this.acc; if (to <= 1) return 0;
      const dv = 1e-4, dk = 1e-7, pv = (this.seg(i, dir, from + dv, km, l3, dy[i]) - this.seg(i, dir, from - dv, km, l3, dy[i])) / (2 * dv), pk = (this.seg(i, dir, from, km + dk, l3, dy[i]) - this.seg(i, dir, from, km - dk, l3, dy[i])) / (2 * dk);
      gk[i] += 0.5 * bar * pk; gk[j] += 0.5 * bar * pk; gl[i] += (bar * a) / to; gd[i] -= (bar * dir * G) / to; return bar * pv;
    };
    for (let q = 1, i = (st + 1) % n; q < n; q++) { const j = i + 1 === n ? 0 : i + 1; if (bwd[i]) gv[j] += back(i, j, -1, v[j], v[i], gv[i]); else g1[i] += gv[i]; i = j; }
    // The sweep above visits nodes in driving order, so every node has received its bar before it passes it on
    g1[st] += gv[st];
    for (let q = 1, j = st === 0 ? n - 1 : st - 1; q <= n; q++) {
      const i = j === 0 ? n - 1 : j - 1;
      if (j !== st && fwd[j]) g1[i] += back(i, j, 1, v1[i], v1[j], g1[j]);
      else if (g1[j] !== 0 && !(this.cap && vLim[j] === this.cap[j]) && vLim[j] < this.env.vMax && vLim[j] > 1) {
        const u = vLim[j] * vLim[j], du = 1e-3 * u, dk = 1e-7, mu = (this.margin(u + du, k[j], cosB[j], sinB[j], kv[j]) - this.margin(u - du, k[j], cosB[j], sinB[j], kv[j])) / (2 * du), mk = (this.margin(u, k[j] + dk, cosB[j], sinB[j], kv[j]) - this.margin(u, k[j] - dk, cosB[j], sinB[j], kv[j])) / (2 * dk);
        if (mu < -1e-9) gk[j] += (g1[j] * (-mk / mu)) / (2 * vLim[j]);
      }
      j = i;
    }
    // Chain rule to the offsets
    const { px, pz, rx, rz, slope } = P; P.jacobian(J); out.fill(0);
    for (let i = 0; i < n; i++) {
      const h = i === 0 ? n - 1 : i - 1, j = i + 1 === n ? 0 : i + 1, l3 = Math.sqrt(l[i] * l[i] + dy[i] * dy[i]), bl = gl[i] / l3, bd = bl * dy[i] + gd[i], tx = bl * (px[j] - px[i]), tz = bl * (pz[j] - pz[i]);
      out[h] += gk[i] * J[3 * i]; out[i] += gk[i] * J[3 * i + 1] - tx * rx[i] - tz * rz[i] + bd * slope[i]; out[j] += gk[i] * J[3 * i + 2] + tx * rx[j] + tz * rz[j] - bd * slope[j];
    }
  }

  /**
   * First-order model of the three limits around the lap just run, in terms of w = v^2:
   *   corner: w[i] <= lim[i] + limK[i] dk[i];  drive: w[i+1] <= F[i] + Fw dw[i] + Fk dk + Fl dl + Fy ddy;  brake: w[i] <= B[i] + Bw dw[i+1] + ...
   * Slopes are secants over a small step, which behave better than tangents near the edge of the friction ellipse.
   */
  linearise(o: Linearised): void {
    const P = this.path, n = P.n, { v, vLim } = this, { k, l, dy, cosB, sinB, kv } = P;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1, u = vLim[i] * vLim[i]; o.lim[i] = u; o.limK[i] = 0;
      if (!(this.cap && vLim[i] === this.cap[i]) && vLim[i] < this.env.vMax && vLim[i] > 1) { const du = 1e-3 * u, dk = 1e-7, mu = (this.margin(u + du, k[i], cosB[i], sinB[i], kv[i]) - this.margin(u - du, k[i], cosB[i], sinB[i], kv[i])) / (2 * du), mk = (this.margin(u, k[i] + dk, cosB[i], sinB[i], kv[i]) - this.margin(u, k[i] - dk, cosB[i], sinB[i], kv[i])) / (2 * dk); if (mu < -1e-9) o.limK[i] = -mk / mu; }
      const km = 0.5 * (k[i] + k[j]), l3 = Math.sqrt(l[i] * l[i] + dy[i] * dy[i]);
      for (const dir of [1, -1] as const) {
        const f = dir > 0 ? v[i] : v[j], h = 1e-3 * f, hk = 1e-3 * Math.abs(km) + 1e-7, to = this.seg(i, dir, f, km, l3, dy[i]), a = this.acc, up = this.seg(i, dir, f + h, km, l3, dy[i]), dn = this.seg(i, dir, f - h, km, l3, dy[i]), ku = this.seg(i, dir, f, km + hk, l3, dy[i]), kd = this.seg(i, dir, f, km - hk, l3, dy[i]);
        this.seg(i, dir, f, km, l3, dy[i]); const X = dir > 0 ? o.F : o.B, q = 5 * i, ex = dir > 0 ? this.env.expDrive : this.env.expBrake, x = Math.max(0.05, this.use), m = 2 * i + (dir > 0 ? 0 : 1);
        o.bend[m] = 2 * l3 * this.bend * (ex - 1) * x ** (ex - 2) * Math.max(0.03, 1 - x ** ex) ** (1 / ex - 2); o.useW[m] = Math.abs(km) / this.top; o.useK[m] = (Math.sign(km) * f * f) / this.top; X[q] = to * to; X[q + 1] = (up * up - dn * dn) / (4 * f * h); X[q + 2] = (ku * ku - kd * kd) / (2 * hk); X[q + 3] = 2 * a; X[q + 4] = -2 * dir * G;
      }
    }
  }
}
/** `bend`, `useW`, `useK` (drive, brake per segment): second derivative of the limit with respect to the share of lateral grip in use, and that share's slopes by w and by curvature. Per segment five numbers each for drive (F) and brake (B): value, slope by w at the known end, by curvature, by 3D length, by climb. */
export class Linearised { readonly lim: Float64Array; readonly limK: Float64Array; readonly F: Float64Array; readonly B: Float64Array; readonly bend: Float64Array; readonly useW: Float64Array; readonly useK: Float64Array; constructor(n: number) { this.bend = new Float64Array(2 * n); this.useW = new Float64Array(2 * n); this.useK = new Float64Array(2 * n); this.lim = new Float64Array(n); this.limK = new Float64Array(n); this.F = new Float64Array(5 * n); this.B = new Float64Array(5 * n); } }
