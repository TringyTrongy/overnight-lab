import type { Screen, Ui } from '../types';
import { focusFirst, h, patches, plate, range, row, slots, swatches, textField, type Child } from '../kit/index';
import { showCar, carOr } from './common';
import { AID_LEVELS, type AidLevel } from './aids';
import { defaultRaceForm, keep } from './forms';
import { refreshKeys } from './frame';
import { welcomed } from './prefs';
import { startTrial } from './timetrial';
type Dev = 'keyboard' | 'gamepad' | 'wheel';
/** What suits each way of driving: a stick or key needs to see the car from outside, a wheel is best from the seat. */
export const deviceDefaults = (dev: Dev, level: AidLevel): { camera: 'chase' | 'cockpit'; steerHelp: number } => ({ camera: dev === 'wheel' ? 'cockpit' : 'chase', steerHelp: Math.max(AID_LEVELS.find(x => x.id === level)!.set.steerHelp, dev === 'keyboard' && level !== 'none' ? 0.25 : 0) });
/** Where road signs are in miles: the United States and its territories, the United Kingdom and islands around it, Liberia and part of the Caribbean. */
const MILES = new Set('US GB PR VI GU AS MP GG JE IM GI LR AG AI BS DM FK GD KN KY LC MS SH TC VC VG WS'.split(' '));
const US_ZONE = /^(US\/|Pacific\/Honolulu|America\/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Menominee|Puerto_Rico|Indiana\/|Kentucky\/|North_Dakota\/|Indianapolis|Louisville))/;
/** Miles where road signs are in miles, kilometres everywhere else. Browsers all over the world are set to "en-US" because it came with them, so that one counts only together with a clock in the United States. */
export function homeUnits(lang: string, zone = 'America/New_York'): 'kmh' | 'mph' {
  const m = /^[a-z]{2,3}(?:-[a-z]{4})?-([a-z]{2})\b/i.exec(lang), region = m?.[1].toUpperCase(); if (!region || !MILES.has(region)) return 'kmh'; return region !== 'US' || US_ZONE.test(zone) ? 'mph' : 'kmh';
}
const hereZone = (): string => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
/** Keys and a thumbstick are quick and coarse, and catching a slide with them takes practice: full help. A wheel gives the hands enough to work with. */
export const proposedLevel = (dev: Dev): AidLevel => (dev === 'wheel' ? 'some' : 'full');
export function firstRunScreen(ui: Ui): Screen {
  const { app } = ui, p = { name: '', number: 27, paint: '#a9afb2' }; let at = 0, dev: Dev = app.input.lastUsed, level: AidLevel = proposedLevel(dev), seen = ''; const body = h('div', { style: { display: 'grid', gap: '1.1rem' } }), err = h('p', { class: 'cp-error', role: 'alert' });
  const el = h('section', { class: 'cp-screen cp-first cp-beside', 'aria-label': 'Welcome', style: { 'grid-template-rows': 'none' } }, h('div', { class: 'cp-board cp-firstcard' }, h('h1', { class: 'cp-word', style: { padding: '0' } }, patches('1.5rem'), h('span', null, 'Contact Patch')), body), h('div', { class: 'cp-besidestage', 'data-stage': '' }));
  const touchOnly = () => matchMedia('(pointer: coarse)').matches && !app.input.devices.some(d => d.connected && d.kind !== 'keyboard');
  const has = (k: Dev) => app.input.devices.find(d => d.connected && d.kind === k), num = h('div'), show = () => num.replaceChildren(slots(String(p.number).padStart(2, ' '), '3.4rem'));
  const nav = (label: string, next: () => void) => h('div', { class: 'cp-actions' }, plate(label, next, { key: 'next', first: at > 0 }), at ? plate('Back', () => { at--; draw(); }, { quiet: true }) : null);
  const step = (title: string, text: string, ...c: Child[]) => { body.replaceChildren(h('div', null, h('p', { class: 'cp-small cp-dim' }, `Step ${at + 1} of 3`), h('h2', { class: 'cp-title' }, title), h('p', { class: 'cp-dim cp-prose', style: { 'margin-top': '.3rem' } }, text))); for (const x of c) if (x) body.append(x as Node); refreshKeys(ui, el); if (el.isConnected) focusFirst(el); };
  const store = () => { const l = AID_LEVELS.find(x => x.id === level)!, d = deviceDefaults(dev, level); app.settings.patch({ player: { ...p, name: p.name.trim() }, assists: { ...l.set, steerHelp: d.steerHelp }, display: { defaultCamera: d.camera, units: homeUnits(navigator.language ?? '', hereZone()) } }); welcomed(); app.uiSound('confirm'); };
  const finish = () => { store(); ui.home('title'); }, first = app.tracks.builtIn()[0] ?? app.tracks.all()[0], car = carOr('');
  /** Straight to an empty circuit in an easy car: no opponents, no menus. */
  const drive = () => { store(); keep('race', defaultRaceForm(first.id, car.id)); ui.home('title'); startTrial(ui, { track: first.id, car: car.id, ghost: 'best', setup: null, time: 14, weather: 'clear' }); };
  const drawDev = () => { const r = (id: Dev, title: string, sub: string) => row({ title, sub, key: 'd-' + id, selected: dev === id, onSelect: () => { dev = id; level = proposedLevel(id); draw(); } }), g = has('gamepad'), w = has('wheel');
    step('How will you drive?', 'All three work, and you can switch at any time. This sets the starting point.', h('div', { class: 'cp-list' }, r('keyboard', 'Keyboard', 'Steering is smoothed so that taps feel natural'), r('gamepad', 'Gamepad', g ? `Found: ${g.name}` : 'Plug one in and press any button on it'), r('wheel', 'Steering wheel', w ? `Found: ${w.name}. If the pedals act oddly, calibrate it in Settings, Wheel` : 'Plug one in, then press a button on the wheel')), touchOnly() ? h('p', { class: 'cp-warn' }, 'There are no touch controls. To drive on a phone or tablet, connect a gamepad over Bluetooth.') : null, nav('Continue', () => { at = 2; draw(); })); };
  const draw = () => {
    err.textContent = '';
    if (at === 0) { show(); const f = textField({ label: 'Name on the board', value: p.name, max: 24, first: true, placeholder: 'For example Mira Okonkwo', onChange: v => { p.name = v; err.textContent = ''; }, onEnter: () => next0() }); const next0 = () => { if (!p.name.trim()) { err.textContent = 'Type a name first. It appears on the timing board.'; app.uiSound('error'); focusFirst(el); return; } at = 1; draw(); };
      step('Who is driving?', 'This goes on your car, the timing board and your ghosts. It stays on this computer.', h('div', { style: { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr) auto', gap: '1.2rem', 'align-items': 'end' } }, f, num), err, range({ label: 'Race number', min: 1, max: 99, step: 1, value: p.number, onChange: v => { p.number = v; show(); } }), h('div', { class: 'cp-labelled' }, h('span', null, 'Paint'), swatches(p.paint, c => { p.paint = c; app.stage.showCar(carOr('').id, c, p.number); })), nav('Continue', next0)); }
    else if (at === 1) drawDev();
    else step('How much help do you want?', 'The physics is the same for everyone. Aids only change what the car does on your behalf.', h('div', { class: 'cp-list' }, AID_LEVELS.map(l => row({ title: l.label, sub: l.help, key: 'a-' + l.id, selected: level === l.id, onSelect: () => { level = l.id; draw(); } }))), h('div', { class: 'cp-actions' }, plate('Drive now', drive, { key: 'drive', first: true }), plate('Go to the menus', finish, { key: 'next' }), plate('Back', () => { at--; draw(); }, { quiet: true })), h('p', { class: 'cp-small cp-dim' }, `Drive now puts you alone on ${first.name} in the ${car.name}, an easy place to start. All of this can be changed later in Settings.`));
  };
  draw(); showCar(ui, carOr(''), p.paint);
  return { el, update() { const k = app.input.devices.filter(d => d.connected).map(d => d.id).join(); if (at === 1 && k !== seen) { const first = seen === ''; seen = k; if (!first) drawDev(); } if (at !== 1) seen = k; }, handle: a => { if (a !== 'back') return false; if (at) { at--; draw(); } return true; } };
}
