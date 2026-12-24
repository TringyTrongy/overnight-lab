// Trains the networks and measures the mountain, a stripe of rows at a time.
import { world, loss, descend, planeGrad, rng, SPAN, P } from './net.js';
let W, seed; const need = s => { if (s !== seed) { W = world(s); seed = s; } };
onmessage = ({ data: m }) => {
  if (m.type === 'rows') { need(m.seed); const out = new Float32Array(m.G * (m.to - m.from)), w = new Float64Array(P); let k = 0;
    for (let j = m.from; j < m.to; j++) for (let i = 0; i < m.G; i++) out[k++] = loss(W.at((i / (m.G - 1) * 2 - 1) * SPAN, (j / (m.G - 1) * 2 - 1) * SPAN, w), W.data);
    postMessage({ type: 'rows', from: m.from, seed: m.seed, out }, [out.buffer]); }
  if (m.type === 'race') {  // a start where Adam needs a fair while, and where a shorter line exists for someone brave enough to find it
    need(m.seed); const r = rng(m.seed ^ 0x9e3779b9), tmp = { w: new Float64Array(P), g: new Float64Array(P) }; let best = null;
    for (let n = 0; n < 40; n++) { const x = (r() * 2 - 1) * 1.35, y = (r() * 2 - 1) * 1.35, L = loss(W.at(x, y, tmp.w), W.data); if (L < 1.6) continue; const [, sx, sy] = planeGrad(W, x, y, tmp), steep = Math.hypot(sx, sy) * .42 * L ** -.58;  // how fast height, not error, changes here
      const a = descend(W, 'adam', x, y, m.steps), f = a.findIndex(q => q[2] < m.goal); let near = 9; for (const g of m.flags) near = Math.min(near, Math.hypot(g[0] - x, g[1] - y));
      let len = 0; for (let i = 1; i < (f < 0 ? a.length : f); i++) len += Math.hypot(a[i][0] - a[i - 1][0], a[i][1] - a[i - 1][1]);
      const others = Math.min(...['sgd', 'momentum'].map(k => { const q = descend(W, k, x, y, Math.max(1, f)).findIndex(p => p[2] < m.goal); return q < 0 ? 1e9 : q; }));
      const score = f < 0 ? -500 : -Math.abs(f - 100) - Math.max(0, .95 - near) * 320 + Math.min(1, len / near - 1) * 60 - Math.max(0, .75 - others / f) * 160 + Math.min(1.6, steep) * 60; if (!best || score > best.score) best = { score, x, y, near, len }; }
    const { x, y } = best, [, gx, gy] = planeGrad(W, x, y, tmp); const paths = {}; for (const k of ['sgd', 'momentum', 'adam']) paths[k] = descend(W, k, x, y, m.steps);
    postMessage({ type: 'race', seed: m.seed, start: [x, y], down: [-gx, -gy], paths });
  }
};
