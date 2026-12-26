// Everything the editor knows, without any drawing: the document and its history, what is selected, the tool in hand, and the geometry derived from them.
import { clamp, mod } from '../../core/math';
import type { CarClassId, KerbType, RacingLine, Side, SurfaceId, TrackDef, WallType } from '../../core/types';
import { TrackModel } from '../../track/model';
import * as D from './doc';
import { History, weighDef } from './history';
import type { P2 } from './fit';
import { Shape } from './shape';

/** What undo and redo step through. `path` holds the clicked points of a circuit that is not closed yet; `empty` means there is no circuit to show. */
export interface Doc { def: TrackDef; path: P2[] | null; empty: boolean }
export type ToolId = 'select' | 'pan' | 'points' | 'sketch' | 'insert' | 'kerbs' | 'runoff' | 'walls' | 'stand' | 'name' | 'pit' | 'measure';
export type Marker = { kind: 'start' } | { kind: 'sector'; index: 0 | 1 } | { kind: 'stand'; index: number } | { kind: 'corner'; index: number } | { kind: 'pit' };
export type Selection = { kind: 'none' } | { kind: 'points'; ids: ReadonlySet<number> } | { kind: 'range'; type: D.RangeKind; index: number } | Marker;
export interface Brush { erase: boolean; both: boolean; kerb: { type: KerbType; width: number }; runoff: { surface: SurfaceId; width: number }; wall: { type: WallType; offset: number }; pitSpeed: number; boxes: number }
export interface Options { grid: boolean; soft: boolean; softReach: number; snap: boolean; snapStep: number; angle: boolean; comb: boolean; line: boolean; names: boolean; walls: boolean }
export interface View { cx: number; cz: number; scale: number }
export interface LapInfo { def: TrackDef; car: string; line: RacingLine; stage: 'quick' | 'final'; spots: Spot[] }
export interface Spot { u: number; from: number; to: number; name: string; rank: number }
export type PanelTab = 'edit' | 'circuit' | 'check' | 'lap';
/** What survives leaving the editor for a test drive and coming back. */
export interface Session { history: History<Doc>; sel: Selection; tool: ToolId; view: View | null; brush: Brush; opts: Options; tab: PanelTab; carClass: CarClassId; savedDef: TrackDef | null; draftId: string; /** There is something here that would be lost. */ touched: boolean }
export type Change = 'doc' | 'selection' | 'tool' | 'view' | 'options' | 'model' | 'lap' | 'saved' | 'tab';

export const defaultBrush = (): Brush => ({ erase: false, both: false, kerb: { type: 'flat', width: 1.1 }, runoff: { surface: 4, width: 14 }, wall: { type: 'tyres', offset: 10 }, pitSpeed: 60 / 3.6, boxes: 10 });
export const defaultOptions = (): Options => ({ grid: true, soft: false, softReach: 90, snap: false, snapStep: 10, angle: false, comb: false, line: true, names: true, walls: true });
export const newSession = (doc: Doc, draftId: string): Session => ({ history: new History<Doc>(doc, weighDef), sel: { kind: 'none' }, tool: 'select', view: null, brush: defaultBrush(), opts: defaultOptions(), tab: 'edit', carClass: 'gt', savedDef: null, draftId, touched: false });

/** Kerbs and barriers from the last full model, kept as u positions so they ride along while points are dragged. */
export interface Dressing { m: number; kerbs: { from: number; to: number; side: Side; type: KerbType; width: number; auto: boolean }[]; wallL: Float32Array; wallR: Float32Array; typeL: Uint8Array; typeR: Uint8Array; corners: { u: number; dir: 1 | -1; radius: number; name: string; len: number }[] }
export const WALL_STEPS = 10;
export function dress(t: TrackModel): Dressing {
  const m = t.def.points.length, n = m * WALL_STEPS, d: Dressing = { m, kerbs: [], wallL: new Float32Array(n), wallR: new Float32Array(n), typeL: new Uint8Array(n), typeR: new Uint8Array(n), corners: t.corners.map(c => ({ u: t.uOfS(c.apex), dir: c.dir, radius: c.radius, name: c.name, len: mod(c.s1 - c.s0, t.length) })) };
  const own = t.def.kerbs.length, auto = t.kerbs.length - own; t.kerbs.forEach((k, i) => d.kerbs.push({ from: t.uOfS(k.s0), to: t.uOfS(k.s1), side: k.side, type: k.type, width: k.width, auto: i < auto }));
  for (let i = 0; i < n; i++) { const s = t.sOfU(i / WALL_STEPS), e = t.index(s); d.wallL[i] = t.interp(t.wallL, s) - t.interp(t.wl, s); d.wallR[i] = t.interp(t.wallR, s) - t.interp(t.wr, s); d.typeL[i] = t.wallTypeL[e]; d.typeR[i] = t.wallTypeR[e]; } return d;
}

