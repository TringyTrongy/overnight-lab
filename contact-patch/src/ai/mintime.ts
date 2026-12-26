// Minimum lap time by sequential convex programming.
// The unknowns are the path AND the speed along it. Around the current lap every limit (cornering, driving, braking) is replaced by its
// tangent, which gives a sparse convex problem that an interior point method solves exactly. The new path is then judged by the real lap
// simulator and kept only when it is faster. Treating speed as an unknown is what makes this converge: the lap time alone has a kink
// wherever the slowest point of a corner or a braking point moves.
import { CyclicBand } from './banded';
import { Linearised, type LapSim } from './lapsim';

const W = 7; // each row touches up to seven consecutive unknowns: offset and speed of nodes i-1, i, i+1 and the offset of i+2

/** min 1/2 x'Hx + g'x  with  Cx <= b  and  lo <= x <= hi, for rows that touch W consecutive entries of a cyclic x. Mehrotra predictor-corrector. */
export class RowQP {
  readonly N: number; /** Rows in use, at most the number given to the constructor. */ M: number; readonly C: Float64Array; readonly at: Int32Array; readonly b: Float64Array; readonly H: CyclicBand; readonly g: Float64Array; readonly lo: Float64Array; readonly hi: Float64Array; readonly x: Float64Array;
  private readonly K: CyclicBand; private readonly s: Float64Array; /** Multipliers of the rows. */ readonly y: Float64Array; private readonly ds: Float64Array; private readonly dy: Float64Array; private readonly rp: Float64Array;
  private readonly zl: Float64Array; private readonly zu: Float64Array; private readonly cl: Float64Array; private readonly cu: Float64Array; private readonly rd: Float64Array; private readonly dx: Float64Array; private readonly ex: Float64Array;
  constructor(N: number, M: number) {
    this.N = N; this.M = M; const A = (k: number) => new Float64Array(k); this.C = A(M * W); this.at = new Int32Array(M); this.b = A(M); this.H = new CyclicBand(N, W - 1); this.K = new CyclicBand(N, W - 1);
    this.g = A(N); this.lo = A(N); this.hi = A(N); this.x = A(N); this.s = A(M); this.y = A(M); this.ds = A(M); this.dy = A(M); this.rp = A(M); this.zl = A(N); this.zu = A(N); this.cl = A(N); this.cu = A(N); this.rd = A(N); this.dx = A(N); this.ex = A(N);
  }
  // Rows are unrolled: these three are most of the running time. Entry 1 (speed of node i-1) is always zero.
  private row(r: number, x: Float64Array): number { const { C, N } = this, q = r * W, i = this.at[r]; if (i + W <= N) return C[q] * x[i] + C[q + 2] * x[i + 2] + C[q + 3] * x[i + 3] + C[q + 4] * x[i + 4] + C[q + 5] * x[i + 5] + C[q + 6] * x[i + 6]; let t = 0; for (let c = 0; c < W; c++) t += C[q + c] * x[(i + c) % N]; return t; }
  private addT(r: number, f: number, o: Float64Array): void { const { C, N } = this, q = r * W, i = this.at[r]; if (i + W <= N) { o[i] += C[q] * f; o[i + 2] += C[q + 2] * f; o[i + 3] += C[q + 3] * f; o[i + 4] += C[q + 4] * f; o[i + 5] += C[q + 5] * f; o[i + 6] += C[q + 6] * f; } else for (let c = 0; c < W; c++) o[(i + c) % N] += C[q + c] * f; }
  private addTo(K: CyclicBand, i: number, q: number, f: number): void {
    const { C, N } = this, a = K.a, c0 = C[q], c2 = C[q + 2], c3 = C[q + 3], c4 = C[q + 4], c5 = C[q + 5], c6 = C[q + 6]; let o = i * W;
    if (i + W > N) { for (let r = 0; r < W; r++) { const c = C[q + r] * f; o = ((i + r) % N) * W; for (let s = r; s < W; s++) a[o + s - r] += c * C[q + s]; } return; }
    let c = c0 * f; a[o] += c * c0; a[o + 2] += c * c2; a[o + 3] += c * c3; a[o + 4] += c * c4; a[o + 5] += c * c5; a[o + 6] += c * c6; o += 2 * W;
    c = c2 * f; a[o] += c * c2; a[o + 1] += c * c3; a[o + 2] += c * c4; a[o + 3] += c * c5; a[o + 4] += c * c6; o += W;
    c = c3 * f; a[o] += c * c3; a[o + 1] += c * c4; a[o + 2] += c * c5; a[o + 3] += c * c6; o += W;
    c = c4 * f; a[o] += c * c4; a[o + 1] += c * c5; a[o + 2] += c * c6; o += W; c = c5 * f; a[o] += c * c5; a[o + 1] += c * c6; o += W; a[o] += c6 * c6 * f;
  }
  /** Solves from x = 0. Returns iterations used. */
  solve(tol: number, maxIter = 40): number {
    const { N, M, C, at, b, H, K, g, lo, hi, x, s, y, ds, dy, rp, zl, zu, cl, cu, rd, dx, ex } = this, tot = M + 2 * N; let gs = 1e-300; for (let i = 0; i < N; i++) gs = Math.max(gs, Math.abs(g[i]));
    const y0 = gs * 0.1;
    for (let i = 0; i < N; i++) { const w = hi[i] - lo[i]; x[i] = Math.min(hi[i] - 0.05 * w, Math.max(lo[i] + 0.05 * w, 0)); zl[i] = zu[i] = y0; }
    for (let r = 0; r < M; r++) { s[r] = Math.max(0.02, b[r] - this.row(r, x)); y[r] = y0; }
    let it = 0;
    for (; it < maxIter; it++) {
      H.mul(x, rd); let mu = 0, pr = 0; for (let i = 0; i < N; i++) { rd[i] += g[i] - zl[i] + zu[i]; mu += (x[i] - lo[i]) * zl[i] + (hi[i] - x[i]) * zu[i]; }
      for (let r = 0; r < M; r++) { this.addT(r, y[r], rd); rp[r] = this.row(r, x) + s[r] - b[r]; pr = Math.max(pr, Math.abs(rp[r])); mu += s[r] * y[r]; }
      mu /= tot; if (mu * tot < tol && pr < 1e-5) break;
      for (let i = 0; i < N; i++) ex[i] = zl[i] / (x[i] - lo[i]) + zu[i] / (hi[i] - x[i]);
      K.a.set(H.a); for (let r = 0; r < M; r++) this.addTo(K, at[r], r * W, y[r] / s[r]); K.factor(ex);
      const step = (corr: number): void => { // ds, dy, cl, cu hold second-order terms when corr > 0
        for (let i = 0; i < N; i++) dx[i] = -rd[i] - zl[i] + zu[i] + (corr >= 0 ? (corr - cl[i]) / (x[i] - lo[i]) - (corr - cu[i]) / (hi[i] - x[i]) : 0);
        for (let r = 0; r < M; r++) { const c = corr >= 0 ? corr - ds[r] * dy[r] : 0, t = (c - s[r] * y[r] + y[r] * rp[r]) / s[r]; this.addT(r, -t, dx); }
        K.solve(dx);
      };
      step(-1); let ap = 1, ad = 1;
      for (let i = 0; i < N; i++) { const sl = x[i] - lo[i], su = hi[i] - x[i], d = dx[i], a = -zl[i] - (zl[i] / sl) * d, c = -zu[i] + (zu[i] / su) * d; if (d < 0) ap = Math.min(ap, -sl / d); else if (d > 0) ap = Math.min(ap, su / d); if (a < 0) ad = Math.min(ad, -zl[i] / a); if (c < 0) ad = Math.min(ad, -zu[i] / c); cl[i] = a; cu[i] = c; }
      for (let r = 0; r < M; r++) { ds[r] = -rp[r] - this.row(r, dx); dy[r] = -y[r] - (y[r] / s[r]) * ds[r]; if (ds[r] < 0) ap = Math.min(ap, -s[r] / ds[r]); if (dy[r] < 0) ad = Math.min(ad, -y[r] / dy[r]); }
      let ma = 0; for (let i = 0; i < N; i++) ma += (x[i] - lo[i] + ap * dx[i]) * (zl[i] + ad * cl[i]) + (hi[i] - x[i] - ap * dx[i]) * (zu[i] + ad * cu[i]); for (let r = 0; r < M; r++) ma += (s[r] + ap * ds[r]) * (y[r] + ad * dy[r]); ma /= tot;
      const sig = (ma / mu) ** 3 * mu; for (let i = 0; i < N; i++) { cl[i] *= dx[i]; cu[i] *= -dx[i]; } step(sig);
      ap = ad = 1 / 0.99;
      for (let i = 0; i < N; i++) { const sl = x[i] - lo[i], su = hi[i] - x[i], d = dx[i], a = (sig - cl[i]) / sl - zl[i] - (zl[i] / sl) * d, c = (sig - cu[i]) / su - zu[i] + (zu[i] / su) * d; if (d < 0) ap = Math.min(ap, -sl / d); else if (d > 0) ap = Math.min(ap, su / d); if (a < 0) ad = Math.min(ad, -zl[i] / a); if (c < 0) ad = Math.min(ad, -zu[i] / c); cl[i] = a; cu[i] = c; }
      for (let r = 0; r < M; r++) { const so = ds[r] * dy[r], d = -rp[r] - this.row(r, dx), e = (sig - so) / s[r] - y[r] - (y[r] / s[r]) * d; ds[r] = d; dy[r] = e; if (d < 0) ap = Math.min(ap, -s[r] / d); if (e < 0) ad = Math.min(ad, -y[r] / e); }
      ap *= 0.99; ad *= 0.99; for (let i = 0; i < N; i++) { x[i] += ap * dx[i]; zl[i] += ad * cl[i]; zu[i] += ad * cu[i]; } for (let r = 0; r < M; r++) { s[r] += ap * ds[r]; y[r] += ad * dy[r]; }
    }
    return it;
  }
}

