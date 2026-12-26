// Pit lane panel and the quick menu to order a stop without taking your eyes off the road for long.
import type { LiveView, PitPlan } from '../../app/api';
import type { ActionId } from '../../input/index';
import { clamp } from '../../core/math';
import { Cell, Flag, Mover, State, h } from './dom';
import { KMH, MPH } from './format';
import { Engineer } from './engineer';
import type { HudCtx, Widget } from './ctx';
/** Fuel to add so the car reaches the end with a little to spare, whole kilos. Null when nothing is known about consumption. */
export function fuelToAdd(fuel: number, fuelLaps: number | null, lapsLeft: number | null, capacity: number): number | null {
  if (fuelLaps == null || fuelLaps <= 0.05 || lapsLeft == null) return null; const per = fuel / fuelLaps; return clamp(Math.ceil((lapsLeft + 0.6) * per - fuel), 0, Math.max(0, Math.floor(capacity - fuel)));
}
/** The stop a good engineer would suggest: fuel to the end, tyres for the road as it is, repairs when something is broken. The driver often only has time to say yes. */
export function proposeStop(v: LiveView, c: { fuelCapacity: number; compounds: readonly string[] }): PitPlan {
  const p = { ...v.pit.plan }, d = v.car.damage, f = fuelToAdd(v.car.fuel, v.fuelLaps, v.lapsTotal == null ? null : v.lapsTotal - v.lap + 1 - v.car.s / v.track.length, c.fuelCapacity), wet = c.compounds.includes('wet') && (v.env.wetness > 0.4 || (v.env.wetness > 0.2 && v.env.rain > 0.3)), dry = c.compounds.filter(x => x !== 'wet');
  if (f != null) p.fuel = v.config.assists.fuelUse === 0 ? 0 : f; if (wet) p.compound = 'wet'; else if (!dry.includes(p.compound)) p.compound = dry[0] ?? c.compounds[0]; p.repair = p.repair || Math.max(d.front, d.rear, d.left, d.right, d.aero, d.engine, d.suspension) > 0.12; return p;
}
type Item = 'fuel' | 'tyres' | 'repair' | 'send'; const ITEMS: Item[] = ['fuel', 'tyres', 'repair', 'send'];
export class PitPanel implements Widget {
  readonly el: HTMLElement; open = false; private readonly menu: HTMLElement; private readonly menuOn: Flag; private readonly laneOn: Flag; private readonly chipOn: Flag; private readonly chip: Cell; private readonly lane: Cell; private readonly laneSub: Cell; private readonly bar: Mover; private readonly box: Flag; private readonly lim: State; private readonly cells: Record<Item, { val: Cell; sel: Flag; el: HTMLElement }>;
  private at = 0; private plan: PitPlan = { fuel: 0, compound: 'medium', changeTyres: true, repair: true }; private serviceMax = 0; private view: LiveView | null = null; private ctx: HudCtx | null = null; private readonly cancel: Flag;
  constructor(root: HTMLElement) {
    this.el = h('div', 'hud-pit', root);
    const chip = h('div', 'chip panel', this.el); this.chipOn = new Flag(chip, 'on'); h('small', '', chip, 'Stop ordered'); this.chip = new Cell(h('span', '', chip));
    const lane = h('div', 'lane panel', this.el); this.laneOn = new Flag(lane, 'on'); this.box = new Flag(lane, 'box'); this.lim = new State(lane, 'lim'); this.lane = new Cell(h('b', '', lane)); this.laneSub = new Cell(h('span', '', lane)); this.bar = new Mover(h('i', '', h('div', 'prog', lane)));
    this.menu = h('div', 'menu panel', this.el); this.menuOn = new Flag(this.menu, 'on'); h('div', 'head', this.menu, 'Pit stop'); const c = {} as PitPanel['cells'];
    for (const k of ITEMS) {
      const e = h('div', 'item ' + k, this.menu); if (k !== 'send') { h('small', '', e, k === 'fuel' ? 'Add fuel' : k === 'tyres' ? 'Tyres' : 'Repairs'); const l = h('button', '', e, '\u2212'), val = h('span', '', e), r = h('button', '', e, '+'); l.tabIndex = r.tabIndex = -1; if (k !== 'fuel') { l.textContent = '\u2039'; r.textContent = '\u203a'; } l.onclick = () => { this.at = ITEMS.indexOf(k); this.change(-1); this.draw(); }; r.onclick = () => { this.at = ITEMS.indexOf(k); this.change(1); this.draw(); }; c[k] = { val: new Cell(val), sel: new Flag(e, 'sel'), el: e }; }
      else { const b = h('button', '', e); b.tabIndex = -1; b.onclick = () => { this.at = 3; this.send(); }; c[k] = { val: new Cell(b), sel: new Flag(e, 'sel'), el: e }; }
    } this.cells = c; this.cancel = new Flag(this.menu, 'ordered');
  }
  toggle(on = !this.open): void {
    const v = this.view, c = this.ctx; if (!v || !c || (on && v.pit.state !== 'none')) on = false; if (on === this.open) return; this.open = on; this.menuOn.set(on);
    if (on && v && c) { this.at = 3; this.plan = v.pit.requested ? { ...v.pit.plan } : proposeStop(v, c.info); this.draw(); }
  }
  private change(d: number): void {
    const p = this.plan, c = this.ctx!, k = ITEMS[this.at]; if (k === 'fuel') p.fuel = clamp(Math.round(p.fuel) + d, 0, Math.floor(c.info.fuelCapacity)); else if (k === 'repair') p.repair = !p.repair;
    else if (k === 'tyres') { const o = c.info.compounds, n = o.length + 1, i = (((p.changeTyres ? o.indexOf(p.compound) + 1 : 0) + d) % n + n) % n; p.changeTyres = i > 0; if (i > 0) p.compound = o[i - 1]; }
    if (this.view?.pit.requested) c.app.requestPit({ ...p }); c.app.uiSound('move');
  }
  private send(): void { const c = this.ctx!, v = this.view!; if (v.pit.requested) c.app.requestPit(null); else c.app.requestPit({ ...this.plan }); c.app.uiSound('confirm'); this.toggle(false); }
  private unit(): string { return this.ctx?.info.electric ? ' kWh' : ' kg'; }
  private draw(): void {
    const p = this.plan, C = this.cells, per = this.view && this.view.fuelLaps ? this.view.car.fuel / this.view.fuelLaps : 0; C.fuel.val.str(Math.round(p.fuel) + this.unit() + (per > 0 && p.fuel > 0 ? ' (' + (p.fuel / per).toFixed(1) + ' laps)' : '')); C.tyres.val.str(p.changeTyres ? Engineer.tyre(p.compound) : 'Keep these'); C.repair.val.str(p.repair ? 'Yes' : 'No'); C.send.val.str(this.view?.pit.requested ? 'Cancel the stop' : 'Box this lap'); this.cancel.set(!!this.view?.pit.requested); for (let i = 0; i < 4; i++) C[ITEMS[i]].sel.set(i === this.at);
  }
  handle(a: ActionId): boolean {
    if (a === 'pit') { this.toggle(); return true; } if (!this.open) return false;
    if (a === 'uiUp') this.at = (this.at + 3) % 4; else if (a === 'uiDown') this.at = (this.at + 1) % 4; else if (a === 'uiLeft') this.change(-1); else if (a === 'uiRight') this.change(1); else if (a === 'uiSelect') { if (this.at === 3) { this.send(); return true; } this.change(1); } else if (a === 'uiBack') { this.toggle(false); return true; } else return false;
    this.draw(); return true;
  }
  update(v: LiveView, c: HudCtx): void {
    this.view = v; this.ctx = c; const P = v.pit; if (this.open && P.state !== 'none') this.toggle(false); if (this.open && this.cancel.on !== P.requested) this.draw();
    this.chipOn.set(P.requested && P.state === 'none' && !this.open); if (this.chipOn.on) this.chip.str((P.plan.changeTyres ? Engineer.tyre(P.plan.compound) + ' tyres' : 'Same tyres') + (P.plan.fuel > 0 ? ', ' + Math.round(P.plan.fuel) + (c.info.electric ? ' kWh' : ' kg fuel') : '') + (P.plan.repair ? ', repairs' : ''));
    this.laneOn.set(P.state !== 'none' || P.limiter); if (!this.laneOn.on) { this.serviceMax = 0; return; }
    this.box.set(P.state === 'box');
    if (P.state === 'box') { if (P.serviceLeft > this.serviceMax) this.serviceMax = P.serviceLeft; this.lane.str(P.serviceLeft > 0.05 ? 'Hold the brake' : 'Go'); this.laneSub.num(Math.ceil(P.serviceLeft * 10), fmtLeft); this.bar.scaleX(this.serviceMax > 0 ? 1 - P.serviceLeft / this.serviceMax : 1); this.lim.set(P.serviceLeft > 0.05 ? 'hold' : 'ok'); }
    else { this.serviceMax = 0; const k = c.settings.display.units === 'mph' ? MPH : KMH, lim = v.speedLimit, over = lim != null && v.car.speed > lim + 0.4; this.lane.str(P.limiter ? 'Limiter on' : 'Limiter off'); this.laneSub.str(lim == null ? 'Pit lane' : over ? 'Too fast, limit ' + Math.round(lim * k) : 'Pit lane, limit ' + Math.round(lim * k)); this.lim.set(over ? 'over' : P.limiter ? 'ok' : 'off'); }
  }
}
const fmtLeft = (k: number) => (k > 0 ? (k / 10).toFixed(1) + ' s left' : 'Service done');
