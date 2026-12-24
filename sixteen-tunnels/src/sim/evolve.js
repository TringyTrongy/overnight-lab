// CMA-ES: an evolution strategy that learns which changes tend to help, and in
// what combination, from nothing but the ranking of each generation.
import { LOW, HIGH, STATIONS } from './car.js';

export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Breeder {
  constructor(start, { size = 16, sigma = 0.15, seed = 1 } = {}) {
    const n = (this.n = start.length);
    this.size = size;
    this.sigma = sigma;
    this.mean = [...start];
    this.rand = random(seed);
    this.generation = 0;
    const mu = (this.mu = size >> 1);
    const raw = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1));
    const sum = raw.reduce((a, b) => a + b);
    this.weights = raw.map((w) => w / sum);
    const me = (this.me = 1 / this.weights.reduce((a, w) => a + w * w, 0));
    this.cs = (me + 2) / (n + me + 5);
    this.ds = 1 + this.cs + 2 * Math.max(0, Math.sqrt((me - 1) / (n + 1)) - 1);
    this.cc = (4 + me / n) / (n + 4 + (2 * me) / n);
    this.c1 = 2 / ((n + 1.3) ** 2 + me);
    this.cmu = Math.min(1 - this.c1, (2 * (me - 2 + 1 / me)) / ((n + 2) ** 2 + me));
    this.chi = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
    this.ps = Array(n).fill(0);
    this.pc = Array(n).fill(0);
    // to begin with, neighbouring heights rise and fall together, so the first
    // generations are bulges and slopes and not a row of teeth
    this.C = identity(n).map((row, i) => row.map((v, j) => {
      if (i >= STATIONS.length || j >= STATIONS.length) return v;
      const d = STATIONS[i] - STATIONS[j];
      return Math.exp(-0.5 * (d / 0.62) ** 2) + (i === j ? 0.02 : 0);
    }));
    this.axes();
  }

  gauss() {
    return Math.sqrt(-2 * Math.log(1 - this.rand())) * Math.cos(2 * Math.PI * this.rand());
  }

  /** The next sixteen designs. In the first generation, number one is the start itself. */
  litter() {
    const { n, B, D, mean, sigma } = this;
    const out = [];
    for (let k = 0; k < this.size; k++) {
      if (this.generation === 0 && k === 0) { out.push([...mean]); continue; }
      const z = D.map((d) => d * this.gauss());
      out.push(mean.map((m, i) => {
        let y = 0;
        for (let j = 0; j < n; j++) y += B[i][j] * z[j];
        return Math.min(HIGH[i], Math.max(LOW[i], m + sigma * y));
      }));
    }
    return out;
  }

  /** designs and their drag, in the same order. Lower is better. */
  learn(designs, drag) {
    const { n, weights, me, cs, cc, c1, cmu, C, B, D } = this;
    const order = drag.map((d, i) => i).sort((a, b) => drag[a] - drag[b]);
    const old = this.mean;
    this.mean = old.map((_, i) => weights.reduce((s, w, k) => s + w * designs[order[k]][i], 0));
    const y = this.mean.map((m, i) => (m - old[i]) / this.sigma);
    // C^(-1/2) y
    const by = D.map((d, j) => { let s = 0; for (let i = 0; i < n; i++) s += B[i][j] * y[i]; return s / d; });
    const white = y.map((_, i) => by.reduce((s, v, j) => s + B[i][j] * v, 0));
    this.ps = this.ps.map((p, i) => (1 - cs) * p + Math.sqrt(cs * (2 - cs) * me) * white[i]);
    this.generation++;
    const length = Math.hypot(...this.ps);
    const steady = length / Math.sqrt(1 - (1 - cs) ** (2 * this.generation)) / this.chi < 1.4 + 2 / (n + 1) ? 1 : 0;
    this.pc = this.pc.map((p, i) => (1 - cc) * p + steady * Math.sqrt(cc * (2 - cc) * me) * y[i]);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let rank = 0;
      weights.forEach((w, k) => { const d = designs[order[k]]; rank += (w * (d[i] - old[i]) * (d[j] - old[j])) / this.sigma ** 2; });
      const v = (1 - c1 - cmu) * C[i][j] + c1 * (this.pc[i] * this.pc[j] + (1 - steady) * cc * (2 - cc) * C[i][j]) + cmu * rank;
      C[i][j] = C[j][i] = v;
    }
    this.sigma = Math.min(0.22, this.sigma * Math.exp((cs / this.ds) * (length / this.chi - 1)));
    this.axes();
    return order;
  }

  axes() {
    const e = eigen(this.C);
    this.B = e.vectors;
    this.D = e.values.map((v) => Math.sqrt(Math.max(1e-10, v)));
  }
}

const identity = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));

/** Jacobi eigenvalues for a small symmetric matrix. Columns of vectors are the axes. */
export function eigen(M) {
  const n = M.length, a = M.map((r) => [...r]), v = identity(n);
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-14) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
    }
  }
  return { values: a.map((r, i) => r[i]), vectors: v };
}
