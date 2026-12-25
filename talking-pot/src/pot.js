// Turns sound into a pot, and a pot back into sound.
// The outer wall is one long spiral of points. Each point is one sound sample: how far it sticks out is the sample's value.
export const RATE = 8000, TURN = 512, PITCH = 2, FOOT = 5, MM = 1.4, IN = 128;

const smooth = (x, k) => { const y = new Float32Array(x.length); let s = x[0]; for (let i = 0; i < x.length; i++) y[i] = s += (x[i] - s) * k; for (let i = x.length - 1; i >= 0; i--) y[i] = s += (y[i] - s) * k; return y; };

// Loudness swells the silhouette, slowly enough that it stays below anything you can hear.
// Under it lies a potter's habit: short pots open like a bowl, tall ones get a belly and a neck.
const curve = (q, K) => { let i = 1; while (i < K.length - 2 && q > K[i][0]) i++; const [a, b] = [K[i - 1], K[i]], t = Math.max(0, Math.min(1, (q - a[0]) / (b[0] - a[0]))), m = j => { const l = K[Math.max(0, j - 1)], h = K[Math.min(K.length - 1, j + 1)]; return (h[1] - l[1]) / (h[0] - l[0]); }, d = b[0] - a[0]; if (q > b[0]) return curve(q, K.slice(i)); return a[1] * (1 + 2 * t) * (1 - t) ** 2 + m(i - 1) * d * t * (1 - t) ** 2 + b[1] * t * t * (3 - 2 * t) + m(i) * d * t * t * (t - 1); };
const BOWL = [[0, 25], [.3, 38], [.7, 48], [1, 52]], VASE = [[0, 25], [.18, 35], [.45, 44], [.72, 33], [.88, 24], [1, 30]];
export function silhouette(sound, peak = 0) {
  const block = 64, n = Math.ceil(sound.length / block), e = new Float32Array(n); let top = peak * .5;
  for (let b = 0; b < n; b++) { let s = 0; for (let i = b * block; i < Math.min(sound.length, (b + 1) * block); i++) s += sound[i] ** 2; e[b] = Math.sqrt(s / block); }
  const s = smooth(smooth(e, .06), .06), r = new Float32Array(sound.length), H = Math.max(1, sound.length / TURN), v = Math.max(0, Math.min(1, (H - 16) / 26)); for (const x of s) top = Math.max(top, x);
  for (let i = 0; i < r.length; i++) { const q = i / block - .5, a = Math.max(0, Math.min(n - 1, q | 0)), b = Math.min(n - 1, a + 1), l = (s[a] + (s[b] - s[a]) * Math.max(0, Math.min(1, q - a))) / (top || 1), h = i / r.length; r[i] = curve(h, BOWL) * (1 - v) + curve(h, VASE) * v + 17 * (l - .45) * Math.min(1, i / TURN / 5) * (1 - .35 * h); }
  return smooth(r, .004);
}

// whole turns only, trimmed of silence at both ends, and evened out in level
export function prepare(raw) {
  let peak = 0; for (const v of raw) peak = Math.max(peak, Math.abs(v)); if (peak < 1e-4) return null;
  const w = 160, loud = i => { let s = 0; for (let k = i; k < Math.min(raw.length, i + w); k++) s += Math.abs(raw[k]); return s / w > peak * .035; }; let a = 0, b = raw.length - w; while (a < b && !loud(a)) a += w; while (b > a && !loud(b)) b -= w;
  a = Math.max(0, a - 700); b = Math.min(raw.length, b + 1500); const rows = Math.max(9, Math.ceil((b - a) / TURN)), out = new Float32Array(rows * TURN + 1);
  for (let i = 0; i < b - a; i++) { const edge = Math.min(1, i / 200, (b - a - i) / 200); out[i] = raw[a + i] / peak * edge; }
  const lev = smooth(out.map(Math.abs), .006); let top = 0; for (let i = 0; i < out.length; i++) top = Math.max(top, Math.abs(out[i] *= (lev[i] + .02) ** -.45)); return out.map(v => v / top);  // quiet syllables brought up, like any voice recorder
}

// outer wall of the pot: x, y, z in millimetres with z up
export function wall(sound, body, amp, out, from = 0, to = sound.length) {
  for (let i = from; i < to; i++) { const a = i / TURN * Math.PI * 2, r = body[i] + sound[i] * amp; out[i * 3] = Math.cos(a) * r; out[i * 3 + 1] = Math.sin(a) * r; out[i * 3 + 2] = FOOT + i * PITCH / TURN; } return out;
}

