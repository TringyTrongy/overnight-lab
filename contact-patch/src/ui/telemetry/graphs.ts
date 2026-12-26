// The stack of graphs over distance. One canvas holds the lines, a second one the cursor, so moving the pointer never redraws the lines.
import type { LapTelemetry, TelemetryChannel } from '../../core/types';
import type { TrackModel } from '../../track/model';
import { CHANNEL_INFO, deltaTime } from '../../race/telemetry';
import { clamp } from '../../core/math';
import type { CarInfo } from '../hud/carinfo';
import { font } from '../hud/dom';
import { fmtDelta } from '../hud/format';
import { tempColour, type Palette } from '../hud/scale';
import { axisTicks, extent, isWhole, nearestSample, panBy, shortCorner, ticks, tracePath, zoomAt, type Range } from './math';

export interface Slot { lap: LapTelemetry; colour: string; dash: number[]; width: number; label: string }
export type RowId = 'speed' | 'delta' | 'throttle' | 'brake' | 'steer' | 'gear' | 'rpm' | 'gLat' | 'gLong' | 'temps' | 'slipF' | 'slipR';
interface RowDef { id: RowId; name: string; ch: TelemetryChannel | null; weight: number; fixed?: [number, number]; ticks?: number[]; zero?: boolean; limit?: number; step?: boolean }
export const ROWS: RowDef[] = [
  { id: 'speed', name: 'Speed', ch: 'speed', weight: 2.6 }, { id: 'delta', name: 'Delta', ch: null, weight: 1.6, zero: true }, { id: 'throttle', name: 'Throttle', ch: 'throttle', weight: 1, fixed: [-0.04, 1.04], ticks: [0, 1] }, { id: 'brake', name: 'Brake', ch: 'brake', weight: 1, fixed: [-0.04, 1.04], ticks: [0, 1] },
  { id: 'steer', name: 'Steering', ch: 'steer', weight: 1, zero: true }, { id: 'gear', name: 'Gear', ch: 'gear', weight: 0.9, step: true }, { id: 'rpm', name: 'Engine', ch: 'rpm', weight: 1 }, { id: 'gLat', name: 'Side g', ch: 'gLat', weight: 1.1, zero: true }, { id: 'gLong', name: 'Long g', ch: 'gLong', weight: 1.1, zero: true },
  { id: 'temps', name: 'Tyre heat', ch: null, weight: 1.6 }, { id: 'slipF', name: 'Front slip', ch: 'slipF', weight: 1, limit: 1 }, { id: 'slipR', name: 'Rear slip', ch: 'slipR', weight: 1, limit: 1 },
];
const TEMPS: [TelemetryChannel, string][] = [['tyreTempFL', 'FL'], ['tyreTempFR', 'FR'], ['tyreTempRL', 'RL'], ['tyreTempRR', 'RR']];
export interface GraphModel { track: TrackModel; slots: Slot[]; range: Range; cursor: number | null; rows: Set<RowId>; pal: Palette; info: CarInfo; mph: boolean }
interface Laid { def: RowDef; y: number; h: number; lo: number; hi: number }

