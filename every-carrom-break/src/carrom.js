// A carrom board. Metres, seconds, kilograms. Only + - * / and square roots, which every browser rounds the same way,
// so a strike plays out exactly the same everywhere. It has to: a hair's difference changes the whole thing.
export const SIDE = 0.74, POCKET = 0.02225, COIN = 0.0159, STRIKER = 0.02065, MC = 0.0053, MS = 0.015, SLOW = 0.075 * 9.81, CUSHION = 0.72, KNOCK = 0.93, DT = 1 / 2400, BASE = 0.2215, WIDE = 0.36, MIN = 0.8, MAX = 8;
const H = SIDE / 2, K = H - POCKET;
// The queen in the middle, six round her, twelve round them.
export const KIND = [2]; export const LAY = [[0, 0]]; { const d = COIN * 2 * 1.004, s = Math.sqrt(3) / 2, six = [[1, 0], [0.5, s], [-0.5, s], [-1, 0], [-0.5, -s], [0.5, -s]]; for (let ring = 1; ring < 3; ring++) for (let i = 0; i < 6; i++) for (let k = 0; k < ring; k++) { const a = six[i], b = six[(i + 1) % 6]; LAY.push([(a[0] * (ring - k) + b[0] * k) * d, (a[1] * (ring - k) + b[1] * k) * d]); KIND.push((LAY.length + (ring > 1 ? 1 : 0)) % 2); } }
export const N = LAY.length;
// u runs from -1 to 1 and says which way to aim; at the ends it's about 40 degrees off straight.
export const aim = (u) => { const t = u * WIDE, q = 1 + t * t; return [(2 * t) / q, (1 - t * t) / q]; };
export const speed = (v) => MIN + (MAX - MIN) * v;
export function rack(u, v) { const n = N + 1, x = new Float64Array(n), y = new Float64Array(n), a = new Float64Array(n), b = new Float64Array(n), on = new Uint8Array(n).fill(1), d = aim(u), s = speed(v); for (let i = 0; i < N; i++) { x[i] = LAY[i][0]; y[i] = LAY[i][1]; } x[N] = 0; y[N] = -BASE; a[N] = d[0] * s; b[N] = d[1] * s; return { x, y, a, b, on, t: 0, live: 1, coins: 0, foul: false, queen: false, hits: [] }; }
const near = (COIN * 2) * (COIN * 2), nearS = (COIN + STRIKER) * (COIN + STRIKER);
export function step(S, note) {
  const { x, y, a, b, on } = S; S.t += DT; let live = 0;
  for (let i = 0; i <= N; i++) { if (!on[i]) continue; const vx = a[i], vy = b[i]; if (vx === 0 && vy === 0) continue; const s = Math.sqrt(vx * vx + vy * vy), k = s - SLOW * DT; if (k <= 0) { a[i] = b[i] = 0; continue; } const f = k / s; a[i] = vx * f; b[i] = vy * f; x[i] += a[i] * DT; y[i] += b[i] * DT; live++;
    const r = i === N ? STRIKER : COIN, px = (x[i] < 0 ? -x[i] : x[i]) - K, py = (y[i] < 0 ? -y[i] : y[i]) - K; if (px * px + py * py < POCKET * POCKET) { on[i] = 0; a[i] = b[i] = 0; if (i === N) S.foul = true; else { S.coins++; if (!i) S.queen = true; } if (note) note('pocket', i, s); continue; }
    const w = H - r; if (px > 0 && py > 0) continue; if (x[i] > w) { x[i] = w; if (a[i] > 0) { a[i] *= -CUSHION; if (note) note('wall', i, s); } } else if (x[i] < -w) { x[i] = -w; if (a[i] < 0) { a[i] *= -CUSHION; if (note) note('wall', i, s); } } if (y[i] > w) { y[i] = w; if (b[i] > 0) { b[i] *= -CUSHION; if (note) note('wall', i, s); } } else if (y[i] < -w) { y[i] = -w; if (b[i] < 0) { b[i] *= -CUSHION; if (note) note('wall', i, s); } } }
  for (let i = 0; i <= N; i++) { if (!on[i]) continue; const still = a[i] === 0 && b[i] === 0; for (let j = i + 1; j <= N; j++) { if (!on[j] || (still && a[j] === 0 && b[j] === 0)) continue; const dx = x[j] - x[i]; if (dx > 0.0366 || dx < -0.0366) continue; const dy = y[j] - y[i], q = dx * dx + dy * dy, lim = j === N ? nearS : near; if (q >= lim) continue; const d = Math.sqrt(q), nx = dx / d, ny = dy / d, rv = (a[j] - a[i]) * nx + (b[j] - b[i]) * ny, mi = MC, mj = j === N ? MS : MC, gap = ((j === N ? COIN + STRIKER : COIN * 2) - d), all = mi + mj; x[i] -= nx * gap * (mj / all); y[i] -= ny * gap * (mj / all); x[j] += nx * gap * (mi / all); y[j] += ny * gap * (mi / all); if (rv < 0) { const p = (-(1 + KNOCK) * rv * mi * mj) / all; a[i] -= (p * nx) / mi; b[i] -= (p * ny) / mi; a[j] += (p * nx) / mj; b[j] += (p * ny) / mj; if (note && -rv > 0.08) note('knock', i, -rv); live++; } } }
  S.live = live; return S;
}
export function strike(u, v) { const S = rack(u, v); while (S.live && S.t < 8) step(S); return S; }
// What the map keeps for each strike: how many went in, with 64 added if the striker went in too.
export const mark = (S) => S.coins + (S.foul ? 64 : 0);
export const COLS = 480, ROWS = 300, uOf = (c) => ((c + 0.5) / COLS) * 2 - 1, vOf = (r) => 1 - (r + 0.5) / ROWS;