// a closed solid: foot, wall, lip, inside
export function solid(outer, body) {
  const off = z => (Math.floor(z * TURN / PITCH) + .5) * PITCH / TURN;  // between two heights of the spiral, never on one
  const N = outer.length / 3, P = Array.from(outer), T = [], tri = (a, b, c) => T.push(a, b, c), add = (x, y, z) => (P.push(x, y, z), P.length / 3 - 1), ring = (n, z, r) => { const s = P.length / 3; for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, q = typeof r === 'function' ? r(k) : r; add(Math.cos(a) * q, Math.sin(a) * q, z); } return s; };
  const top = N - 1 - TURN, zTop = FOOT + (N - 1) * PITCH / TURN;
  for (let i = 0; i < top; i++) { tri(i, i + 1, i + TURN + 1); tri(i, i + TURN + 1, i + TURN); }
  const f0 = ring(TURN, 0, body[0] - 1.5), fc = add(0, 0, 0);
  for (let k = 0; k < TURN; k++) { const n = (k + 1) % TURN; tri(f0 + k, f0 + n, k + 1); tri(f0 + k, k + 1, k); tri(fc, f0 + n, f0 + k); } tri(f0, 0, TURN);
  let l = ring(TURN, zTop + 1.2, k => body[N - 1] - .3); for (let k = 0; k < TURN; k++) { const n = (k + 1) % TURN; tri(top + k, top + k + 1, l + n); tri(top + k, l + n, l + k); } tri(top, l, N - 1);
  const l2 = ring(TURN, zTop + 1.9, body[N - 1] - 1.6); for (let k = 0; k < TURN; k++) { const n = (k + 1) % TURN; tri(l + k, l + n, l2 + n); tri(l + k, l2 + n, l2 + k); }
  const m = TURN / IN; let r = ring(IN, zTop + 1.1, body[N - 1] - 3.2); for (let j = 0; j < IN; j++) { const jn = (j + 1) % IN; for (let k = 0; k < m; k++) tri(l2 + j * m + k, l2 + (j * m + k + 1) % TURN, r + j); tri(l2 + ((j + 1) * m) % TURN, r + jn, r + j); }
  const floor = FOOT + 1.013, steps = Math.max(3, Math.round((zTop - floor) / 3)); for (let s = 1; s <= steps; s++) { const z = zTop + (floor - zTop) * s / steps, i = Math.min(N - 1, Math.max(0, Math.round((z - FOOT) / PITCH * TURN))), q = ring(IN, off(z), (body[i] - 4) * (s === steps ? .86 : 1)); for (let j = 0; j < IN; j++) { const n = (j + 1) % IN; tri(r + j, r + n, q + n); tri(r + j, q + n, q + j); } r = q; }
  const c = add(0, 0, off(floor - .3)); for (let j = 0; j < IN; j++) tri(r + j, r + (j + 1) % IN, c); return { points: Float32Array.from(P), tris: Uint32Array.from(T) };
}

export function toSTL({ points: p, tris: t }) {
  const n = t.length / 3, b = new ArrayBuffer(84 + n * 50), v = new DataView(b); new Uint8Array(b).set(new TextEncoder().encode('Talking Pot. The sound is in the outer wall. Units: mm')); v.setUint32(80, n, true);
  for (let i = 0, o = 84; i < n; i++, o += 50) { const [a, q, c] = [t[i * 3] * 3, t[i * 3 + 1] * 3, t[i * 3 + 2] * 3], ux = p[q] - p[a], uy = p[q + 1] - p[a + 1], uz = p[q + 2] - p[a + 2], wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2]; const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz) || 1; [nx / l, ny / l, nz / l, p[a], p[a + 1], p[a + 2], p[q], p[q + 1], p[q + 2], p[c], p[c + 1], p[c + 2]].forEach((x, k) => v.setFloat32(o + k * 4, x, true)); }
  return b;
}

// Only the corners of the triangles are read, in whatever order they come.
export function stlPoints(buf) {
  const v = new DataView(buf); if (buf.byteLength < 84) throw Error('empty'); const n = v.getUint32(80, true); if (buf.byteLength !== 84 + n * 50) throw Error('not a binary STL'); const p = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) p[i * 9 + k] = v.getFloat32(84 + i * 50 + 12 + k * 4, true); return p;
}

// The needle: follow the wall by height alone. Rings share a height between many points; on the spiral every height is unique.
export function trace(p) {
  const at = new Map(); for (let i = 0; i < p.length; i += 3) { const z = p[i + 2], q = at.get(z); if (q === undefined) at.set(z, i); else if (q >= 0 && (Math.abs(p[q] - p[i]) > 1e-5 || Math.abs(p[q + 1] - p[i + 1]) > 1e-5)) at.set(z, -1); }
  const z = []; for (const [h, i] of at) if (i >= 0 && Math.hypot(p[i], p[i + 1]) > 1) z.push([h, i]); z.sort((a, b) => a[0] - b[0]); if (z.length < TURN * 3 + 1 || (z.length - 1) % TURN) throw Error('no groove'); return Float32Array.from(z, ([, i]) => Math.hypot(p[i], p[i + 1]));
}

// distance from the axis along the groove, minus the slow shape of the pot, is the sound
export function listen(radius) {
  let s = Float32Array.from(radius); for (let k = 0; k < 2; k++) { const m = smooth(s, .06); s = s.map((v, i) => v - m[i]); } let peak = 0; for (const v of s) peak = Math.max(peak, Math.abs(v)); return s.map(v => v / (peak || 1));
}

// split a traced groove back into its sound and its slow shape, so that an opened pot is the same pot
export function split(radius) { const m = smooth(smooth(radius, .02), .02); return { sound: Float32Array.from(radius, (r, i) => (r - m[i]) / MM), body: m }; }
