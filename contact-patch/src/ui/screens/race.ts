import type { CarSetup } from '../../core/types';
import type { Screen, Ui } from '../types';
import { choice, clock, distance, h, plate, plural, range, rebuild, skyView, slots, tabs, toggle, track, type Child } from '../kit/index';
import { CARS, carBoard, carList, carOr, circuitBoard, circuitList, defaultSetup, driverDialog, isUser, lapEstimate, paintRow, setupNamed, setupsFor, showCar, trackOr, units } from './common';
import { MAX_OPPONENTS, WEATHER, buildRace, defaultRaceForm, difficultyWord, environmentFor, fuelPerKm, keep, raceWarnings, recall, weatherById, type RaceForm } from './forms';
import { frame, tabKeys } from './frame';

type Tab = 'circuit' | 'car' | 'rules' | 'weather';
export function setupChoice(ui: Ui, car: string, trk: string, value: string | null, onChange: (v: string | null) => void): HTMLElement {
  const l = setupsFor(ui, car, trk); return choice<string | null>({ label: 'Setup', help: l.length ? undefined : 'Save your own for this car and circuit in the garage.', options: [{ value: null, label: 'Baseline' }, ...l.map(s => ({ value: s.name, label: s.name }))], value: l.some(s => s.name === value) ? value : null, onChange });
}
/** Builds the race from a form and starts it. */
export function startRace(ui: Ui, f: RaceForm): void {
  const { app } = ui, car = carOr(f.car), def = trackOr(ui, f.track); app.settings.patch({ opponents: { count: f.opponents, skill: f.skill, aggression: f.aggression } }); keep('race', f); app.uiSound('confirm');
  ui.race({ source: 'race', config: buildRace({ form: f, def, userTrack: isUser(ui, f.track), car, cars: CARS, player: app.settings.value.player, assists: app.settings.value.assists, setup: setupNamed(ui, car, f.track, f.setup), seed: Math.floor(Math.random() * 2 ** 31), lapEstimate: lapEstimate(def, car) }) });
}
export function raceScreen(ui: Ui): Screen {
  const { app } = ui, all = app.tracks.all(), f: RaceForm = { ...recall('race', { ...defaultRaceForm(all[0].id, CARS[0].id), opponents: app.settings.value.opponents.count, skill: app.settings.value.opponents.skill, aggression: app.settings.value.opponents.aggression }) };
  if (typeof ui.params.track === 'string') f.track = ui.params.track; if (typeof ui.params.car === 'string') f.car = ui.params.car; if (typeof ui.params.setup === 'string') f.setup = ui.params.setup;
  f.track = trackOr(ui, f.track).id; f.car = carOr(f.car).id; const T: Tab[] = ['circuit', 'car', 'rules', 'weather']; let tab: Tab = T.includes(ui.params.tab as Tab) ? (ui.params.tab as Tab) : 'circuit', preview = f.track;
  const car = () => carOr(f.car), def = () => trackOr(ui, f.track), setup = (): CarSetup => setupNamed(ui, car(), f.track, f.setup) ?? defaultSetup(car());
  const left = h('div', { class: 'cp-col cp-scroll', 'data-scroll': 'left' }), mid = h('div', { class: 'cp-col' }), side = h('div', { class: 'cp-col cp-scroll' }), t = tabs<Tab>([{ id: 'circuit', label: 'Circuit' }, { id: 'car', label: 'Car' }, { id: 'rules', label: 'Laps and rivals' }, { id: 'weather', label: 'Weather' }], tab, id => { tab = id; preview = f.track; draw(); });
  const changed = () => { keep('race', f); sheet(); };
  const go = () => startRace(ui, f), ready = () => { side.querySelector<HTMLElement>('[data-key=start]')?.focus(); };
  const line = (k: string, v: Child) => h('div', { class: 'cp-line' }, h('dt', null, k), h('dd', null, v));
  const sheet = () => {
    const c = car(), d = def(), km = track(d).stats.length / 1000, est = lapEstimate(d, c), min = (est * f.laps) / 60, w = weatherById(f.weather), warn = raceWarnings(f, c, setup(), km * f.laps, fuelPerKm(c, km, est) * app.settings.value.assists.fuelUse);
    rebuild(side, h('div', { class: 'cp-board cp-pad cp-sheet' }, h('div', { class: 'cp-bigs' }, h('div', null, slots(String(f.laps), '3rem'), h('p', null, f.laps === 1 ? 'lap' : 'laps')), h('div', null, slots(String(f.opponents + 1), '3rem'), h('p', null, f.opponents ? 'on the grid' : 'car, on its own'))),
      h('dl', null, line('Circuit', d.name), line('Car', c.name), line('Distance', distance(km * 1000 * f.laps, units(ui), 1)), line('Takes about', `${Math.max(1, Math.round(min))} min`), f.opponents ? line('Rivals', difficultyWord(f.skill)) : null, line('Weather', `${w.label}, ${clock(f.time)}`), line('Setup', f.setup ?? 'Baseline')), warn.map(x => h('p', { class: 'cp-warn' }, x)), plate('Start race', go, { big: true, key: 'start' })));
  };
  const chosenTrack = (id: string) => { if (id === f.track) { ready(); return; } f.track = id; preview = id; if (f.setup && !setupsFor(ui, f.car, id).some(s => s.name === f.setup)) f.setup = null; app.stage.showTrack(def()); changed(); for (const b of left.querySelectorAll('[data-key^="trk-"]')) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.key === 'trk-' + id)); };
  const chosenCar = (id: string) => { if (id === f.car) { ready(); return; } f.car = id; if (f.setup && !setupsFor(ui, id, f.track).some(s => s.name === f.setup)) f.setup = null; showCar(ui, car()); changed(); drawLeft(); drawMid(); };
  let board: ReturnType<typeof circuitBoard> | null = null; const sky = skyView(() => environmentFor(def(), weatherById(f.weather), f.time)), facts = h('p', { class: 'cp-dim' });
  const drawLeft = () => rebuild(left, tab === 'circuit' ? circuitList(ui, () => f.track, chosenTrack, id => { if (preview !== id) { preview = id; board?.refresh(); } }) : tab === 'car' ? carList(() => f.car, chosenCar) : tab === 'weather' ? h('div', { class: 'cp-list', 'data-group': '' }, WEATHER.map(w => h('button', { type: 'button', class: 'cp-row cp-f', 'aria-pressed': String(w.id === f.weather), 'data-key': 'w-' + w.id, onclick: () => { if (f.weather === w.id) { ready(); return; } f.weather = w.id; changed(); drawLeft(); drawSky(); } }, h('span', null, h('b', null, w.label), h('small', null, w.help))))) : null);
  const drawSky = () => { const e = environmentFor(def(), weatherById(f.weather), f.time); facts.textContent = `Air ${e.airTemp} °C, road ${e.trackTemp} °C at the start${weatherById(f.weather).keys ? '. It will not stay this way.' : '.'}`; sky.redraw(); };
  const drawMid = () => {
    board = null; mid.hidden = false; left.hidden = tab === 'rules'; mid.style.gridColumn = tab === 'rules' ? '1 / 3' : '';
    if (tab === 'circuit') { board = circuitBoard(ui, () => trackOr(ui, preview), () => f.car); mid.className = 'cp-col'; rebuild(mid, board.el); }
    else if (tab === 'car') { mid.className = 'cp-col cp-stage'; const foot = paintRow(ui, car); foot.append(h('div', { class: 'cp-actions' }, plate('Open in garage', () => { keep('race', f); ui.go('garage', { car: f.car, track: f.track, setup: f.setup }); }), plate('Name and number', () => driverDialog(ui, () => showCar(ui, car())), { quiet: true }))); rebuild(mid, carBoard(ui, car(), foot)); mid.setAttribute('data-stage', ''); }
    else if (tab === 'weather') { mid.className = 'cp-col'; rebuild(mid, h('div', { class: 'cp-board cp-pad cp-col cp-grow' }, sky.el, facts, h('div', { class: 'cp-fields' }, range({ label: 'Time of day', help: 'The sun moves during the race. Lights come on by themselves.', min: 0, max: 23.75, step: 0.25, value: f.time, format: clock, onChange: v => { f.time = v; changed(); drawSky(); } }), choice({ label: 'Clock speed', help: 'Faster clocks let a short race run from day into dusk.', options: [[1, 'Real time'], [5, '5 times'], [10, '10 times'], [30, '30 times']].map(([value, label]) => ({ value: value as number, label: label as string })), value: f.timeScale, onChange: v => { f.timeScale = v; changed(); } })))); drawSky(); }
    else {
      mid.className = 'cp-col cp-scroll'; const r = f.rules;
      const lapsField = range({ label: 'Laps', min: 1, max: 60, step: 1, value: f.laps, format: v => plural(v, 'lap'), onChange: v => { f.laps = v; changed(); }, first: true });
      rebuild(mid, h('div', { class: 'cp-board cp-pad cp-race-rules' }, h('div', null, h('h2', { class: 'cp-h2 cp-listhead' }, 'Distance and rivals'), h('div', { class: 'cp-fields' }, lapsField, range({ label: 'Rivals', min: 0, max: MAX_OPPONENTS, step: 1, value: f.opponents, onChange: v => { f.opponents = v; changed(); } }),
        range({ label: 'Their pace', help: 'Sets how close they drive to the limit. They get no extra grip or power.', min: 0, max: 1, step: 0.05, value: f.skill, format: v => `${difficultyWord(v)}, ${Math.round(v * 100)}`, onChange: v => { f.skill = v; changed(); } }), range({ label: 'Their nerve', help: 'Higher means later dives and less room when you are alongside.', min: 0, max: 1, step: 0.05, value: f.aggression, format: v => String(Math.round(v * 100)), onChange: v => { f.aggression = v; changed(); } }),
        choice({ label: 'Their cars', options: [{ value: 'class', label: 'Mixed, same class' }, { value: 'same', label: 'Same car as you' }], value: f.rivals, onChange: v => { f.rivals = v as RaceForm['rivals']; changed(); } }), choice({ label: 'You start', options: [{ value: 'front', label: 'On pole' }, { value: 'middle', label: 'Mid-grid' }, { value: 'back', label: 'At the back' }], value: f.grid, onChange: v => { f.grid = v as RaceForm['grid']; changed(); } }))),
        h('div', null, h('h2', { class: 'cp-h2 cp-listhead' }, 'Rules'), h('div', { class: 'cp-fields' }, toggle({ label: 'Track limits', help: 'All four wheels over the line cancels the lap.', value: r.trackLimits, onChange: v => { r.trackLimits = v; changed(); } }), toggle({ label: 'Time penalties', help: 'Added for gaining an advantage or causing a collision.', value: r.penalties, onChange: v => { r.penalties = v; changed(); } }), toggle({ label: 'Jump starts', help: 'Moving before the lights go out is punished.', value: r.jumpStart, onChange: v => { r.jumpStart = v; changed(); } }), toggle({ label: 'Flags', help: 'Yellow means no overtaking past an incident, blue means let the leader by.', value: r.flags, onChange: v => { r.flags = v; changed(); } }), toggle({ label: 'Compulsory pit stop', help: 'Everyone must change tyres once.', value: r.mandatoryPit, onChange: v => { r.mandatoryPit = v; changed(); } })),
          h('h2', { class: 'cp-h2 cp-listhead' }, 'Your car'), h('div', { class: 'cp-fields' }, setupChoice(ui, f.car, f.track, f.setup, v => { f.setup = v; changed(); }), h('p', { class: 'cp-small cp-dim', style: { padding: '.4rem .9rem' } }, 'Driving aids, damage, tyre wear and fuel use are in Settings, Driving aids.')))));
    }
  };
  const draw = () => { if (tab !== 'car') mid.removeAttribute('data-stage'); left.className = 'cp-col cp-scroll' + (tab === 'rules' ? '' : ' cp-board cp-pad'); if (tab === 'circuit') app.stage.showTrack(def()); else showCar(ui, car()); drawLeft(); drawMid(); };
  draw(); sheet(); const el = frame(ui, { title: 'Race', tabs: t, adjust: true, cls: 'cp-race' }, left, mid, side);
  return { el, handle: tabKeys(t) };
}
