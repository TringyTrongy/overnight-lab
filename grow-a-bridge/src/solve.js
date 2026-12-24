// How a sheet of springy material bends under a load, solved on a grid of square cells.
// Each cell has its own stiffness. Node (i, j) is column i, row j, with row 0 at the top;
// every node can move sideways (even slots) and down (odd slots).

const NU = 0.3;
// the stiffness of one square cell with unit stiffness, corners in the order: top left, top right, bottom right, bottom left
export const KE = (() => {
  const k = [1 / 2 - NU / 6, 1 / 8 + NU / 8, -1 / 4 - NU / 12, -1 / 8 + (3 * NU) / 8, -1 / 4 + NU / 12, -1 / 8 - NU / 8, NU / 6, 1 / 8 - (3 * NU) / 8], o = [[0, 1, 2, 3, 4, 5, 6, 7], [1, 0, 7, 6, 5, 4, 3, 2], [2, 7, 0, 5, 6, 3, 4, 1], [3, 6, 5, 0, 7, 2, 1, 4], [4, 5, 6, 7, 0, 1, 2, 3], [5, 4, 3, 2, 1, 0, 7, 6], [6, 3, 4, 1, 2, 7, 0, 5], [7, 2, 1, 4, 3, 6, 5, 0]];
  return Float64Array.from(o.flat().map((i) => k[i] / (1 - NU * NU)));
})();

