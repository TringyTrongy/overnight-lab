// Pieces several screens share: car and circuit facts, pickers, the driver's own details.
import type { CarSetup, CarSpec, LapRecord, TrackDef } from '../../core/types';
import { CARS, CLASS_LABELS, applyUpgrades, clampSetup, defaultSetup, findCar } from '../../cars/index';
import { clamp } from '../../core/math';
import type { Ui } from '../types';
import { credits, distance, REF_SPEED, downforceKg, elevation, h, lapTime, num, peakPower, peakTorque, plate, plural, powerToWeight, range, row, shortLength, slots, speed, stats, strips, swatches, textField, topSpeed, track, trackIcon, trackMap, type Child, type StripRow } from '../kit/index';
import { CLASS_PACE, setupKey } from './forms';

export { CARS, CLASS_LABELS, applyUpgrades, clampSetup, defaultSetup, findCar };
export const carOr = (id: string): CarSpec => findCar(id) ?? CARS[0];
export const units = (ui: Ui) => ui.app.settings.value.display.units;
export const isUser = (ui: Ui, id: string) => ui.app.tracks.user().some(t => t.id === id);
export const trackOr = (ui: Ui, id: string): TrackDef => ui.app.tracks.get(id) ?? ui.app.tracks.all()[0];
export const lapEstimate = (def: TrackDef, c: CarSpec) => track(def).stats.lapTime * CLASS_PACE[c.class];
export const DRIVES = { RWD: 'Rear', FWD: 'Front', AWD: 'All four' } as const;
export const setupsFor = (ui: Ui, car: string, trk: string) => ui.app.settings.value.setups[setupKey(car, trk)] ?? [];
export function setupNamed(ui: Ui, car: CarSpec, trk: string, name: string | null): CarSetup | undefined { const s = name === null ? undefined : setupsFor(ui, car.id, trk).find(x => x.name === name); return s ? clampSetup(car, s.setup) : undefined; }

