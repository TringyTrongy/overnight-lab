// A small neural network, its data, and the slice of its loss that becomes the mountain.
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r());

// 2 inputs, two hidden layers of H tanh units, 1 output
export const H = 10, P = 3 * H + H * (H + 1) + H + 1;

export function spirals(r, n = 120, turns = 1.15) {
  const X = new Float64Array(n * 2), Y = new Float64Array(n);
  for (let i = 0; i < n; i++) { const c = i % 2, t = Math.sqrt((i + 1) / n), a = t * turns * 6.283 + c * Math.PI; X[i * 2] = t * Math.cos(a) * 2 + gauss(r) * .06; X[i * 2 + 1] = t * Math.sin(a) * 2 + gauss(r) * .06; Y[i] = c; }
  return { X, Y, n };
}
const a1 = new Float64Array(H), a2 = new Float64Array(H), e1 = new Float64Array(H), e2 = new Float64Array(H);
export function predict(w, x, y) {  // returns the raw score; above 0 means class 1
  let k = 0, z = 0;
  for (let i = 0; i < H; i++, k += 3) a1[i] = Math.tanh(w[k] * x + w[k + 1] * y + w[k + 2]);
  for (let i = 0; i < H; i++) { let s = w[k + H]; for (let j = 0; j < H; j++) s += w[k + j] * a1[j]; a2[i] = Math.tanh(s); k += H + 1; }
  for (let i = 0; i < H; i++) z += w[k + i] * a2[i]; return z + w[k + H];
}
export function loss(w, d, g) {  // mean cross-entropy, and its gradient when g is given
  let L = 0; if (g) g.fill(0);
  for (let q = 0; q < d.n; q++) {
    const x = d.X[q * 2], y = d.X[q * 2 + 1], t = d.Y[q], z = predict(w, x, y); L += Math.max(z, 0) - z * t + Math.log1p(Math.exp(-Math.abs(z)));
    if (!g) continue; const e = (1 / (1 + Math.exp(-z)) - t) / d.n; let k = 3 * H + H * (H + 1);
    for (let i = 0; i < H; i++) { g[k + i] += e * a2[i]; e2[i] = e * w[k + i] * (1 - a2[i] * a2[i]); } g[k + H] += e; e1.fill(0); k = 3 * H;
    for (let i = 0; i < H; i++) { const v = e2[i]; for (let j = 0; j < H; j++) { g[k + j] += v * a1[j]; e1[j] += v * w[k + j]; } g[k + H] += v; k += H + 1; }
    for (let i = 0; i < H; i++) { const v = e1[i] * (1 - a1[i] * a1[i]); g[i * 3] += v * x; g[i * 3 + 1] += v * y; g[i * 3 + 2] += v; }
  }
  return L / d.n;
}
export function accuracy(w, d) { let c = 0; for (let q = 0; q < d.n; q++) c += (predict(w, d.X[q * 2], d.X[q * 2 + 1]) > 0) === (d.Y[q] === 1); return c / d.n; }
export function train(r, d, steps, lr = .02) {
  const w = new Float64Array(P), g = new Float64Array(P), m = new Float64Array(P), v = new Float64Array(P); for (let i = 0; i < P; i++) w[i] = gauss(r) * .7;
  for (let t = 1; t <= steps; t++) { loss(w, d, g); for (let i = 0; i < P; i++) { m[i] = .9 * m[i] + .1 * g[i]; v[i] = .999 * v[i] + .001 * g[i] * g[i]; w[i] -= lr * m[i] / (1 - .9 ** t) / (Math.sqrt(v[i] / (1 - .999 ** t)) + 1e-8); } }
  return w;
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// Three separately trained networks fix a flat plane through weight space. Every point on it is a full set of weights.
export function world(seed) {
  const r = rng(seed), data = spirals(r), nets = [900, 420, 200].map(n => train(r, data, n));
  const u = nets[1].map((x, i) => x - nets[0][i]), v0 = nets[2].map((x, i) => x - nets[0][i]), ul = Math.sqrt(dot(u, u)); for (let i = 0; i < P; i++) u[i] /= ul;
  const p = dot(u, v0), v = v0.map((x, i) => x - p * u[i]), vl = Math.sqrt(dot(v, v)); for (let i = 0; i < P; i++) v[i] /= vl;
  const pts = [[0, 0], [ul, 0], [p, vl]], cx = (ul + p) / 3, cy = vl / 3, R = Math.max(...pts.map(q => Math.hypot(q[0] - cx, q[1] - cy)));
  const at = (x, y, out = new Float64Array(P)) => { const a = cx + x * R, b = cy + y * R; for (let i = 0; i < P; i++) out[i] = nets[0][i] + a * u[i] + b * v[i]; return out; };
  return { data, nets, u, v, R, at, minima: pts.map(q => [(q[0] - cx) / R, (q[1] - cy) / R]) };
}

// ---- the race ----
export const SPAN = 1.7;  // the map covers -SPAN..SPAN in both directions
export function planeGrad(W, x, y, tmp) {  // exact loss and its slope along the two map directions
  const w = W.at(x, y, tmp.w), L = loss(w, W.data, tmp.g); let gx = 0, gy = 0; for (let i = 0; i < P; i++) { gx += tmp.g[i] * W.u[i]; gy += tmp.g[i] * W.v[i]; } return [L, gx * W.R, gy * W.R];
}
export const RACERS = {
  sgd: { name: 'SGD', lr: .006 }, momentum: { name: 'Momentum', lr: .0008 }, adam: { name: 'Adam', lr: .014 },
};
export function descend(W, kind, x, y, steps, lr = RACERS[kind].lr) {
  const tmp = { w: new Float64Array(P), g: new Float64Array(P) }, path = []; let mx = 0, my = 0, vx = 0, vy = 0;
  for (let t = 1; t <= steps + 1; t++) {
    const [L, gx, gy] = planeGrad(W, x, y, tmp); path.push([x, y, L]);
    if (kind === 'sgd') { x -= lr * gx; y -= lr * gy; }
    else if (kind === 'momentum') { mx = .9 * mx + gx; my = .9 * my + gy; x -= lr * mx; y -= lr * my; }
    else { mx = .9 * mx + .1 * gx; my = .9 * my + .1 * gy; vx = .999 * vx + .001 * gx * gx; vy = .999 * vy + .001 * gy * gy; const a = 1 - .9 ** t, b = 1 - .999 ** t; x -= lr * mx / a / (Math.sqrt(vx / b) + 1e-8); y -= lr * my / a / (Math.sqrt(vy / b) + 1e-8); }
    x = Math.max(-SPAN * .97, Math.min(SPAN * .97, x)); y = Math.max(-SPAN * .97, Math.min(SPAN * .97, y));
  }
  return path;
}
