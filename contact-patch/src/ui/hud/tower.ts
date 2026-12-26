// Position and lap plates, the timing tower, and the list of cars nearest on the road.
import type { LiveView, StandingRow } from '../../app/api';
import { loopDelta } from '../../core/math';
import { Cell, Flag, Mover, State, Style, h } from './dom';
import { COMPOUND, NONE, fmtGap, fmtInt, fmtLap } from './format';
import { Pace, rowOf, type HudCtx, type Widget } from './ctx';

export type TowerMode = 'interval' | 'leader' | 'last';
const MODE_NAME: Record<TowerMode, string> = { interval: 'Gap ahead', leader: 'Gap to leader', last: 'Last lap' };
/** Which places are shown when not all fit: the leaders, then the cars around the player. Writes places (1-based) into `out`, 0 marks the cut. Returns the count. */
export function towerWindow(total: number, me: number, rows: number, out: number[]): number {
  let n = 0; if (total <= rows) { for (let p = 1; p <= total; p++) out[n++] = p; return n; }
  const top = rows >= 6 ? 3 : rows >= 5 ? 1 : 0, rest = rows - top; me = Math.max(1, Math.min(total, me));
  let from = Math.max(top + 1, Math.min(me - (rest >> 1), total - rest + 1)); for (let p = 1; p <= top; p++) out[n++] = p;
  if (top > 0 && from > top + 1) out[n++] = 0;
  for (let p = from; p < from + rest; p++) out[n++] = p; return n;
}
/** Text of the tower's right-hand column. */
export function towerGap(r: StandingRow, mode: TowerMode, race: boolean, best: number | null): string {
  if (r.status === 'retired') return 'Out'; if (r.inPit) return 'Pit';
  if (!race) return r.position === 1 || best == null || r.bestLap == null ? fmtLap(r.bestLap) : fmtGap(r.bestLap - best, 0, 3);
  if (mode === 'last') return fmtLap(r.lastLap); if (r.position === 1) return 'Leader';
  return mode === 'leader' ? fmtGap(r.gapLeader, r.lapsDown) : fmtGap(r.gapAhead, r.gapAhead == null ? r.lapsDown : 0);
}
/** How many rows the tower gets. A short field is shown whole. In a long one the top three and the cars around you are enough, unless the player asks for everybody: the road matters more. */
export function towerRows(cars: number, c: Pick<HudCtx, 'compact' | 'h' | 'u' | 'settings'>): number {
  if (c.compact) return 3; const hud = c.settings.display.hud as { relative?: boolean; everyone?: boolean }, fit = Math.max(5, Math.min(24, Math.floor((c.h * 0.47) / Math.max(21, 30 * c.u)) - 2));
  return cars <= 8 || hud.everyone === true ? fit : Math.min(fit, hud.relative === false ? 8 : 6);
}
class Row {
  readonly el: HTMLElement; readonly mv: Mover; readonly pos: Cell; readonly name: Cell; readonly gap: Cell; readonly tyre: Cell; readonly me: Flag; readonly on: Flag; readonly out: Flag; readonly pit: Flag; readonly move: State; readonly paint: Style; readonly pen: Cell;
  last = 0; moved = 0; dir = 0;
  constructor(parent: HTMLElement) {
    this.el = h('div', 'hud-row', parent); this.pos = new Cell(h('span', 'pos', this.el)); this.paint = new Style(h('i', 'tick', this.el), 'background'); this.name = new Cell(h('span', 'name', this.el)); this.pen = new Cell(h('span', 'pen', this.el)); this.tyre = new Cell(h('span', 'cmp', this.el)); this.gap = new Cell(h('span', 'gap', this.el));
    this.mv = new Mover(this.el); this.me = new Flag(this.el, 'me'); this.on = new Flag(this.el, 'on'); this.out = new Flag(this.el, 'out'); this.pit = new Flag(this.el, 'pit'); this.move = new State(this.el, 'move');
  }
}
export class Tower implements Widget {
  readonly el: HTMLElement; private readonly pos: Cell; private readonly of: Cell; private readonly lap: Cell; private readonly lapOf: Cell; private readonly head: Cell; private readonly list: HTMLElement; private readonly cut: HTMLElement; private readonly cutMv: Mover; private readonly cutOn: Flag;
  private readonly rows: Row[] = []; private readonly win: number[] = []; private readonly at: number[] = []; private readonly pace = new Pace(5); private readonly tall: Style; private readonly solo: Flag; mode: TowerMode = 'interval';
  constructor(root: HTMLElement) {
    this.el = h('section', 'hud-tower', root); const top = h('div', 'plates', this.el);
    const a = h('div', 'plate', top); h('small', '', a, 'Position'); const pa = h('b', 'slot', a); this.pos = new Cell(h('span', '', pa)); this.of = new Cell(h('em', '', pa));
    const b = h('div', 'plate', top); h('small', '', b, 'Lap'); const pb = h('b', 'slot', b); this.lap = new Cell(h('span', '', pb)); this.lapOf = new Cell(h('em', '', pb));
    const t = h('div', 'panel list', this.el), hd = h('div', 'head', t); this.head = new Cell(h('span', '', hd)); this.list = h('div', 'rows', t); this.cut = h('i', 'cut', this.list); this.cutMv = new Mover(this.cut); this.cutOn = new Flag(this.cut, 'on'); this.tall = new Style(this.list, 'height'); this.solo = new Flag(this.el, 'solo');
  }
  cycle(): void { this.mode = this.mode === 'interval' ? 'leader' : this.mode === 'leader' ? 'last' : 'interval'; this.pace.force(); }
  layout(): void { this.pace.force(); }
  update(v: LiveView, c: HudCtx): void {
    const S = v.standings, me = rowOf(S, v.player), race = v.config.kind === 'race';
    this.pos.num(me ? me.position : 0, fmtPos); this.of.num(S.length > 1 ? S.length : 0, fmtOf); this.lap.num(Math.max(1, v.lapsTotal ? Math.min(v.lap, v.lapsTotal) : v.lap), fmtInt); this.lapOf.num(v.lapsTotal ?? 0, fmtOf);
    if (!this.pace.due(c.dt)) return;
    this.solo.set(S.length < 2); if (S.length < 2) return;
    this.head.str(race ? MODE_NAME[this.mode] : 'Best lap');
    const rh = Math.max(c.compact ? 19 : 21, (c.compact ? 24 : 30) * c.u), room = towerRows(S.length, c), n = towerWindow(S.length, me ? me.position : 1, room, this.win);
    this.at.length = Math.max(this.at.length, S.length + 1); this.at.fill(-1); let y = 0, cutY = -1;
    for (let i = 0; i < n; i++) { const p = this.win[i]; if (p === 0) { cutY = y + 3; y += 7; continue; } this.at[p] = y; y += rh; }
    this.cutOn.set(cutY >= 0); if (cutY >= 0) this.cutMv.to(0, cutY); this.tall.set(Math.ceil(y) + 'px');
    let best: number | null = null; if (!race) for (let i = 0; i < S.length; i++) { const b = S[i].bestLap; if (b != null && (best == null || b < best)) best = b; }
    for (let i = 0; i < S.length; i++) {
      const r = S[i]; let w = this.rows[r.car]; if (!w) w = this.rows[r.car] = new Row(this.list);
      if (w.last && r.position !== w.last) { w.dir = r.position < w.last ? 1 : -1; w.moved = c.t + 4; } w.last = r.position; if (c.t > w.moved) w.dir = 0;
      const top = this.at[r.position] ?? -1; w.on.set(top >= 0); if (top < 0) continue;
      w.mv.to(0, top); w.pos.num(r.position, fmtInt); w.name.str(c.compact ? r.short : r.name); w.paint.set(r.paint); w.me.set(r.car === v.player); w.out.set(r.status === 'retired'); w.pit.set(r.inPit); w.move.set(w.dir > 0 ? 'up' : w.dir < 0 ? 'down' : '');
      w.tyre.str(COMPOUND[r.compound]?.letter ?? ''); w.pen.num(r.penalty, fmtPen); w.gap.str(towerGap(r, this.mode, race, best));
    }
  }
}
const fmtPos = (p: number) => (p > 0 ? '' + p : NONE), fmtOf = (n: number) => (n > 0 ? '/' + n : ''), fmtPen = (s: number) => (s > 0 ? '+' + Math.round(s) + ' s' : '');

