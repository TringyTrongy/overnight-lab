// The driving cluster, the contact patches, the map, the g circle and the cars alongside.
import type { LiveView } from '../../app/api';
import { clamp, damp, loopDelta, mod } from '../../core/math';
import { Cell, Flag, Mover, State, Surface2D, h } from './dom';
import { KMH, MPH, fmtDeg, fmtFuelLaps, fmtGear, fmtInt, rainWord, wetWord } from './format';
import { PATCH_H, PATCH_W, PatchView, Traces, drawPatches, drawPedals, drawShift, drawSteer, shiftLit } from './paint';
import { MapShape } from './trackmap';
import { Pace, type HudCtx, type RowWithLat, type Widget } from './ctx';

const CL_W = 268, CL_H = 150;
export class Cluster implements Widget {
  readonly el: HTMLElement; private readonly gear: Cell; private readonly speed: Cell; private readonly unit: Cell; private readonly rpm: Cell; private readonly shift: Surface2D; private readonly pedals: Surface2D; private readonly over: Flag; private readonly limit: Cell; private readonly limitOn: Flag;
  private readonly abs: Flag; private readonly tc: Flag; private readonly sc: Flag; private readonly traces = new Traces(); private lit = -1; private flash = false; private readonly pace = new Pace(30); private readonly slow = new Pace(10); private readonly quick = new Pace(20); private readonly noTrace: Flag; private readonly noSpeed: Flag;
  constructor(root: HTMLElement) {
    this.el = h('section', 'hud-cluster', root); this.shift = new Surface2D(this.el, 582, 16, 'shift'); const p = h('div', 'panel body', this.el);
    this.pedals = new Surface2D(p, CL_W, CL_H, 'pedals'); const g = h('b', 'slot gear', p); this.gear = new Cell(h('span', '', g)); const s = h('div', 'spd', p); this.speed = new Cell(h('b', '', s)); this.unit = new Cell(h('small', '', s)); this.rpm = new Cell(h('span', 'rpm', s));
    this.limit = new Cell(h('span', 'limit', s)); this.limitOn = new Flag(s, 'limited'); this.over = new Flag(s, 'over');
    const a = h('div', 'aids', p); this.abs = new Flag(h('span', '', a, 'ABS'), 'on'); this.tc = new Flag(h('span', '', a, 'TC'), 'on'); this.sc = new Flag(h('span', '', a, 'SC'), 'on'); this.noTrace = new Flag(this.el, 'no-trace'); this.noSpeed = new Flag(this.el, 'no-speed');
  }
  layout(c: HudCtx): void { this.shift.size(c.u, c.dpr); this.pedals.size(c.u, c.dpr); this.lit = -1; this.pace.force(); }
  update(v: LiveView, c: HudCtx): void {
    const car = v.car, hud = c.settings.display.hud as typeof c.settings.display.hud & { speed?: boolean }, k = c.settings.display.units === 'mph' ? MPH : KMH, inputs = hud.inputs && !c.compact; this.noTrace.set(!inputs); this.noSpeed.set(hud.speed === false);
    this.gear.num(car.gear, fmtGear); if (this.quick.due(c.dt)) { this.speed.num(Math.abs(Math.round(car.speed * k)), fmtInt); } this.unit.str(c.settings.display.units === 'mph' ? 'mph' : 'km/h');
    if (this.slow.due(c.dt)) { this.rpm.num(Math.round(car.rpm / 50) * 50, fmtRpm); this.limitOn.set(v.speedLimit != null); if (v.speedLimit != null) this.limit.num(Math.round(v.speedLimit * k), fmtLimit); this.over.set(v.speedLimit != null && car.speed > v.speedLimit + 0.4); }
    this.abs.set(v.assistsActive.abs); this.tc.set(v.assistsActive.tc); this.sc.set(v.assistsActive.sc);
    const lit = shiftLit(car.rpm, c.info.limiter), fl = (car.limiter || car.rpm > c.info.limiter * 0.985) && (c.reduced || c.t % 0.16 < 0.08);
    if (lit !== this.lit || fl !== this.flash) { this.lit = lit; this.flash = fl; const g = this.shift.begin(); drawShift(g, 0, 0, 582, 16, lit, fl, c.pal); }
    if (inputs && this.pace.due(c.dt)) { this.traces.push(car.throttle, car.brake, car.steer); const g = this.pedals.begin(); this.traces.draw(g, 0, 4, 200, 122, c.pal); drawPedals(g, 214, 4, 122, car, c.pal); drawSteer(g, 0, 138, 200, car.steer, c.pal); }
  }
}
const fmtRpm = (n: number) => (n >= 1000 ? Math.floor(n / 1000) + ' ' + ('' + (1000 + (n % 1000))).slice(1) : '' + n) + ' rpm', fmtLimit = (n: number) => 'Limit ' + n;