export class GraphStack {
  readonly el: HTMLElement; private readonly base: HTMLCanvasElement; private readonly over: HTMLCanvasElement; private readonly g: CanvasRenderingContext2D; private readonly o: CanvasRenderingContext2D; private w = 0; private hgt = 0; private dpr = 1; private rows: Laid[] = []; private L = 118; private readonly R = 46; private readonly T = 26; private B = 38;
  private deltas: Float32Array[] = []; private deltaKey: unknown[] = []; private readonly m: () => GraphModel; private readonly ex = { lo: 0, hi: 1 }; private readonly on: { range(r: Range): void; cursor(s: number | null): void }; private readonly ptr = new Map<number, number>(); private mode: 'pan' | 'select' | null = null; private from = 0; private sel: Range | null = null; private pinch = 0; private readonly ro: ResizeObserver;
  constructor(m: () => GraphModel, on: { range(r: Range): void; cursor(s: number | null): void }, resized: () => void) {
    this.m = m; this.on = on; const mk = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;left:0;top:0'; return c; }; this.el = document.createElement('div'); this.el.className = 'tl-graphs cp-f-none'; this.el.tabIndex = 0; this.el.setAttribute('role', 'application'); this.el.setAttribute('aria-label', 'Graphs over distance. Left and right move the cursor, plus and minus zoom.');
    this.base = mk(); this.over = mk(); this.el.append(this.base, this.over); this.g = this.base.getContext('2d')!; this.o = this.over.getContext('2d')!;
    this.ro = new ResizeObserver(() => { const r = this.el.getBoundingClientRect(); this.w = Math.floor(r.width); this.hgt = Math.floor(r.height); this.dpr = Math.min(3, devicePixelRatio || 1); for (const c of [this.base, this.over]) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.hgt * this.dpr); c.style.width = this.w + 'px'; c.style.height = this.hgt + 'px'; } resized(); }); this.ro.observe(this.el); this.wire();
  }
  dispose(): void { this.ro.disconnect(); }
  private plotW(): number { return Math.max(10, this.w - this.L - this.R); }
  sAt(x: number): number { const r = this.m().range; return clamp(r.a + ((x - this.L) / this.plotW()) * (r.b - r.a), r.a, r.b); }
  private xOf(s: number): number { const r = this.m().range; return this.L + ((s - r.a) / (r.b - r.a)) * this.plotW(); }
  private wire(): void {
    const e = this.el, len = () => this.m().track.length, X = (ev: { clientX: number }) => ev.clientX - e.getBoundingClientRect().left;
    e.addEventListener('wheel', ev => { ev.preventDefault(); const r = this.m().range, px = (r.b - r.a) / this.plotW(); if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) this.on.range(panBy(r, (ev.deltaX || ev.deltaY) * px, len())); else this.on.range(zoomAt(r, this.sAt(X(ev)), Math.exp(clamp(ev.deltaY, -240, 240) * 0.0022), len())); this.on.cursor(this.sAt(X(ev))); }, { passive: false });
    e.addEventListener('pointerdown', ev => { if (ev.button) return; e.focus({ preventScroll: true }); e.setPointerCapture(ev.pointerId); const x = X(ev); this.ptr.set(ev.pointerId, x); this.from = x; if (this.ptr.size === 2) { const p = [...this.ptr.values()]; this.pinch = Math.abs(p[0] - p[1]); this.mode = null; this.sel = null; return; } this.mode = isWhole(this.m().range, len()) || ev.shiftKey ? 'select' : 'pan'; this.on.cursor(this.sAt(x)); });
    e.addEventListener('pointermove', ev => {
      const x = X(ev), r = this.m().range; if (this.ptr.has(ev.pointerId)) { const old = this.ptr.get(ev.pointerId)!; this.ptr.set(ev.pointerId, x); if (this.ptr.size === 2) { const p = [...this.ptr.values()], d = Math.abs(p[0] - p[1]); if (this.pinch > 8 && d > 8) this.on.range(zoomAt(r, this.sAt((p[0] + p[1]) / 2), this.pinch / d, len())); this.pinch = d; return; } if (this.mode === 'pan') this.on.range(panBy(r, ((old - x) / this.plotW()) * (r.b - r.a), len())); else if (this.mode === 'select' && ev.pointerType !== 'touch') { const a = this.sAt(this.from), b = this.sAt(x); this.sel = Math.abs(x - this.from) > 8 ? { a: Math.min(a, b), b: Math.max(a, b) } : null; } }
      this.on.cursor(this.sAt(x));
    });
    const up = (ev: PointerEvent) => { this.ptr.delete(ev.pointerId); if (this.sel) { const s = this.sel; this.sel = null; this.on.range(zoomAt({ a: s.a, b: Math.max(s.b, s.a + 60) }, s.a, 1, len())); } this.mode = null; }; e.addEventListener('pointerup', up); e.addEventListener('pointercancel', up); e.addEventListener('dblclick', () => this.on.range({ a: 0, b: len() }));
  }
  /** Seconds of each lap against the reference (slot 1), kept until the laps change. */
  delta(i: number): Float32Array | null { const S = this.m().slots; if (S.length < 2 || i === 1 || !S[i]) return null; if (this.deltaKey.length !== S.length || S.some((s, k) => s.lap !== this.deltaKey[k])) { this.deltaKey = S.map(s => s.lap); this.deltas = S.map(s => deltaTime(s.lap, S[1].lap)); } return this.deltas[i]; }

  draw(): void {
    const g = this.g, m = this.m(), P = m.pal; if (this.w < 40 || this.hgt < 40) return; const small = this.w < 620; this.L = small ? 78 : 118; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.hgt); const W = this.plotW(), L = this.L, r = m.range, len = m.track.length, bottom = this.hgt - this.B;
    const defs = ROWS.filter(d => m.rows.has(d.id) && (d.id !== 'delta' || m.slots.length > 1)), total = defs.reduce((a, d) => a + d.weight, 0) || 1, gap = 7, room = bottom - this.T - gap * defs.length; let y = this.T; this.rows = defs.map(def => { const h = (room * def.weight) / total, q = { def, y, h, lo: 0, hi: 1 }; y += h + gap; return q; });
    // Corners: a quiet band behind everything, the name on top
    g.fillStyle = '#1a1e21'; for (const c of m.track.corners) { const a = c.s0, b = c.s1 < c.s0 ? c.s1 + len : c.s1; for (const k of [0, -len]) { const x0 = Math.max(L, this.xOf(a + k)), x1 = Math.min(L + W, this.xOf(b + k)); if (x1 > x0 + 0.5) g.fillRect(x0, this.T - 4, x1 - x0, bottom - this.T + 4); } }
    g.textBaseline = 'alphabetic'; g.textAlign = 'center'; g.fillStyle = P.dim; g.font = font(13.5, 1, 550); let edge = L - 6;
    for (const c of m.track.corners) { if (c.apex < r.a || c.apex > r.b) continue; const x = this.xOf(c.apex); let t = c.name, w = g.measureText(t).width; if (x - w / 2 < edge + 8 || w > 110) { t = shortCorner(c.name); w = g.measureText(t).width; } if (x - w / 2 < edge + 8 || x + w / 2 > this.w - 2) continue; g.fillText(t, x, 15); edge = x + w / 2; }
    for (const q of this.rows) this.row(g, m, q, L, W);
    // Distance axis, sector lines, and which part of the lap we see
    g.strokeStyle = P.faint; g.lineWidth = 1; for (let k = 1; k < 3; k++) { const s = m.track.sectors[k]; if (s > r.a && s < r.b) { const x = Math.round(this.xOf(s)) + 0.5; g.beginPath(); g.moveTo(x, this.T - 4); g.lineTo(x, bottom); g.stroke(); } }
    g.fillStyle = P.dim; g.font = font(13, 1, 450); g.textAlign = 'center'; for (const t of axisTicks(r.a, r.b, Math.max(3, W / 120), m.mph)) { const x = this.xOf(t.s); if (x < L + 4 || x > L + W - 14) continue; g.fillText(t.text, x, bottom + 14); }
    const by = this.hgt - 8; g.fillStyle = '#24292d'; g.fillRect(L, by, W, 5); g.fillStyle = isWhole(r, len) ? '#3b4247' : P.ink; g.fillRect(L + (r.a / len) * W, by, Math.max(4, ((r.b - r.a) / len) * W), 5); this.drawCursor();
  }
  private row(g: CanvasRenderingContext2D, m: GraphModel, q: Laid, L: number, W: number): void {
    const P = m.pal, d = q.def, y0 = q.y, h = q.h, r = m.range, S = m.slots; g.strokeStyle = '#2a2f33'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, Math.round(y0 + h + 3) + 0.5); g.lineTo(L + W, Math.round(y0 + h + 3) + 0.5); g.stroke();
    g.fillStyle = P.ink; g.textAlign = 'left'; g.font = font(14, 1, 600, 'normal'); g.fillText(d.name, 0, y0 + 13); if (!S.length) return;
    if (d.id === 'temps') { this.temps(g, m, q, L, W); return; }
    const ds = S[0].lap.ds, i0 = Math.floor(r.a / ds), i1 = Math.ceil(r.b / ds), data: { a: Float32Array; s: Slot }[] = []; for (let i = S.length - 1; i >= 0; i--) { const a = d.id === 'delta' ? this.delta(i) : S[i].lap.channels[d.ch!]; if (a) data.push({ a, s: S[i] }); } if (!data.length) return;
    const k = d.id === 'speed' ? (m.mph ? 2.23694 : 3.6) : 1; if (d.fixed) { q.lo = d.fixed[0]; q.hi = d.fixed[1]; } else { extent(data.map(x => x.a), i0, i1, this.ex); let { lo, hi } = this.ex; if (d.zero) { const a = Math.max(Math.abs(lo), Math.abs(hi), d.id === 'delta' ? 0.05 : 0.02); if (d.id === 'delta') { lo = Math.min(lo, -a * 0.12); hi = Math.max(hi, a * 0.12); } else { lo = -a; hi = a; } } if (d.limit) { lo = 0; hi = Math.max(hi, 1.25); } if (d.id === 'gear') { lo -= 0.4; hi += 0.4; } const pad = (hi - lo) * 0.07 || 0.5; q.lo = lo - pad; q.hi = hi + pad; }
    const Y = (v: number) => y0 + h - ((v - q.lo) / (q.hi - q.lo)) * h; g.save(); g.beginPath(); g.rect(L, y0 - 1, W, h + 3); g.clip(); g.strokeStyle = '#2d3337'; g.lineWidth = 1; const tk = d.ticks ?? ticks(q.lo * k, q.hi * k, Math.max(2.6, h / 42)).map(v => v / k); for (const v of tk) { const yy = Math.round(Y(v)) + 0.5; g.beginPath(); g.moveTo(L, yy); g.lineTo(L + W, yy); g.stroke(); }
    if (d.zero) { g.strokeStyle = '#5c656a'; const yy = Math.round(Y(0)) + 0.5; g.beginPath(); g.moveTo(L, yy); g.lineTo(L + W, yy); g.stroke(); } if (d.limit) { g.strokeStyle = P.dim; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(L, Y(d.limit)); g.lineTo(L + W, Y(d.limit)); g.stroke(); g.setLineDash([]); }
    g.lineJoin = 'round';
    if (d.id === 'delta') { // Above the line is time lost
      const a = this.delta(0)!; for (const [col, top, hh] of [[P.slower, y0, Math.max(0, Y(0) - y0)], [P.faster, Y(0), Math.max(0, y0 + h - Y(0))]] as const) { g.save(); g.beginPath(); g.rect(L, top, W, hh); g.clip(); g.beginPath(); const xa = this.xOf(Math.floor(r.a / ds) * ds), xb = this.xOf(Math.min(a.length - 1, Math.ceil(r.b / ds)) * ds); tracePath(g, a, a.length, ds, r, L, W, Y); g.lineTo(xb, Y(0)); g.lineTo(xa, Y(0)); g.closePath(); g.globalAlpha = 0.34; g.fillStyle = col; g.fill(); g.restore(); }
    }
    for (const { a, s } of data) { g.strokeStyle = s.colour; g.lineWidth = s.width; g.setLineDash(s.dash); g.beginPath(); tracePath(g, a, a.length, ds, r, L, W, Y, d.step); g.stroke(); } g.setLineDash([]); g.restore();
    g.fillStyle = P.dim; g.font = font(13, 1, 450); g.textAlign = 'left'; for (const v of tk) { const yy = Y(v); if (yy < y0 + 5 || yy > y0 + h + 1) continue; g.fillText(d.id === 'delta' ? fmtDelta(v, Math.abs(q.hi - q.lo) < 0.25 ? 2 : 1) : fmt(d, v, m.mph, true), L + W + 6, yy + 4.5); }
  }
  private temps(g: CanvasRenderingContext2D, m: GraphModel, q: Laid, L: number, W: number): void {
    const r = m.range, S = m.slots, gap = 3, ref = S[1] ? Math.min(4, q.h / 22) : 0, each = (q.h - gap * 3) / 4; for (let k = 0; k < 4; k++) for (let w = 0; w < (ref ? 2 : 1); w++) {
      const lap = S[w].lap, a = lap.channels[TEMPS[k][0]], y = q.y + k * (each + gap) + (w ? each - ref : 0), hh = w ? ref : each - (ref ? ref + 1 : 0), opt = k < 2 ? m.info.optF : m.info.optR, win = k < 2 ? m.info.winF : m.info.winR; let from = L, col = '';
      for (let x = 0; x <= W; x += 2) { const i = nearestSample(r.a + (x / W) * (r.b - r.a), lap.ds, lap.n), c = tempColour(m.pal, a[i], opt, win); if (c !== col) { if (col) { g.fillStyle = col; g.fillRect(from, y, L + x - from + 0.5, hh); } col = c; from = L + x; } } g.fillStyle = col; g.fillRect(from, y, L + W - from, hh);
    }
  }
  drawCursor(): void {
    const g = this.o, m = this.m(), P = m.pal; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.hgt); const bottom = this.hgt - this.B; if (this.sel) { const a = this.xOf(this.sel.a), b = this.xOf(this.sel.b); g.fillStyle = 'rgba(237,235,228,.14)'; g.fillRect(a, this.T - 4, b - a, bottom - this.T + 4); }
    if (m.cursor === null || !m.slots.length) return; const S = m.slots, i = nearestSample(m.cursor, S[0].lap.ds, S[0].lap.n), s = i * S[0].lap.ds, x = this.xOf(s), inside = x >= this.L - 1 && x <= this.L + this.plotW() + 1; if (inside) { g.strokeStyle = P.ink; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(x) + 0.5, this.T - 4); g.lineTo(Math.round(x) + 0.5, bottom); g.stroke(); const t = m.mph ? Math.round(s * 3.28084) + ' ft' : Math.round(s) + ' m', w = 58, tx = clamp(x, this.L + w / 2, this.L + this.plotW() - w / 2); g.fillStyle = P.ground; g.fillRect(tx - w / 2 - 26, bottom + 1, w + 52, 18); g.fillStyle = P.ink; g.fillRect(tx - w / 2, bottom + 1, w, 18); g.fillStyle = P.panel; g.textAlign = 'center'; g.font = font(13, 1, 650); g.fillText(t, tx, bottom + 15); }
    for (const q of this.rows) {
      const d = q.def; g.textAlign = 'left';
      if (d.id === 'temps') { const each = (q.h - 9) / 4; if (each > 13) { g.font = font(13, 1, 550); for (let k = 0; k < 4; k++) { const v = S[0].lap.channels[TEMPS[k][0]][Math.min(i, S[0].lap.n - 1)], y = q.y + k * (each + 3) + each / 2 + 4.5; g.textAlign = 'right'; g.fillStyle = P.dim; g.fillText(TEMPS[k][1] + ' ' + Math.round(v) + '°', this.L - 10, y); } } else { let hot = 0; for (const [c] of TEMPS) hot = Math.max(hot, S[0].lap.channels[c][Math.min(i, S[0].lap.n - 1)]); g.fillStyle = P.ink; g.font = font(15, 1, 600); g.textAlign = 'right'; g.fillText(Math.round(hot) + '°', this.L - 10, q.y + 14); } continue; }
      const Y = (v: number) => q.y + q.h - ((v - q.lo) / (q.hi - q.lo)) * q.h, tall = q.h > 50, show = tall ? Math.min(S.length, Math.floor((q.h - 16) / 17)) : 1; let row = 0;
      for (let k = 0; k < S.length; k++) { const a = d.id === 'delta' ? this.delta(k) : S[k].lap.channels[d.ch!]; if (!a || i >= a.length) continue; const v = a[i]; if (row < show) { const y = tall ? q.y + 31 + row * 17 : q.y + 13; g.fillStyle = S[k].colour; if (tall) g.fillRect(0, y - 6, 12, 3); g.fillStyle = k ? P.dim : P.ink; g.textAlign = tall ? 'left' : 'right'; g.font = font(k ? 14 : 16, 1, k ? 500 : 650); g.fillText(d.id === 'delta' ? fmtDelta(v, 3) : fmt(d, v, m.mph), tall ? 18 : this.L - 10, y); row++; } }
      if (inside && q.h > 30) for (let k = S.length - 1; k >= 0; k--) { const a = d.id === 'delta' ? this.delta(k) : S[k].lap.channels[d.ch!]; if (!a || i >= a.length) continue; g.fillStyle = P.panel; g.beginPath(); g.arc(x, Y(a[i]), 6, 0, 6.3); g.fill(); g.fillStyle = S[k].colour; g.beginPath(); g.arc(x, Y(a[i]), 4, 0, 6.3); g.fill(); }
    }
  }
}
export function fmt(d: { id: RowId; ch: TelemetryChannel | null }, v: number, mph: boolean, short = false): string {
  if (d.id === 'speed') return Math.round(v * (mph ? 2.23694 : 3.6)) + (short ? '' : mph ? ' mph' : ' km/h'); if (d.id === 'gear') return v < 0 ? 'R' : v < 0.5 ? 'N' : '' + Math.round(v); if (d.id === 'rpm') return short ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : Math.round(v / 10) * 10 + ' rpm';
  const q = CHANNEL_INFO[d.ch!], x = v * q.scale, t = (d.id === 'gLat' || d.id === 'gLong' ? (short ? x.toFixed(Number.isInteger(x) ? 0 : 1) : x.toFixed(2)) : d.id === 'slipF' || d.id === 'slipR' ? x.toFixed(short ? 1 : 2) : x.toFixed(0)).replace('-', '\u2212'); return t + (short ? '' : q.unit === '%' ? '%' : q.unit === 'g' ? ' g' : '');
}
