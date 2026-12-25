// A dirt road that gets driven over. Metres, seconds, kilograms.
// One wheel on a tyre that acts as a spring, carrying the axle, with the bus above it on softer springs. It presses the dirt down harder in some places than others, and the dirt also slumps back flat a little.
export const G = 9.81, LONG = 24, BASE = 4.3, N = 960, DX = LONG / N;
export const BUS = { axle: 420, body: 2600, tyre: 1.5e6, spring: 0.9e5, damp: 9e3, tyreDamp: 2.2e3 };
export const DIRT = { dig: 1.9e-8, slump: 0.00011 };
export const dice = (n) => () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
export function road(seed = 5, rough = 0.0012) { const r = dice(seed), h = new Float64Array(N), raw = Array.from({ length: N }, () => r() - 0.5); for (let i = 0; i < N; i++) { let a = 0; for (let k = -4; k <= 4; k++) a += raw[(i + k + N) % N] * (1 - Math.abs(k) / 5); h[i] = a * rough; } level(h); return { h, passes: 0, x: 0, y: 0, vy: 0, b: 0, vb: 0, push: new Float64Array(N), air: 0, shake: 0, seen: 0 }; }
function level(h) { let m = 0; for (const a of h) m += a; m /= N; for (let i = 0; i < N; i++) h[i] -= m; }
export const at = (h, x) => { const u = (((x / DX) % N) + N) % N, i = Math.floor(u), f = u - i; return h[i] * (1 - f) + h[(i + 1) % N] * f; };
const W = BUS.axle + BUS.body, SIT = (W * G) / BUS.tyre, SAG = (BUS.body * G) / BUS.spring;
// Drives v metres a second for dt. y is the axle and b the bus, both measured from where they'd sit on a flat road.
export function drive(s, v, dt, wear = 1) {
  const steps = Math.max(1, Math.ceil((v * dt) / (DX * 0.5)), Math.ceil(dt / 0.0005)), h = dt / steps;
  for (let k = 0; k < steps; k++) {
    const g = at(s.h, s.x), slope = (at(s.h, s.x + DX) - at(s.h, s.x - DX)) / (2 * DX), squash = SIT + g - s.y, F = squash > 0 ? Math.max(0, BUS.tyre * squash + BUS.tyreDamp * (slope * v - s.vy)) : 0, S = BUS.spring * (SAG + s.y - s.b) + BUS.damp * (s.vy - s.vb);
    s.vy += ((F - S) / BUS.axle - G) * h; s.vb += (S / BUS.body - G) * h; s.y += s.vy * h; s.b += s.vb * h; const i = Math.round(s.x / DX) % N; if (wear) s.push[(i + N) % N] += F * wear * h * v / DX; s.F = F; if (F <= 0) s.air += h; s.seen += h; s.shake += ((S / BUS.body - G) ** 2) * h;
    s.x += v * h; if (s.x >= LONG) { s.x -= LONG; if (wear) settle(s, wear); }
  }
  return s;
}
// After each pass: where it was pressed harder than average the dirt goes down, and everything slumps a little.
export function settle(s, wear = 1) {
  const p = s.push, h = s.h, n = new Float64Array(N); let m = 0; for (const a of p) m += a; m /= N; for (let i = 0; i < N; i++) { const a = h[(i - 1 + N) % N], b = h[(i + 1) % N]; let q = 0; for (let k = -2; k <= 2; k++) q += p[(i + k + N) % N] * [0.12, 0.23, 0.3, 0.23, 0.12][k + 2]; n[i] = h[i] - DIRT.dig * (q - m) + (DIRT.slump * wear * (a + b - 2 * h[i])) / (DX * DX); }
  // Dirt can't stand steeper than it slides.
  for (let r = 0; r < 3; r++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, d = n[i] - n[j], lim = 0.42 * DX; if (Math.abs(d) > lim) { const c = (Math.abs(d) - lim) / 2 * Math.sign(d); n[i] -= c; n[j] += c; } }
  h.set(n); level(h); p.fill(0); s.passes += wear;
}
export const height = (s) => { let m = 0; for (const a of s.h) m += a * a; return Math.sqrt(m / N) * 2 * Math.SQRT2; };
// How far apart the bumps are, from how often the road crosses its own average.
export function gap(s) { let best = 0, at2 = 0; for (let k = 6; k < 90; k++) { let c = 0, d = 0; for (let i = 0; i < N; i++) { const a = (2 * Math.PI * k * i) / N; c += s.h[i] * Math.cos(a); d += s.h[i] * Math.sin(a); } const q = c * c + d * d; if (q > best) { best = q; at2 = k; } } return LONG / at2; }
