// The map: draws the circuit at true width and turns mouse, touch and pen into edits.
import { clamp, loopDelta, mod } from '../../core/math';
import { Surface, type Side } from '../../core/types';
import { MAP_COLOURS } from '../../track/draw2d';
import { THEME_GROUND } from '../../track/model';
import { BRUSHES, WALL_STEPS, pitLat, type Core, type Marker, type Selection } from './core';
import * as D from './doc';
import { PAL } from './palette';
import { MIN_LENGTH, fitCircuit, redrawSection, type P2 } from './fit';
import { Shape, crossings, isTight, type RoadHit } from './shape';

export interface PlanHost { say(text: string, bad?: boolean): void; hint(text: string): void; sound(k: 'select' | 'confirm' | 'error'): void }
type Drag =
  | { t: 'pan'; x: number; y: number }
  | { t: 'points'; from: P2; anchor: number; ids: ReadonlySet<number>; w: Map<number, number>; moved: boolean; click: number | null }
  | { t: 'bend'; from: P2; u: number }
  | { t: 'box'; a: P2; b: P2; add: boolean }
  | { t: 'rotate'; c: P2; a0: number } | { t: 'scale'; c: P2; r0: number }
  | { t: 'marker'; m: Marker; start: number }
  | { t: 'end'; kind: D.RangeKind | 'pit'; index: number; end: 'from' | 'to' }
  | { t: 'brush'; side: Side; u0: number; last: number; len: number }
  | { t: 'sketch'; pts: P2[] }
  | { t: 'measure'; a: P2; b: P2 };
const INK = '#edebe4', INK2 = '#b9bdbd', INK3 = '#91989b', NIGHT = '#0a0c0d';
const FONT = (w = 550) => `${w} 13px "Saira Variable", sans-serif`;
const GROUND: Record<number, string> = { [Surface.Grass]: '#171d18', [Surface.Sand]: '#211d15', [Surface.Concrete]: '#1c1f21' };
/** Keeps an offset short of the centre of curvature, where a parallel line would fold over. */
const inside = (l: number, k: number) => (l * k < -0.96 ? -0.96 / k : l);
const niceStep = (m: number) => { const e = 10 ** Math.floor(Math.log10(m)); for (const k of [1, 2, 5, 10]) if (k * e >= m) return k * e; return 10 * e; };

