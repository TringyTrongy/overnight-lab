import { run, line, needed, height, G } from './fall.js';
// Turns a run into something you can watch. Each domino gets about the same time on screen, though the real ones take longer and longer.
export const LAST = 3.6, SETTLE = 1.7;
export const speed = (n) => Math.max(2.3, Math.min(5.5, n / 11.5));
export function show(r, gap) { const R = run(r, { gap }), good = R.all, end = good ? R.n - 1 : R.down, rate = speed(R.n), S = R.start; return { ...R, good, end, rate, length: good ? end / rate + LAST : Math.max(0, end - 1) / rate + SETTLE }; }
// What's on screen s seconds in: the real time, and how far along the line it's got.
export function moment(P, s) {
  const S = P.start; let p = s * P.rate; const last = P.good ? P.end : Math.max(0, P.end - 1); if (p < last) { const i = Math.floor(p), f = p - i, a = S[i], b = S[i + 1], q = Math.sqrt(P.r), k = (q ** f - 1) / (q - 1); return { t: a + (b - a) * k, p }; }
  const over = s - last / P.rate, long = P.good ? LAST - 0.25 : SETTLE; return { t: S[last] + (P.t - S[last]) * Math.min(1, over / long), p: last + (P.good ? 0 : Math.min(0.6, over)) };
}
export { line, needed, height, G };
