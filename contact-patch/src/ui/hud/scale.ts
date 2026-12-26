// The one colour scale of the game: tyre temperature. Everything else (delta, brakes, flags) borrows its four colours.
export interface Palette { cold: string; good: string; warn: string; bad: string; faster: string; slower: string; ink: string; dim: string; faint: string; panel: string; ground: string; throttle: string; brake: string; lut: string[] }
type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** Stops in "windows away from the optimum": 0 is perfect, -1 the cold edge of the useful window, +1 the hot edge. */
const STOPS: [number, string][] = [[-2.6, '#2f6fd6'], [-1.5, '#4d9fe3'], [-0.85, '#46b09b'], [-0.35, '#50b768'], [0.45, '#5fbb62'], [1.1, '#e9bf38'], [1.7, '#ee8a3a'], [2.3, '#ee5440']];
/** Same meaning for colour-blind drivers, on the theme's safe colours: blue, pale, yellow, vermilion. Lightness peaks at the optimum. */
const SAFE: [number, string][] = [[-2.6, '#2861c9'], [-1.5, '#3f86f0'], [-0.85, '#74b8ee'], [-0.35, '#9ad8ee'], [0.45, '#b9e2e6'], [1.1, '#f3cb45'], [1.7, '#ec8f2e'], [2.3, '#e0581a']];
export const LUT_MIN = -2.6, LUT_MAX = 2.4, LUT_N = 101;
function mix(stops: [number, string][], x: number): string {
  if (x <= stops[0][0]) return stops[0][1]; const e = stops[stops.length - 1]; if (x >= e[0]) return e[1];
  let i = 0; while (stops[i + 1][0] < x) i++; const a = hex(stops[i][1]), b = hex(stops[i + 1][1]), t = (x - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
}
const build = (s: [number, string][]) => Array.from({ length: LUT_N }, (_, i) => mix(s, LUT_MIN + ((LUT_MAX - LUT_MIN) * i) / (LUT_N - 1)));
const neutral = { ink: '#edebe4', dim: '#b0b5b6', faint: '#5c656a', panel: '#121517', ground: '#0a0c0d' };
export const PALETTE: Palette = { cold: '#4d9fe3', good: '#58ba66', warn: '#e9bf38', bad: '#ee5440', faster: '#58ba66', slower: '#ee5440', throttle: '#58ba66', brake: '#ee5440', ...neutral, lut: build(STOPS) };
export const PALETTE_SAFE: Palette = { cold: '#3f86f0', good: '#9ad8ee', warn: '#f3cb45', bad: '#e0581a', faster: '#9ad8ee', slower: '#e0581a', throttle: '#9ad8ee', brake: '#e0581a', ...neutral, lut: build(SAFE) };
/** Same numbers as src/ui/theme.css. */
export const paletteFor = (safe: boolean): Palette => (safe ? PALETTE_SAFE : PALETTE);
/** Distance from the optimum in half-windows. */
export const tempUnits = (t: number, optimal: number, window: number): number => (t - optimal) / (window > 0 ? window : 1);
export const lutIndex = (x: number): number => { if (!(x > LUT_MIN)) return 0; if (x >= LUT_MAX) return LUT_N - 1; return Math.round(((x - LUT_MIN) / (LUT_MAX - LUT_MIN)) * (LUT_N - 1)); };
/** Colour of a temperature. No allocation: looks a string up. */
export const tempColour = (p: Palette, t: number, optimal: number, window: number): string => p.lut[lutIndex(tempUnits(t, optimal, window))];
export type TempState = 'cold' | 'good' | 'warm' | 'hot';
export const tempState = (t: number, optimal: number, window: number): TempState => { const x = tempUnits(t, optimal, window); return x < -1 ? 'cold' : x <= 0.85 ? 'good' : x <= 1.8 ? 'warm' : 'hot'; };
/** Brakes have a much wider window than tyres. */
export const BRAKE_WINDOW = 230;