export class Core {
  readonly s: Session; private subs = new Set<(c: Change) => void>(); private shapeFor: TrackDef['points'] | null = null; private shape_!: Shape;
  private modelFor: TrackDef | null = null; private model_: TrackModel | null = null; private dressing_: Dressing | null = null; lap: LapInfo | null = null; lapBusy = false; lapError = '';
  /** Where the pointer is on the road, shared by the map and the height view. */
  cursorU: number | null = null; dragging = false; now = 0;
  constructor(s: Session) { this.s = s; }
  on(f: (c: Change) => void): () => void { this.subs.add(f); return () => this.subs.delete(f); }
  emit(c: Change): void { for (const f of [...this.subs]) f(c); }
  get doc(): Doc { return this.s.history.present; } get def(): TrackDef { return this.doc.def; } get m(): number { return this.def.points.length; }
  /** The road is there to be edited. */
  get hasRoad(): boolean { return !this.doc.empty; }
  get dirty(): boolean { return this.hasRoad && this.def !== this.s.savedDef; }
  // ─── derived geometry
  get shape(): Shape { const p = this.def.points; if (this.shapeFor !== p) { this.shape_ = new Shape(p); this.shapeFor = p; } return this.shape_; }
  /** The full model without terrain, as of the last pause. Built now when asked for and stale. */
  get model(): TrackModel { if (this.modelFor !== this.def || !this.model_) { this.model_ = new TrackModel(this.def, { terrain: false, ds: 3 }); this.modelFor = this.def; this.dressing_ = dress(this.model_); } return this.model_; }
  get modelFresh(): boolean { return this.modelFor === this.def; }
  get dressing(): Dressing { if (!this.dressing_ || (!this.dragging && !this.modelFresh) || this.dressing_.m !== this.m) this.model; return this.dressing_!; }
  // ─── edits
  /** One finished edit to the circuit. The same `key` in quick succession joins into one undo step. */
  edit(def: TrackDef, label: string, key = ''): boolean { if (def === this.def) return false; return this.set({ ...this.doc, def }, label, key); }
  set(doc: Doc, label: string, key = ''): boolean { const ok = this.s.history.push(doc, label, key, this.now); if (ok) { this.s.touched = true; this.fixSelection(); this.emit('doc'); } return ok; }
  preview(def: TrackDef): void { this.s.history.preview({ ...this.doc, def }); this.emit('doc'); }
  get origin(): TrackDef { return this.s.history.origin.def; }
  commit(label: string): void { this.dragging = false; if (this.s.history.commit(label)) { this.s.touched = true; this.fixSelection(); } this.emit('doc'); }
  cancel(): void { this.dragging = false; if (this.s.history.previewing) { this.s.history.cancel(); this.emit('doc'); } }
  undo(): string | null { const l = this.s.history.undo(); if (l !== null) { this.fixSelection(); this.emit('doc'); } return l; }
  redo(): string | null { const l = this.s.history.redo(); if (l !== null) { this.fixSelection(); this.emit('doc'); } return l; }
  // ─── selection
  get sel(): Selection { return this.s.sel; }
  get ids(): ReadonlySet<number> { return this.s.sel.kind === 'points' ? this.s.sel.ids : NONE; }
  select(s: Selection, tab = true): void { this.s.sel = s; if (tab && s.kind !== 'none' && this.s.tab !== 'edit') { this.s.tab = 'edit'; this.emit('tab'); } this.emit('selection'); }
  selectPoints(ids: Iterable<number>): void { const s = new Set(ids); this.select(s.size ? { kind: 'points', ids: s } : { kind: 'none' }); }
  private fixSelection(): void {
    const s = this.s.sel, d = this.def; let ok = true;
    if (s.kind === 'points') { const k = [...s.ids].filter(i => i < d.points.length); if (k.length !== s.ids.size) { this.s.sel = k.length ? { kind: 'points', ids: new Set(k) } : { kind: 'none' }; this.emit('selection'); } }
    else if (s.kind === 'range') ok = s.index < d[s.type].length; else if (s.kind === 'stand') ok = s.index < d.scenery.grandstands.length; else if (s.kind === 'corner') ok = s.index < (d.corners?.length ?? 0); else if (s.kind === 'pit') ok = !!d.pit;
    if (!ok) { this.s.sel = { kind: 'none' }; this.emit('selection'); }
  }
  setTool(t: ToolId): void { if (this.s.tool === t) return; this.cancel(); this.s.tool = t; if (BRUSHES.has(t) || t === 'points' || t === 'sketch') { this.s.sel = { kind: 'none' }; if (this.s.tab !== 'edit') { this.s.tab = 'edit'; this.emit('tab'); } } this.emit('tool'); }
  get tool(): ToolId { return this.s.tool; }
  setTab(t: PanelTab): void { if (this.s.tab !== t) { this.s.tab = t; this.emit('tab'); } }
  option<K extends keyof Options>(k: K, v: Options[K]): void { this.s.opts[k] = v; this.emit('options'); }
  brush(f: (b: Brush) => void): void { f(this.s.brush); this.emit('options'); }
  /** Metres from the start line. */
  sOfU(u: number): number { return this.shape.dist(this.def.startU, u); }
  uOfS(s: number): number { return this.shape.uOfA(this.shape.aOfU(this.def.startU) + s); }
  /** Which points a drag of the selection moves, and how much. A long drag reaches further, so that it never leaves a kink where its pull ends. */
  pullOf(ids: Iterable<number>, d = this.def, moved = 0): Map<number, number> { const o = this.s.opts; if (this.pullFor !== d.points) { this.pullShape = d === this.def ? this.shape : new Shape(d.points); this.pullFor = d.points; } return D.softWeights(this.pullShape!, ids, o.soft ? Math.max(o.softReach, moved * 2.6) : 0); }
  private pullShape: Shape | null = null; private pullFor: TrackDef['points'] | null = null;
  setView(v: Partial<View>): void { const o = this.s.view ?? { cx: 0, cz: 0, scale: 0.5 }; this.s.view = { cx: clamp(v.cx ?? o.cx, -12000, 12000), cz: clamp(v.cz ?? o.cz, -12000, 12000), scale: clamp(v.scale ?? o.scale, 0.02, 24) }; this.emit('view'); }
}
const NONE: ReadonlySet<number> = new Set();
export const BRUSHES: ReadonlySet<ToolId> = new Set<ToolId>(['kerbs', 'runoff', 'walls', 'stand', 'name', 'pit']);