export class PlanView {
  readonly canvas: HTMLCanvasElement; private readonly g: CanvasRenderingContext2D; private readonly core: Core; private readonly host: PlanHost;
  private W = 1; private H = 1; private dpr = 1; dirty = true; private drag: Drag | null = null; private readonly ptr = new Map<number, { x: number; y: number }>(); private pinch: { d: number; cx: number; cy: number } | null = null;
  /** Pointer position in canvas pixels, or null when it is elsewhere. */
  private hover: P2 | null = null; private hoverHit: RoadHit | null = null; private hoverPoint = -1; private touch = matchMedia('(pointer: coarse)').matches; private guide: { x0: number; z0: number; x1: number; z1: number; text: string }[] = [];
  measure: { a: P2; b: P2 } | null = null; space = false; add = false; /** No pulsing marks. */ still = false; private lastTap = { t: 0, x: 0, y: 0 }; private crossFor: Shape | null = null; private cross: ReturnType<typeof crossings> = []; flash: { u: number; until: number } | null = null; 
  constructor(canvas: HTMLCanvasElement, core: Core, host: PlanHost) {
    this.canvas = canvas; this.core = core; this.host = host; this.g = canvas.getContext('2d')!;
    canvas.addEventListener('pointerdown', this.down); canvas.addEventListener('pointermove', this.move); canvas.addEventListener('pointerup', this.up); canvas.addEventListener('pointercancel', this.lost); canvas.addEventListener('pointerleave', () => { this.hover = null; this.hoverHit = null; this.hoverPoint = -1; this.core.cursorU = null; this.dirty = true; });
    canvas.addEventListener('wheel', this.wheel, { passive: false }); canvas.addEventListener('contextmenu', e => e.preventDefault()); canvas.addEventListener('dblclick', this.dbl);
  }
  resize(w: number, h: number, dpr: number): void { if (w < 2 || h < 2) return; this.W = w; this.H = h; this.dpr = dpr; this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); this.dirty = true; if (!this.core.s.view || this.fitted) this.fit(); }
  // ─── view
  private get v() { return this.core.s.view ?? { cx: 0, cz: 0, scale: 0.5 }; }
  X(x: number): number { return this.W / 2 + (x - this.v.cx) * this.v.scale; } Y(z: number): number { return this.H / 2 + (z - this.v.cz) * this.v.scale; }
  world(px: number, py: number): P2 { return { x: this.v.cx + (px - this.W / 2) / this.v.scale, z: this.v.cz + (py - this.H / 2) / this.v.scale }; }
  /** Shows the whole circuit, or the selected points. */
  fit(sel = false): void {
    if (this.W < 2) { this.core.s.view = null; return; }
    const c = this.core, ids = [...c.ids], P = sel && ids.length ? ids.map(i => c.def.points[i]) : c.doc.path?.length ? c.doc.path : null; let b = [1e9, -1e9, 1e9, -1e9]; const put = (x: number, z: number) => { b = [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], z), Math.max(b[3], z)]; };
    if (P) for (const p of P) put(p.x, p.z); else if (c.hasRoad) { const s = c.shape; for (let i = 0; i < s.n; i++) put(s.x[i], s.z[i]); } else { put(-600, -350); put(600, 350); }
    const pad = Math.min(70, this.W * 0.09), bar = 34, k = Math.min((this.W - 2 * pad) / Math.max(60, b[1] - b[0]), (this.H - bar - 2 * pad) / Math.max(60, b[3] - b[2])); c.setView({ cx: (b[0] + b[1]) / 2, cz: (b[2] + b[3]) / 2 - bar / 2 / k, scale: k }); this.fitted = !sel;
  }
  /** The view is still the one fit() chose, so it follows when the map changes size. */
  private fitted = false;
  zoom(f: number, px = this.W / 2, py = this.H / 2): void { this.fitted = false; const w = this.world(px, py), k = clamp(this.v.scale * f, 0.02, 24); this.core.setView({ scale: k, cx: w.x - (px - this.W / 2) / k, cz: w.z - (py - this.H / 2) / k }); }
  pan(dx: number, dy: number): void { this.fitted = false; this.core.setView({ cx: this.v.cx - dx / this.v.scale, cz: this.v.cz - dy / this.v.scale }); }
  /** Centres on a place on the road and marks it for a moment. */
  goTo(u: number, now: number): void { this.fitted = false; const p = this.core.shape.pos(u); this.core.setView({ cx: p.x, cz: p.z, scale: Math.max(this.v.scale, Math.min(1.6, this.W / 420)) }); this.flash = { u, until: now + 2600 }; this.dirty = true; }
  /** The last press came from a finger. */
  get touched(): boolean { return this.touch; }
  private get noise() { return clamp((this.touch ? 5 : 3) / this.v.scale, 1.5, 40); }
  private get grab() { return this.touch ? 24 : 11; }

  // ─── pointers
  private at(e: { clientX: number; clientY: number }): { x: number; y: number } { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private wheel = (e: WheelEvent) => { e.preventDefault(); const p = this.at(e); if (e.shiftKey && !e.ctrlKey) { this.pan(-(e.deltaX || e.deltaY), e.deltaX ? -e.deltaY : 0); return; } const d = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY; this.zoom(Math.exp(-clamp(d, -240, 240) * (e.ctrlKey ? 0.009 : 0.0022)), p.x, p.y); };
  private down = (e: PointerEvent) => {
    const p = this.at(e); this.touch = e.pointerType === 'touch'; this.ptr.set(e.pointerId, p); try { this.canvas.setPointerCapture(e.pointerId); } catch { /* a scripted pointer has nothing to capture */ } this.canvas.focus({ preventScroll: true });
    if (this.ptr.size === 2) { this.abort(); const [a, b] = [...this.ptr.values()]; this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; return; } if (this.ptr.size > 2) return;
    this.hover = this.touch ? null : { x: p.x, z: p.y }; if (e.button === 1 || e.button === 2 || this.space || this.core.tool === 'pan') { this.drag = { t: 'pan', x: p.x, y: p.y }; this.cursorStyle(); return; } if (e.button !== 0) return; this.begin(p, e); this.dirty = true;
  };
  private abort() { this.bendBase = null; if (this.drag && this.drag.t !== 'pan') this.core.cancel(); this.core.dragging = false; this.drag = null; this.guide = []; this.dirty = true; }
  private lost = (e: PointerEvent) => { this.ptr.delete(e.pointerId); if (this.ptr.size < 2) this.pinch = null; this.abort(); };
  get busy(): boolean { return this.drag !== null; }
  /** Drops what is being dragged. True when there was something. */
  escape(): boolean { if (!this.drag) return false; this.abort(); return true; }

  /** What lies under the pointer, nearest and most specific first. */
  private pick(p: { x: number; y: number }): { sel: Selection; what: 'point' | 'end' | 'marker' | 'range' | 'rotate' | 'scale' | 'centre'; end?: 'from' | 'to'; i?: number } | null {
    const c = this.core; if (!c.hasRoad || c.doc.path) return null; const s = c.shape, d = c.def, R = this.grab, near = (x: number, z: number, r = R) => Math.hypot(this.X(x) - p.x, this.Y(z) - p.y) <= r;
    const h = this.handles(); if (h) { if (Math.hypot(h.rx - p.x, h.ry - p.y) <= R) return { sel: c.sel, what: 'rotate' }; if (Math.hypot(h.sx - p.x, h.sy - p.y) <= R) return { sel: c.sel, what: 'scale' }; if (Math.hypot(h.cx - p.x, h.cy - p.y) <= R) return { sel: c.sel, what: 'centre' }; }
    const sel = c.sel; if (sel.kind === 'range' || (sel.kind === 'pit' && d.pit)) { const r = sel.kind === 'range' ? d[sel.type][sel.index] : d.pit!; if (D.spanOf(r, c.m) < c.m) for (const end of ['to', 'from'] as const) { const q = s.pos(r[end], this.endLat(r, end)); if (near(q.x, q.z, R + 3)) return { sel, what: 'end', end }; } }
    let bi = -1, bd = R + 1; d.points.forEach((q, i) => { const e = Math.hypot(this.X(q.x) - p.x, this.Y(q.z) - p.y) - (c.ids.has(i) ? 2 : 0); if (e < bd) { bd = e; bi = i; } }); if (bi >= 0) return { sel: { kind: 'points', ids: new Set([bi]) }, what: 'point', i: bi };
    for (const [m, x, y] of this.markers()) if (Math.hypot(x - p.x, y - p.y) <= R + 4) return { sel: m, what: 'marker' };
    const w = this.world(p.x, p.y), hit = s.nearest(w.x, w.z), side: Side = hit.lat > 0 ? 'R' : 'L', half = s.at(side === 'R' ? s.wr : s.wl, hit.u), off = Math.abs(hit.lat) - half, tol = Math.max(1.2, (this.touch ? 12 : 5) / this.v.scale); if (off < -tol * 0.6) return null;
    const find = (k: D.RangeKind, ok: (i: number) => boolean) => { for (let i = d[k].length - 1; i >= 0; i--) if (d[k][i].side === side && D.inRange(d[k][i], hit.u, c.m) && ok(i)) return i; return -1; };
    let i = find('kerbs', i => off <= Math.max(d.kerbs[i].width, 1.6 / this.v.scale) + tol * 0.5); if (i >= 0) return { sel: { kind: 'range', type: 'kerbs', index: i }, what: 'range' };
    const wall = this.wallOff(hit.u, side); i = find('walls', () => Math.abs(off - wall) <= tol); if (i >= 0) return { sel: { kind: 'range', type: 'walls', index: i }, what: 'range' };
    const pl = pitLat(d, s, hit.u); if (pl && Math.abs(hit.lat - pl.lat) < 3 + tol) return { sel: { kind: 'pit' }, what: 'marker', i: 1 };
    i = find('runoff', i => off <= d.runoff[i].width); if (i >= 0) return { sel: { kind: 'range', type: 'runoff', index: i }, what: 'range' };
    const stand = d.scenery.grandstands.findIndex(q => q.side === side && Math.min(s.dist(q.u, hit.u), s.dist(hit.u, q.u)) < q.length / 2 && off > wall + 2 && off < wall + 14); return stand >= 0 ? { sel: { kind: 'stand', index: stand }, what: 'marker' } : null;
  }
  private endLat(r: { side: Side }, end: 'from' | 'to'): number { const s = this.core.shape, u = (r as unknown as D.Range)[end], sg = r.side === 'R' ? 1 : -1; return sg * (s.at(sg > 0 ? s.wr : s.wl, u) + 14 / this.v.scale); }
  private markers(): [Marker, number, number][] {
    const c = this.core, d = c.def, s = c.shape, out: [Marker, number, number][] = [], off = 24 / this.v.scale, put = (m: Marker, u: number, side: number) => { const q = s.pos(u, side * (s.at(side > 0 ? s.wr : s.wl, u) + off)); out.push([m, this.X(q.x), this.Y(q.z)]); };
    put({ kind: 'start' }, d.startU, -1); put({ kind: 'sector', index: 0 }, d.sectors[0], -1); put({ kind: 'sector', index: 1 }, d.sectors[1], -1); if (c.s.opts.names) (d.corners ?? []).forEach((q, i) => { const e = this.namePos(q.u); out.push([{ kind: 'corner', index: i }, this.X(e.x), this.Y(e.z)]); }); return out;
  }
  /** Names go on the outside of the bend, or inside when a tag is already there. */
  private namePos(u: number): P2 {
    const s = this.core.shape, d = this.core.def, sg = s.at(s.k, u) > 0 ? 1 : -1, at = (g: number) => s.pos(u, g * (s.at(g > 0 ? s.wr : s.wl, u) + 30 / this.v.scale)), p = at(sg); const o = 24 / this.v.scale;
    for (const t of [d.startU, ...d.sectors]) { const q = s.pos(t, -(s.at(s.wl, t) + o)); if (Math.abs(q.x - p.x) * this.v.scale < 48 && Math.abs(q.z - p.z) * this.v.scale < 20) return at(-sg); } return p;
  }
  /** Rotate, scale and move handles round a selection of two points or more, in pixels. */
  private handles(): { cx: number; cy: number; rx: number; ry: number; sx: number; sy: number; x0: number; y0: number; x1: number; y1: number; wc: P2 } | null {
    const c = this.core; if (c.ids.size < 2 || c.tool !== 'select' || this.drag?.t === 'box') return null; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const i of c.ids) { const p = c.def.points[i]; if (!p) continue; const x = this.X(p.x), y = this.Y(p.z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 -= 22; x1 += 22; y0 -= 22; y1 += 22; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; return { cx, cy, rx: cx, ry: y0 < 72 ? y1 + 26 : y0 - 26, sx: x1, sy: y1, x0, y0, x1, y1, wc: this.world(cx, cy) };
  }
  private wallOff(u: number, side: Side): number { const c = this.core, w = c.dressing, A = side === 'R' ? w.wallR : w.wallL, q = mod(u, c.m) * WALL_STEPS, i = Math.floor(q) % A.length, j = (i + 1) % A.length; return A[i] + (A[j] - A[i]) * (q - Math.floor(q)); }

  private begin(p: { x: number; y: number }, e: PointerEvent): void {
    const c = this.core, w = this.world(p.x, p.y), tool = c.tool, multi = e.shiftKey || e.ctrlKey || e.metaKey || this.add;
    if (tool === 'measure') { this.measure = { a: w, b: w }; this.drag = { t: 'measure', a: w, b: w }; return; }
    if (tool === 'sketch') { this.drag = { t: 'sketch', pts: [w] }; return; }
    if (tool === 'points') { this.addPath(w, p); return; }
    if (!c.hasRoad) return;
    const hit = c.shape.nearest(w.x, w.z), reach = this.reach(hit);
    if (tool === 'insert') { if (hit.dist < reach) this.insert(hit.u); else this.host.hint('Click on the road itself to add a point there.'); return; }
    if (BRUSHES.has(tool)) {
      if (hit.dist > reach * 1.6) { this.host.hint('Start on the road, then drag along it.'); this.drag = this.touch ? { t: 'pan', x: p.x, y: p.y } : null; return; }
      if (tool === 'name') { this.nameAt(hit.u); return; } c.dragging = true; this.drag = { t: 'brush', side: hit.lat > 0 ? 'R' : 'L', u0: hit.u, last: c.shape.aOfU(hit.u), len: 0 }; return;
    }
    // Select
    const k = this.pick(p);
    if (k?.what === 'rotate') { const h = this.handles()!; c.dragging = true; this.drag = { t: 'rotate', c: h.wc, a0: Math.atan2(w.z - h.wc.z, w.x - h.wc.x) }; return; }
    if (k?.what === 'scale') { const h = this.handles()!; c.dragging = true; this.drag = { t: 'scale', c: h.wc, r0: Math.hypot(w.x - h.wc.x, w.z - h.wc.z) }; return; }
    if (k?.what === 'centre') { c.dragging = true; this.drag = { t: 'points', from: w, anchor: -1, ids: c.ids, w: c.pullOf(c.ids), moved: false, click: null }; return; }
    if (k?.what === 'end') { c.dragging = true; const s = k.sel; this.drag = { t: 'end', kind: s.kind === 'range' ? s.type : 'pit', index: s.kind === 'range' ? s.index : 0, end: k.end! }; return; }
    if (k?.what === 'point') {
      const i = k.i!; if (multi) { const n = new Set(c.ids); if (n.has(i)) n.delete(i); else n.add(i); c.selectPoints(n); return; }
      const was = c.ids.has(i); if (!was) c.selectPoints([i]); c.dragging = true; this.drag = { t: 'points', from: w, anchor: i, ids: c.ids, w: c.pullOf(c.ids), moved: false, click: was && c.ids.size > 1 ? i : null }; return;
    }
    if (k?.what === 'marker') { c.select(k.sel); if (k.sel.kind !== 'pit') { c.dragging = true; this.drag = { t: 'marker', m: k.sel as Marker, start: hit.u }; } return; }
    if (k?.what === 'range') { c.select(k.sel); return; }
    if (!multi && hit.dist < Math.max(this.touch ? 14 / this.v.scale : 0, Math.max(c.shape.at(c.shape.wl, hit.u), 6 / this.v.scale))) { this.drag = { t: 'bend', from: w, u: hit.u }; if (c.sel.kind !== 'none') c.select({ kind: 'none' }); return; }
    if (this.touch && !this.add) { this.drag = { t: 'pan', x: p.x, y: p.y }; this.tapEmpty = true; return; }
    this.drag = { t: 'box', a: w, b: w, add: multi };
  }
  private tapEmpty = false;
  /** How far from the centreline a press still counts as being on the road, m. */
  private reach(h: RoadHit): number { const s = this.core.shape; return Math.max(s.at(h.lat > 0 ? s.wr : s.wl, h.u) + 6, (this.touch ? 30 : 16) / this.v.scale); }
  private snapPoint(q: P2, anchor: number, alt: boolean): P2 {
    const o = this.core.s.opts, d = this.bendBase ?? this.core.origin, m = d.points.length; this.guide = []; if (alt) return q; let { x, z } = q;
    if (o.angle && anchor >= 0) { // line up with 15 degree steps from either neighbour, or with the straight before or after
      let best = 9 / this.v.scale, pick: P2 | null = null; for (const [n, n2] of [[mod(anchor - 1, m), mod(anchor - 2, m)], [(anchor + 1) % m, (anchor + 2) % m]]) { const a = d.points[n], b = d.points[n2], r = Math.hypot(x - a.x, z - a.z), h = Math.atan2(z - a.z, x - a.x); for (const [g, tx] of [[Math.round(h / (Math.PI / 12)) * (Math.PI / 12), ''], [Math.atan2(a.z - b.z, a.x - b.x), 'straight on']] as const) { const f = Math.cos(h - g); if (f <= 0) continue; const px = a.x + Math.cos(g) * r * f, pz = a.z + Math.sin(g) * r * f, e = Math.hypot(px - x, pz - z); if (e < best) { best = e; pick = { x: px, z: pz }; this.guide = [{ x0: a.x, z0: a.z, x1: px, z1: pz, text: tx || `${mod(Math.round((g * 180) / Math.PI) + 90, 360)}°` }]; } } } if (pick) return pick;
    }
    if (o.snap) { x = Math.round(x / o.snapStep) * o.snapStep; z = Math.round(z / o.snapStep) * o.snapStep; } return { x, z };
  }
  private move = (e: PointerEvent) => {
    const p = this.at(e); if (this.ptr.has(e.pointerId)) this.ptr.set(e.pointerId, p); this.touch = e.pointerType === 'touch';
    if (this.pinch && this.ptr.size >= 2) { const [a, b] = [...this.ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; this.pan(cx - this.pinch.cx, cy - this.pinch.cy); this.zoom(d / Math.max(1, this.pinch.d), cx, cy); this.pinch = { d, cx, cy }; return; }
    this.hover = this.touch ? null : { x: p.x, z: p.y }; const c = this.core, w = this.world(p.x, p.y), g = this.drag; this.dirty = true;
    if (!g) { this.look(p, w); return; } const alt = e.altKey;
    switch (g.t) {
      case 'pan': if (Math.hypot(p.x - g.x, p.y - g.y) > 0.5) { this.pan(p.x - g.x, p.y - g.y); g.x = p.x; g.y = p.y; this.tapEmpty = false; } break;
      case 'points': { let dx = w.x - g.from.x, dz = w.z - g.from.z; if (!g.moved && Math.hypot(dx, dz) * this.v.scale < (this.touch ? 7 : 3)) return; g.moved = true; const base = this.bendBase ?? c.origin; if (g.anchor >= 0) { const o = base.points[g.anchor], q = this.snapPoint({ x: o.x + dx, z: o.z + dz }, g.ids.size === 1 ? g.anchor : -1, alt); dx = q.x - o.x; dz = q.z - o.z; } if (c.s.opts.soft) g.w = c.pullOf(g.ids, base, Math.hypot(dx, dz)); c.preview(D.pull(base, g.w, dx, dz)); break; }
      case 'bend': { if (Math.hypot(w.x - g.from.x, w.z - g.from.z) * this.v.scale < (this.touch ? 9 : 5)) return; const r = D.insertAt(c.def, g.u, c.shape); if (r.def === c.def) return; c.dragging = true; c.preview(r.def); c.selectPoints([r.index]); this.bendBase = r.def; const pw = c.pullOf([r.index], r.def); this.drag = { t: 'points', from: g.from, anchor: r.index, ids: new Set([r.index]), w: pw, moved: true, click: null }; c.preview(D.pull(r.def, pw, w.x - g.from.x, w.z - g.from.z)); break; }
      case 'box': g.b = w; break;
      case 'rotate': { let a = Math.atan2(w.z - g.c.z, w.x - g.c.x) - g.a0; if (e.shiftKey || c.s.opts.angle) a = Math.round(a / (Math.PI / 36)) * (Math.PI / 36); c.preview(D.transform(c.origin, c.ids, g.c.x, g.c.z, a, 1)); this.host.hint(`Turned ${Math.round((Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI)}°`); break; }
      case 'scale': { const k = clamp(Math.hypot(w.x - g.c.x, w.z - g.c.z) / Math.max(1, g.r0), 0.1, 10); c.preview(D.transform(c.origin, c.ids, g.c.x, g.c.z, 0, k)); this.host.hint(`Size ${Math.round(k * 100)}%`); break; }
      case 'marker': { const u = c.shape.nearest(w.x, w.z).u; c.preview(this.placeMarker(c.origin, g.m, u, w)); this.core.cursorU = u; break; }
      case 'end': { const u = c.shape.nearest(w.x, w.z).u; const o = c.origin; c.preview(g.kind === 'pit' ? (o.pit ? { ...o, pit: { ...o.pit, [g.end]: u } } : o) : D.setRange(o, g.kind, g.index, { [g.end]: u } as never)); break; }
      case 'brush': { const h = c.shape.nearest(w.x, w.z); if (h.dist > this.reach(h) * 4) return; const a = c.shape.aOfU(h.u), dl = loopDelta(g.last, a, c.shape.length); if (Math.abs(dl) > Math.max(300, 90 / this.v.scale)) return; g.last = a; g.len = clamp(g.len + dl, -c.shape.length, c.shape.length); c.cursorU = h.u; break; }
      case 'sketch': { const l = g.pts[g.pts.length - 1]; for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const r = this.at(q), v = this.world(r.x, r.y); if (Math.hypot(v.x - l.x, v.z - l.z) * this.v.scale > 1.5) g.pts.push(v); } break; }
      case 'measure': g.b = w; this.measure = { a: g.a, b: w }; break;
    }
  };
  private bendBase: import('../../core/types').TrackDef | null = null;
  private placeMarker(d: import('../../core/types').TrackDef, m: Marker, u: number, w: P2): import('../../core/types').TrackDef {
    if (m.kind === 'start') return D.setStart(d, u); if (m.kind === 'sector') return D.setSector(d, m.index, u); if (m.kind === 'corner') return { ...d, corners: d.corners!.map((c, i) => (i === m.index ? { ...c, u } : c)) };
    if (m.kind === 'stand') { const side: Side = this.core.shape.nearest(w.x, w.z).lat > 0 ? 'R' : 'L'; return { ...d, scenery: { ...d.scenery, grandstands: d.scenery.grandstands.map((g, i) => (i === m.index ? { ...g, u, side } : g)) } }; } return d;
  }
  private look(p: { x: number; y: number }, w: P2): void {
    const c = this.core; if (!c.hasRoad) { this.cursorStyle(); return; } const h = c.shape.nearest(w.x, w.z); this.hoverHit = h; const k = c.tool === 'select' ? this.pick(p) : null; this.hoverPoint = k?.what === 'point' ? k.i! : -1; const on = h.dist < this.reach(h) ? h.u : null; if (on !== c.cursorU) { c.cursorU = on; c.emit('options'); }
    this.canvas.style.cursor = c.tool === 'pan' || this.space ? 'grab' : c.tool !== 'select' ? 'crosshair' : k ? (k.what === 'range' ? 'pointer' : k.what === 'rotate' ? 'alias' : k.what === 'scale' ? 'nwse-resize' : 'move') : on !== null && h.dist < Math.max(6 / this.v.scale, c.shape.at(c.shape.wl, h.u)) ? 'copy' : 'default';
  }
  cursorStyle(): void { this.canvas.style.cursor = this.drag?.t === 'pan' ? 'grabbing' : this.space || this.core.tool === 'pan' ? 'grab' : this.core.tool === 'select' ? 'default' : 'crosshair'; }
  private up = (e: PointerEvent) => {
    this.ptr.delete(e.pointerId); if (this.pinch) { if (this.ptr.size < 2) this.pinch = null; this.drag = null; return; } const g = this.drag, c = this.core; this.drag = null; this.guide = []; this.dirty = true; if (!g) return; const p = this.at(e), w = this.world(p.x, p.y);
    switch (g.t) {
      case 'pan': this.cursorStyle(); if (this.tapEmpty) c.select({ kind: 'none' }); this.tapEmpty = false; break;
      case 'points': if (g.moved) c.commit(this.bendBase ? 'Add and move a point' : g.ids.size > 1 ? `Move ${g.ids.size} points` : 'Move point'); else { c.dragging = false; if (g.click !== null) c.selectPoints([g.click]); } this.bendBase = null; break;
      case 'bend': { const now = e.timeStamp; if (this.touch && now - this.lastTap.t < 380 && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 24) this.insert(g.u); this.lastTap = { t: now, x: p.x, y: p.y }; break; }
      case 'box': { const x0 = Math.min(g.a.x, g.b.x), x1 = Math.max(g.a.x, g.b.x), z0 = Math.min(g.a.z, g.b.z), z1 = Math.max(g.a.z, g.b.z), ids = c.def.points.map((q, i) => (q.x >= x0 && q.x <= x1 && q.z >= z0 && q.z <= z1 ? i : -1)).filter(i => i >= 0); if (!ids.length && !g.add) { if (c.sel.kind !== 'none') c.select({ kind: 'none' }); } else c.selectPoints(g.add ? [...c.ids, ...ids] : ids); break; }
      case 'rotate': c.commit('Rotate points'); break; case 'scale': c.commit('Resize points'); break;
      case 'marker': c.commit(g.m.kind === 'start' ? 'Move start line' : g.m.kind === 'sector' ? 'Move sector line' : g.m.kind === 'stand' ? 'Move grandstand' : 'Move corner name'); break;
      case 'end': c.commit(g.kind === 'pit' ? 'Resize pit lane' : 'Resize range'); break;
      case 'brush': this.finishBrush(g); break;
      case 'sketch': g.pts.push(w); this.finishSketch(g.pts); break;
      case 'measure': if (Math.hypot(g.a.x - g.b.x, g.a.z - g.b.z) * this.v.scale < 4) this.measure = null; break;
    }
  };
  private dbl = (e: MouseEvent) => { const c = this.core; if (c.tool === 'points') { this.closePath(); return; } if (c.tool !== 'select' || !c.hasRoad) return; const p = this.at(e), w = this.world(p.x, p.y), k = this.pick(p); if (k) return; const h = c.shape.nearest(w.x, w.z); if (h.dist < this.reach(h)) this.insert(h.u); };

  // ─── actions other parts call too
  insert(u: number): void { const c = this.core, r = D.insertAt(c.def, u, c.shape); if (r.def === c.def) { this.host.say(`A circuit can have ${D.MAX_POINTS} points at most.`, true); return; } c.edit(r.def, 'Add a point'); c.selectPoints([r.index]); this.host.sound('select'); }
  nameAt(u: number): void { const c = this.core, near = (c.def.corners ?? []).findIndex(q => Math.min(c.shape.dist(q.u, u), c.shape.dist(u, q.u)) < 25); if (near < 0) { let best = u, k = 0; for (let e = -60; e <= 60; e += 5) { const q = c.shape.uOfA(c.shape.aOfU(u) + e), a = Math.abs(c.shape.at(c.shape.k, q)); if (a > k + 1e-4) { k = a; best = q; } } c.edit(D.setName(c.def, k > 1 / 400 ? best : u, 'New corner'), 'Name a corner'); } c.setTool('select'); c.select({ kind: 'corner', index: near >= 0 ? near : c.def.corners!.length - 1 }); }
  addPath(w: P2, p?: { x: number; y: number }): void {
    const c = this.core, path = c.doc.path ?? []; if (p && path.length >= 3 && Math.hypot(this.X(path[0].x) - p.x, this.Y(path[0].z) - p.y) < this.grab + 4) { this.closePath(); return; } const l = path[path.length - 1]; if (l && Math.hypot(l.x - w.x, l.z - w.z) * this.v.scale < 5) return;
    const o = c.s.opts, q = o.snap ? { x: Math.round(w.x / o.snapStep) * o.snapStep, z: Math.round(w.z / o.snapStep) * o.snapStep } : w; c.set({ ...c.doc, path: [...path, q] }, 'Place a point');
  }
  popPath(): void { const c = this.core, p = c.doc.path; if (p) c.set({ ...c.doc, path: p.length > 1 ? p.slice(0, -1) : null }, 'Remove the last point'); }
  dropPath(): void { const c = this.core; if (c.doc.path) c.set({ ...c.doc, path: null }, 'Discard the unfinished circuit'); }
  closePath(): boolean {
    const c = this.core, p = c.doc.path; if (!p) return false; const q = p.filter((a, i) => i === 0 || Math.hypot(a.x - p[i - 1].x, a.z - p[i - 1].z) > 4); if (q.length < 4) { this.host.say('Place at least four points before you close the circuit.', true); return false; }
    const L = q.reduce((s, a, i) => s + Math.hypot(a.x - q[(i + 1) % q.length].x, a.z - q[(i + 1) % q.length].z), 0); if (L < MIN_LENGTH) { this.host.say(`That is too small for a circuit. Use at least ${MIN_LENGTH} m of road.`, true); return false; } this.finishNew(q.map(a => D.newPoint(a.x, a.z)), 'Close the circuit'); return true;
  }
  private finishNew(pts: import('../../core/types').TrackPoint[], label: string): void {
    const c = this.core, d = c.def; const base = c.doc.empty ? d : { ...d, kerbs: [], runoff: [], walls: [], corners: [], pit: undefined, scenery: { ...d.scenery, grandstands: [] } }; const n = { ...base, points: pts }; if (!n.pit) delete n.pit; c.s.sel = { kind: 'none' }; c.set({ def: D.placeLines(n), path: null, empty: false }, label); c.setTool('select'); c.emit('selection'); this.host.sound('confirm');
  }
  private finishSketch(raw: P2[]): void {
    const c = this.core; if (raw.length < 4) return; const screen = raw.reduce((s, p, i) => (i ? s + Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z) : 0), 0) * this.v.scale; if (screen < 40) return;
    if (c.hasRoad && !c.doc.path) { const r = redrawSection(c.def, raw, { noise: this.noise, reach: Math.max(14, 22 / this.v.scale) }); if (r) { c.edit(r, 'Redraw a section'); this.host.say('Section redrawn.'); this.host.sound('confirm'); return; } }
    const f = fitCircuit(raw, { noise: this.noise }); if (f.problem) { this.host.say(f.problem, true); return; } this.finishNew(f.points, 'Sketch a circuit'); this.host.say(`Circuit made: ${(f.length / 1000).toFixed(2)} km, ${f.points.length} points.`);
  }
  private finishBrush(g: Extract<Drag, { t: 'brush' }>): void {
    const c = this.core, s = c.shape, b = c.s.brush, t = c.tool; c.dragging = false; const L = Math.abs(g.len); if (L < 4) { this.host.hint(t === 'pit' ? 'Drag along a straight to lay out the pit lane.' : 'Drag along the road to paint.'); c.emit('options'); return; }
    const a0 = s.aOfU(g.u0), full = L >= s.length - 1, from = full ? 0 : s.uOfA(g.len > 0 ? a0 : a0 + g.len), to = full ? 0 : s.uOfA(g.len > 0 ? a0 + g.len : a0); let d = c.def; const sides: Side[] = b.both && t !== 'pit' && t !== 'stand' ? ['L', 'R'] : [g.side]; let sel: Selection | null = null;
    if (t === 'pit') { if (L < 160) { this.host.say('A pit lane needs at least 160 m of road, better 300 m.', true); return; } const w = 12; d = { ...d, pit: { side: g.side, from, to, offset: w, boxes: b.boxes, speedLimit: b.pitSpeed } }; sel = { kind: 'pit' }; }
    else if (t === 'stand') { const len = clamp(L, 12, 220), u = s.uOfA(a0 + g.len / 2); d = { ...d, scenery: { ...d.scenery, grandstands: [...d.scenery.grandstands, { u, side: g.side, length: Math.round(len) }] } }; sel = { kind: 'stand', index: d.scenery.grandstands.length - 1 }; }
    else for (const side of sides) { const k = t as D.RangeKind; if (b.erase) { d = D.erase(d, k, side, from, to); continue; } const r = { from, to, side }; const q = k === 'kerbs' ? D.paint(d, 'kerbs', { ...r, ...b.kerb }) : k === 'runoff' ? D.paint(d, 'runoff', { ...r, ...b.runoff }) : D.paint(d, 'walls', { ...r, ...b.wall }); d = q.def; sel = { kind: 'range', type: k, index: q.index }; }
    const NAME: Record<string, string> = { kerbs: 'kerb', runoff: 'runoff', walls: 'wall', stand: 'grandstand', pit: 'pit lane' }; if (d === c.def) { if (b.erase) this.host.hint(`No ${NAME[t]} of yours on that stretch to erase.`); return; } c.edit(d, `${b.erase && t !== 'pit' && t !== 'stand' ? 'Erase' : 'Paint'} ${NAME[t]}`); if (sel && !b.erase) c.select(sel); this.host.sound('select');
  }

  // ─── drawing
  draw(now: number): void {
    const g = this.g, c = this.core, d = c.def, k = this.v.scale; this.dirty = false; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); (g as unknown as { fontStretch: string }).fontStretch = 'condensed'; g.fillStyle = '#0e1112'; g.fillRect(0, 0, this.W, this.H); if (c.s.opts.grid) this.drawGrid(); g.lineJoin = 'round'; g.lineCap = 'butt';
    if (c.hasRoad) { g.globalAlpha = c.doc.path ? 0.35 : 1; this.drawRoad(); g.globalAlpha = 1; if (!c.doc.path) this.drawOver(now); }
    if (c.doc.path) this.drawPath(c.doc.path); else if (c.tool === 'points' && this.hover) this.dot(this.hover.x, this.hover.z, 5, INK, false);
    const q = this.drag; if (q?.t === 'sketch') this.poly(q.pts, INK, 2.5); if (q?.t === 'box') { g.strokeStyle = INK; g.lineWidth = 1; g.setLineDash([4, 4]); g.strokeRect(this.X(q.a.x), this.Y(q.a.z), (q.b.x - q.a.x) * k, (q.b.z - q.a.z) * k); g.setLineDash([]); g.fillStyle = 'rgb(237 235 228 / .07)'; g.fillRect(this.X(q.a.x), this.Y(q.a.z), (q.b.x - q.a.x) * k, (q.b.z - q.a.z) * k); }
    if (this.measure) this.drawMeasure(this.measure.a, this.measure.b); this.drawScale(); if (this.flash && now < this.flash.until) this.dirty = true;
  }
  private poly(p: readonly P2[], col: string, w: number): void { const g = this.g; g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(this.X(q.x), this.Y(q.z)) : g.moveTo(this.X(q.x), this.Y(q.z)))); g.strokeStyle = col; g.lineWidth = w; g.stroke(); }
  private dot(x: number, y: number, r: number, col: string, fill: boolean): void { const g = this.g; g.beginPath(); g.rect(x - r, y - r, 2 * r, 2 * r); if (fill) { g.fillStyle = col; g.fill(); } else { g.fillStyle = NIGHT; g.fill(); g.strokeStyle = col; g.lineWidth = 1.5; g.stroke(); } }
  private text(s: string, x: number, y: number, col = INK, align: CanvasTextAlign = 'center', w = 550): void { const g = this.g; g.font = FONT(w); g.textAlign = align; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = NIGHT; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); }
  private gridStep(): number { return niceStep(28 / this.v.scale); }
  private drawGrid(): void {
    const g = this.g, st = this.gridStep(), a = this.world(0, 0), b = this.world(this.W, this.H); for (const major of [false, true]) { g.beginPath(); for (const [lo, hi, vert] of [[a.x, b.x, true], [a.z, b.z, false]] as const) for (let i = Math.ceil(lo / st); i * st <= hi; i++) { if ((i % 5 === 0) !== major) continue; const q = Math.round(vert ? this.X(i * st) : this.Y(i * st)) + 0.5; if (vert) { g.moveTo(q, 0); g.lineTo(q, this.H); } else { g.moveTo(0, q); g.lineTo(this.W, q); } } g.strokeStyle = major ? '#20262a' : '#161b1d'; g.lineWidth = 1; g.stroke(); }
  }
  private drawScale(): void { const g = this.g, m = niceStep(90 / this.v.scale) , w = m * this.v.scale, x = 16, y = this.H - 18; g.strokeStyle = INK2; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y - 5); g.stroke(); this.text(m >= 1000 ? `${m / 1000} km` : `${m} m`, x + w / 2, y - 11, INK2); g.save(); g.translate(x + w + 26, y - 6); g.beginPath(); g.moveTo(0, -9); g.lineTo(5, 5); g.lineTo(0, 2); g.lineTo(-5, 5); g.closePath(); g.fillStyle = INK2; g.fill(); g.restore(); this.text('N', x + w + 40, y - 6, INK2, 'left'); }
  /** Path along the road at an offset, for samples i0 .. i0 + count - 1. */
  private along(i0: number, count: number, lat: (i: number) => number, st: number, cont = false, back = false): void {
    const g = this.g, s = this.core.shape, n = s.n, X0 = this.W / 2 - this.v.cx * this.v.scale, Y0 = this.H / 2 - this.v.cz * this.v.scale, k = this.v.scale; for (let q = 0, first = !cont; ; q += st) { const e = Math.min(q, count - 1), i = (i0 + (back ? count - 1 - e : e)) % n, l = inside(lat(i), s.k[i]), x = X0 + (s.x[i] - s.tz[i] * l) * k, y = Y0 + (s.z[i] + s.tx[i] * l) * k; if (first) g.moveTo(x, y); else g.lineTo(x, y); first = false; if (q >= count - 1) break; }
  }
  private band(i0: number, count: number, a: (i: number) => number, b: (i: number) => number, col: string, st: number): void { const g = this.g; g.beginPath(); this.along(i0, count, a, st); this.along(i0, count, b, st, true, true); g.closePath(); g.fillStyle = col; g.fill(); }
  /** Exact stretch between two u positions, with its true ends. */
  private stretch(from: number, to: number, latA: (u: number, i: number) => number, latB: ((u: number, i: number) => number) | null): void {
    const g = this.g, s = this.core.shape, { i0, count } = s.span(from, to), P: { x: number; z: number }[] = [], Q: { x: number; z: number }[] = []; const put = (u: number, i: number) => { const k = s.k[i]; P.push(s.pos(u, inside(latA(u, i), k))); if (latB) Q.push(s.pos(u, inside(latB(u, i), k))); };
    put(from, i0); for (let k = 1; k < count - 1; k++) { const i = (i0 + k) % s.n; put(s.u[i], i); } put(to === from ? from + s.m - 1e-9 : to, (i0 + count - 1) % s.n); g.beginPath(); for (const [i, q] of [...P, ...Q.reverse()].entries()) (i ? g.lineTo(this.X(q.x), this.Y(q.z)) : g.moveTo(this.X(q.x), this.Y(q.z))); if (latB) g.closePath();
  }
  private wallsAt(side: Side): Float32Array { const c = this.core, s = c.shape, o = new Float32Array(s.n), H = side === 'R' ? s.wr : s.wl; for (let i = 0; i < s.n; i++) o[i] = H[i] + this.wallOff(s.u[i], side); return o; }
  private drawRoad(): void {
    const c = this.core, g = this.g, s = c.shape, d = c.def, k = this.v.scale, st = Math.max(1, Math.round(1.4 / (k * 4))), n = s.n, C = MAP_COLOURS, all = n + 1, o = c.s.opts, w = c.dressing;
    const wl = this.wallsAt('L'), wr = this.wallsAt('R'); this.band(0, all, i => -wl[i], i => wr[i], GROUND[THEME_GROUND[d.theme]] ?? '#171d18', st);
    for (const r of d.runoff) { const sg = r.side === 'R' ? 1 : -1, H = r.side === 'R' ? s.wr : s.wl, W = r.side === 'R' ? wr : wl; this.stretch(r.from, r.to, (_, i) => sg * H[i], (_, i) => sg * Math.min(H[i] + r.width, W[i])); g.fillStyle = C.surface[r.surface] ?? '#444'; g.fill(); }
    if (d.pit) { const p = d.pit, sg = p.side === 'R' ? 1 : -1, lat = (u: number) => pitLat(d, s, u)?.lat ?? sg * (s.at(sg > 0 ? s.wr : s.wl, u) - 3); this.stretch(p.from, p.to, u => lat(u) - 3, u => lat(u) + 3); g.fillStyle = C.pit; g.fill(); const T = s.dist(p.from, p.to), ramp = clamp(T * 0.2, 40, 90), a = s.aOfU(p.from), u0 = s.uOfA(a + ramp), u1 = s.uOfA(a + T - ramp); if (T > 2 * ramp + 10) { this.stretch(u0, u1, u => lat(u) + sg * 3, u => lat(u) + sg * 7); g.fillStyle = C.box; g.globalAlpha *= 0.55; g.fill(); g.globalAlpha /= 0.55; if (k > 0.5) { const len = T - 2 * ramp, pitch = Math.min(14, (len - 20) / p.boxes); g.strokeStyle = NIGHT; g.lineWidth = 1; g.beginPath(); for (let b = 0; b <= p.boxes; b++) { const u = s.uOfA(a + ramp + 10 + (len - 20 - pitch * p.boxes) / 2 + pitch * b), l = lat(u), q = s.pos(u, l + sg * 3), e = s.pos(u, l + sg * 7); g.moveTo(this.X(q.x), this.Y(q.z)); g.lineTo(this.X(e.x), this.Y(e.z)); } g.stroke(); } } }
    this.band(0, all, i => -Math.max(s.wl[i], 1.4 / k), i => Math.max(s.wr[i], 1.4 / k), '#474c52', st);
    // Too tight: the road itself turns hot
    for (let i = 0; i < n; i++) { if (!isTight(s, i)) continue; let e = i; while (e + 1 < n && isTight(s, e + 1)) e++; const a = Math.max(0, i - 1); this.band(a, e - a + 2, i => -Math.max(s.wl[i], 3 / k), i => Math.max(s.wr[i], 3 / k), PAL.hot, 1); i = e; }
    // Kerbs in blocks
    if (k * 1.1 > 0.12) for (const r of w.kerbs) { const sg = r.side === 'R' ? 1 : -1, H = r.side === 'R' ? s.wr : s.wl, L = s.dist(r.from, r.to) || s.length, b = Math.max(3, 5 / k), m = Math.min(400, Math.max(1, Math.round(L / b / 2) * 2 + 1)), a = s.aOfU(r.from), wd = Math.max(r.width, 2.2 / k); const lat = (_: number, i: number) => sg * H[i], out = (_: number, i: number) => sg * (H[i] + wd); this.stretch(r.from, r.to, lat, out); g.fillStyle = C.kerb; g.fill(); if (b * k > 2.5) { g.fillStyle = r.type === 'sausage' ? '#c98f2e' : C.kerbAlt; for (let q = 0; q < m; q += 2) { this.stretch(s.uOfA(a + (L * q) / m), s.uOfA(a + (L * (q + 1)) / m), lat, out); g.fill(); } } }
    for (const sg of [-1, 1]) { const H = sg > 0 ? s.wr : s.wl; g.beginPath(); this.along(0, all, i => sg * H[i], st); g.lineWidth = Math.max(0.7, 0.18 * k); g.strokeStyle = '#a9adb3'; g.stroke(); }
    // Barriers
    if (o.walls) for (const side of ['L', 'R'] as Side[]) { const sg = side === 'R' ? 1 : -1, W = side === 'R' ? wr : wl, T = side === 'R' ? w.typeR : w.typeL, ty = (i: number) => T[Math.floor(s.u[i] * WALL_STEPS) % T.length]; for (let i = 0; i < n; ) { let e = i; const q = ty(i); while (e + 1 < n && ty(e + 1) === q) e++; g.beginPath(); this.along(i, e - i + 2, j => sg * W[j], st); g.lineWidth = q === 1 ? Math.max(2, 1.2 * k) : Math.max(1, 0.5 * k); g.strokeStyle = q === 1 ? C.tyres : q === 2 ? '#9aa1a7' : '#666d74'; if (q === 3) g.setLineDash([5, 3]); g.stroke(); g.setLineDash([]); i = e + 1; } }
    for (const q of d.scenery.grandstands) { // follows the barrier, like the finished circuit
      const sg = q.side === 'R' ? 1 : -1, W = q.side === 'R' ? wr : wl, a = s.aOfU(q.u), u0 = s.uOfA(a - q.length / 2), u1 = s.uOfA(a + q.length / 2), { i0, count } = s.span(u0, u1); let far = 0; for (let e = 0; e < count; e++) far = Math.max(far, W[(i0 + e) % n]); const deep = Math.max(8, 4 / k);
      this.stretch(u0, u1, () => sg * (far + 4), () => sg * (far + 4 + deep)); g.fillStyle = '#6d747b'; g.fill(); if (k > 0.4) for (const e of [0.25, 0.5, 0.75]) { this.stretch(u0, u1, () => sg * (far + 4 + deep * e), null); g.strokeStyle = NIGHT; g.lineWidth = 1; g.stroke(); }
    }
    if (o.line && c.lap && c.lap.def.points.length === c.m && !c.dragging) this.drawLine();
    // Start line, chequered
    { const p = s.pos(d.startU), a = Math.atan2(p.tz, p.tx), W = s.at(s.wl, d.startU) + s.at(s.wr, d.startU), sh = (s.at(s.wr, d.startU) - s.at(s.wl, d.startU)) / 2, cell = Math.max(1.2, 2.2 / k); g.save(); g.translate(this.X(p.x), this.Y(p.z)); g.rotate(a); g.scale(k, k); const m = Math.max(4, Math.round(W / cell)); g.fillStyle = INK; g.fillRect(-cell, sh - W / 2, 2 * cell, W); g.fillStyle = NIGHT; for (let i = 0; i < m; i++) g.fillRect(i % 2 ? -cell : 0, sh - W / 2 + (W * i) / m, cell, W / m); g.restore(); }
    for (const u of d.sectors) { const a = s.pos(u, -s.at(s.wl, u) - 5 / k), b = s.pos(u, s.at(s.wr, u) + 5 / k); g.beginPath(); g.moveTo(this.X(a.x), this.Y(a.z)); g.lineTo(this.X(b.x), this.Y(b.z)); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); }
  }
  private drawLine(): void {
    const c = this.core, g = this.g, L = c.lap!.line, s = c.shape, a0 = s.aOfU(c.lap!.def.startU), same = c.lap!.def === c.def, step = Math.max(1, Math.round(4 / (this.v.scale * L.ds))); const f = s.length / (L.n * L.ds); g.lineWidth = clamp(this.v.scale * 1.1, 1.6, 4); g.globalAlpha *= same ? 1 : 0.35; let prev: P2 | null = null, col = '';
    for (let i = 0; i <= L.n; i += step) { const j = i % L.n, u = s.uOfA(a0 + j * L.ds * f), p = s.pos(u, L.lat[j]), q = { x: this.X(p.x), z: this.Y(p.z) }; const dv = (L.speed[(j + 2) % L.n] - L.speed[mod(j - 2, L.n)]) / (4 * L.ds) * L.speed[j], n = dv < -2.5 ? PAL.hot : dv > 0.8 ? PAL.work : PAL.warm; if (prev) { if (n !== col) { if (col) g.stroke(); g.beginPath(); g.moveTo(prev.x, prev.z); g.strokeStyle = n; col = n; } g.lineTo(q.x, q.z); } prev = q; } if (col) g.stroke(); g.globalAlpha = 1;
  }
  private drawComb(): void { const s = this.core.shape, g = this.g, k = this.v.scale, amp = 1500; g.lineWidth = 1; g.beginPath(); const st = Math.max(1, Math.round(5 / (k * 4))); const top: P2[] = []; for (let i = 0; i < s.n; i += st) { const h = clamp(s.k[i] * amp, -70, 70), sg = Math.sign(h) || 1, b = sg * ((h > 0 ? s.wr[i] : s.wl[i]) + 2 / k), e = b + h / Math.max(k, 0.35), x = s.x[i] - s.tz[i] * b, z = s.z[i] + s.tx[i] * b, q = { x: s.x[i] - s.tz[i] * e, z: s.z[i] + s.tx[i] * e }; if (Math.abs(h) > 1) { g.moveTo(this.X(x), this.Y(z)); g.lineTo(this.X(q.x), this.Y(q.z)); } top.push(q); } g.strokeStyle = 'rgb(145 152 155 / .55)'; g.stroke(); top.push(top[0]); this.poly(top, INK3, 1); }
  /** Handles, names, warnings: everything that sits on top of the road. */
  private drawOver(now: number): void {
    const c = this.core, g = this.g, s = c.shape, d = c.def, k = this.v.scale, o = c.s.opts, sel = c.sel; if (o.comb) this.drawComb();
    const ring = (u0: number, u1: number, side: Side, reach: (u: number, i: number) => number) => { const sg = side === 'R' ? 1 : -1, H = sg > 0 ? s.wr : s.wl; this.stretch(u0, u1, (_, i) => sg * H[i], (u, i) => sg * (H[i] + Math.max(reach(u, i), 3 / k))); g.strokeStyle = INK; g.lineWidth = 1.5; g.stroke(); };
    if (sel.kind === 'range') { const r = d[sel.type][sel.index]; if (r) { ring(r.from, r.to, r.side, u => (sel.type === 'kerbs' ? d.kerbs[sel.index].width : sel.type === 'runoff' ? d.runoff[sel.index].width : this.wallOff(u, r.side))); if (D.spanOf(r, c.m) < c.m) for (const e of ['from', 'to'] as const) this.endHandle(r[e], this.endLat(r, e)); const L = s.dist(r.from, r.to) || s.length, mid = s.pos(s.uOfA(s.aOfU(r.from) + L / 2), (r.side === 'R' ? 1 : -1) * (s.at(s.wr, r.from) + 34 / k)); this.text(`${Math.round(L)} m`, this.X(mid.x), this.Y(mid.z)); } }
    if (sel.kind === 'pit' && d.pit) for (const e of ['from', 'to'] as const) this.endHandle(d.pit[e], this.endLat(d.pit, e));
    if (sel.kind === 'stand') { const q = d.scenery.grandstands[sel.index]; if (q) { const a = s.aOfU(q.u); ring(s.uOfA(a - q.length / 2), s.uOfA(a + q.length / 2), q.side, u => this.wallOff(u, q.side) + 15); } }
    // Crossings
    if (this.crossFor !== s && !c.dragging) { this.cross = crossings(s); this.crossFor = s; } if (this.crossFor === s) for (const q of this.cross) { const x = this.X(q.x), y = this.Y(q.z); g.beginPath(); g.arc(x, y, 15, 0, 7); g.strokeStyle = PAL.hot; g.lineWidth = 2.5; g.stroke(); this.text('Road crosses itself', x, y - 26, PAL.hot); }
    this.tightLabels(); this.drawMarkers(); if (o.names) this.drawNames();
    if (o.line && c.lap && c.lap.def === c.def) for (const [i, q] of c.lap.spots.entries()) { const e = s.pos(q.u, -(s.at(s.wl, q.u) + 20 / k)), x = this.X(e.x), y = this.Y(e.z); g.beginPath(); g.moveTo(x, y - 10); g.lineTo(x + 10, y); g.lineTo(x, y + 10); g.lineTo(x - 10, y); g.closePath(); g.fillStyle = NIGHT; g.fill(); g.strokeStyle = PAL.cold; g.lineWidth = 2; g.stroke(); this.text(String(i + 1), x, y + 0.5, INK); }
    // Control points
    const show = c.tool === 'select' || c.tool === 'insert' || c.tool === 'pan' || c.tool === 'sketch', gap = (s.length * k) / c.m, dense = gap < 16; if (show) { const ids = c.ids, soft = o.soft && ids.size && c.tool === 'select' ? (this.drag?.t === 'points' ? this.drag.w : c.pullOf(ids)) : null; g.lineWidth = 1.5; d.points.forEach((p, i) => { const x = this.X(p.x), y = this.Y(p.z); if (x < -20 || y < -20 || x > this.W + 20 || y > this.H + 20) return; const on = ids.has(i), hv = i === this.hoverPoint, r = dense ? (hv ? 5 : on ? 3.5 : 2.5) : on || hv ? 6 : gap < 60 ? 3.5 : 4.5; this.dot(x, y, r, on || hv ? INK : INK2, on); const f = on ? 0 : (soft?.get(i) ?? 0); if (f > 0.02) { g.globalAlpha = f; this.dot(x, y, r - 1, INK, true); g.globalAlpha = 1; } }); }
    const h = this.handles(); if (h) { g.strokeStyle = INK3; g.lineWidth = 1; g.setLineDash([3, 4]); g.strokeRect(h.x0, h.y0, h.x1 - h.x0, h.y1 - h.y0); g.setLineDash([]); g.beginPath(); g.moveTo(h.rx, h.ry > h.y1 ? h.y1 : h.y0); g.lineTo(h.rx, h.ry); g.stroke(); g.beginPath(); g.arc(h.rx, h.ry, 6, 0, 7); g.fillStyle = NIGHT; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.8; g.stroke(); this.dot(h.sx, h.sy, 5.5, INK, false); g.beginPath(); g.moveTo(h.cx - 8, h.cy); g.lineTo(h.cx + 8, h.cy); g.moveTo(h.cx, h.cy - 8); g.lineTo(h.cx, h.cy + 8); g.stroke(); }
    for (const q of this.guide) { g.setLineDash([6, 5]); this.poly([{ x: q.x0, z: q.z0 }, { x: q.x1 + (q.x1 - q.x0) * 0.4, z: q.z1 + (q.z1 - q.z0) * 0.4 }], INK2, 1); g.setLineDash([]); this.text(q.text, this.X(q.x1) + 16, this.Y(q.z1) - 16, INK, 'left'); }
    if (this.drag?.t === 'points' && this.drag.ids.size === 1) { const i = [...this.drag.ids][0], p = d.points[i]; if (p) { const r = 1 / Math.max(1e-6, Math.abs(s.k[s.seg[i]])); this.text(r > 1500 ? 'straight' : `radius ${Math.round(r)} m`, this.X(p.x) + 14, this.Y(p.z) + 20, INK, 'left'); } }
    this.drawBrush(); const u = c.cursorU; if (u !== null && !this.drag && this.hoverPoint < 0) { const p = s.pos(u); if (c.tool === 'select' || c.tool === 'insert') { this.dot(this.X(p.x), this.Y(p.z), 3.5, INK3, false); } }
    if (this.flash && now < this.flash.until) { const p = s.pos(this.flash.u), r = this.still ? 22 : 18 + 10 * Math.abs(Math.sin((this.flash.until - now) / 260)); g.beginPath(); g.arc(this.X(p.x), this.Y(p.z), r, 0, 7); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); }
  }
  private endHandle(u: number, lat: number): void { const s = this.core.shape, a = s.pos(u, Math.sign(lat) * s.at(lat > 0 ? s.wr : s.wl, u)), b = s.pos(u, lat); this.poly([a, b], INK, 1.5); this.dot(this.X(b.x), this.Y(b.z), 6, INK, true); }
  private tightLabels(): void { const s = this.core.shape; let n = 0; for (let i = 0; i < s.n && n < 8; i++) { if (!isTight(s, i)) continue; let e = i, b = i; while (e + 1 < s.n && isTight(s, e + 1)) { e++; if (Math.abs(s.k[e]) > Math.abs(s.k[b])) b = e; } const l = Math.sign(s.k[b]) * 34 / this.v.scale, x = this.X(s.x[b] - s.tz[b] * l), y = this.Y(s.z[b] + s.tx[b] * l); this.text(`Too tight: ${Math.max(1, Math.round(1 / Math.abs(s.k[b])))} m`, x, y, PAL.hot); n++; i = e; } }
  private drawMarkers(): void {
    const c = this.core, g = this.g, s = c.shape, tag = (u: number, t: string, on: boolean) => { const o = 24 / this.v.scale, a = s.pos(u, -s.at(s.wl, u)), p = s.pos(u, -(s.at(s.wl, u) + o)), x = this.X(p.x), y = this.Y(p.z); this.poly([a, p], on ? INK : INK3, 1.2); g.font = FONT(620); const w = Math.max(18, g.measureText(t).width + 10); g.fillStyle = on ? INK : '#272c30'; g.fillRect(x - w / 2, y - 10, w, 20); g.fillStyle = on ? NIGHT : INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 0.5); };
    const e = c.sel; tag(c.def.startU, 'Start', e.kind === 'start'); const [a, b] = c.def.sectors, first = c.sOfU(a) <= c.sOfU(b); tag(a, first ? 'S2' : 'S3', e.kind === 'sector' && e.index === 0); tag(b, first ? 'S3' : 'S2', e.kind === 'sector' && e.index === 1);
    const q = s.pos(c.def.startU, s.at(s.wr, c.def.startU) + 16 / this.v.scale), x = this.X(q.x), y = this.Y(q.z), L = 30; g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + q.tx * L, y + q.tz * L); g.stroke(); g.beginPath(); g.moveTo(x + q.tx * (L + 9), y + q.tz * (L + 9)); g.lineTo(x + q.tx * L - q.tz * 5, y + q.tz * L + q.tx * 5); g.lineTo(x + q.tx * L + q.tz * 5, y + q.tz * L - q.tx * 5); g.closePath(); g.fill();
  }
  private drawNames(): void { const c = this.core, s = c.shape, d = c.def; (d.corners ?? []).forEach((q, i) => { const p = this.namePos(q.u), on = c.sel.kind === 'corner' && c.sel.index === i; this.poly([s.pos(q.u), p], on ? INK : 'rgb(145 152 155 / .5)', 1); this.text(q.name, this.X(p.x), this.Y(p.z), on ? '#fff' : INK2, 'center', on ? 700 : 550); }); }
  private drawBrush(): void {
    const c = this.core, s = c.shape, t = c.tool, k = this.v.scale; if (!BRUSHES.has(t)) return; const b = c.s.brush, g = this.g, wd = t === 'kerbs' ? b.kerb.width : t === 'runoff' ? b.runoff.width : t === 'walls' ? b.wall.offset : t === 'stand' ? 12 : 15; const q = this.drag?.t === 'brush' ? this.drag : null, h = this.hoverHit; let u0 = 0, u1 = 0, side: Side = 'L', len = 0;
    if (q) { const a = s.aOfU(q.u0); len = Math.abs(q.len); side = q.side; u0 = s.uOfA(q.len >= 0 ? a : a + q.len); u1 = s.uOfA(q.len >= 0 ? a + q.len : a); } else if (h && this.hover && h.dist < this.reach(h) * 1.6) { const a = s.aOfU(h.u), e = Math.max(4, 9 / k); side = h.lat > 0 ? 'R' : 'L'; u0 = s.uOfA(a - e); u1 = s.uOfA(a + e); } else return; if (q && len < 1) return;
    const er = b.erase && t !== 'pit' && t !== 'stand' && t !== 'name'; for (const e of b.both && t !== 'pit' && t !== 'stand' ? (['L', 'R'] as Side[]) : [side]) { const sg = e === 'R' ? 1 : -1, H = sg > 0 ? s.wr : s.wl; if (len >= s.length - 1) { u0 = 0; u1 = 0; } this.stretch(u0, u1, (_, i) => sg * H[i], (_, i) => sg * (H[i] + Math.max(wd, 6 / k))); g.fillStyle = q ? 'rgb(237 235 228 / .4)' : 'rgb(237 235 228 / .2)'; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5; if (er) g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]); }
    if (q) { const p = s.pos(c.cursorU ?? u1, (side === 'R' ? 1 : -1) * (s.at(s.wr, u1) + wd + 26 / k)); this.text(`${Math.round(len)} m`, this.X(p.x), this.Y(p.z)); }
  }
  private drawPath(p: readonly P2[]): void {
    const g = this.g, h = this.hover && this.core.tool === 'points' ? this.world(this.hover.x, this.hover.z) : null, q = h && p.length ? [...p, h] : [...p], close = p.length >= 3 && this.hover && Math.hypot(this.X(p[0].x) - this.hover.x, this.Y(p[0].z) - this.hover.z) < this.grab + 4; const pts = close ? p : q;
    if (pts.length >= 4) { const s = new Shape(pts.map(a => D.newPoint(a.x, a.z)), 6), k = this.v.scale; g.beginPath(); for (let i = 0; i <= s.n; i++) { const j = i % s.n; if (i) g.lineTo(this.X(s.x[j]), this.Y(s.z[j])); else g.moveTo(this.X(s.x[j]), this.Y(s.z[j])); } g.lineWidth = Math.max(3, 12 * k); g.strokeStyle = 'rgb(71 76 82 / .85)'; g.stroke(); this.text(`${(s.length / 1000).toFixed(2)} km`, this.X(pts[pts.length - 1].x) + 14, this.Y(pts[pts.length - 1].z) + 20, INK, 'left'); }
    else if (pts.length > 1) this.poly(pts, '#6a7177', Math.max(3, 12 * this.v.scale)); g.setLineDash([5, 5]); this.poly(pts, INK2, 1); g.setLineDash([]); p.forEach((a, i) => this.dot(this.X(a.x), this.Y(a.z), i === 0 ? 7 : 4.5, INK, i === 0 && !!close)); if (p.length >= 3) this.text(close ? 'Close the circuit' : 'Click here to close', this.X(p[0].x), this.Y(p[0].z) - 20, close ? INK : INK2);
  }
  private drawMeasure(a: P2, b: P2): void { const x = this.X(b.x), y = this.Y(b.z), L = Math.hypot(a.x - b.x, a.z - b.z); this.poly([a, b], INK, 1.5); this.dot(this.X(a.x), this.Y(a.z), 3.5, INK, true); this.dot(x, y, 3.5, INK, true); let t = `${L < 100 ? L.toFixed(1) : Math.round(L)} m`; if (this.core.hasRoad) { const s = this.core.shape, p = s.nearest(a.x, a.z), q = s.nearest(b.x, b.z), r = Math.max(12, 10 / this.v.scale); if (p.dist < r && q.dist < r) { const f = s.dist(p.u, q.u); t += `, ${Math.round(Math.min(f, s.length - f))} m along the road`; } } this.text(t, clamp(x, 90, this.W - 90), y - 18); }
}
