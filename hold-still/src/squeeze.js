// Turns a stack of frames into ONE 8-bit picture and 256 colours that change.
//
// Look down through the stack at a single pixel and you see a path: its colour
// over time. A clip has as many paths as it has pixels. This finds 256 paths that
// stand in for all of them, then paints one picture that says who follows whom.
//
//   frames: Uint8Array, count * w * h * 3 (RGB)
//   returns { index: Uint8Array(w*h), film: Uint8Array(count*256*3) }

const COEFS = 14; // how much of each path's wiggle to compare: slow parts first

// Cosine transform along time. Most of what the eye sees is in the first few terms.
function basis(count, k) {
  const b = new Float32Array(count * k);
  for (let c = 0; c < k; c++) for (let t = 0; t < count; t++) b[c * count + t] = Math.cos((Math.PI * (t + 0.5) * c) / count) * Math.sqrt((c ? 2 : 1) / count);
  return b;
}

export function* squeeze(frames, w, h, count, { colours = 256, dither = 0.75, rounds = 9, bias = 40, seed = 1 } = {}) {
  const n = w * h, k = Math.min(COEFS, count), D = k * 3, B = basis(count, k), W = [0.6, 0.8, 0.42]; // eyes weigh green most
  let r = seed; const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };

  // 1. every pixel's path, as D numbers
  const P = new Float32Array(n * D);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) for (let q = 0; q < k; q++) {
    let s = 0; for (let t = 0; t < count; t++) s += frames[(t * n + i) * 3 + c] * B[q * count + t];
    P[i * D + q * 3 + c] = s * W[c];
  }
  yield { step: 'paths', done: 0.2 };

  // 2. pick starting paths far apart, from a sample
  // Still pixels are easy: dithering covers them with few colours. Moving pixels are
  // rare but they are the point, so they get most of the sample.
  const M = Math.min(n, 9000), pick = new Int32Array(M), cum = new Float64Array(n); let run = 0;
  for (let i = 0; i < n; i++) { let m = 0; for (let d = 3; d < D; d++) m += P[i * D + d] ** 2; run += bias + Math.sqrt(m); cum[i] = run; }
  for (let i = 0; i < M; i++) { const x = rand() * run; let a = 0, b = n - 1; while (a < b) { const m = (a + b) >> 1; if (cum[m] < x) a = m + 1; else b = m; } pick[i] = a; }
  const C = new Float32Array(colours * D), best = new Float32Array(M).fill(Infinity);
  const dist = (a, A, b, A2, lim) => { let s = 0; for (let d = 0; d < D; d++) { const e = A[a + d] - A2[b + d]; s += e * e; if (s > lim && (d & 7) === 7) return s; } return s; };
  let next = pick[0];
  for (let c = 0; c < colours; c++) {
    C.set(P.subarray(next * D, next * D + D), c * D);
    let tot = 0; for (let j = 0; j < M; j++) { const d = dist(pick[j] * D, P, c * D, C, best[j]); if (d < best[j]) best[j] = d; tot += best[j]; }
    let x = rand() * tot, j = 0; while (j < M - 1 && (x -= best[j]) > 0) j++; next = pick[j];
  }
  yield { step: 'guess', done: 0.3 };

  // 3. let each group settle on its own average
  const near = (arr, at, hint) => { let b = Infinity, bi = 0; if (hint >= 0) { b = dist(at, arr, hint * D, C, Infinity); bi = hint; } for (let c = 0; c < colours; c++) { const d = dist(at, arr, c * D, C, b); if (d < b) { b = d; bi = c; } } return bi; };
  const as = new Int16Array(M).fill(-1);
  for (let it = 0; it < rounds; it++) {
    const S = new Float64Array(colours * D), N = new Float64Array(colours);
    for (let j = 0; j < M; j++) { const c = near(P, pick[j] * D, as[j]); as[j] = c; N[c]++; for (let d = 0; d < D; d++) S[c * D + d] += P[pick[j] * D + d]; }
    for (let c = 0; c < colours; c++) if (N[c]) for (let d = 0; d < D; d++) C[c * D + d] = S[c * D + d] / N[c]; else C.set(P.subarray(pick[(rand() * M) | 0] * D).subarray(0, D), c * D);
    yield { step: 'settle', done: 0.3 + (0.4 * (it + 1)) / rounds };
  }

  // 4. paint. What one pixel gets wrong, for the whole clip, is handed to its
  // neighbours: error diffusion, but the error is a path and not a colour.
  const index = new Uint8Array(n), row = [new Float32Array((w + 2) * D), new Float32Array((w + 2) * D)], v = new Float32Array(D);
  for (let y = 0; y < h; y++) {
    const cur = row[y & 1], nxt = row[(y + 1) & 1], dir = y & 1 ? -1 : 1; nxt.fill(0);
    for (let q = 0; q < w; q++) {
      const x = dir > 0 ? q : w - 1 - q, i = y * w + x, e = (x + 1) * D;
      for (let d = 0; d < D; d++) v[d] = P[i * D + d] + cur[e + d] * dither;
      const c = near(v, 0, q ? index[i - dir] : -1); index[i] = c;
      for (let d = 0; d < D; d++) {
        const er = v[d] - C[c * D + d];
        cur[e + dir * D + d] += er * 0.4375; nxt[e - dir * D + d] += er * 0.1875; nxt[e + d] += er * 0.3125; nxt[e + dir * D + d] += er * 0.0625;
      }
    }
    if (y % 24 === 0) yield { step: 'paint', done: 0.7 + (0.25 * y) / h };
  }

  // 5. the film: each colour's path at full detail is the average of its pixels
  const film = new Uint8Array(count * colours * 3), S = new Float64Array(count * colours * 3), N = new Float64Array(colours);
  for (let i = 0; i < n; i++) N[index[i]]++;
  for (let t = 0; t < count; t++) for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) S[(t * colours + index[i]) * 3 + c] += frames[(t * n + i) * 3 + c];
  for (let t = 0; t < count; t++) for (let c = 0; c < colours; c++) for (let q = 0; q < 3; q++) film[(t * colours + c) * 3 + q] = N[c] ? Math.round(S[(t * colours + c) * 3 + q] / N[c]) : 0;
  return { index, film, counts: N };
}
