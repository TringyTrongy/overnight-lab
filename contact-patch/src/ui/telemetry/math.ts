// Graph arithmetic and the plain-words findings. No page here, so all of it is tested in Node.
import type { LapTelemetry } from '../../core/types';
import type { CornerRow } from '../../race/telemetry';
import { clamp, loopDelta } from '../../core/math';

export interface Range { a: number; b: number }
/** The closest zoom: 60 m of road, 12 samples. */
export const MIN_SPAN = 60;
export function clampRange(r: Range, length: number): Range { const span = clamp(r.b - r.a, Math.min(MIN_SPAN, length), length), a = clamp(r.a, 0, length - span); return { a, b: a + span }; }
/** Zooms by `factor` (below 1 = closer) and keeps the metre under the pointer where it is. */
export function zoomAt(r: Range, at: number, factor: number, length: number): Range { const span = clamp((r.b - r.a) * factor, Math.min(MIN_SPAN, length), length), f = clamp((at - r.a) / (r.b - r.a || 1), 0, 1); return clampRange({ a: at - f * span, b: at + (1 - f) * span }, length); }
export const panBy = (r: Range, d: number, length: number): Range => { const span = r.b - r.a, a = clamp(r.a + d, 0, Math.max(0, length - span)); return { a, b: a + span }; };
export const isWhole = (r: Range, length: number): boolean => r.b - r.a >= length - 0.5;
/** Index of the sample closest to s. */
export const nearestSample = (s: number, ds: number, n: number): number => (n < 1 ? -1 : clamp(Math.round(s / ds), 0, n - 1));
/** Round tick values covering lo..hi, about `count` of them. */
export function ticks(lo: number, hi: number, count: number): number[] {
  if (!(hi > lo) || count < 1) return [lo]; const raw = (hi - lo) / count, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p, step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p, o: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) o.push(k === 0 ? 0 : Number((k * step).toPrecision(12))); return o;
}
/** Places on the distance axis at round numbers: metres and kilometres, or feet and miles. */
export function axisTicks(a: number, b: number, count: number, mph = false): { s: number; text: string }[] {
  const far = b - a > (mph ? 1200 : 0), k = mph ? (far ? 1 / 1609.344 : 3.28084) : 1, neat = (v: number, d: number) => String(Number(v.toFixed(d)));
  return ticks(a * k, b * k, count).map(t => ({ s: t / k, text: mph ? (far ? neat(t, 2) + ' mi' : neat(t, 0) + ' ft') : t >= 1000 ? neat(t / 1000, b - a < 800 ? 2 : 1) + ' km' : t + ' m' }));
}
export function extent(list: readonly Float32Array[], i0: number, i1: number, out: { lo: number; hi: number }): void { let lo = Infinity, hi = -Infinity; for (const a of list) for (let i = Math.max(0, i0); i <= Math.min(a.length - 1, i1); i++) { const v = a[i]; if (v < lo) lo = v; if (v > hi) hi = v; } out.lo = Number.isFinite(lo) ? lo : 0; out.hi = Number.isFinite(hi) ? hi : 1; }
/** Draws one channel into the current path. With more samples than pixels it keeps the highest and lowest value of every pixel, so no spike is lost. Returns points written. */
export function tracePath(g: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void }, a: ArrayLike<number>, n: number, ds: number, r: Range, x0: number, w: number, y: (v: number) => number, step = false): number {
  const i0 = Math.max(0, Math.floor(r.a / ds)), i1 = Math.min(n - 1, Math.ceil(r.b / ds)), k = w / (r.b - r.a), X = (i: number) => x0 + (i * ds - r.a) * k; if (i1 < i0) return 0; let c = 0;
  if (i1 - i0 <= w * 1.5) { for (let i = i0; i <= i1; i++) { if (c === 0) g.moveTo(X(i), y(a[i])); else { if (step) { g.lineTo(X(i), y(a[i - 1])); c++; } g.lineTo(X(i), y(a[i])); } c++; } return c; }
  let col = NaN, lo = 0, hi = 0, last = 0; const flush = () => { if (c === 0) g.moveTo(col, y(lo)); else g.lineTo(col, y(lo)); if (hi !== lo) { g.lineTo(col, y(hi)); c++; } if (last !== hi) { g.lineTo(col, y(last)); c++; } c++; };
  for (let i = i0; i <= i1; i++) { const x = Math.round(X(i)), v = a[i]; if (x !== col) { if (!Number.isNaN(col)) flush(); col = x; lo = hi = last = v; } else { if (v < lo) lo = v; if (v > hi) hi = v; last = v; } } flush(); return c;
}
/** Seconds lost per 100 m around every sample, smoothed over `half` samples each way: where on the road the time goes. */
export function lossRate(delta: Float32Array, ds: number, half = 6): Float32Array { const n = delta.length, o = new Float32Array(n); for (let i = 0; i < n; i++) { const a = Math.max(0, i - half), b = Math.min(n - 1, i + half); o[i] = b > a ? ((delta[b] - delta[a]) / ((b - a) * ds)) * 100 : 0; } return o; }
/** Convex outline of a cloud of points, counter-clockwise. */
export function hull(x: ArrayLike<number>, y: ArrayLike<number>, n: number): [number, number][] {
  const p: [number, number][] = []; for (let i = 0; i < n; i++) p.push([x[i], y[i]]); if (n < 3) return p; p.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => { const o: [number, number][] = []; for (const q of list) { while (o.length > 1 && cr(o[o.length - 2], o[o.length - 1], q) <= 0) o.pop(); o.push(q); } o.pop(); return o; }; return [...half(p), ...half([...p].reverse())];
}
/** Laps can be laid over each other only when they come from the same road. */
export const sameRoad = (a: Pick<LapTelemetry, 'n' | 'ds'>, length: number): boolean => Math.abs(a.n * a.ds - length) <= a.ds * 2.5;
export const lost = (r: CornerRow): number => (r.delta ?? 0) + (r.deltaExit ?? 0);
/** Most time lost first. */
export const byLoss = (rows: readonly CornerRow[]): CornerRow[] => [...rows].sort((a, b) => lost(b) - lost(a));

