// Pictures drawn in the board's own colours: circuits, height, sky, strips and gearing.
import type { CarSpec, Environment, TrackDef } from '../../core/types';
import { clamp, clamp01, lerp, smoothstep } from '../../core/math';
import { Rng } from '../../core/rng';
import { TrackModel } from '../../track/model';
import { drawTrackMap, drawTrackProfile } from '../../track/draw2d';
import { trackStats, type TrackStats } from '../../track/stats';
import { h, svg } from './dom';
import { gearSpeed } from './format';

export const token = (name: string, el: Element = document.documentElement) => getComputedStyle(el).getPropertyValue('--cp-' + name).trim();
export const font = (px: number, width = 85, weight = 550) => `${weight} ${Math.max(13, px)}px "Saira Variable", sans-serif` + (width ? '' : '');
export interface Plot { el: HTMLElement; redraw(): void }
/** A canvas that follows the size of its box and stays sharp. `draw` works in CSS pixels. */
export function plot(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, o: { label: string; height?: string; cls?: string }): Plot {
  const cv = h('canvas', { role: 'img', 'aria-label': o.label, style: { position: 'absolute', inset: '0', width: '100%', height: '100%' } }) as HTMLCanvasElement, el = h('div', { class: o.cls, style: { position: 'relative', 'min-height': o.height ?? '0', ...(o.height ? { height: o.height } : {}) } }, cv); let W = 0, H = 0;
  const redraw = () => { if (W < 4 || H < 4) return; const d = Math.min(3, devicePixelRatio || 1); cv.width = Math.round(W * d); cv.height = Math.round(H * d); const g = cv.getContext('2d'); if (!g) return; g.setTransform(d, 0, 0, d, 0, 0); (g as unknown as { fontStretch: string }).fontStretch = 'condensed'; draw(g, W, H); };
  new ResizeObserver(e => { const r = e[0].contentRect; if (Math.abs(r.width - W) > 0.5 || Math.abs(r.height - H) > 0.5) { W = r.width; H = r.height; redraw(); } }).observe(el);
  document.fonts?.ready.then(() => { if (W) redraw(); }); return { el, redraw };
}
const models = new WeakMap<TrackDef, { model: TrackModel; stats: TrackStats }>();
/** Geometry without terrain, built once per definition. */
export function track(def: TrackDef): { model: TrackModel; stats: TrackStats } { let m = models.get(def); if (!m) { const model = new TrackModel(def, { terrain: false, ds: 2 }); models.set(def, (m = { model, stats: trackStats(model) })); } return m; }

const mapColours = () => ({ road: token('ink'), edge: token('ink'), line: token('ink'), start: token('ink'), label: token('ink-2'), halo: token('night'), pit: token('rail-2'), wall: token('rail-2') });
/** The circuit as a ribbon, with corner names, start line and pit lane. */
export function trackMap(get: () => TrackDef | null): Plot {
  return plot((g, w, hh) => {
    const def = get(); if (!def) return; const small = w < 420 || hh < 260, pad = clamp(Math.min(w, hh) * 0.09, 6, small ? 26 : 56);
    const { model } = track(def); drawTrackMap(g, model, { x: 0, y: 0, w, h: hh, style: 'line', lineWidth: clamp(Math.min(w, hh) / 70, 3, 9), pad: small ? pad : 56, rotation: 'auto', names: !small, colours: mapColours(), font: font(14) });
  }, { label: 'Map of the circuit', cls: 'cp-grow' });
}
export const elevation = (get: () => TrackDef | null, feet: () => boolean = () => false): Plot => plot((g, w, hh) => { const def = get(); if (def) drawTrackProfile(g, track(def).model, { kind: 'elevation', feet: feet(), x: 2, y: 4, w: w - 4, h: hh - 6, colours: mapColours(), font: font(13) }); }, { label: 'Height of the road over one lap', height: '6.2rem' });
/** A tiny outline for lists, as SVG so it takes the colour of its plate. */
export function trackIcon(def: TrackDef, size = 2.6): SVGElement {
  const m = track(def).model, b = m.bounds, w = b.maxX - b.minX, hh = b.maxZ - b.minZ, k = Math.max(w, hh) || 1, pad = k * 0.08, st = Math.max(1, Math.round(m.n / 90)); let d = '';
  for (let i = 0; i < m.n; i += st) d += `${i ? 'L' : 'M'}${(m.x[i] - b.minX + (k - w) / 2).toFixed(0)} ${(m.z[i] - b.minZ + (k - hh) / 2).toFixed(0)}`;
  return svg('svg', { viewBox: `${-pad} ${-pad} ${k + 2 * pad} ${k + 2 * pad}`, 'aria-hidden': 'true', style: { width: size + 'rem', height: size + 'rem', display: 'block' } }, svg('path', { d: d + 'Z', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }));
}