// A stack of grids, each half as fine as the one above. Rough errors are smoothed on the fine
// grids and broad ones on the coarse grids, so a solve takes a handful of rounds at any size.
export class Solver {
  constructor(nx, ny, held, deep = 4) {
    this.nx = nx; this.ny = ny; this.grids = []; let h = held;
    for (let l = 0; l < deep; l++) {
      const n = 2 * (nx + 1) * (ny + 1); this.grids.push({ nx, ny, n, held: h, E: new Float64Array(nx * ny), D: new Float64Array(n), x: new Float64Array(n), b: new Float64Array(n), r: new Float64Array(n) });
      if (l === deep - 1 || nx % 2 || ny % 2 || nx < 8 || ny < 8) break;
      const mx = nx / 2, my = ny / 2, c = new Uint8Array(2 * (mx + 1) * (my + 1)); for (let i = 0; i <= mx; i++) for (let j = 0; j <= my; j++) for (let d = 0; d < 2; d++) c[2 * (i * (my + 1) + j) + d] = h[2 * (2 * i * (ny + 1) + 2 * j) + d];
      nx = mx; ny = my; h = c;
    }
    const g = this.grids[0]; this.p = new Float64Array(g.n); this.z = new Float64Array(g.n); this.q = new Float64Array(g.n); this.res = new Float64Array(g.n);
  }
  stiffness(E) {
    this.grids[0].E.set(E);
    for (let l = 0; l < this.grids.length; l++) {
      const g = this.grids[l]; if (l) { const f = this.grids[l - 1]; for (let i = 0; i < g.nx; i++) for (let j = 0; j < g.ny; j++) { const a = 2 * i * f.ny + 2 * j; g.E[i * g.ny + j] = (f.E[a] + f.E[a + 1] + f.E[a + f.ny] + f.E[a + f.ny + 1]) / 4; } }
      g.D.fill(0); const k = KE[0], m = g.ny + 1; for (let i = 0; i < g.nx; i++) for (let j = 0; j < g.ny; j++) { const e = g.E[i * g.ny + j] * k, a = 2 * (i * m + j); for (const s of [a, a + 1, a + 2, a + 3, a + 2 * m, a + 2 * m + 1, a + 2 * m + 2, a + 2 * m + 3]) g.D[s] += e; }
      for (let s = 0; s < g.n; s++) g.D[s] = g.held[s] || g.D[s] === 0 ? 0 : 1 / g.D[s];
    }
  }
  times(g, x, y) { // y = K x
    y.fill(0); const { nx, ny, E, held } = g, m = 2 * (ny + 1);
    const k0 = KE[0], k1 = KE[1], k2 = KE[2], k3 = KE[3], k4 = KE[4], k5 = KE[5], k6 = KE[6], k7 = KE[7];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const e = E[i * ny + j], a = i * m + 2 * j, b = a + m, u0 = x[a], u1 = x[a + 1], u2 = x[b], u3 = x[b + 1], u4 = x[b + 2], u5 = x[b + 3], u6 = x[a + 2], u7 = x[a + 3];
      y[a] += e * (k0 * u0 + k1 * u1 + k2 * u2 + k3 * u3 + k4 * u4 + k5 * u5 + k6 * u6 + k7 * u7);
      y[a + 1] += e * (k1 * u0 + k0 * u1 + k7 * u2 + k6 * u3 + k5 * u4 + k4 * u5 + k3 * u6 + k2 * u7);
      y[b] += e * (k2 * u0 + k7 * u1 + k0 * u2 + k5 * u3 + k6 * u4 + k3 * u5 + k4 * u6 + k1 * u7);
      y[b + 1] += e * (k3 * u0 + k6 * u1 + k5 * u2 + k0 * u3 + k7 * u4 + k2 * u5 + k1 * u6 + k4 * u7);
      y[b + 2] += e * (k4 * u0 + k5 * u1 + k6 * u2 + k7 * u3 + k0 * u4 + k1 * u5 + k2 * u6 + k3 * u7);
      y[b + 3] += e * (k5 * u0 + k4 * u1 + k3 * u2 + k2 * u3 + k1 * u4 + k0 * u5 + k7 * u6 + k6 * u7);
      y[a + 2] += e * (k6 * u0 + k3 * u1 + k4 * u2 + k1 * u3 + k2 * u4 + k7 * u5 + k0 * u6 + k5 * u7);
      y[a + 3] += e * (k7 * u0 + k2 * u1 + k1 * u2 + k4 * u3 + k3 * u4 + k6 * u5 + k5 * u6 + k0 * u7);
    }
    for (let s = 0; s < y.length; s++) if (held[s]) y[s] = 0;
  }
  smooth(g, times) { const { x, b, r, D, n } = g; for (let t = 0; t < times; t++) { this.times(g, x, r); for (let s = 0; s < n; s++) x[s] += 0.55 * D[s] * (b[s] - r[s]); } }
  cycle(l) {
    const g = this.grids[l]; if (l === this.grids.length - 1) { this.smooth(g, 40); return; }
    this.smooth(g, 2); this.times(g, g.x, g.r); for (let s = 0; s < g.n; s++) g.r[s] = g.held[s] ? 0 : g.b[s] - g.r[s];
    const c = this.grids[l + 1], m = g.ny + 1, M = c.ny + 1; c.b.fill(0); c.x.fill(0);
    for (let i = 0; i <= g.nx; i++) for (let j = 0; j <= g.ny; j++) for (let d = 0; d < 2; d++) { const v = g.r[2 * (i * m + j) + d], i0 = i >> 1, j0 = j >> 1, i1 = i0 + (i & 1), j1 = j0 + (j & 1); c.b[2 * (i0 * M + j0) + d] += v / 4; c.b[2 * (i1 * M + j0) + d] += v / 4; c.b[2 * (i0 * M + j1) + d] += v / 4; c.b[2 * (i1 * M + j1) + d] += v / 4; }
    for (let s = 0; s < c.n; s++) if (c.held[s]) c.b[s] = 0;
    this.cycle(l + 1);
    for (let i = 0; i <= g.nx; i++) for (let j = 0; j <= g.ny; j++) for (let d = 0; d < 2; d++) { const s = 2 * (i * m + j) + d; if (g.held[s]) continue; const i0 = i >> 1, j0 = j >> 1, i1 = i0 + (i & 1), j1 = j0 + (j & 1); g.x[s] += (c.x[2 * (i0 * M + j0) + d] + c.x[2 * (i1 * M + j0) + d] + c.x[2 * (i0 * M + j1) + d] + c.x[2 * (i1 * M + j1) + d]) / 4; }
    this.smooth(g, 2);
  }
  // finds u with K u = f, starting from the u it is given
  solve(f, u, { close = 1e-3, most = 60 } = {}) {
    const g = this.grids[0], { p, z, q, res } = this, n = g.n; let ff = 0; this.times(g, u, q); for (let s = 0; s < n; s++) { if (g.held[s]) u[s] = 0; res[s] = g.held[s] ? 0 : f[s] - q[s]; ff += g.held[s] ? 0 : f[s] * f[s]; }
    let rz = 0, k = 0; const goal = close * close * ff;
    for (; k < most; k++) {
      let rr = 0; for (let s = 0; s < n; s++) rr += res[s] * res[s]; if (rr <= goal) break;
      g.b.set(res); g.x.fill(0); this.cycle(0); z.set(g.x); let now = 0; for (let s = 0; s < n; s++) now += res[s] * z[s]; const beta = k ? now / rz : 0; rz = now; for (let s = 0; s < n; s++) p[s] = z[s] + beta * p[s];
      this.times(g, p, q); let pq = 0; for (let s = 0; s < n; s++) pq += p[s] * q[s]; const a = rz / pq; for (let s = 0; s < n; s++) { u[s] += a * p[s]; res[s] -= a * q[s]; }
    }
    return k;
  }
}

// the springy energy in one cell of unit stiffness, for the way its corners have moved
export function energy(u, i, j, ny) { const m = 2 * (ny + 1), a = i * m + 2 * j, b = a + m, v = [u[a], u[a + 1], u[b], u[b + 1], u[b + 2], u[b + 3], u[a + 2], u[a + 3]]; let e = 0; for (let r = 0; r < 8; r++) { let w = 0; for (let c = 0; c < 8; c++) w += KE[r * 8 + c] * v[c]; e += w * v[r]; } return e; }

// push and pull in the middle of a cell of unit stiffness: sideways, up and down, and shear
export function stress(u, i, j, ny) {
  const m = 2 * (ny + 1), a = i * m + 2 * j, b = a + m, ex = (u[b] + u[b + 2] - u[a] - u[a + 2]) / 2, ey = (u[a + 3] + u[b + 3] - u[a + 1] - u[b + 1]) / 2, g = (u[a + 2] + u[b + 2] - u[a] - u[b]) / 2 + (u[b + 1] + u[b + 3] - u[a + 1] - u[a + 3]) / 2, k = 1 / (1 - NU * NU);
  return [k * (ex + NU * ey), k * (ey + NU * ex), (k * (1 - NU) * g) / 2];
}
