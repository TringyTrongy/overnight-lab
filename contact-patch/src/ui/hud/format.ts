// Numbers as people read them. All pure, all cheap: callers only format when the rounded value changes.
const MINUS = '\u2212';
const p2 = (n: number) => (n < 10 ? '0' + n : '' + n);
const p3 = (n: number) => (n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n);
export const NONE = '\u2013';

/** 83.4567 -> "1:23.457", 59.9 -> "59.900", null -> "–". `digits` 0..3 decimals. */
export function fmtLap(t: number | null | undefined, digits: 0 | 1 | 2 | 3 = 3): string {
  if (t == null || !Number.isFinite(t)) return NONE;
  const neg = t < 0, k = digits === 3 ? 1000 : digits === 2 ? 100 : digits === 1 ? 10 : 1;
  const q = Math.round(Math.abs(t) * k), whole = Math.floor(q / k), f = q - whole * k, h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), s = whole % 60;
  const frac = digits === 0 ? '' : '.' + (digits === 3 ? p3(f) : digits === 2 ? p2(f) : f);
  return (neg && q > 0 ? MINUS : '') + (h > 0 ? h + ':' + p2(m) + ':' + p2(s) : m > 0 ? m + ':' + p2(s) : '' + s) + frac;
}
/** A running clock: truncates instead of rounding, so it never shows a time that has not happened yet. */
export const fmtClock = (tenths: number): string => fmtLap(tenths / 10, 1);
/** Signed difference with a real minus: -0.2134 -> "−0.21", 0.004 -> "0.00". */
export function fmtDelta(d: number | null | undefined, digits = 2): string {
  if (d == null || !Number.isFinite(d)) return NONE;
  const a = Math.abs(d), s = a >= 100 ? a.toFixed(0) : a.toFixed(digits);
  return (Number(s) === 0 ? '' : d < 0 ? MINUS : '+') + s;
}
/** Gap to another car: seconds, or laps for a lapped car, or a dash. */
export function fmtGap(gap: number | null | undefined, lapsDown = 0, digits = 1): string {
  if (lapsDown > 0) return '+' + lapsDown + (lapsDown === 1 ? ' lap' : ' laps');
  if (gap == null || !Number.isFinite(gap)) return NONE;
  const a = Math.abs(gap); if (a >= 59.95) return (gap < 0 ? MINUS : '+') + fmtLap(a, 1);
  const s = a.toFixed(digits); return (gap < 0 && Number(s) !== 0 ? MINUS : '+') + s;
}
export const fmtGear = (g: number): string => (g < 0 ? 'R' : g === 0 ? 'N' : '' + g);
export const KMH = 3.6, MPH = 2.2369362920544;
export const fmtInt = (n: number): string => '' + n;
export const fmtDeg = (n: number): string => n + '°';
export const fmtPct = (n: number): string => n + '%';
/** "Fuel 6.2 laps" number: one decimal below 10, whole laps above. The key is tenths of a lap. */
export const fmtFuelLaps = (tenths: number): string => (tenths < 0 ? NONE : tenths >= 100 ? '' + Math.floor(tenths / 10) : (tenths / 10).toFixed(1));
export function wetWord(w: number): string { return w < 0.05 ? 'Dry' : w < 0.35 ? 'Damp' : w < 0.7 ? 'Wet' : 'Standing water'; }
export function rainWord(r: number): string { return r < 0.03 ? '' : r < 0.35 ? 'Light rain' : r < 0.7 ? 'Rain' : 'Heavy rain'; }
export const COMPOUND: Record<string, { letter: string; name: string }> = { road: { letter: 'R', name: 'Road' }, soft: { letter: 'S', name: 'Soft' }, medium: { letter: 'M', name: 'Medium' }, hard: { letter: 'H', name: 'Hard' }, wet: { letter: 'W', name: 'Wet' } };
