// Finds a cloud of points whose shadow spells a different word in each direction.
export const CELLS = 96, HALF = .6, ROWS = Math.round(CELLS * HALF), FINE = 5, REACH = 1.55;
export const angles = K => Array.from({ length: K }, (_, k) => k * Math.PI / K);

// up to five words get a side each; longer sentences stack two or three words to a side
export function sides(text) { const w = text.trim().split(/\s+/).filter(Boolean).slice(0, 15); if (w.length <= 5) return w.map(x => [x]); const out = []; for (let k = 0, i = 0; k < 5; k++) { const n = Math.ceil((w.length - i) / (5 - k)); out.push(w.slice(i, i += n)); } return out; }

const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// masks: for each side, CELLS*FINE by ROWS*FINE bytes of ink. Every row of the cloud is a separate little puzzle:
// a point may only stand where all sides have ink, and each side's ink has to be covered by somebody.
export function sculpt(masks, seed = 1) {
  const K = masks.length, A = angles(K), W = CELLS * FINE, r = rng(seed), pts = [], ca = A.map(Math.cos), sa = A.map(Math.sin), G = 210; let want = 0, have = 0;
  const cx = new Float32Array(G * G), cz = new Float32Array(G * G), cc = new Uint8Array(G * G * K), col = new Int32Array(K);
  for (let y = 0; y < ROWS; y++) {
    const need = masks.map(m => { const o = new Uint8Array(CELLS); for (let c = 0; c < CELLS; c++) { let s = 0; for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) s += m[(y * FINE + j) * W + c * FINE + i]; o[c] = s >= FINE * FINE * .45 ? 1 : 0; } return o; }); let left = 0; for (const n of need) for (const v of n) left += v; want += left; let N = 0; const mid = y * FINE + (FINE >> 1);
    for (let g = 0; g < G * G; g++) { const x = ((g % G) + r()) / G * 2 * REACH - REACH, z = ((g / G | 0) + r()) / G * 2 * REACH - REACH; if (x * x + z * z > REACH * REACH) continue; let ok = true; for (let k = 0; k < K; k++) { const f = Math.floor((x * ca[k] + z * sa[k] + 1) / 2 * W); if (f < 0 || f >= W || !masks[k][mid * W + f]) { ok = false; break; } col[k] = f / FINE | 0; } if (!ok) continue; cx[N] = x; cz[N] = z; for (let k = 0; k < K; k++) cc[N * K + k] = col[k]; N++; }
    // take whoever covers the most bare ink, until nobody helps; ties go to a random start so the cloud stays even
    for (let goal = K; goal > 0 && N;) { const s = r() * N | 0; let hit = -1; for (let q = 0; q < N; q++) { const i = (s + q) % N; let v = 0; for (let k = 0; k < K; k++) v += need[k][cc[i * K + k]]; if (v >= goal) { hit = i; break; } } if (hit < 0) { goal--; continue; } for (let k = 0; k < K; k++) { const c = cc[hit * K + k]; have += need[k][c]; need[k][c] = 0; } pts.push(cx[hit], HALF - (y + .5) / ROWS * 2 * HALF, cz[hit]); }
  }
  return { points: Float32Array.from(pts), covered: want ? have / want : 0 };
}
// what you would see from side k: a grid of cells with a point in them
export function look(points, a) { const o = new Uint8Array(CELLS * ROWS), c = Math.cos(a), s = Math.sin(a); for (let i = 0; i < points.length; i += 3) { const x = Math.floor((points[i] * c + points[i + 2] * s + 1) / 2 * CELLS), y = Math.floor((HALF - points[i + 1]) / (2 * HALF) * ROWS); if (x >= 0 && x < CELLS && y >= 0 && y < ROWS) o[y * CELLS + x] = 1; } return o; }