export class Patches implements Widget {
  readonly el: HTMLElement; private readonly s: Surface2D; private readonly view = new PatchView(); private readonly pace = new Pace(30, 0.5); private readonly fuel: Cell; private readonly fuelKg: Cell; private readonly guess: Cell; private readonly noLaps: Flag; private readonly what: Cell; private readonly low: State; private readonly slow = new Pace(2); private idle = 0; private readonly dmg: Cell;
  constructor(root: HTMLElement) {
    this.el = h('section', 'hud-tyres panel', root); this.s = new Surface2D(this.el, PATCH_W, PATCH_H); const f = h('div', 'fuel', this.el); this.what = new Cell(h('small', '', f, 'Fuel')); this.guess = new Cell(h('small', 'guess', f)); this.fuel = new Cell(h('b', '', f)); this.noLaps = new Flag(f, 'nolaps'); h('small', 'laps', f, 'laps'); this.fuelKg = new Cell(h('span', '', f)); this.low = new State(f, 'level'); this.dmg = new Cell(h('span', 'dmg', f));
  }
  layout(c: HudCtx): void { this.s.size(c.compact ? c.u * (c.h > c.w ? 0.62 : 0.7) : brief(c) ? c.u * 0.78 : c.u, c.dpr); this.idle = 0; }
  update(v: LiveView, c: HudCtx): void {
    if (this.pace.due(c.dt)) {
      this.view.update(v.car, c.info, 1 / 30); const ch = this.view.changed(v.car); this.idle = ch ? 0 : this.idle + 1;
      if (this.idle < 30) { drawPatches(this.s.begin(), this.s.u, v.car, c.info, c.pal, this.view, brief(c)); }
    }
    if (this.slow.due(c.dt)) {
      this.fuel.num(v.fuelLaps == null ? -1 : Math.floor(v.fuelLaps * 10), fmtFuelLaps); this.fuelKg.num(Math.round(v.car.fuel * 10), c.info.electric ? fmtKwh : fmtKg); this.what.str(c.info.electric ? 'Charge' : 'Fuel'); this.guess.str(v.fuelGuessed && v.fuelLaps != null ? 'about' : ''); this.noLaps.set(v.config.assists.fuelUse === 0);
      const need = v.lapsTotal == null ? 0 : v.lapsTotal - v.lap + 1 - v.car.s / v.track.length; this.low.set(v.fuelLaps == null ? '' : v.fuelLaps < 1 ? 'empty' : v.fuelLaps < need || v.fuelLaps < 2 ? 'low' : '');
      const d = v.car.damage; this.dmg.str(d.engine > 0.08 ? 'Engine damaged' : d.suspension > 0.08 ? 'Suspension bent' : d.aero > 0.12 ? 'Aero damaged' : '');
    }
  }
}
const fmtKg = (k: number) => (k / 10).toFixed(1) + ' kg', fmtKwh = (k: number) => (k / 10).toFixed(1) + ' kWh';
/** The tyre panel on small windows: the picture without its fine print, so that it leaves the mirror and the road free. */
const brief = (c: HudCtx) => c.compact || c.h * c.settings.display.hud.scale < 860;