export interface Finding { corner: string; s: number; loss: number; text: string }
const sec = (t: number) => Math.abs(t).toFixed(2) + ' s';
/** Plain one-line reasons, biggest loss first. `who` null speaks to the driver ("You brake"), otherwise about them ("Hana brakes"). */
export function findings(rows: readonly CornerRow[], length: number, o: { mph?: boolean; who?: string | null; max?: number } = {}): Finding[] {
  const k = o.mph ? 2.23694 : 3.6, u = o.mph ? 'mph' : 'km/h', max = o.max ?? 4, S = o.who || 'You', v = (you: string, they: string) => (o.who ? they : you), out: Finding[] = [];
  // Differences are taken between the rounded numbers, so the sentence always agrees with the table
  const describe = (r: CornerRow): string | null => {
    const q = r.ref; if (!q) return null; const loss = lost(r), gain = loss < 0, end = `${gain ? v('gain', 'gains') : v('lose', 'loses')} ${sec(loss)}`, br = r.brakeAt != null && q.brakeAt != null ? loopDelta(q.brakeAt, r.brakeAt, length) : 0, diff = (a: number, b: number) => Math.round(a * k) - Math.round(b * k), mn = diff(r.minSpeed, q.minSpeed), ex = diff(r.exitSpeed, q.exitSpeed), inn = r.delta ?? 0, exit = r.deltaExit ?? 0;
    const only = r.brakeAt != null && q.brakeAt == null, d = o.mph ? `${Math.round(Math.abs(br) * 3.28084)} ft` : `${Math.abs(Math.round(br))} m`, M = Math.abs(mn), E = Math.abs(ex);
    if (!gain) {
      // Most of it on the way out: the exit is the story
      if (exit > inn && ex < -1.5) return `${S} ${v('leave', 'leaves')} ${r.name} ${E} ${u} slower and ${end}`;
      if (only) return `${S} ${v('brake', 'brakes')} for ${r.name}, the other lap does not, and ${end}`;
      if (br <= -5) return `${S} ${v('brake', 'brakes')} ${d} earlier into ${r.name} and ${end}`;
      if (br >= 5 && (mn < -1 || ex < -1)) return `${S} ${v('brake', 'brakes')} ${d} later into ${r.name}, ${v('go', 'goes')} through slower and ${end}`;
      if (mn < -1.5) return `${S} ${v('are', 'is')} ${M} ${u} slower in the middle of ${r.name} and ${end}`;
      if (ex < -1.5) return `${S} ${v('leave', 'leaves')} ${r.name} ${E} ${u} slower and ${end}`;
      return `${S} ${end} around ${r.name}`;
    }
    if (br >= 5) return `${S} ${v('brake', 'brakes')} ${d} later into ${r.name} and ${end}`; if (ex > 1.5 && exit < inn) return `${S} ${v('leave', 'leaves')} ${r.name} ${E} ${u} faster and ${end}`; if (mn > 1.5) return `${S} ${v('carry', 'carries')} ${M} ${u} more through ${r.name} and ${end}`; return `${S} ${end} around ${r.name}`;
  };
  const L = byLoss(rows); for (const r of L) { if (out.length >= max || lost(r) < 0.02) break; const t = describe(r); if (t) out.push({ corner: r.name, s: r.s0, loss: lost(r), text: t }); }
  const best = L[L.length - 1]; if (out.length < max && best && lost(best) < -0.02) { const t = describe(best); if (t) out.push({ corner: best.name, s: best.s0, loss: lost(best), text: t }); }
  return out;
}
/** "Turn 12" -> "12" for a crowded axis; real names keep their first word. */
export const shortCorner = (n: string): string => /^Turn (\d+)$/.exec(n)?.[1] ?? n;