export interface MinTimeOptions {
  lo: Float64Array; hi: Float64Array;
  /** Weight on the square of curvature change along the lap. */
  smooth: number; maxIter: number;
  /** Stop when the model promises less than this many seconds. */
  tol: number;
  /** Starting stiffness of the trust region: high when `e` is already close. Default 200. */
  stiff?: number;
  onStep: (i: number, T: number) => void;
}
const D2 = [1, 0, -2, 0, 1];
/** Improves the path `e` in place. Lap time never rises from one step to the next. Returns the lap time. */
export function minimiseTime(sim: LapSim, e: Float64Array, o: MinTimeOptions): number {
  const P = sim.path, n = P.n, h = P.ds, J = new Float64Array(3 * n), L = new Linearised(n), Q = new RowQP(2 * n, 3 * n), trial = new Float64Array(n), row = new Float64Array(W), { smooth } = o;
  const rough = () => { let r = 0; for (let i = 0; i < n; i++) { const q = P.k[i + 1 === n ? 0 : i + 1] - P.k[i]; r += q * q; } return (smooth * r) / h; };
  P.set(e); let T = sim.run(), R = rough(), stiff = o.stiff ?? 200, small = 0; const reach = 2, lam = new Float64Array(3 * n), id = new Int32Array(3 * n);
  for (let it = 0; it < o.maxIter; it++) {
    P.jacobian(J); sim.linearise(L); const { H, g, lo, hi, C, at, b, x } = Q, { k, l, dy, px, pz, rx, rz, slope } = P, { v } = sim; H.a.fill(0); g.fill(0); C.fill(0); let M = 0;
    for (let i = 0; i < n; i++) {
      const p = i === 0 ? n - 1 : i - 1, j = i + 1 === n ? 0 : i + 1, m = j + 1 === n ? 0 : j + 1, w = v[i] * v[i], wj = v[j] * v[j], l3 = Math.sqrt(l[i] * l[i] + dy[i] * dy[i]), lp = Math.sqrt(l[p] * l[p] + dy[p] * dy[p]);
      // Time: half of each neighbouring segment at this node's speed. Unknown speeds are relative: w (1 + z)
      const share = (0.5 * (l3 + lp)) / v[i]; g[2 * i + 1] -= 0.5 * share; H.a[(2 * i + 1) * W] += 0.75 * share; lo[2 * i + 1] = -0.5; hi[2 * i + 1] = 0.8;
      lo[2 * i] = Math.min(-1e-6, Math.max(-reach, o.lo[i] - e[i])); hi[2 * i] = Math.max(1e-6, Math.min(reach, o.hi[i] - e[i]));
      // Length and climb of segment i by the offsets at its ends
      const ux = (px[j] - px[i]) / l3, uz = (pz[j] - pz[i]) / l3, uy = dy[i] / l3, la = -ux * rx[i] - uz * rz[i] + uy * slope[i], lb = ux * rx[j] + uz * rz[j] - uy * slope[j], inv = 0.5 * (1 / v[i] + 1 / v[j]); g[2 * i] += la * inv; g[2 * j] += lb * inv;
      // Smoothness of curvature, plus a trace of stiffness so straights stay determined
      const dk = k[j] - k[i], c = (2 * smooth) / h; row.fill(0); row[0] = -J[3 * i]; row[2] = J[3 * j] - J[3 * i + 1]; row[4] = J[3 * j + 1] - J[3 * i + 2]; row[6] = J[3 * j + 2]; H.addRow(2 * p, row, 7, c); g[2 * p] += c * dk * row[0]; g[2 * i] += c * dk * row[2]; g[2 * j] += c * dk * row[4]; g[2 * m] += c * dk * row[6];
      H.addRow(2 * p, D2, 5, stiff / (h * h * h)); H.a[2 * i * W] += (1e-6 + 1e-7 * stiff) * h;
      // Corner speed
      let q = M * W; if (L.lim[i] < 2.5 * w) { at[M] = 2 * p; b[M] = L.lim[i] / w - 1; id[M++] = 3 * i; const lk = L.limK[i] / w; C[q] = -lk * J[3 * i]; C[q + 2] = -lk * J[3 * i + 1]; C[q + 4] = -lk * J[3 * i + 2]; C[q + 3] = 1; }
      // Driving (speed at j from i) and braking (speed at i from j)
      for (let d = 0; d < 2; d++) {
        const X = d === 0 ? L.F : L.B, t = 5 * i, z = d === 0 ? wj : w, from = d === 0 ? w : wj, r = 3 * i + 1 + d, f = (0.5 * X[t + 2]) / z; q = M * W; at[M] = 2 * p; b[M] = X[t] / z - 1; id[M++] = r;
        C[q] = -f * J[3 * i]; C[q + 2] = -f * (J[3 * i + 1] + J[3 * j]) - (X[t + 3] * la + X[t + 4] * slope[i]) / z; C[q + 4] = -f * (J[3 * i + 2] + J[3 * j + 1]) - (X[t + 3] * lb - X[t + 4] * slope[j]) / z; C[q + 6] = -f * J[3 * j + 2];
        const bend = (lam[r] * L.bend[2 * i + d]) / z; if (bend > 0) { const uw = L.useW[2 * i + d] * from, uk = 0.5 * L.useK[2 * i + d]; row.fill(0); row[0] = uk * J[3 * i]; row[2] = uk * (J[3 * i + 1] + J[3 * j]); row[4] = uk * (J[3 * i + 2] + J[3 * j + 1]); row[6] = uk * J[3 * j + 2]; row[d === 0 ? 3 : 5] = uw; H.addRow(2 * p, row, 7, bend); }
        C[q + (d === 0 ? 5 : 3)] = 1; C[q + (d === 0 ? 3 : 5)] = (-X[t + 1] * from) / z;
      }
    }
    Q.M = M; Q.solve(0.05 * o.tol, 30);
    let gain = 0; const y = tmp(2 * n); H.mul(x, y); for (let i = 0; i < 2 * n; i++) gain -= x[i] * (g[i] + 0.5 * y[i]);
    for (let i = 0; i < n; i++) trial[i] = Math.min(o.hi[i], Math.max(o.lo[i], e[i] + x[2 * i]));
    P.set(trial); const T2 = sim.run(), R2 = rough(), real = T + R - T2 - R2;
    if (real > 0 && T2 <= T) { e.set(trial); T = T2; R = R2; o.onStep(it, T); lam.fill(0); for (let r = 0; r < M; r++) lam[id[r]] = Q.y[r]; if (real > 0.6 * gain) stiff = Math.max(0.05, stiff * 0.25); else if (real < 0.25 * gain) stiff *= 2.5; small = real < o.tol ? small + 1 : 0; }
    else { P.set(e); sim.run(); stiff *= 6; if (stiff > 1e7) break; }
    if (gain < o.tol || small >= 2) break;
  }
  P.set(e); return sim.run();
}
let buf = new Float64Array(0); const tmp = (n: number) => (buf.length === n ? buf : (buf = new Float64Array(n)));