const MAP = 268;
export class MapView implements Widget {
  readonly el: HTMLElement; private readonly s: Surface2D; private shape: MapShape | null = null; private readonly pace = new Pace(20, 0.3); private readonly slow = new Pace(1); private readonly trackT: Cell; private readonly airT: Cell; private readonly wet: Cell; private readonly wetSt: State; private readonly rain: Cell; private yellow = -1; private readonly noMap: Flag;
  constructor(root: HTMLElement) {
    this.el = h('section', 'hud-map', root); this.s = new Surface2D(this.el, MAP, MAP); const w = h('div', 'weather panel', this.el); const cell = (n: string) => { const d = h('span', '', w); h('small', '', d, n); return h('b', '', d); }; this.trackT = new Cell(cell('Track')); this.airT = new Cell(cell('Air')); const wt = h('span', 'wet', w); this.wet = new Cell(wt); this.wetSt = new State(wt, 'wet'); this.rain = new Cell(h('span', 'rain', w)); this.noMap = new Flag(this.el, 'no-map');
  }
  layout(c: HudCtx): void { this.s.size(c.compact ? c.u * 0.82 : c.u, c.dpr); }
  update(v: LiveView, c: HudCtx): void {
    if (this.slow.due(c.dt)) { this.trackT.num(Math.round(v.env.trackTemp), fmtDeg); this.airT.num(Math.round(v.env.airTemp), fmtDeg); this.wet.str(wetWord(v.env.wetness)); this.rain.str(rainWord(v.env.rain)); this.wetSt.set(v.env.wetness > 0.35 || v.env.rain > 0.3 ? 'wet' : v.env.wetness > 0.05 || v.env.rain > 0.03 ? 'damp' : 'dry'); }
    for (let i = 0; i < v.events.length; i++) { const e = v.events[i]; if (e.type === 'flag') this.yellow = e.flag === 'yellow' && e.sector != null ? e.sector : -1; } if (v.flag !== 'yellow') this.yellow = v.flag === 'green' && this.yellow < 0 ? -1 : this.yellow;
    this.noMap.set(!c.settings.display.hud.map); if (!c.settings.display.hud.map || !this.pace.due(c.dt)) return; if (!this.shape || this.shape.track !== v.track) { this.shape = new MapShape(v.track, MAP, MAP); this.s.setHeight(this.shape.hgt, c.dpr); }
    const g = this.s.begin(), m = this.shape, S = v.standings; m.blit(g, this.s.u * c.dpr);
    if (this.yellow >= 0) { const L = v.track.length, a = v.track.sectors[this.yellow], b = this.yellow === 2 ? L : v.track.sectors[this.yellow + 1]; g.strokeStyle = c.pal.warn; g.lineWidth = 5; g.beginPath(); m.path(g, a, b); g.stroke(); }
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < S.length; i++) {
      const r = S[i], me = r.car === v.player; if (me !== (pass === 1) || r.status === 'retired') continue; const k = m.index(r.s), x = m.px[k], y = m.py[k];
      if (me) { g.fillStyle = c.pal.ground; g.beginPath(); g.arc(x, y, 11, 0, 6.3); g.fill(); g.fillStyle = c.pal.ink; g.beginPath(); g.arc(x, y, 8.5, 0, 6.3); g.fill(); g.fillStyle = c.pal.ground; g.beginPath(); g.arc(x, y, 3, 0, 6.3); g.fill(); }
      else { g.fillStyle = c.pal.ground; g.beginPath(); g.arc(x, y, 7, 0, 6.3); g.fill(); g.fillStyle = r.paint; g.beginPath(); g.arc(x, y, 5, 0, 6.3); g.fill(); if (r.position === 1) { g.strokeStyle = c.pal.ink; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 8, 0, 6.3); g.stroke(); } }
    }
  }
}

