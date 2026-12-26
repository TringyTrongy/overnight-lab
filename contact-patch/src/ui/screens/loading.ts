import type { RaceConfig } from '../../core/types';
import type { Screen, Ui } from '../types';
import { clamp01 } from '../../core/math';
import { h, slots } from '../kit/index';
import { carOr } from './common';
import { controlStrip } from './help';
const TIPS = [
  'Brake in a straight line first. Ease off the pedal as you start to turn, so the front tyres always have something to spare.',
  'Look at the exit before you reach the apex. The car follows your eyes.',
  'If the front slides wide, turning more makes it worse. Unwind a little and let the tyres bite again.',
  'If the rear steps out, look where you want to go, steer there, and do not stamp on the brake.',
  'A corner before a long straight is worth slowing down for. Speed at the exit is carried all the way down.',
  'Kerbs shorten the road but unload a tyre. Take the flat ones, avoid the tall ones while braking.',
  'A tyre grips best while slipping a little. Quiet is too slow, screaming is too fast.',
  'Weight does the work. Lifting gently puts load on the front tyres and helps the car turn.',
  'The first lap is the slowest for everybody. Cold tyres need two or three corners to wake up.',
  'Follow closely on the straight, then pull out late. In the corner the same slipstream takes grip away from your front wing.',
  'Yellow on the tyre display is a warning: smoother steering for half a lap cools a tyre faster than going slowly.',
  'Consistency first. Three laps within two tenths teach you more than one lucky one.',
];
export function tipFor(c: RaceConfig): string {
  const me = c.entries.find(e => !e.ai), car = carOr(me?.carId ?? ''), wet = (c.env.wetness ?? 0) > 0.25; const own: string[] = [];
  if (wet) own.push('In the wet, stay off the polished racing line in the corners. The rougher road beside it often grips better.', 'Painted lines and kerbs are the slipperiest things out there when it rains. Drive between them.');
  else if (car.drive === 'FWD') own.push('Front tyres pull and steer this car. Wait until the wheel is nearly straight before you use full throttle.');
  else if (car.class === 'formula' || car.class === 'proto') own.push('Wings hold you down only at speed. Fast corners want courage, slow ones want patience.', 'With this much downforce, hit the brake hard at first and ease off as the speed falls.');
  else if (!car.assistsBuiltIn.abs) own.push('This car has no ABS. If a front wheel locks, ease the brake until it turns again, then press back.');
  else if (car.frontWeight < 0.45) own.push('Most of this car sits over its rear wheels. Do not lift suddenly in the middle of a corner.');
  const all = own.length ? own : TIPS; return all[Math.floor(Math.random() * all.length)];
}
export function loadingScreen(ui: Ui): Screen & { progress(label: string, f: number): void } {
  const c = ui.session?.config, def = c ? (typeof c.track === 'string' ? ui.app.tracks.get(c.track) : c.track) : null, tiles = [0, 1, 2, 3].map(() => h('i')), step = h('p', { class: 'cp-dim', role: 'status' }, 'Getting ready'), pct = h('div'); let shown = -1;
  const progress = (label: string, f: number) => { f = clamp01(f); step.textContent = label; const n = Math.round(f * 100); if (n === shown) return; shown = n; pct.replaceChildren(slots(String(n).padStart(3, ' '), 'clamp(3rem, 7vw, 6.4rem)')); tiles.forEach((t, i) => { const k = clamp01(f * 4 - i); t.style.setProperty('--o', String(k > 0 ? 0.35 + 0.65 * k : 0)); t.style.setProperty('--c', `color-mix(in oklab, var(--cp-work) ${Math.round(k * 100)}%, var(--cp-cold))`); }); };
  const controls = controlStrip(ui) as HTMLElement & { refresh(): void }, me = c?.entries.find(e => !e.ai), el = h('section', { class: 'cp-screen cp-load', 'aria-label': 'Loading', style: { 'grid-template-rows': 'minmax(0, 1fr) auto' } }, h('div', { class: 'cp-loadmid' }, h('div', { style: { display: 'grid', gap: '1.1rem', 'justify-items': 'start' } }, h('h1', { class: 'cp-title', style: { 'font-size': 'clamp(1.6rem, 3.2vw, 3rem)' } }, def?.name ?? 'Loading'), h('p', { class: 'cp-h2 cp-dim' }, c ? `${carOr(me?.carId ?? '').name}${c.kind === 'race' ? `, ${c.laps} ${c.laps === 1 ? 'lap' : 'laps'}, ${c.entries.length} on the grid` : ', time trial'}` : ''), pct, step), h('div', { class: 'cp-heat', 'aria-hidden': 'true' }, tiles)), h('div', { class: 'cp-loadtip' }, controls, h('p', { class: 'cp-prose', style: { 'font-size': 'var(--cp-s3)' } }, c ? tipFor(c) : TIPS[0])));
  progress('Getting ready', 0); return { el, progress, update: () => controls.refresh(), handle: a => { if (a === 'back') { ui.app.quit(); ui.back(); } return true; } };
}
