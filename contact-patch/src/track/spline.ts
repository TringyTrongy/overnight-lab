/** Periodic interpolation through knots t[0..n-1] with period T (t[n] = t[0] + T). */
export interface Curve { at(t: number): number; d(t: number): number; d2(t: number): number }

/** Periodic cubic Hermite from values and slopes. Evaluating allocates nothing; the last interval is remembered, so walking along the curve is cheap. */
function hermite(t: Float64Array, T: number, y: ArrayLike<number>, m: Float64Array): Curve {
  const n = t.length, B = new Float64Array(n), C = new Float64Array(n);
  for (let i = 0; i < n; i++) { const h = (i === n - 1 ? t[0] + T : t[i + 1]) - t[i], j = (i + 1) % n, d = (y[j] - y[i]) / h; C[i] = (3 * d - 2 * m[i] - m[j]) / h; B[i] = (m[i] + m[j] - 2 * d) / (h * h); }
  let k = 0, u = 0;
  const find = (x: number) => {
    x -= Math.floor((x - t[0]) / T) * T; if (x < t[k] || (k < n - 1 && x >= t[k + 1])) { if (k < n - 1 && x >= t[k + 1] && (k + 2 === n || x < t[k + 2])) k++; else { let hi = n; k = 0; while (hi - k > 1) { const q = (k + hi) >> 1; if (t[q] <= x) k = q; else hi = q; } } }
    u = x - t[k];
  };
  return {
    at: x => { find(x); return y[k] + u * (m[k] + u * (C[k] + u * B[k])); },
    d: x => { find(x); return m[k] + u * (2 * C[k] + 3 * u * B[k]); },
    d2: x => { find(x); return 2 * C[k] + 6 * u * B[k]; },
  };
}
/** C2 periodic cubic spline (continuous curvature). */
export function periodicSpline(t: Float64Array, T: number, y: ArrayLike<number>): Curve {
  const n = t.length, h = new Float64Array(n); for (let i = 0; i < n; i++) h[i] = (i === n - 1 ? t[0] + T : t[i + 1]) - t[i];
  // Slopes m: lambda_i m_{i-1} + 2 m_i + mu_i m_{i+1} = rhs (cyclic tridiagonal, Sherman-Morrison)
  const a = new Float64Array(n), b = new Float64Array(n).fill(2), c = new Float64Array(n), r = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n, la = h[i] / (h[p] + h[i]), mu = 1 - la;
    a[i] = la; c[i] = mu; r[i] = 3 * (la * (y[i] - y[p]) / h[p] + mu * (y[q] - y[i]) / h[i]);
  }
  const alpha = c[n - 1], beta = a[0], gamma = -b[0]; b[0] -= gamma; b[n - 1] -= (alpha * beta) / gamma;
  const solve = (rhs: Float64Array) => {
    const cp = new Float64Array(n), x = new Float64Array(n); let bt = b[0]; x[0] = rhs[0] / bt;
    for (let i = 1; i < n; i++) { cp[i] = c[i - 1] / bt; bt = b[i] - a[i] * cp[i]; x[i] = (rhs[i] - a[i] * x[i - 1]) / bt; }
    for (let i = n - 2; i >= 0; i--) x[i] -= cp[i + 1] * x[i + 1];
    return x;
  };
  const u = new Float64Array(n); u[0] = gamma; u[n - 1] = alpha;
  const x = solve(r), z = solve(u), f = (x[0] + (beta * x[n - 1]) / gamma) / (1 + z[0] + (beta * z[n - 1]) / gamma);
  for (let i = 0; i < n; i++) x[i] -= f * z[i];
  return hermite(t, T, y, x);
}
/** Shape-preserving periodic cubic (no overshoot): for widths and banking. */
export function periodicPchip(t: Float64Array, T: number, y: ArrayLike<number>): Curve {
  const n = t.length, h = new Float64Array(n), d = new Float64Array(n), m = new Float64Array(n);
  for (let i = 0; i < n; i++) { h[i] = (i === n - 1 ? t[0] + T : t[i + 1]) - t[i]; d[i] = (y[(i + 1) % n] - y[i]) / h[i]; }
  for (let i = 0; i < n; i++) { const p = (i + n - 1) % n; if (d[p] * d[i] <= 0) m[i] = 0; else { const w1 = 2 * h[i] + h[p], w2 = h[i] + 2 * h[p]; m[i] = (w1 + w2) / (w1 / d[p] + w2 / d[i]); } }
  return hermite(t, T, y, m);
}