/** Live g circle, for people who like to see the grip they are using. Shown with the "telemetry" switch. */
export class GMeter implements Widget {
  readonly el: HTMLElement; private readonly s: Surface2D; private readonly pace = new Pace(30, 0.7); private readonly lx = new Float32Array(40); private readonly ly = new Float32Array(40); private at = 0; private readonly lat: Cell; private readonly lon: Cell; private readonly down: Cell; private readonly draft: Cell; private readonly slow = new Pace(8);
  constructor(root: HTMLElement) { this.el = h('section', 'hud-g panel', root); this.s = new Surface2D(this.el, 150, 150); const d = h('div', 'nums', this.el), c = (n: string) => { const e = h('span', '', d); h('small', '', e, n); return new Cell(h('b', '', e)); }; this.lat = c('Side g'); this.lon = c('Long g'); this.down = c('Downforce'); this.draft = c('Slipstream'); }
  layout(c: HudCtx): void { this.s.size(c.u, c.dpr); }
  update(v: LiveView, c: HudCtx): void {
    const car = v.car; if (this.slow.due(c.dt)) { this.lat.num(Math.round(Math.abs(car.gLat) * 10), tenth); this.lon.num(Math.round(car.gLong * 10), tenth); this.down.num(Math.round(car.downforce / 98.1) * 10, kgf); this.draft.num(Math.round(car.draft * 20) * 5, pct); }
    if (!this.pace.due(c.dt)) return; const R = 68, M = 3; this.lx[this.at] = clamp(car.gLat / M, -1, 1) * R; this.ly[this.at] = clamp(car.gLong / M, -1, 1) * R; this.at = (this.at + 1) % 40;
    const g = this.s.begin(); g.strokeStyle = '#3a3f44'; g.lineWidth = 1; g.beginPath(); for (let k = 1; k <= 3; k++) { g.moveTo(75 + (R * k) / 3, 75); g.arc(75, 75, (R * k) / 3, 0, 6.2832); } g.moveTo(75 - R, 75); g.lineTo(75 + R, 75); g.moveTo(75, 75 - R); g.lineTo(75, 75 + R); g.stroke();
    // The dot goes where the driver's body goes: braking throws it forward, a right-hander to the left
    g.strokeStyle = c.pal.dim; g.lineWidth = 2; g.beginPath(); for (let i = 0; i < 40; i++) { const q = (this.at + i) % 40; if (i) g.lineTo(75 - this.lx[q], 75 + this.ly[q]); else g.moveTo(75 - this.lx[q], 75 + this.ly[q]); } g.stroke(); const q = (this.at + 39) % 40; g.fillStyle = c.pal.ink; g.beginPath(); g.arc(75 - this.lx[q], 75 + this.ly[q], 6, 0, 6.3); g.fill();
  }
}
const tenth = (k: number) => (k < 0 ? '\u2212' : '') + (Math.abs(k) / 10).toFixed(1), kgf = (k: number) => k + ' kg', pct = (k: number) => k + '%';

/** How a car beside us overlaps: -1 left, 1 right, 0 not alongside. `along` is metres it is ahead of us. */
export function alongside(ds: number, dlat: number, length: number, width: number): -1 | 0 | 1 { return Math.abs(ds) > length * 1.15 || Math.abs(dlat) > width * 3 || Math.abs(dlat) < width * 0.35 ? 0 : dlat < 0 ? -1 : 1; }
export class Proximity implements Widget {
  private readonly side: { el: HTMLElement; on: Flag; near: Flag; mv: Mover; y: number }[] = []; private span = 60;
  constructor(root: HTMLElement) { for (const n of ['left', 'right']) { const el = h('div', 'hud-near ' + n, root); h('i', 'arrow', el); const car = h('i', 'car', h('div', 'lane', el)); this.side.push({ el, on: new Flag(el, 'on'), near: new Flag(el, 'near'), mv: new Mover(car), y: 0 }); } }
  layout(c: HudCtx): void { this.span = 38 * c.u; }
  update(v: LiveView, c: HudCtx): void {
    const S = v.standings, car = v.car, L = v.track.length;
    for (let k = 0; k < 2; k++) {
      let best = 1e9, along = 0; if (v.phase !== 'grid' && v.phase !== 'lights') for (let i = 0; i < S.length; i++) { const r = S[i] as RowWithLat; if (r.car === v.player || r.lat === undefined || r.status === 'retired') continue; const ds = loopDelta(car.s, r.s, L), dl = r.lat - car.lat; if (alongside(ds, dl, c.info.length, c.info.width) !== (k ? 1 : -1)) continue; const q = Math.abs(dl); if (q < best) { best = q; along = ds; } }
      const w = this.side[k], on = best < 1e8; w.on.set(on); if (!on) continue; w.near.set(best < c.info.width + 0.7); w.y = damp(w.y, clamp(-along / c.info.length, -1, 1) * this.span, 0.05, c.dt); w.mv.to(0, w.y);
    }
  }
}
export const wrap = mod;
