import { matrices, MILK, G } from './bike.js';
export const WIND = 2, BUMP = 0.8;
export const HALF = 1.45, LONG = 1200, M = matrices(MILK), SAFE = [4.45, 5.34];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), D = M.M[0] * M.M[3] - M.M[1] * M.M[2], k = Math.cos(MILK.lam) / MILK.w;
const hash = (i, s) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); }, wave = (x, s) => { const i = Math.floor(x), f = x - i, g = f * f * (3 - 2 * f); return hash(i, s) * (1 - g) + hash(i + 1, s) * g; };
// The path: how sharply it bends and how steeply it drops, s metres along. The slope sets the speed, so it's what decides how steady the bicycle is.
export const bend = (s) => { const a = clamp((s - 25) / 60, 0, 1), far = clamp(s / 700, 0, 1); return a * ((wave(s / 34, 3) - 0.5) * (0.026 + 0.022 * far) + Math.sin(s / 41) * 0.004); };
const pull = (v) => 0.075 + 0.0045 * v * v;
export const pace = (s) => { const far = clamp((s - 40) / 600, 0, 1); return 4.95 + (wave(s / 52 + 7, 5) - 0.5) * (0.9 + 1.7 * far) * clamp(s / 60, 0, 1); };
export const drop = (s) => pull(pace(s)) / G;
export function ride({ v = pace(0), lock = false, seed = 1 } = {}) { return { t: 0, s: 0, e: 0, th: 0, v, p: 0, d: 0, pp: 0, dd: 0, psi: 0, lock, blow: 0, puffs: 0, seed, down: null, why: '', roll: 0 }; }
// wind is how hard you're blowing, from -1 (to the left) to 1. Leaning to the right is positive, and so is turning right.
export function step(r, wind = 0, h = 1 / 240) {
  if (r.down !== null) return r; r.t += h; r.blow += (wind - r.blow) * (1 - Math.exp(-h * 9)); const v = r.v, bumps = (wave(r.s * 1.7, r.seed + 20) - 0.5) * BUMP, T = r.blow * WIND + bumps * clamp(r.s / 20, 0, 1), { M: m, K0, K2, C1 } = M;
  const f1 = T - (v * C1[1] * r.dd + G * K0[0] * r.p + (G * K0[1] + v * v * K2[1]) * r.d), f2 = -(v * (C1[2] * r.pp + C1[3] * r.dd) + G * K0[2] * r.p + (G * K0[3] + v * v * K2[3]) * r.d); let a = (m[3] * f1 - m[1] * f2) / D, b = (m[0] * f2 - m[2] * f1) / D; if (r.lock) { a = (T - G * K0[0] * r.p) / m[0]; b = 0; }
  r.pp += a * h; r.dd += b * h; r.p += r.pp * h; r.d += r.dd * h; if (Math.abs(r.d) > 1.1) { r.d = Math.sign(r.d) * 1.1; r.dd = 0; } const turn = (v * r.d + MILK.c * r.dd) * k; r.psi += turn * h;
  const K = bend(r.s), ds = (v * Math.cos(r.th)) / (1 - r.e * K); r.s += ds * h; r.e += v * Math.sin(r.th) * h; r.th += (turn - K * ds) * h; r.v += (G * drop(r.s) - pull(v)) * h; r.roll += (v / 0.35) * h;
  if (Math.abs(r.p) > 0.78) { r.down = r.t; r.why = 'fell'; } else if (Math.abs(r.e) > HALF) { r.down = r.t; r.why = 'field'; } return r;
}
// Where it'll go in the next few seconds if you blow for a moment, then leave it alone. The page draws this as the dotted line.
export function ahead(r, wind = 0, puff = 0.3, long = 2.6, every = 0) { const q = { ...r, down: null }, out = []; let next = 0; for (let t = 0; t < long && q.down === null; t += 1 / 80) { step(q, t < puff ? wind : 0, 1 / 80); if (every && t >= next) { next += every; out.push([q.s, q.e]); } } q.points = out; return q; }
// Plays like a careful person: tries blowing left, right or not at all, and picks whichever ends up nearest the middle and pointing along the path.
export function helper(r) { let best = 0, low = 1e9; for (const w of [0, -1, 1]) { let c = w ? 0.02 : 0; for (const long of [1.2, 2.6]) { const q = ahead(r, w, 0.25, long); c += q.e ** 2 + 5 * q.th ** 2 + 0.6 * q.p ** 2 + (q.down !== null ? 40 - q.t + r.t : 0); } if (c < low) { low = c; best = w; } } return best; }
