// Linear algebra for closed loops: symmetric positive definite matrices where each node touches only its near neighbours, wrapping round the lap.

/** Cyclic banded Cholesky. The matrix is given as rows of its upper cyclic band: A[i * (p + 1) + d] = H(i, i + d mod n), d = 0..p. */
export class CyclicBand {
  readonly n: number; readonly p: number; readonly a: Float64Array;
  private readonly L: Float64Array; private readonly W: Float64Array; private readonly S: Float64Array; private readonly m: number;
  constructor(n: number, p: number) { if (n < 4 * p + 2) throw new Error('Loop too short'); this.n = n; this.p = p; this.m = n - p; this.a = new Float64Array(n * (p + 1)); this.L = new Float64Array(n * (p + 1)); this.W = new Float64Array(this.m * p); this.S = new Float64Array(p * p); }
  /** Factors a + diag(extra). */
  factor(extra?: Float64Array): void {
    const { n, p, m, a, L, W, S } = this, w = p + 1; // L[i*w + d] = L(i, i - d)
    for (let i = 0; i < m; i++) { const io = i * w; for (let d = i < p ? i : p; d >= 0; d--) {
      const j = i - d, jo = j * w; let s = a[jo + d]; const m2 = p - d < j ? p - d : j;
      for (let t = 1; t <= m2; t++) s -= L[io + d + t] * L[jo + t];
      if (d > 0) L[io + d] = s / L[jo]; else { if (extra) s += extra[i]; if (!(s > 0)) throw new Error('Matrix is not positive definite'); L[io] = Math.sqrt(s); }
    } }
    // Border: the last p nodes, coupled to both ends of the band
    W.fill(0); for (let c = 0; c < p; c++) { const j = m + c; for (let d = 1; d <= p; d++) { const i = j - d; if (i < m) W[i * p + c] += a[i * w + d]; const k = j + d - n; if (k >= 0) W[k * p + c] += a[j * w + d]; } }
    S.fill(0);
    for (let i = 0; i < m; i++) { const io = i * w, o = i * p, q = i < p ? i : p; for (let d = 1; d <= q; d++) { const f = L[io + d], u = o - d * p; if (f !== 0) for (let c = 0; c < p; c++) W[o + c] -= f * W[u + c]; } const inv = 1 / L[io]; for (let c = 0; c < p; c++) W[o + c] *= inv; for (let r = 0; r < p; r++) { const f = W[o + r]; for (let c = 0; c <= r; c++) S[r * p + c] -= f * W[o + c]; } }
    for (let r = 0; r < p; r++) for (let c = 0; c <= r; c++) { let s = S[r * p + c] + a[(m + c) * w + r - c]; if (r === c && extra) s += extra[m + r]; for (let q = 0; q < c; q++) s -= S[r * p + q] * S[c * p + q]; if (r === c) { if (!(s > 0)) throw new Error('Matrix is not positive definite'); S[r * p + r] = Math.sqrt(s); } else S[r * p + c] = s / S[c * p + c]; }
  }
  /** Solves in place. */
  solve(x: Float64Array): void {
    const { p, m, L, W, S } = this, w = p + 1;
    for (let i = 0; i < m; i++) { let s = x[i]; for (let d = 1; d <= p && d <= i; d++) s -= L[i * w + d] * x[i - d]; x[i] = s / L[i * w]; }
    for (let r = 0; r < p; r++) { let s = x[m + r]; for (let i = 0; i < m; i++) s -= W[i * p + r] * x[i]; for (let q = 0; q < r; q++) s -= S[r * p + q] * x[m + q]; x[m + r] = s / S[r * p + r]; }
    for (let r = p - 1; r >= 0; r--) { let s = x[m + r]; for (let q = r + 1; q < p; q++) s -= S[q * p + r] * x[m + q]; x[m + r] = s / S[r * p + r]; }
    for (let i = m - 1; i >= 0; i--) { let s = x[i]; for (let r = 0; r < p; r++) s -= W[i * p + r] * x[m + r]; for (let d = 1; d <= p && i + d < m; d++) s -= L[(i + d) * w + d] * x[i + d]; x[i] = s / L[i * w]; }
  }
  /** y = a x */
  mul(x: Float64Array, y: Float64Array): void { const { n, p, a } = this, w = p + 1; y.fill(0); for (let i = 0; i < n; i++) { y[i] += a[i * w] * x[i]; for (let d = 1; d <= p; d++) { const j = i + d < n ? i + d : i + d - n, h = a[i * w + d]; y[i] += h * x[j]; y[j] += h * x[i]; } } }
  /** Adds weight * r r^T where r has the coefficients c on nodes i, i + 1, ... */
  addRow(i: number, c: ArrayLike<number>, count: number, weight: number): void { const { n, p, a } = this, w = p + 1; for (let r = 0; r < count; r++) { const q = i + r < n ? i + r : i + r - n; for (let s = r; s < count; s++) a[q * w + s - r] += weight * c[r] * c[s]; } }
}

