// Turns the grid of wood into smooth outlines, by walking along the line where it is half there.
import { NX, NY } from './grow.js';

const LINE = 0.42;
export function corners(x, kind, deck) { // how much wood at each grid corner, ignoring the rock
  const v = new Float32Array((NX + 1) * (NY + 1));
  for (let i = 0; i <= NX; i++) for (let j = 0; j <= NY; j++) { let s = 0, n = 0; for (const [p, q] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) { if (p < 0 || q < 0 || p >= NX || q >= NY) continue; const a = p * NY + q; if (kind[a] === 1) continue; s += x[a]; n++; } v[i * (NY + 1) + j] = n ? s / n : -1; }
  for (let round = 0; round < 3; round++) { const w = v.slice(); for (let i = 0; i <= NX; i++) for (let j = 0; j <= NY; j++) { const a = i * (NY + 1) + j; if (w[a] >= 0) continue; let s = 0, n = 0; for (const [p, q] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { if (p < 0 || q < 0 || p > NX || q > NY) continue; const b = w[p * (NY + 1) + q]; if (b >= 0) { s += b; n++; } } if (n) v[a] = s / n; } } // let roots reach a little way into the rock
  return v;
}
export function outlines(v) { // closed loops of [x, y] in cells
  const at = (i, j) => (i < 0 || j < 0 || i > NX || j > NY ? -1 : v[i * (NY + 1) + j]), links = new Map(), H = NY + 4, key = (i, j, side) => ((i + 1) * H + (j + 1)) * 2 + side; // side 0: along x from (i, j), 1: along y
  const spot = (k) => { const side = k & 1, m = k >> 1, i = Math.floor(m / H) - 1, j = (m % H) - 1, a = at(i, j), b = side ? at(i, j + 1) : at(i + 1, j), t = Math.max(0.02, Math.min(0.98, (LINE - a) / (b - a))); return side ? [i, j + t] : [i + t, j]; };
  for (let i = -1; i <= NX; i++) for (let j = -1; j <= NY; j++) {
    const a = at(i, j) > LINE, b = at(i + 1, j) > LINE, c = at(i + 1, j + 1) > LINE, d = at(i, j + 1) > LINE, m = a | (b << 1) | (c << 2) | (d << 3); if (m === 0 || m === 15) continue;
    const T = key(i, j, 0), B = key(i, j + 1, 0), L = key(i, j, 1), R = key(i + 1, j, 1), go = (p, q) => links.set(p, q); // wood is kept on the right hand side
    switch (m) { case 1: go(T, L); break; case 2: go(R, T); break; case 3: go(R, L); break; case 4: go(B, R); break; case 5: go(T, R); go(B, L); break; case 6: go(B, T); break; case 7: go(B, L); break; case 8: go(L, B); break; case 9: go(T, B); break; case 10: go(L, T); go(R, B); break; case 11: go(R, B); break; case 12: go(L, R); break; case 13: go(T, R); break; case 14: go(L, T); break; }
  }
  const loops = []; while (links.size) { const first = links.keys().next().value, loop = []; let k = first; while (links.has(k)) { loop.push(spot(k)); const n = links.get(k); links.delete(k); k = n; } if (loop.length > 5) loops.push(smooth(loop)); } return loops;
}
function smooth(p) { for (let r = 0; r < 2; r++) { const n = p.length; p = p.map((q, i) => { const a = p[(i + n - 1) % n], b = p[(i + 1) % n]; return [q[0] * 0.5 + (a[0] + b[0]) * 0.25, q[1] * 0.5 + (a[1] + b[1]) * 0.25]; }); } return p; }