/** A circuit's facts: map, height, numbers and your best lap. */
export function circuitBoard(ui: Ui, get: () => TrackDef, carId: () => string | undefined): { el: HTMLElement; refresh(): void } {
  const map = trackMap(get), ele = elevation(get, () => units(ui) === 'mph'), head = h('div'), foot = h('div'), el = h('div', { class: 'cp-board cp-pad cp-col cp-circuit' }, head, map.el, h('div', null, h('p', { class: 'cp-small cp-dim' }, 'Height over one lap'), ele.el), foot);
  const refresh = () => {
    const d = get(), s = track(d).stats, u = units(ui), id = carId(), climb = shortLength(s.climb, u), tight = shortLength(s.minRadius, u), best = ui.app.laps.best(d.id, id), any = ui.app.laps.best(d.id);
    head.replaceChildren(h('div', { class: 'cp-head2', style: { padding: '0' } }, h('h2', { class: 'cp-title' }, d.name), h('span', { class: 'cp-dim' }, d.location)), h('p', { class: 'cp-dim cp-prose' }, d.blurb));
    foot.replaceChildren(h('div', { class: 'cp-circuit-foot' }, stats([['Length', distance(s.length, u)], ['Corners', `${s.corners}`, `${s.left} left, ${s.right} right`], ['Climb', climb[0], `${climb[1]} a lap`], ['Longest straight', ...shortLength(s.longestStraight, u)], ['Tightest corner', tight[0], `${tight[1]} radius`]]),
      h('div', { class: 'cp-stat' }, h('dt', { class: 'cp-small cp-dim' }, best ? 'Your best in this car' : any ? 'Best in any car' : 'Your best'), slots(lapTime((best ?? any)?.time), '1.7rem'))));
    map.redraw(); ele.redraw();
  };
  refresh(); return { el, refresh };
}
export function circuitList(ui: Ui, current: () => string, pick: (id: string) => void, preview?: (id: string) => void): HTMLElement {
  const u = units(ui), mk = (t: TrackDef) => { const s = track(t).stats; return row({ title: t.name, sub: t.location, meta: [h('div', null, distance(s.length, u)), h('div', { class: 'cp-small cp-dim' }, plural(s.corners, 'corner'))], lead: trackIcon(t), key: 'trk-' + t.id, selected: t.id === current(), onSelect: () => pick(t.id), onFocus: () => preview?.(t.id) }); };
  const own = ui.app.tracks.user(); return h('div', { class: 'cp-list', 'data-group': '' }, ui.app.tracks.builtIn().map(mk), own.length ? h('h3', { class: 'cp-h3 cp-listhead' }, 'Your circuits') : null, own.map(mk));
}
export function carList(current: () => string, pick: (id: string) => void, o: { list?: readonly CarSpec[]; meta?: (c: CarSpec) => Child } = {}): HTMLElement {
  const list = o.list ?? CARS, classes = [...new Set(list.map(c => c.class))];
  return h('div', { class: 'cp-list', 'data-group': '' }, classes.map(k => [h('h3', { class: 'cp-h3 cp-listhead' }, CLASS_LABELS[k]), list.filter(c => c.class === k).map(c => row({ title: c.name, sub: `${c.maker}, ${c.year}`, meta: o.meta ? o.meta(c) : [h('div', null, String(c.rating)), h('div', { class: 'cp-small cp-dim' }, 'rating')], key: 'car-' + c.id, selected: c.id === current(), onSelect: () => pick(c.id) }))]));
}
/** The chosen car against the others in its class, every scale from zero. */
export function compare(ui: Ui, c: CarSpec, field: readonly CarSpec[] = CARS): HTMLElement {
  const others = field.filter(o => o.class === c.class && o.id !== c.id), u = units(ui), k = u === 'mph' ? 2.23694 : 3.6, m = (label: string, unit: string, f: (s: CarSpec) => number, d = 0): StripRow => ({ label, unit, value: f(c), others: others.map(f), format: v => num(v, d) });
  return strips([m('Power', 'kW', peakPower), m('Weight', 'kg', s => s.mass), m('Power to weight', 'W/kg', powerToWeight), m(`Downforce at ${REF_SPEED[u].text}`, 'kg', s => Math.max(0, downforceKg(s, REF_SPEED[u].v))), m('Top speed (estimate)', u === 'mph' ? 'mph' : 'km/h', s => topSpeed(s) * k)]);
}
export function carBoard(ui: Ui, c: CarSpec, extra?: Child): HTMLElement {
  const n = CARS.filter(o => o.class === c.class).length - 1;
  return h('div', { class: 'cp-board cp-pad cp-carboard' }, h('div', { class: 'cp-carhead' }, h('div', null, h('h2', { class: 'cp-title' }, `${c.maker} ${c.name}`), h('p', { class: 'cp-dim cp-prose' }, c.blurb)), h('div', { class: 'cp-stat' }, h('dt', { class: 'cp-small cp-dim' }, 'Rating'), slots(String(c.rating), '1.7rem'))),
    h('div', { class: 'cp-carcols' }, h('div', null, compare(ui, c), h('p', { class: 'cp-small cp-dimmer', style: { 'margin-top': '.35rem' } }, n ? `Bars start at zero. Ticks: the other ${n === 1 ? 'car' : n + ' cars'} in the ${CLASS_LABELS[c.class]} class.` : `Bars start at zero. No other car in the ${CLASS_LABELS[c.class]} class.`)),
      h('div', { class: 'cp-col', style: { gap: '.7rem' } }, stats([['Driven wheels', DRIVES[c.drive]], ['Gears', String(c.gearbox.ratios.length)], ['Torque', num(peakTorque(c)), 'N m'], ['Weight on front', num(c.frontWeight * 100), '%'], ['Built-in aids', c.assistsBuiltIn.abs && c.assistsBuiltIn.tc ? 'ABS and TC' : c.assistsBuiltIn.abs ? 'ABS' : c.assistsBuiltIn.tc ? 'TC' : 'None']]))), extra);
}
export function showCar(ui: Ui, c: CarSpec, paint?: string): void { const p = ui.app.settings.value.player; ui.app.stage.showCar(c.id, paint ?? (p.paint || c.body.defaultPaint), p.number); }
/** Name, race number and colour. */
export function driverDialog(ui: Ui, done?: () => void): void {
  const p = { ...ui.app.settings.value.player }, num2 = h('div', { style: { 'justify-self': 'end' } }), show = () => num2.replaceChildren(slots(String(p.number).padStart(2, ' '), '3rem')); show();
  const err = h('p', { class: 'cp-error', role: 'alert' }), save = () => { const n = p.name.trim(); if (!n) { err.textContent = 'Type a name first. It appears on the timing board.'; ui.app.uiSound('error'); return; } ui.app.settings.patch({ player: { ...p, name: n } }); close(); done?.(); };
  const el = h('div', { class: 'cp-dialog', role: 'dialog', 'aria-label': 'Driver' }, h('div', { class: 'cp-head2', style: { padding: '0', 'align-items': 'center' } }, h('h2', { class: 'cp-h2' }, 'Driver'), num2), textField({ label: 'Name on the board', value: p.name, max: 24, first: true, onChange: v => { p.name = v; err.textContent = ''; }, onEnter: save }), err,
    range({ label: 'Race number', min: 1, max: 99, step: 1, value: p.number, onChange: v => { p.number = v; show(); } }), h('div', { class: 'cp-labelled' }, h('span', null, 'Paint'), swatches(p.paint, c => { p.paint = c; })), h('div', { class: 'cp-actions' }, plate('Save driver', save), plate('Cancel', () => close(), { quiet: true })));
  const close = ui.openLayer(el, () => close());
}
export const paintRow = (ui: Ui, car: () => CarSpec): HTMLElement => h('div', { class: 'cp-carfoot' }, swatches(ui.app.settings.value.player.paint, c => { ui.app.settings.patch({ player: { paint: c } }); showCar(ui, car(), c); }));
export const lapNote = (l: LapRecord) => `${carOr(l.carId).name}, ${l.driver}`;
export { clamp, credits, speed };
