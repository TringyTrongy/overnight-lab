// The map coloured by what the lap was doing, and the grip circle. Both show the stretch of road the graphs show.
import type { LapTelemetry } from '../../core/types';
import { gg } from '../../race/telemetry';
import { fitTrack, viewX, viewY, type MapView } from '../../track/draw2d';
import { clamp, clamp01, mod } from '../../core/math';
import { font } from '../hud/dom';
import { tempColour } from '../hud/scale';
import { hull, isWhole, lossRate, nearestSample, shortCorner } from './math';
import type { GraphModel, GraphStack, Slot } from './graphs';

export type MapMode = 'speed' | 'loss' | 'pedals' | 'heat' | 'slip';
export const MAP_MODES: { id: MapMode; name: string }[] = [{ id: 'loss', name: 'Time lost' }, { id: 'speed', name: 'Speed' }, { id: 'pedals', name: 'Pedals' }, { id: 'heat', name: 'Heat' }, { id: 'slip', name: 'Slip' }];
/** Two canvases in a box that follows its size: a picture and a cursor. */
class Layers {
  readonly el = document.createElement('div'); readonly g: CanvasRenderingContext2D; readonly o: CanvasRenderingContext2D; w = 0; h = 0; private dpr = 1; private readonly cs: HTMLCanvasElement[] = []; private readonly ro: ResizeObserver;
  constructor(cls: string, label: string, redraw: () => void) { this.el.className = cls; this.el.setAttribute('role', 'img'); this.el.setAttribute('aria-label', label); const mk = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;left:0;top:0'; this.el.append(c); this.cs.push(c); return c.getContext('2d')!; }; this.g = mk(); this.o = mk(); this.ro = new ResizeObserver(() => { const r = this.el.getBoundingClientRect(); this.w = Math.floor(r.width); this.h = Math.floor(r.height); this.dpr = Math.min(3, devicePixelRatio || 1); for (const c of this.cs) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr); c.style.width = this.w + 'px'; c.style.height = this.h + 'px'; } redraw(); }); this.ro.observe(this.el); }
  begin(g: CanvasRenderingContext2D): boolean { g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h); return this.w > 60 && this.h > 60; }
  dispose(): void { this.ro.disconnect(); }
}
const RAMP = Array.from({ length: 32 }, (_, i) => { const t = i / 31, c = (a: number, b: number) => Math.round(a + (b - a) * t); return `rgb(${c(66, 237)},${c(74, 235)},${c(80, 228)})`; });
const mixes = new Map<string, string>(); const blend = (a: string, b: string, t: number): string => { const key = a + b + t; let o = mixes.get(key); if (!o) mixes.set(key, (o = mixed(a, b, t))); return o; };
const mixed = (a: string, b: string, t: number): string => { const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`; };

export class MapPanel {
  mode: MapMode = 'loss'; private readonly L: Layers; private view: MapView | null = null; private whole: MapView | null = null; private key = ''; private rate: { d: Float32Array; r: Float32Array } | null = null; private lat = false;
  constructor(private_m: () => GraphModel, private_s: GraphStack, redraw: () => void) { this.m = private_m; this.stack = private_s; this.L = new Layers('tl-map', 'Map of the lap', redraw); this.el = this.L.el; }
  readonly el: HTMLElement; private readonly m: () => GraphModel; private readonly stack: GraphStack;
  dispose(): void { this.L.dispose(); }
  private fit(m: GraphModel): MapView {
    const { w, h } = this.L, t = m.track, rect = { x: 0, y: 6, w, h: h - 34 }, k = `${w}x${h}`; if (!this.whole || this.key !== k) { this.whole = fitTrack(t, rect, w > 300 ? 42 : 28, 'auto'); this.key = k; } if (isWhole(m.range, t.length)) return this.whole;
    const r = this.whole.rotation, c = Math.cos(r), s = Math.sin(r); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let q = m.range.a; q <= m.range.b; q += 6) { const i = t.index(Math.min(q, t.length - 0.1)), a = t.x[i] * c - t.z[i] * s, b = t.x[i] * s + t.z[i] * c; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2; return { rect, rotation: r, scale: Math.min((w - 40) / (x1 - x0 + 16), (rect.h - 30) / (y1 - y0 + 16), 14), cx: mx * c + my * s, cz: -mx * s + my * c };
  }
  private at(t: GraphModel['track'], v: MapView, s: number, lat: number): [number, number] { const q = mod(s, t.length) / t.ds, i = Math.floor(q) % t.n, j = (i + 1) % t.n, u = q - Math.floor(q), x = t.x[i] + (t.x[j] - t.x[i]) * u - t.tz[i] * lat, z = t.z[i] + (t.z[j] - t.z[i]) * u + t.tx[i] * lat; return [viewX(v, x, z), viewY(v, x, z)]; }
  private colour(m: GraphModel, i: number, lap: LapTelemetry, lim: { lo: number; hi: number }): string {
    const c = lap.channels, P = m.pal; if (this.mode === 'loss') { const r = this.rate?.r[Math.min(i, this.rate.r.length - 1)] ?? 0, t = Math.round(clamp01(Math.abs(r) / 0.09) * 8) / 8; return t === 0 ? '#5c656a' : blend('#5c656a', r > 0 ? P.slower : P.faster, t); }
    if (this.mode === 'pedals') return c.brake[i] > 0.04 ? P.brake : c.throttle[i] > 0.06 ? (c.throttle[i] > 0.9 ? P.throttle : blend('#5c656a', P.throttle, 0.55)) : '#7b8488'; if (this.mode === 'speed') return RAMP[Math.round(clamp01((c.speed[i] - lim.lo) / (lim.hi - lim.lo || 1)) * 31)];
    if (this.mode === 'heat') { const f = Math.max(c.tyreTempFL[i], c.tyreTempFR[i]), r = Math.max(c.tyreTempRL[i], c.tyreTempRR[i]); return tempColour(P, Math.max(f, r), (m.info.optF + m.info.optR) / 2, m.info.winF); } const s = Math.max(c.slipF[i], c.slipR[i]); return s > 1.15 ? P.bad : s > 0.95 ? P.warn : s > 0.6 ? P.good : '#5c656a';
  }
  draw(): void {
    const g = this.L.g; if (!this.L.begin(g)) return; const m = this.m(), t = m.track, v = (this.view = this.fit(m)), roadPx = v.scale * 12, detail = (this.lat = roadPx > 7), r = m.range, P = m.pal, whole = isWhole(r, t.length); g.lineJoin = g.lineCap = 'round';
    if (this.mode === 'loss') { const d = this.stack.delta(0); if (d && this.rate?.d !== d) this.rate = { d, r: lossRate(d, m.slots[0].lap.ds) }; if (!d) this.rate = null; }
    const st = Math.max(1, Math.round(clamp(2 / v.scale, 1, 10) / t.ds)), edge = (sg: number, back: boolean) => { for (let q = 0; q <= t.n; q += st) { const i = mod(back ? t.n - q : q, t.n), o = sg * (sg > 0 ? t.wr[i] : t.wl[i]), X = viewX(v, t.x[i] - t.tz[i] * o, t.z[i] + t.tx[i] * o), Y = viewY(v, t.x[i] - t.tz[i] * o, t.z[i] + t.tx[i] * o); if (q) g.lineTo(X, Y); else g.moveTo(X, Y); } g.closePath(); };
    if (detail) { g.beginPath(); edge(1, false); edge(-1, true); g.fillStyle = '#24292d'; g.fill('evenodd'); g.strokeStyle = '#5c656a'; g.lineWidth = 1; g.beginPath(); edge(1, false); edge(-1, false); g.stroke(); }
    else { g.strokeStyle = '#2e3438'; g.lineWidth = 9; g.beginPath(); for (let i = 0; i < t.n; i += st) { const X = viewX(v, t.x[i], t.z[i]), Y = viewY(v, t.x[i], t.z[i]); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); } g.closePath(); g.stroke(); }
    const S = m.slots; if (detail) for (let k = Math.min(S.length, 4) - 1; k >= 1; k--) this.trail(g, m, v, S[k]);
    if (S.length) { const lap = S[0].lap, lim = { lo: 1e9, hi: 0 }; for (let i = 0; i < lap.n; i++) { lim.lo = Math.min(lim.lo, lap.channels.speed[i]); lim.hi = Math.max(lim.hi, lap.channels.speed[i]); } g.lineCap = 'butt'; g.lineWidth = detail ? 4.5 : 6; const i0 = Math.floor(r.a / lap.ds), i1 = Math.min(lap.n - 1, Math.ceil(r.b / lap.ds)); let col = '', p = this.at(t, v, i0 * lap.ds, detail ? lap.channels.lat[i0] : 0); const hop = Math.max(1, Math.floor(1.5 / (v.scale * lap.ds))); g.beginPath(); g.moveTo(p[0], p[1]);
      for (let i = i0; i < i1 + (whole ? 1 : 0); i += hop) { const c = this.colour(m, i, lap, lim); if (c !== col) { if (col) { g.strokeStyle = col; g.stroke(); g.beginPath(); g.moveTo(p[0], p[1]); } col = c; } const j = Math.min(i + hop, lap.n), n = j === lap.n ? 0 : j; p = this.at(t, v, n * lap.ds, detail ? lap.channels.lat[n] : 0); g.lineTo(p[0], p[1]); } g.strokeStyle = col; g.stroke(); }
    const a = this.at(t, v, 0, -t.wl[0] - 5 / v.scale), b = this.at(t, v, 0, t.wr[0] + 5 / v.scale); g.strokeStyle = P.ink; g.lineWidth = 3; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
    g.font = font(13.5, 1, 500); g.fillStyle = P.dim; g.textBaseline = 'middle'; g.textAlign = 'center'; const seen: [number, number, number][] = [];
    for (const c of t.corners) { const o = -c.dir * (((c.dir > 0 ? t.wr : t.wl)[t.index(c.apex)] ?? 6) + 15 / v.scale), q = this.at(t, v, c.apex, -o); let n = this.L.w < 340 ? shortCorner(c.name) : c.name; const w = g.measureText(n).width; const x = clamp(q[0] + Math.sign(q[0] - this.at(t, v, c.apex, 0)[0]) * w * 0.4, w / 2 + 2, this.L.w - w / 2 - 2); if (q[1] < 8 || q[1] > this.L.h - 32 || q[0] < -20 || q[0] > this.L.w + 20 || seen.some(e => Math.abs(e[0] - x) < (e[2] + w) / 2 + 4 && Math.abs(e[1] - q[1]) < 15)) continue; seen.push([x, q[1], w]); g.fillText(n, x, q[1]); }
    g.textBaseline = 'alphabetic'; this.legend(g, m); this.drawCursor();
  }
  private trail(g: CanvasRenderingContext2D, m: GraphModel, v: MapView, s: Slot): void { const i0 = Math.floor(m.range.a / s.lap.ds), i1 = Math.min(s.lap.n - 1, Math.ceil(m.range.b / s.lap.ds)); g.strokeStyle = s.colour; g.lineWidth = 2; g.setLineDash(s.dash); g.beginPath(); for (let i = i0; i <= i1; i++) { const p = this.at(m.track, v, i * s.lap.ds, s.lap.channels.lat[i]); if (i > i0) g.lineTo(...p); else g.moveTo(...p); } g.stroke(); g.setLineDash([]); }
  private legend(g: CanvasRenderingContext2D, m: GraphModel): void {
    const P = m.pal, y = this.L.h - 9, items: [string, string][] = this.mode === 'loss' ? [[P.slower, 'Losing'], ['#5c656a', 'Even'], [P.faster, 'Gaining']] : this.mode === 'speed' ? [[RAMP[2], 'Slow'], [RAMP[16], ''], [RAMP[31], 'Fast']] : this.mode === 'pedals' ? [[P.brake, 'Brake'], ['#7b8488', 'Coast'], [P.throttle, 'Throttle']] : this.mode === 'heat' ? [[P.cold, 'Cold'], [P.good, 'Working'], [P.warn, 'Warm'], [P.bad, 'Hot']] : [['#5c656a', 'Easy'], [P.good, 'Working'], [P.warn, 'At the limit'], [P.bad, 'Sliding']];
    if (this.mode === 'loss' && m.slots.length < 2) { g.fillStyle = P.dim; g.textAlign = 'left'; g.font = font(13, 1, 500); g.fillText('Choose a lap to compare with', 2, y); return; } g.textAlign = 'left'; g.font = font(13, 1, 500); let x = 2; for (const [c, n] of items) { g.fillStyle = c; g.fillRect(x, y - 9, 14, 9); x += 18; if (n) { g.fillStyle = P.dim; g.fillText(n, x, y); x += g.measureText(n).width + 14; } else x += -2; }
  }
  drawCursor(): void { const g = this.L.o; if (!this.L.begin(g)) return; const m = this.m(), v = this.view; if (!v || m.cursor === null || !m.slots.length) return; for (let k = this.lat ? Math.min(m.slots.length, 2) - 1 : 0; k >= 0; k--) { const l = m.slots[k].lap, i = nearestSample(m.cursor, l.ds, l.n), p = this.at(m.track, v, i * l.ds, this.lat ? l.channels.lat[i] : 0); g.fillStyle = m.pal.ground; g.beginPath(); g.arc(p[0], p[1], 9, 0, 6.3); g.fill(); g.fillStyle = m.slots[k].colour; g.beginPath(); g.arc(p[0], p[1], 6, 0, 6.3); g.fill(); } }
  /** Metre of the lap under a point of the map, or null when it is not near the road. */
  pick(x: number, y: number): number | null { const m = this.m(), v = this.view; if (!v) return null; let b = 24 * 24, s: number | null = null; for (let q = m.range.a; q <= m.range.b; q += 4) { const p = this.at(m.track, v, q, 0), d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < b) { b = d; s = q; } } return s; }
}

export class GripPanel {
  private readonly L: Layers; readonly el: HTMLElement; private readonly m: () => GraphModel; private R = 1; private cx = 0; private cy = 0; private max = 2; private readonly cache = new WeakMap<LapTelemetry, ReturnType<typeof gg>>();
  constructor(m: () => GraphModel, redraw: () => void) { this.m = m; this.L = new Layers('tl-gg', 'Grip circle: sideways against forwards g', redraw); this.el = this.L.el; }
  dispose(): void { this.L.dispose(); } private readonly hulls = new WeakMap<LapTelemetry, [number, number][]>(); private edge(l: LapTelemetry): [number, number][] { let q = this.hulls.get(l); if (!q) this.hulls.set(l, (q = hull(l.channels.gLat, l.channels.gLong, l.n))); return q; }
  private of(l: LapTelemetry) { let q = this.cache.get(l); if (!q) this.cache.set(l, (q = gg(l))); return q; }
  draw(): void {
    const g = this.L.g; if (!this.L.begin(g)) return; const m = this.m(), P = m.pal, S = m.slots; if (!S.length) return; const w = this.L.w, h = this.L.h; let max = 1; for (const s of S.slice(0, 2)) { const q = this.of(s.lap); max = Math.max(max, q.maxLat, q.maxBrake, q.maxAccel); } this.max = Math.ceil(max * 2 + 0.2) / 2; this.R = Math.max(20, Math.min(w / 2 - 6, (h - 26) / 2 - 16)); this.cx = w / 2; this.cy = 16 + this.R; const { cx, cy, R } = this, k = R / this.max, step = this.max > 3 ? 2 : 1;
    g.strokeStyle = '#2d3337'; g.lineWidth = 1; for (let q = step; q <= this.max + 0.01; q += step) { g.beginPath(); g.arc(cx, cy, q * k, 0, 6.2832); g.stroke(); } g.strokeStyle = '#3b4247'; g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    for (let z = Math.min(1, S.length - 1); z >= 0; z--) { const l = S[z].lap, i0 = Math.floor(m.range.a / l.ds), i1 = Math.min(l.n - 1, Math.ceil(m.range.b / l.ds)), X = l.channels.gLat, Y = l.channels.gLong, q = i1 - i0 > 400 ? 2.4 : 3.6; g.fillStyle = S[z].colour; g.globalAlpha = z ? 0.55 : 0.62; const st = Math.max(1, Math.floor((i1 - i0) / 1500)); g.beginPath(); for (let i = i0; i <= i1; i += st) g.rect(cx + X[i] * k - q / 2, cy - Y[i] * k - q / 2, q, q); g.fill(); g.globalAlpha = 1; }
    // The edge of what each lap reached anywhere: the hull around all its points
    for (let z = Math.min(1, S.length - 1); z >= 0; z--) { const e = this.edge(S[z].lap); g.strokeStyle = S[z].colour; g.lineWidth = z ? 1.5 : 2; g.setLineDash(S[z].dash); g.beginPath(); e.forEach((p, i) => { const x = cx + p[0] * k, y = cy - p[1] * k; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.stroke(); } g.setLineDash([]);
    g.fillStyle = P.dim; g.font = font(13, 1, 450); g.textAlign = 'center'; g.fillText('Power', cx, 12); g.fillText('Braking', cx, cy + R + 14); g.textAlign = 'left'; for (let q = step; q <= this.max + 0.01; q += step) g.fillText(q + (q === step ? ' g' : ''), cx + q * k * 0.707 + 2, cy + q * k * 0.707 + 10); this.drawCursor();
  }
  drawCursor(): void { const g = this.L.o; if (!this.L.begin(g)) return; const m = this.m(); if (m.cursor === null || !m.slots.length) return; const k = this.R / this.max; for (let z = Math.min(1, m.slots.length - 1); z >= 0; z--) { const l = m.slots[z].lap, i = nearestSample(m.cursor, l.ds, l.n), x = this.cx + l.channels.gLat[i] * k, y = this.cy - l.channels.gLong[i] * k; g.fillStyle = m.pal.ground; g.beginPath(); g.arc(x, y, 8, 0, 6.3); g.fill(); g.fillStyle = m.slots[z].colour; g.beginPath(); g.arc(x, y, 5.5, 0, 6.3); g.fill(); } }
}