/** min 1/2 x'Hx + g'x with lo <= x <= hi, by a primal-dual interior point method (Mehrotra). x is overwritten; it needs no good start. Returns iterations used. */
export class BoxQP {
  private readonly zl: Float64Array; private readonly zu: Float64Array; private readonly dx: Float64Array; private readonly rd: Float64Array; private readonly ex: Float64Array; private readonly rhs: Float64Array; private readonly cl: Float64Array; private readonly cu: Float64Array;
  constructor(n: number) { const A = () => new Float64Array(n); this.zl = A(); this.zu = A(); this.dx = A(); this.rd = A(); this.ex = A(); this.rhs = A(); this.cl = A(); this.cu = A(); }
  solve(H: CyclicBand, g: Float64Array, lo: Float64Array, hi: Float64Array, x: Float64Array, tol = 1e-6, maxIter = 40): number {
    const n = H.n, { zl, zu, dx, rd, ex, rhs, cl, cu } = this; let gs = 1e-300;
    for (let i = 0; i < n; i++) { const w = hi[i] - lo[i]; x[i] = Math.min(hi[i] - 0.1 * w, Math.max(lo[i] + 0.1 * w, x[i])); }
    H.mul(x, rd); for (let i = 0; i < n; i++) gs = Math.max(gs, Math.abs(g[i]), Math.abs(rd[i])); zl.fill(gs); zu.fill(gs);
    let it = 0;
    for (; it < maxIter; it++) {
      H.mul(x, rd); let mu = 0, res = 0; for (let i = 0; i < n; i++) { rd[i] += g[i] - zl[i] + zu[i]; res = Math.max(res, Math.abs(rd[i])); mu += (x[i] - lo[i]) * zl[i] + (hi[i] - x[i]) * zu[i]; } mu /= 2 * n;
      if (mu < tol * gs && res < 1e-3 * gs) break;
      for (let i = 0; i < n; i++) ex[i] = zl[i] / (x[i] - lo[i]) + zu[i] / (hi[i] - x[i]);
      H.factor(ex);
      // Predictor, then corrector with the centring it suggests
      for (let i = 0; i < n; i++) dx[i] = -rd[i] - zl[i] + zu[i]; H.solve(dx);
      let ap = 1, ad = 1;
      for (let i = 0; i < n; i++) { const sl = x[i] - lo[i], su = hi[i] - x[i], d = dx[i], a = -zl[i] - (zl[i] / sl) * d, b = -zu[i] + (zu[i] / su) * d; if (d < 0) ap = Math.min(ap, -sl / d); else if (d > 0) ap = Math.min(ap, su / d); if (a < 0) ad = Math.min(ad, -zl[i] / a); if (b < 0) ad = Math.min(ad, -zu[i] / b); cl[i] = a; cu[i] = b; }
      let ma = 0; for (let i = 0; i < n; i++) ma += (x[i] - lo[i] + ap * dx[i]) * (zl[i] + ad * cl[i]) + (hi[i] - x[i] - ap * dx[i]) * (zu[i] + ad * cu[i]); ma /= 2 * n; const sig = (ma / mu) ** 3 * mu;
      for (let i = 0; i < n; i++) { const sl = x[i] - lo[i], su = hi[i] - x[i], d = dx[i]; cl[i] = (sig - d * cl[i]) / sl; cu[i] = (sig + d * cu[i]) / su; rhs[i] = -rd[i] - zl[i] + cl[i] + zu[i] - cu[i]; }
      H.solve(rhs); ap = 1 / 0.995; ad = ap;
      for (let i = 0; i < n; i++) { const sl = x[i] - lo[i], su = hi[i] - x[i], d = rhs[i], a = cl[i] - zl[i] - (zl[i] / sl) * d, b = cu[i] - zu[i] + (zu[i] / su) * d; if (d < 0) ap = Math.min(ap, -sl / d); else if (d > 0) ap = Math.min(ap, su / d); if (a < 0) ad = Math.min(ad, -zl[i] / a); if (b < 0) ad = Math.min(ad, -zu[i] / b); cl[i] = a; cu[i] = b; }
      ap *= 0.995; ad *= 0.995; for (let i = 0; i < n; i++) { x[i] += ap * rhs[i]; zl[i] += ad * cl[i]; zu[i] += ad * cu[i]; }
    }
    return it;
  }
}
