// A line of dominoes, each a fixed number of times bigger than the last. Metres and seconds.
// Every domino turns about its bottom front edge. Where the top corner of one meets the back of the next, they push on each other.
export const G = 9.81, SMALL = 0.006, TALLEST = 828, THICK = 0.146, WIDE = 0.5, GAP = 0.62, HEAVY = 600, RUB = 0.15;
export const height = (i, r) => SMALL * r ** i;
export const needed = (r) => Math.ceil(Math.log(TALLEST / SMALL) / Math.log(r)) + 1;
export function line(r, n = needed(r), gap = GAP) { const d = []; let x = 0; for (let i = 0; i < n; i++) { const h = height(i, r), t = h * THICK; d.push({ i, h, t, m: HEAVY * h * t * h * WIDE, x, a: 0, w: 0 }); x += h * gap + t * r; } return { r, gap, d, t: 0, lo: 0, hi: 1 }; }
// How far a corner has gone into the back of the next one, and the push that gives. All in the plane of the fall.
function touch(p, q) {
  const cx = p.x + p.h * Math.sin(p.a), cy = p.h * Math.cos(p.a), s = Math.sin(q.a), c = Math.cos(q.a), rx = cx - q.x, ry = cy; // from q's hinge
  const along = rx * s + ry * c, into = rx * c - ry * s + q.t; if (into <= 0 || along < 0 || along > q.h * 1.02) return null;
  const vx = p.w * p.h * Math.cos(p.a), vy = -p.w * p.h * Math.sin(p.a), qx = q.w * ry, qy = -q.w * rx, vn = (vx - qx) * c - (vy - qy) * s, vt = (vx - qx) * s + (vy - qy) * c; return { cx, cy, rx, ry, s, c, into, vn, vt, along };
}
export function step(L, dt) {
  const { d } = L; L.t += dt; const F = new Float64Array(L.hi - L.lo + 2);
  for (let i = L.lo; i <= L.hi && i < d.length; i++) { const p = d[i]; F[i - L.lo] += p.m * G * ((p.h / 2) * Math.sin(p.a) - (p.t / 2) * Math.cos(p.a)); if (i + 1 < d.length) { const q = d[i + 1], k = touch(p, q); if (k) { const K = (p.m * G / p.h) * 4000, C = 2 * Math.sqrt(K * p.m) * 0.35, N = Math.max(0, K * k.into + C * k.vn), T = -RUB * N * Math.max(-1, Math.min(1, k.vt / (0.03 * Math.sqrt(G * p.h)))); const fx = -N * k.c + T * k.s, fy = N * k.s + T * k.c; F[i - L.lo] += fx * k.cy - fy * (k.cx - p.x); F[i + 1 - L.lo] += -fx * k.ry + fy * k.rx; if (i + 1 > L.hi - 1 && L.hi < d.length - 1) L.hi = i + 2; } } }
  for (let i = L.lo; i <= L.hi && i < d.length; i++) { const p = d[i], I = (p.m * (p.h * p.h + p.t * p.t)) / 3; p.w += (F[i - L.lo] / I) * dt; p.a += p.w * dt; if (p.a < 0) { p.a = 0; if (p.w < 0) p.w = 0; } if (p.a > Math.PI / 2) { p.a = Math.PI / 2; if (p.w > 0) p.w *= -0.1; } }
  // The small ones come to rest long before the big ones have moved.
  while (L.lo < L.hi - 3 && d[L.lo].a > 0.3 && d[L.lo + 3].a > 0.45) { d[L.lo].w = 0; L.lo += 1; } return L;
}
export const tick = (L) => 0.0012 * Math.sqrt(d0(L).h / G); const d0 = (L) => L.d[L.lo];
// Flicks the first one and lets the rest happen. Keeps a record: for each domino, its angle against time counted in its own beats, sqrt(height / g).
export function run(r, { n = needed(r), gap = GAP, flick = 1, fine = 1 } = {}) {
  const L = line(r, n, gap), top = Math.atan(THICK); L.d[0].a = top * 0.2; L.d[0].w = flick * 1.15 * Math.sqrt((3 * G * (1 - Math.cos(top))) / L.d[0].h) ; let steps = 0; const rec = L.d.map(() => []), start = L.d.map(() => null);
  let still = 0; while (steps < 4e6) { const dt = tick(L) / fine; step(L, dt); steps++; for (let i = L.lo; i <= L.hi && i < n; i++) { const p = L.d[i]; if (p.a > 0 && start[i] === null) start[i] = L.t; if (start[i] !== null) { const q = rec[i]; if (!q.length || L.t - q[q.length - 2] > 0.02 * Math.sqrt(p.h / G)) q.push(L.t, p.a); } } const e = L.d[n - 1]; if (e.a > 1.5) break; let moving = false; for (let i = L.lo; i <= L.hi && i < n; i++) if (Math.abs(L.d[i].w) * Math.sqrt(L.d[i].h / G) > 0.004) moving = true; still = moving ? 0 : still + 1; if (still > 4000 * fine) break; }
  let down = 0; for (const p of L.d) if (p.a > top * 1.6) down += 1; else break; return { r, n, L, rec, start, down, all: down === n, t: L.t, steps };
}

// How tall that is, in things you know.
export const LIKE = [[0.006, 'a grain of rice'], [0.02, 'a peanut'], [0.05, 'a matchbox'], [0.1, 'a glass of chai'], [0.3, 'a ruler'], [0.7, 'a goat'], [1.65, 'a person'], [4, 'a house'], [12, 'a coconut palm'], [30, 'ten storeys'], [72.5, 'the Qutub Minar'], [182, 'the Statue of Unity'], [330, 'the Eiffel Tower'], [828, 'the Burj Khalifa']];
export const like = (h) => LIKE.reduce((a, b) => (Math.abs(Math.log(b[0] / h)) < Math.abs(Math.log(a[0] / h)) ? b : a));
export const beside = (h) => { const [t, name] = like(h), k = h / t; return `${k > 1.14 ? 'taller than' : k > 0.96 ? 'as tall as' : k > 0.74 ? 'nearly as tall as' : 'smaller than'} ${name}`; };
export const size = (h) => (h < 0.01 ? `${(h * 1000).toFixed(0)} mm` : h < 1 ? `${(h * 100).toFixed(h < 0.1 ? 1 : 0)} cm` : h < 10 ? `${h.toFixed(1)} m` : `${Math.round(h).toLocaleString('en-IN')} m`);
export const weight = (h) => { const m = HEAVY * h * h * h * THICK * WIDE; return m < 0.001 ? `${(m * 1e6).toFixed(0)} mg` : m < 1 ? `${(m * 1000).toFixed(0)} g` : m < 1000 ? `${m.toFixed(0)} kg` : m < 1e9 ? `${Math.round(m / 1000).toLocaleString('en-IN')} tonnes` : `${Math.round(m / 1e9)} million tonnes`; };
// The angle of domino i at time t, from a run's record.
export function angle(R, i, t) { const q = R.rec[i], n = q.length / 2; if (!n || t <= q[0]) return 0; if (t >= q[2 * n - 2]) return q[2 * n - 1]; let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (q[2 * m] <= t) a = m; else b = m; } const f = (t - q[2 * a]) / (q[2 * b] - q[2 * a] || 1); return q[2 * a + 1] + (q[2 * b + 1] - q[2 * a + 1]) * f; }