type RGB = [number, number, number];
const SKY: [number, RGB, RGB][] = [[0, [9, 12, 20], [16, 20, 30]], [5, [18, 24, 40], [40, 42, 54]], [6.2, [58, 76, 100], [196, 142, 110]], [8, [92, 128, 160], [186, 194, 194]], [13, [84, 128, 170], [178, 198, 206]], [17, [88, 122, 154], [206, 188, 160]], [19.2, [52, 66, 94], [204, 122, 84]], [20.5, [22, 28, 46], [70, 60, 72]], [24, [9, 12, 20], [16, 20, 30]]];
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], css = (c: RGB, a = 1) => `rgb(${c.map(Math.round).join(' ')} / ${a})`;
/** What the sky and the road will look like: hour, cloud, rain and standing water. */
export const skyView = (get: () => Partial<Environment>): Plot => plot((g, w, hh) => {
  const e = { timeOfDay: 14, cloud: 0.2, rain: 0, wetness: 0, ...get() }, t = clamp(e.timeOfDay, 0, 24), H = hh * 0.66; let i = 0; while (i < SKY.length - 2 && SKY[i + 1][0] < t) i++; const f = clamp01((t - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]));
  let top = mix(SKY[i][1], SKY[i + 1][1], f), low = mix(SKY[i][2], SKY[i + 1][2], f); const lum = (top[0] + top[1] + top[2]) / 3, grey: RGB = [lum * 0.86, lum * 0.9, lum * 0.93]; top = mix(top, grey, e.cloud * 0.85); low = mix(low, [grey[0] * 1.25, grey[1] * 1.25, grey[2] * 1.25], e.cloud * 0.85); const dk = 1 - e.rain * 0.35; top = top.map(v => v * dk) as RGB; low = low.map(v => v * dk) as RGB;
  const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, css(top)); s.addColorStop(1, css(low)); g.fillStyle = s; g.fillRect(0, 0, w, H);
  const a = ((t - 6) / 13) * Math.PI, sx = w * (0.08 + 0.84 * clamp01((t - 6) / 13)), sy = H - Math.sin(a) * H * 0.78, up = t > 6 && t < 19; g.save(); g.beginPath(); g.rect(0, 0, w, H); g.clip();
  g.strokeStyle = 'rgb(255 255 255 / .22)'; g.setLineDash([2, 6]); g.beginPath(); for (let k = 0; k <= 40; k++) { const x = w * (0.08 + (0.84 * k) / 40), y = H - Math.sin((k / 40) * Math.PI) * H * 0.78; if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); g.setLineDash([]);
  const r = new Rng(7); if (!up) { g.fillStyle = `rgb(255 255 255 / ${0.7 * (1 - e.cloud) * smoothstep(19.2, 21, t < 12 ? t + 24 : t)})`; for (let k = 0; k < 60; k++) g.fillRect(r.next() * w, r.next() * H * 0.8, 1.3, 1.3); } else { g.fillStyle = `rgb(255 246 224 / ${1 - e.cloud * 0.75})`; g.beginPath(); g.arc(sx, sy, Math.max(9, hh * 0.05), 0, 7); g.fill(); }
  const n = e.cloud < 0.15 ? 0 : Math.round(e.cloud * 16); for (let k = 0; k < n; k++) { const x = r.next() * w * 1.1 - w * 0.05, y = H * (0.08 + r.next() * 0.5), q = hh * (0.05 + r.next() * 0.08), c = mix(low, [235, 238, 240], 0.25 * dk * clamp01(lum / 90)); g.fillStyle = css(c, 0.6); g.beginPath(); for (const [dx, dy, m] of [[-2.1, 0.12, 0.55], [-1.1, -0.1, 0.85], [0.2, -0.24, 1], [1.4, -0.02, 0.8], [2.3, 0.16, 0.5]]) { g.moveTo(x + dx * q + q * m * 1.5, y + dy * q); g.ellipse(x + dx * q, y + dy * q, q * m * 1.5, q * m * 0.42, 0, 0, Math.PI * 2); } g.fill(); } g.restore();
  g.fillStyle = css(mix(low, [14, 17, 19], 0.8)); let x = 0; const q = new Rng(3); while (x < w) { const k = 18 + q.next() * 46; g.fillRect(x, H - 4 - q.next() * hh * 0.05, k + 1, hh * 0.08); x += k; }
  const base = mix([52, 54, 56], [20, 22, 25], clamp01(1 - lum / 110)), gr = g.createLinearGradient(0, H, 0, hh); gr.addColorStop(0, css(mix(base, low, 0.12 + e.wetness * 0.62))); gr.addColorStop(1, css(mix(base, top, e.wetness * 0.35))); g.fillStyle = gr; g.fillRect(0, H, w, hh - H);
  g.fillStyle = css(mix(base, [226, 226, 218], 0.75), 0.85); g.beginPath(); g.moveTo(w * 0.495, H); g.lineTo(w * 0.505, H); g.lineTo(w * 0.56, hh); g.lineTo(w * 0.44, hh); g.fill();
  if (up && e.wetness > 0.15) { g.fillStyle = `rgb(255 246 224 / ${0.28 * e.wetness * (1 - e.cloud * 0.7)})`; g.fillRect(sx - hh * 0.05, H, hh * 0.1, hh - H); }
  if (e.rain > 0.02) { g.strokeStyle = `rgb(214 224 232 / ${0.18 + e.rain * 0.3})`; g.lineWidth = 1; g.beginPath(); const m = Math.round(w * hh * 0.0016 * e.rain); for (let k = 0; k < m; k++) { const a0 = r.next() * w, b0 = r.next() * hh, l = 8 + e.rain * 16; g.moveTo(a0, b0); g.lineTo(a0 - l * 0.22, b0 + l); } g.stroke(); }
}, { label: 'Preview of the weather and the time of day', cls: 'cp-grow' });