/** Lane centre offset beside the road at u (signed, right positive), matching TrackModel.pitOffset. Null where there is no lane. */
export function pitLat(d: TrackDef, s: Shape, u: number): { lat: number; box: boolean } | null {
  const p = d.pit; if (!p) return null; const total = s.dist(p.from, p.to), a = s.dist(p.from, u); if (a > total) return null; const ramp = clamp(total * 0.2, 40, 90), w = s.at(p.side === 'R' ? s.wr : s.wl, u), sg = p.side === 'R' ? 1 : -1;
  const st = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); }, f = Math.min(st(a / ramp), 1 - st((a - total + ramp) / ramp)); return { lat: sg * (w - 3 + (p.offset + 3) * f), box: a >= ramp && a <= total - ramp };
}
/** Overtaking places: where the solved line sheds the most speed after a run long enough to pull alongside. */
export function overtakingSpots(line: RacingLine, uOfS: (s: number) => number, corners: readonly { u: number; name: string }[], dist: (a: number, b: number) => number, L: number): Spot[] {
  const n = line.n, v = line.speed, out: Spot[] = []; let st = 0; for (let i = 0; i < n; i++) if (v[i] > v[st]) st = i;
  for (let q = 0; q < n; ) { const i = (st + q) % n; if (v[(i + 1) % n] >= v[i]) { q++; continue; } let e = q, low = v[i], lowAt = q, rise = 0; while (e < n && rise < 3) { const w = v[(st + e + 1) % n]; e++; if (w < low) { low = w; lowAt = e; } rise = w - low; }
    const top = v[i], drop = top - low; let run = 0; while (run < n && v[mod(i - run - 1, n)] > top * 0.72 && v[mod(i - run - 1, n)] <= v[mod(i - run, n)] + 0.6) run++;
    if (drop > 14 && run * line.ds > 90) { const u = uOfS(i * line.ds), at = uOfS(((st + lowAt) % n) * line.ds); let name = '', bd = 140; for (const c of corners) { const d0 = dist(c.u, at), d = Math.min(d0, L - d0); if (d < bd) { bd = d; name = c.name; } } out.push({ u, from: top, to: low, name, rank: drop * Math.min(1.5, 0.6 + (run * line.ds) / 600) }); } q = Math.max(q + 1, lowAt); }
  return out.sort((a, b) => b.rank - a.rank).slice(0, 4);
}
