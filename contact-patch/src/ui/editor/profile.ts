// The height view: the lap unrolled, start line at the left. Drag points up and down; the map shows the same place.
import { clamp, mod } from '../../core/math';
import type { Core } from './core';
import { pull } from './doc';
import { PAL } from './palette';
import type { P2 } from './fit';
const INK = '#edebe4', INK2 = '#b9bdbd', INK3 = '#91989b', NIGHT = '#0a0c0d';
/** Slopes above these get a colour. The same limits as src/track/validate.ts: a warning, then an error. */
export const GRADE_WARM = 0.115, GRADE_HOT = 0.14;
const nice = (m: number) => { const e = 10 ** Math.floor(Math.log10(m)); for (const k of [1, 2, 5, 10]) if (k * e >= m) return k * e; return 10 * e; };
export class ProfileView {
  readonly canvas: HTMLCanvasElement; private readonly g: CanvasRenderingContext2D; private readonly core: Core; private W = 1; private H = 1; private dpr = 1; dirty = true; private lo = 0; private hi = 20;
  private drag: { t: 'y'; y0: number; moved: boolean; id: number; was: boolean; w: Map<number, number> } | { t: 'box'; a: P2; b: P2 } | null = null; private hover: P2 | null = null; private hot = -1;
  private readonly B = 20; private readonly T = 10; private readonly L = 46; private readonly R = 14;
  constructor(canvas: HTMLCanvasElement, core: Core) {
    this.canvas = canvas; this.core = core; this.g = canvas.getContext('2d')!; canvas.addEventListener('pointerdown', this.down); canvas.addEventListener('pointermove', this.move); canvas.addEventListener('pointerup', this.up); canvas.addEventListener('pointercancel', () => { this.core.cancel(); this.drag = null; this.dirty = true; });
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.hot = -1; this.core.cursorU = null; this.dirty = true; core.emit('options'); });
  }
  resize(w: number, h: number, dpr: number): void { if (w < 2 || h < 2) return; this.W = w; this.H = h; this.dpr = dpr; this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); this.dirty = true; }
  get busy(): boolean { return this.drag !== null; }
  escape(): boolean { if (!this.drag) return false; this.core.cancel(); this.drag = null; this.dirty = true; return true; }
  private X(s: number): number { return this.L + (s / this.core.shape.length) * (this.W - this.L - this.R); } private Y(y: number): number { return this.H - this.B - ((y - this.lo) / (this.hi - this.lo)) * (this.H - this.B - this.T); }
  private at(e: PointerEvent): { x: number; y: number } { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private near(p: { x: number; y: number }, r: number): number { const c = this.core; let b = -1, bd = r; c.def.points.forEach((q, i) => { const d = Math.hypot(this.X(c.sOfU(i)) - p.x, (this.Y(q.y) - p.y) * 0.8); if (d < bd) { bd = d; b = i; } }); return b; }
  private down = (e: PointerEvent) => {
    const c = this.core; if (e.button !== 0 || !c.hasRoad || c.doc.path) return; try { this.canvas.setPointerCapture(e.pointerId); } catch { /* scripted pointer */ } this.canvas.focus({ preventScroll: true }); const p = this.at(e), i = this.near(p, e.pointerType === 'touch' ? 26 : 14), multi = e.shiftKey || e.ctrlKey || e.metaKey;
    if (i >= 0) { const was = c.ids.has(i); if (multi) { const n = new Set(c.ids); if (was) n.delete(i); else n.add(i); c.selectPoints(n); return; } if (!was) c.selectPoints([i]); c.dragging = true; this.drag = { t: 'y', y0: p.y, moved: false, id: i, was, w: c.pullOf(c.ids) }; }
    else this.drag = { t: 'box', a: { x: p.x, z: p.y }, b: { x: p.x, z: p.y } }; this.dirty = true;
  };
  private move = (e: PointerEvent) => {
    const c = this.core, p = this.at(e); this.hover = { x: p.x, z: p.y }; this.dirty = true; if (!c.hasRoad) return; const g = this.drag;
    if (g?.t === 'y') { let dy = -((p.y - g.y0) / (this.H - this.B - this.T)) * (this.hi - this.lo); if (!g.moved && Math.abs(p.y - g.y0) < 2) return; g.moved = true; const o = c.origin.points[g.id].y, q = Math.round((o + dy) * 2) / 2; if (!e.altKey) dy = q - o; c.preview(pull(c.origin, g.w, 0, 0, dy)); return; }
    if (g?.t === 'box') { g.b = { x: p.x, z: p.y }; return; } this.hot = this.near(p, 14); this.canvas.style.cursor = this.hot >= 0 ? 'ns-resize' : 'default'; const f = (p.x - this.L) / (this.W - this.L - this.R), u = f >= 0 && f <= 1 ? c.uOfS(f * c.shape.length) : null; if (u !== c.cursorU) { c.cursorU = u; c.emit('options'); }
  };
  private up = () => { const c = this.core, g = this.drag; this.drag = null; this.dirty = true; if (g?.t === 'y') { if (g.moved) c.commit('Change height'); else { c.dragging = false; if (g.was && c.ids.size > 1) c.selectPoints([g.id]); } } else if (g?.t === 'box') { const a = Math.min(g.a.x, g.b.x), b = Math.max(g.a.x, g.b.x); if (b - a < 4) { if (c.sel.kind === 'points') c.select({ kind: 'none' }); } else c.selectPoints(c.def.points.map((_, i) => i).filter(i => { const x = this.X(c.sOfU(i)); return x >= a && x <= b; })); } };
  draw(): void {
    const g = this.g, c = this.core; this.dirty = false; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); (g as unknown as { fontStretch: string }).fontStretch = 'condensed'; g.clearRect(0, 0, this.W, this.H); g.font = '550 13px "Saira Variable", sans-serif'; g.textBaseline = 'middle'; if (!c.hasRoad) { g.fillStyle = INK3; g.textAlign = 'center'; g.fillText('Heights appear here once the circuit is closed', this.W / 2, this.H / 2); return; }
    const s = c.shape, n = s.n, L = s.length, a0 = s.aOfU(c.def.startU); if (this.drag?.t !== 'y') { let a = 1e9, b = -1e9; for (let i = 0; i < n; i++) { a = Math.min(a, s.y[i]); b = Math.max(b, s.y[i]); } const mid = (a + b) / 2, h = Math.max(16, (b - a) * 1.25); this.lo = mid - h * 0.5; this.hi = mid + h * 0.5; }
    let st = 0; while (st < n && s.a[st] < a0) st++; const S = (q: number) => mod(s.a[(st + q) % n] - a0, L), I = (q: number) => (st + q) % n, inc = Math.max(1, Math.floor(n / (this.W * 0.8)));
    const ty = nice((this.hi - this.lo) / Math.max(2, (this.H - 30) / 34)), tx = nice(L / Math.max(3, this.W / 110)); g.lineWidth = 1; g.fillStyle = INK3; g.strokeStyle = '#20262a'; g.textAlign = 'right'; for (let y = Math.ceil(this.lo / ty) * ty; y <= this.hi; y += ty) { const q = Math.round(this.Y(y)) + 0.5; g.beginPath(); g.moveTo(this.L, q); g.lineTo(this.W - this.R, q); g.stroke(); if (q < this.H - this.B - 2) g.fillText(`${Math.round(y * 10) / 10} m`, this.L - 7, q); }
    g.textAlign = 'center'; for (let x = 0; x <= L - tx * 0.3; x += tx) { const q = Math.round(this.X(x)) + 0.5; g.beginPath(); g.moveTo(q, this.T); g.lineTo(q, this.H - this.B); g.stroke(); g.fillText(x === 0 ? 'Start' : x >= 1000 ? `${x / 1000} km` : `${x} m`, Math.max(q, 18), this.H - 9); }
    const base = this.H - this.B, y0 = this.Y(s.at(s.y, c.def.startU)); g.beginPath(); g.moveTo(this.X(0), base); g.lineTo(this.X(0), y0); for (let q = 0; q < n; q += inc) g.lineTo(this.X(S(q)), this.Y(s.y[I(q)])); g.lineTo(this.X(L), y0); g.lineTo(this.X(L), base); g.closePath(); g.fillStyle = '#1d2226'; g.fill();
    let prev = { x: this.X(0), y: y0 }, col = ''; g.lineWidth = 2; for (let q = 0; q <= n; q += inc) { const end = q + inc > n, i = I(Math.min(q, n - 1)), gr = Math.abs(s.grade[i]), k = gr > GRADE_HOT ? PAL.hot : gr > GRADE_WARM ? PAL.warm : INK2, x = end ? this.X(L) : this.X(S(q)), y = end ? y0 : this.Y(s.y[i]); if (k !== col) { if (col) g.stroke(); g.beginPath(); g.moveTo(prev.x, prev.y); g.strokeStyle = k; col = k; } g.lineTo(x, y); prev = { x, y }; } if (col) g.stroke();
    let worst = 0; for (let i = 0; i < n; i++) if (Math.abs(s.grade[i]) > Math.abs(s.grade[worst])) worst = i; if (Math.abs(s.grade[worst]) > GRADE_WARM) { const x = clamp(this.X(mod(s.a[worst] - a0, L)), 90, this.W - 60); this.label(`${Math.round(Math.abs(s.grade[worst]) * 100)}% slope`, x, Math.max(16, this.Y(s.y[worst]) - 18), Math.abs(s.grade[worst]) > GRADE_HOT ? PAL.hot : PAL.warm); }
    const dense = (this.W - 60) / c.m < 9; c.def.points.forEach((p, i) => { const on = c.ids.has(i), r = i === this.hot ? 5 : dense ? (on ? 3 : 1.8) : on ? 5 : 3.5, x = this.X(c.sOfU(i)), y = this.Y(p.y); g.beginPath(); g.rect(x - r, y - r, 2 * r, 2 * r); g.fillStyle = on ? INK : NIGHT; g.fill(); g.strokeStyle = on || i === this.hot ? INK : INK2; g.lineWidth = 1.4; g.stroke(); });
    const u = c.cursorU; if (u !== null) { const x = this.X(c.sOfU(u)), y = s.at(s.y, u), gr = s.at(s.grade, u); g.beginPath(); g.moveTo(x, this.T); g.lineTo(x, base); g.strokeStyle = INK3; g.lineWidth = 1; g.stroke(); this.label(`${y.toFixed(1)} m, ${gr >= 0 ? 'up' : 'down'} ${Math.abs(gr * 100).toFixed(1)}%`, clamp(x, this.L + 62, this.W - 72), this.T + 6, INK); }
    if (this.drag?.t === 'y') { const p = c.def.points[this.drag.id]; if (p) this.label(`${p.y.toFixed(1)} m`, clamp(this.X(c.sOfU(this.drag.id)), 60, this.W - 40), Math.max(14, this.Y(p.y) - 16), INK); } if (this.drag?.t === 'box') { g.fillStyle = 'rgb(237 235 228 / .1)'; g.fillRect(Math.min(this.drag.a.x, this.drag.b.x), this.T, Math.abs(this.drag.a.x - this.drag.b.x), base - this.T); }
  }
  private label(t: string, x: number, y: number, col: string): void { const g = this.g; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = NIGHT; g.lineJoin = 'round'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); }
}