export interface StripRow { label: string; unit: string; value: number; others: number[]; format: (v: number) => string; note?: string }
/** One line per measure. Each scale starts at zero; ticks are the other cars, the plate is the chosen one. */
export function strips(rows: StripRow[]): HTMLElement {
  return h('div', { class: 'cp-strips' }, rows.map(r => { const max = Math.max(r.value, ...r.others) * 1.04 || 1; return h('div', { class: 'cp-strip' }, h('span', { class: 'cp-small cp-dim' }, r.label), h('span', { class: 'cp-strip-bar', role: 'img', 'aria-label': `${r.label}: ${r.format(r.value)} ${r.unit}` }, h('i', { style: { width: (r.value / max) * 100 + '%' } }), r.others.map(o => h('u', { style: { left: (o / max) * 100 + '%' } }))), h('span', { class: 'cp-num' }, r.format(r.value), h('small', { class: 'cp-small cp-dim' }, ' ' + r.unit))); }));
}
/** Road speed against engine speed for every gear, from the real ratios. The dashed line is the reference final drive. */
export const gearChart = (get: () => { spec: CarSpec; final: number; mph: boolean }): Plot => plot((g, w, hh) => {
  const { spec, final, mph } = get(), k = mph ? 2.23694 : 3.6, n = spec.gearbox.ratios.length, lim = spec.engine.limiter, L = 44, B = 22, T = 18, R = 10, vm = Math.max(gearSpeed(spec, n - 1, lim, final), gearSpeed(spec, n - 1, lim)) * k * 1.05, X = (v: number) => L + (v / vm) * (w - L - R), Y = (r: number) => hh - B - (r / lim) * (hh - B - T);
  g.font = font(13); g.fillStyle = token('ink-3'); g.strokeStyle = token('slot-2'); g.lineWidth = 1; g.textAlign = 'center'; const st = vm > 260 ? 100 : 50;
  for (let v = 0; v <= vm; v += st) { g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), hh - B); g.stroke(); g.fillText(v === 0 ? '0' : String(v), X(v), hh - 6); } g.textAlign = 'right'; const rs = lim > 12000 ? 5000 : lim > 6000 ? 2000 : 1000; for (let r = 0; r <= lim; r += rs) { g.beginPath(); g.moveTo(L, Y(r)); g.lineTo(w - R, Y(r)); g.stroke(); if (r) g.fillText(String(r), L - 6, Y(r) + 4); }
  const line = (f: number, dash: boolean) => { let r0 = 0; for (let i = 0; i < n; i++) { const top = gearSpeed(spec, i, lim, f) * k, v0 = i ? gearSpeed(spec, i - 1, lim, f) * k : 0; r0 = i ? (v0 / top) * lim : 0; g.beginPath(); g.setLineDash(dash ? [3, 4] : []); if (i && !dash) { g.moveTo(X(v0), Y(lim)); g.lineTo(X(v0), Y(r0)); } else g.moveTo(X(v0), Y(r0)); g.lineTo(X(top), Y(lim)); g.stroke(); if (!dash) { g.textAlign = 'center'; g.fillText(String(i + 1), X(top), T - 5); } } g.setLineDash([]); };
  if (Math.abs(final - spec.gearbox.final) > 0.005) { g.strokeStyle = token('rail-2'); g.lineWidth = 1.2; line(spec.gearbox.final, true); } g.strokeStyle = token('ink'); g.fillStyle = token('ink'); g.lineWidth = 2; line(final, false);
}, { label: 'Speed in each gear', height: '13rem' });
/** Torque and power against engine speed. */
export const powerChart = (get: () => CarSpec): Plot => plot((g, w, hh) => {
  const s = get(), { rpm, torque, limiter } = s.engine, L = 8, B = 20, T = 16, X = (r: number) => L + (r / limiter) * (w - 2 * L), pw = rpm.map((r, i) => (r * torque[i] * Math.PI) / 30000), pm = Math.max(...pw), tm = Math.max(...torque), Y = (f: number) => hh - B - f * (hh - B - T); g.font = font(13); g.textAlign = 'center'; g.strokeStyle = token('slot-2'); g.fillStyle = token('ink-3');
  for (let r = 0; r <= limiter; r += limiter > 12000 ? 5000 : 2000) { g.beginPath(); g.moveTo(X(r), T); g.lineTo(X(r), hh - B); g.stroke(); g.fillText(r ? `${r / 1000}k` : '0', X(r) + (r ? 0 : 4), hh - 5); }
  for (const [ys, m, dash, col] of [[torque, tm, [4, 4], 'ink-2'], [pw, pm, [], 'ink']] as const) { g.beginPath(); g.setLineDash([...dash]); g.strokeStyle = token(col); g.lineWidth = 2; let on = false; rpm.forEach((r, i) => { if (r > limiter) return; if (on) g.lineTo(X(r), Y(ys[i] / m)); else g.moveTo(X(r), Y(ys[i] / m)); on = true; }); g.stroke(); } g.setLineDash([]);
}, { label: 'Power and torque against engine speed', height: '9rem' });