/** Seconds between two cars on the road, whatever lap they are on. Positive when `r` is ahead of `me`. */
export function roadGap(me: StandingRow, r: StandingRow, length: number, pace: number): number {
  const d = loopDelta(me.s, r.s, length);
  // On the same lap the timing gives the exact answer, as long as it agrees about who is in front
  if (me.gapLeader != null && r.gapLeader != null && me.lapsDown === r.lapsDown) { const g = me.gapLeader - r.gapLeader; if (Math.sign(g) === Math.sign(d) && Math.abs(g) < pace / 2) return g; }
  if (me.gapLeader === null && me.position === 1 && r.gapLeader != null && r.lapsDown === 0 && d < 0) return -r.gapLeader;
  if (r.gapLeader === null && r.position === 1 && me.gapLeader != null && me.lapsDown === 0 && d > 0) return me.gapLeader;
  return (d / length) * pace;
}
const EACH = 2;
export class Relative implements Widget {
  readonly el: HTMLElement; private readonly rows: { el: HTMLElement; num: Cell; name: Cell; gap: Cell; tag: Cell; on: Flag; me: Flag; paint: Style }[] = []; private readonly pace = new Pace(5, 0.5); private readonly solo: Flag;
  private readonly rank: (StandingRow | null)[] = []; private readonly gaps = new Float64Array(EACH * 2 + 1);
  constructor(root: HTMLElement) {
    this.el = h('section', 'hud-relative panel', root); this.solo = new Flag(this.el, 'solo');
    for (let i = 0; i < EACH * 2 + 1; i++) { const e = h('div', 'rel', this.el); this.rows.push({ el: e, num: new Cell(h('span', 'pos', e)), paint: new Style(h('i', 'tick', e), 'background'), name: new Cell(h('span', 'name', e)), tag: new Cell(h('span', 'tag', e)), gap: new Cell(h('span', 'gap', e)), on: new Flag(e, 'on'), me: new Flag(e, 'me') }); this.rank.push(null); }
  }
  update(v: LiveView, c: HudCtx): void {
    if (!this.pace.due(c.dt)) return; const S = v.standings, me = rowOf(S, v.player); this.solo.set(S.length < 2 || !me); if (S.length < 2 || !me) return;
    const pace = v.bestLap ?? v.lastLap ?? v.track.length / 45, L = v.track.length; this.rank.fill(null); this.rank[EACH] = me;
    for (let i = 0; i < S.length; i++) {
      const r = S[i]; if (r === me || r.status === 'retired') continue; const g = roadGap(me, r, L, pace), ahead = g > 0;
      // Insert into the two nearest on each side
      for (let k = 1; k <= EACH; k++) { const at = ahead ? EACH - k : EACH + k; if (!this.rank[at] || Math.abs(g) < Math.abs(this.gaps[at])) { for (let q = EACH; q > k; q--) { const a = ahead ? EACH - q : EACH + q, b = ahead ? a + 1 : a - 1; this.rank[a] = this.rank[b]; this.gaps[a] = this.gaps[b]; } this.rank[at] = r; this.gaps[at] = g; break; } }
    }
    for (let i = 0; i < this.rows.length; i++) {
      const w = this.rows[i], r = this.rank[i]; w.on.set(!!r); if (!r) { w.name.str(''); w.gap.str(''); w.num.str(''); w.tag.str(''); w.paint.set('transparent'); w.me.set(false); continue; }
      const dl = v.config.kind === 'race' ? lapsBetween(me, r, L) : 0;
      w.num.num(r.position, fmtInt); w.paint.set(r.paint); w.name.str(r.name); w.me.set(r === me); w.tag.str(r.inPit ? 'Pit' : dl > 0 ? '+' + dl + (dl > 1 ? ' laps' : ' lap') : dl < 0 ? '\u2212' + -dl + (dl < -1 ? ' laps' : ' lap') : ''); w.gap.str(r === me ? '' : fmtGap(this.gaps[i]));
    }
  }
}
/** Whole laps `r` has done more (+) or fewer (−) than `me`, ignoring the bit of road between them. */
export function lapsBetween(me: StandingRow, r: StandingRow, length: number): number { return Math.round(r.lap - me.lap + (r.s - me.s) / length - loopDelta(me.s, r.s, length) / length) || 0; }
