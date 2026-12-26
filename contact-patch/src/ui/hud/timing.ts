// Lap time, last and best, the live delta bar, and the three sectors.
import type { LiveView } from '../../app/api';
import { clamp } from '../../core/math';
import { Cell, Flag, Mover, State, h } from './dom';
import { fmtClock, fmtDelta, fmtLap } from './format';
import { Pace, type HudCtx, type Widget } from './ctx';
export type SectorState = 'none' | 'now' | 'fast' | 'near' | 'slow';
/** Faster than your best: good. Within half a second: warning. Beyond: bad. */
export const sectorState = (t: number | null, best: number | null): SectorState => (t == null ? 'none' : best == null || t <= best + 0.0005 ? 'fast' : t - best < 0.5 ? 'near' : 'slow');
/** Bar length for a delta: full at one second, finer near zero so a tenth is already visible. */
export const deltaBar = (d: number): number => { const a = Math.min(1, Math.abs(d)); return Math.sign(d) * Math.pow(a, 0.7); };
const HOLD = 6;
const d100 = (k: number) => fmtDelta(k / 100), ms = (k: number) => fmtLap(k < 0 ? null : k / 1000);
export class Timing implements Widget {
  readonly el: HTMLElement; private readonly clock: Cell; private readonly note: Cell; private readonly last: Cell; private readonly best: Cell; private readonly delta: Cell; private readonly fast: Mover; private readonly slow: Mover; private readonly dir: State; private readonly tone: State; private readonly invalid: Flag; private readonly noDelta: Flag; private readonly race: Flag; private readonly tip: Mover;
  private readonly sec: { t: Cell; st: State }[] = []; private readonly held: (number | null)[] = [null, null, null]; private readonly prev: (number | null)[] = [null, null, null]; /** Best sectors as they stood before the sector on show was driven: a new best must read as time gained, not as nought. */ private readonly ref: (number | null)[] = [null, null, null]; private readonly heldRef: (number | null)[] = [null, null, null]; private until = -1; private readonly shown: State; private lapSeen = -1; private readonly pace = new Pace(12);
  constructor(root: HTMLElement) {
    this.el = h('section', 'hud-timing panel', root); this.shown = new State(this.el, 'show');
    const top = h('div', 'top', this.el), l = h('div', 'side', top); h('small', '', l, 'Last'); this.last = new Cell(h('span', '', l)); const m = h('div', 'main', top); this.clock = new Cell(h('b', '', m)); this.note = new Cell(h('small', 'note', m)); const r = h('div', 'side right', top); h('small', '', r, 'Best'); this.best = new Cell(h('span', '', r));
    const bar = h('div', 'delta', this.el), rail = h('div', 'rail', bar), a = h('div', 'half a', rail), b = h('div', 'half b', rail); this.fast = new Mover(h('i', '', a)); this.slow = new Mover(h('i', '', b)); const tip = h('u', 'tip', rail); this.tip = new Mover(tip); this.dir = new State(tip, 'dir'); const n = h('b', 'num', bar); this.delta = new Cell(n); this.tone = new State(bar, 'tone'); this.noDelta = new Flag(bar, 'none');
    const s = h('div', 'sectors', this.el); for (let i = 0; i < 3; i++) { const e = h('div', 'sec', s); h('i', '', e); h('small', '', e, 'S' + (i + 1)); this.sec.push({ t: new Cell(h('span', '', e)), st: new State(e, 'st') }); }
    this.invalid = new Flag(this.el, 'invalid'); this.race = new Flag(this.el, 'race');
  }
  private railW = 0; layout(c: HudCtx): void { this.railW = (c.compact ? 210 : 300) * c.u; }
  update(v: LiveView, c: HudCtx): void {
    for (let i = 0; i < v.events.length; i++) {
      const e = v.events[i]; if (e.type !== 'lap' || e.car !== v.player) continue; const rec = v.record ?? null, good = (e.personalBest || e.sessionBest) && (rec == null || e.time <= rec + 0.0005), ref = rec == null ? v.bestLap : v.bestLap == null ? rec : Math.min(rec, v.bestLap);
      this.until = c.t + HOLD; this.clock.str(fmtLap(e.time)); for (let k = 0; k < 3; k++) { this.held[k] = this.prev[k]; this.heldRef[k] = this.ref[k]; } if (this.held[2] == null && this.held[0] != null && this.held[1] != null) this.held[2] = e.time - this.held[0] - this.held[1];
      this.note.str(!e.valid ? 'Lap deleted' : good ? (e.sessionBest && v.standings.length > 1 ? 'Fastest of anyone' : 'Your best lap') : ref != null ? fmtDelta(e.time - ref, 3) + ' to best' : ''); this.shown.set(!e.valid ? 'bad' : good ? 'good' : 'done');
    }
    if (v.lap !== this.lapSeen) { this.lapSeen = v.lap; this.pace.force(); }
    for (let k = 0; k < 3; k++) { this.prev[k] = v.sectors.times[k]; if (this.prev[k] == null) this.ref[k] = v.sectors.best[k]; }
    const hold = c.t < this.until; this.race.set(v.config.kind === 'race');
    if (!hold) { this.clock.num(Math.floor(Math.max(0, v.lapTime) * 10), fmtClock); this.note.str(v.lapValid ? '' : 'Lap deleted'); this.shown.set('run'); }
    this.invalid.set(!v.lapValid && !hold); this.last.num(v.lastLap == null ? -1 : Math.round(v.lastLap * 1000), ms); const best = v.record == null ? v.bestLap : v.bestLap == null ? v.record : Math.min(v.bestLap, v.record); this.best.num(best == null ? -1 : Math.round(best * 1000), ms);
    if (this.pace.due(c.dt)) for (let i = 0; i < 3; i++) {
      const t = hold ? this.held[i] : v.sectors.times[i], b = t == null ? v.sectors.best[i] : hold ? this.heldRef[i] : this.ref[i], w = this.sec[i];
      w.st.set(t != null ? sectorState(t, b) : !hold && i === v.sectors.current ? 'now' : 'none'); w.t.str(t != null ? (b != null ? fmtDelta(t - b, 3) : fmtLap(t)) : b != null ? fmtLap(b, 1) : '');
    }
    const d = v.delta; this.noDelta.set(d == null); if (d == null) { this.delta.str('No reference lap'); this.tone.set('none'); return; }
    const f = clamp(deltaBar(d), -1, 1); this.delta.num(Math.round(d * 100), d100); this.fast.scaleX(f < 0 ? -f : 0); this.slow.scaleX(f > 0 ? f : 0); this.tone.set(d < -0.004 ? 'fast' : d > 0.004 ? 'slow' : 'none');
    this.tip.to((f * this.railW) / 2, 0); this.dir.set(v.deltaTrend < -0.0004 ? 'gain' : v.deltaTrend > 0.0004 ? 'lose' : '');
  }
}
