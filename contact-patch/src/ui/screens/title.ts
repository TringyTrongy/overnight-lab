import type { Screen, ScreenId, Ui } from '../types';
import { h, lapTime, patches, plate, plural, powerToWeight, slots, num } from '../kit/index';
import { carOr, driverDialog, showCar, trackOr } from './common';
import { defaultRaceForm, known, recall, weatherById, type RaceForm } from './forms';

interface Item { id: ScreenId; label: string; note: string; read: () => { over: string; big?: string; word?: string; text: string } }
export function titleScreen(ui: Ui): Screen {
  const { app } = ui, tracks = app.tracks.all(), form: RaceForm = recall('race', defaultRaceForm(tracks[0]?.id ?? '', carOr('').id)), car = carOr(form.car), trk = trackOr(ui, form.track);
  const items: Item[] = [
    { id: 'race', label: 'Race', note: 'Pick a circuit, a car and the opposition', read: () => ({ over: `${trk.name}, ${car.name}`, big: String(form.laps), word: form.laps === 1 ? 'lap' : 'laps', text: `${form.opponents ? plural(form.opponents, 'rival') : 'No rivals'}, ${weatherById(form.weather).label.toLowerCase()}.${known('race') ? ' As you left it last time.' : ''}` }) },
    { id: 'timetrial', label: 'Time trial', note: 'You, the clock and a ghost', read: () => { const b = app.laps.best(trk.id, car.id) ?? app.laps.best(trk.id); return b ? { over: `Best at ${trk.name}`, big: lapTime(b.time), text: `${b.driver} in the ${carOr(b.carId).name}. The ghost will be waiting.` } : { over: trk.name, big: lapTime(null), text: 'No lap set here yet. The first clean one becomes your ghost.' }; } },
    { id: 'career', label: 'Career', note: 'Club cups to the top formula', read: () => { const c = app.career.state; if (!c.started) return { over: 'Not started', text: 'One small car, a little money and a season of club racing.' }; const q = app.career.seasons().find(x => x.id === c.season); if (!q) return { over: c.driver, big: num(c.credits), word: 'credits', text: 'In the bank. Choose the next championship.' }; const p = app.career.table().findIndex(r => r.human) + 1; return { over: q.name, big: p ? `P${p}` : '-', text: `Round ${Math.min(c.round + 1, q.rounds.length)} of ${q.rounds.length} is next, at ${app.tracks.get(q.rounds[c.round]?.trackId ?? '')?.name ?? 'a new circuit'}.` }; } },
    { id: 'garage', label: 'Garage', note: 'Tyres, springs, wings, gearing', read: () => ({ over: `${car.maker} ${car.name}`, big: `${Math.round(powerToWeight(car))}`, word: 'W/kg', text: 'Every setting shows what it does, in real units.' }) },
    { id: 'editor', label: 'Track editor', note: 'Draw a road and drive it', read: () => { const n = app.tracks.user().length; return { over: 'Your circuits', big: String(n), word: 'drawn', text: n ? app.tracks.user().map(t => t.name).slice(0, 3).join(', ') + '.' : 'Nothing drawn yet. Start from a blank field or a copy of a built-in circuit.' }; } },
    { id: 'laps', label: 'Laps and replays', note: 'Telemetry, ghosts, last session', read: () => { const n = app.laps.list().length; return { over: 'In this browser', big: String(n), word: n === 1 ? 'lap' : 'laps', text: n ? 'Compare any two corner by corner.' : 'Laps you finish are kept here with their telemetry.' }; } },
    { id: 'settings', label: 'Settings', note: 'Graphics, controls, sound', read: () => { const d = app.input.devices.filter(x => x.connected && x.kind !== 'keyboard').map(x => x.name); return { over: 'Connected', text: d.length ? d.join(', ') + '.' : 'Keyboard only. Plug in a pad or wheel and press any button on it.' }; } },
  ];
  const read = h('div', { class: 'cp-readout', 'aria-live': 'polite' }); let shown = '';
  const show = (i: Item) => { if (shown === i.id) return; shown = i.id; const r = i.read(); read.replaceChildren(h('p', { class: 'cp-h2' }, r.over), ...(r.big ? [h('div', { class: 'cp-withword' }, slots(r.big, 'clamp(3rem, 5.4vw, 5.6rem)'), r.word ? h('span', null, r.word) : null)] : []), h('p', { class: 'cp-dim cp-prose' }, r.text)); };
  const rows = items.map((i, n) => h('button', { type: 'button', class: 'cp-menu cp-f', 'data-key': i.id, 'data-first': n === 0, onfocus: () => show(i), onpointerenter: () => show(i), onclick: () => ui.go(i.id) }, h('b', null, i.label), h('small', null, i.note)));
  const driver = h('div', { class: 'cp-driver' }); const drawDriver = () => { const p = app.settings.value.player; driver.replaceChildren(slots(String(p.number), '1.9rem'), h('span', { style: { 'min-width': '0' } }, h('b', { class: 'cp-h3 cp-clip', style: { display: 'block' } }, p.name)), plate('Edit driver', () => driverDialog(ui, () => { drawDriver(); showCar(ui, car); }), { quiet: true })); };
  drawDriver(); showCar(ui, car); show(items[0]);
  const el = h('section', { class: 'cp-screen cp-home', 'aria-label': 'Contact Patch' }, h('div', { class: 'cp-main' }, h('nav', { class: 'cp-homeboard cp-board' }, h('h1', { class: 'cp-word' }, patches('1.5rem'), h('span', null, 'Contact Patch')), h('div', { class: 'cp-menus' }, rows), driver), h('div', { class: 'cp-homestage', 'data-stage': '' }, read))) as HTMLElement;
  return { el };
}
