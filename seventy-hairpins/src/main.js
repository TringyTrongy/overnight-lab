import { build, BENDS } from './road.js';
import { start, step, driver, AUTO } from './auto.js';
import { world } from './world.js';
import { noises } from './sound.js';
import { hands } from './hands.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), road = build(), TEN = 10;
const PLACES = ['Rain and dark', 'First light', 'Into the cloud', 'Inside the cloud', 'It gets brighter', 'Above the clouds', 'Sunrise'];
const s = { mode: 'show', leg: 5, a: null, t: 0, time: 0, tips: 0, told: 0, auto: false, orbit: 2.4, two: 0, best: {}, on: false, quiet: false, wait: 0 }; let scene = null, sound = null, W = 1, H = 1;
try { s.best = JSON.parse(localStorage.getItem('seventy-hairpins') || '{}'); } catch {}
const keep = () => { try { localStorage.setItem('seventy-hairpins', JSON.stringify(s.best)); } catch {} }, clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const first = (leg) => leg * TEN, lineAt = (leg) => (leg === 0 ? 10 : Math.round((road.bends[first(leg) - 1].to + road.bends[first(leg)].from) / 2) - 8), endAt = (leg) => (first(leg) + TEN >= BENDS ? road.n - 22 : lineAt(leg + 1));
const passed = (at) => { let n = 0; while (n < BENDS && road.bends[n].to <= at) n++; return n; };

function place(leg) { s.leg = leg; s.a = start(road, lineAt(leg)); s.time = 0; s.tips = 0; s.two = 0; s.told = first(leg); if (scene) scene.jump(); for (const b of $('legs').children) b.setAttribute('aria-pressed', Number(b.dataset.leg) === leg); $('where').textContent = PLACES[leg]; const best = s.best[leg]; $('best').textContent = best ? `Your best is ${clock(best)}.` : 'About two and a half minutes.'; }
function go(mode) { s.mode = mode; s.wait = 0; document.body.dataset.mode = mode; }
function drive(leg = s.leg) { place(leg); sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); go('drive'); s.count = 0; if (!hands.ask()) tell('Go.', { touch: 'Left thumb steers. Hold the right side to brake.', wheel: 'Any button is the horn.', pad: 'Left stick steers, triggers for gas and brake.', keys: 'Arrow keys to drive. Space for the horn.' }[hands.kind], 3.2); }
let gone = 0; function tell(a, b = '', long = 2) { $('note').innerHTML = ''; const h = document.createElement('b'); h.textContent = a; $('note').append(h, b ? ` ${b}` : ''); $('note').className = 'up'; gone = s.t + long; }
function finish() { const old = s.best[s.leg], won = !old || s.time < old; if (won && !s.auto) { s.best[s.leg] = s.time; keep(); } $('took').textContent = clock(s.time); $('how').textContent = `${s.tips ? `You tipped over ${s.tips === 1 ? 'once' : `${s.tips} times`}.` : 'You kept all three wheels.'} ${old && won ? `That’s ${(old - s.time).toFixed(1)} s off your best.` : old ? `Your best is ${clock(old)}.` : s.two > 1 ? `You spent ${s.two.toFixed(1)} s on two.` : ''}`; const next = s.leg + 1; $('next').hidden = next > 6; $('next').textContent = `Bends ${first(next) + 1} to ${first(next) + TEN}`; $('top').textContent = next > 6 ? 'You’re at the top.' : `Bend ${first(next)} of ${BENDS}`; go('done'); }

for (let i = 0; i < 7; i++) $('legs').insertAdjacentHTML('beforeend', `<button type="button" data-leg="${i}">${first(i) + 1}</button>`);
$('legs').onclick = (e) => { const b = e.target.closest('button'); if (b) place(Number(b.dataset.leg)); };
$('go').onclick = () => drive(); $('again').onclick = () => drive(); $('next').onclick = () => drive(s.leg + 1); $('menu').onclick = $('quit').onclick = () => { go('show'); place(s.leg); };
$('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
hands.start({ horn: () => { if (s.mode === 'drive') sound?.horn(); }, stop: () => { if (s.mode === 'drive') $('quit').click(); }, up: () => { if (s.mode === 'show') drive(); }, enter: () => { if (s.mode === 'show') drive(); else if (s.mode === 'done') ($('next').hidden ? $('again') : $('next')).click(); }, tell });

const BEAT = 1 / 120; let spare = 0;
function tick(dt, paint = true) {
  s.t += dt; const a = s.a; if (gone && s.t > gone) { $('note').className = ''; gone = 0; }
  const wetness = 1 - Math.max(0, Math.min(1, (a.y / road.top - 0.3) / 0.22)), grip = 0.86 - wetness * 0.12;
  if (s.mode === 'drive') {
    const h = s.auto ? driver(a, road, { brave: s.auto, grip }) : hands.read(dt, a); a.stopping = h.stop > 0.05; spare += dt; while (spare >= BEAT) { spare -= BEAT; step(a, road, h, BEAT, { grip, help: 0.8 }); if (a.hit > 1.2 && s.t - (s.bang || -9) > 0.35) { sound?.thud(a.hit); s.bang = s.t; hands.shake(0.4); } }
    if (s.time > 0 || a.v > 0.3) s.time += dt; if (Math.abs(a.lean) > 0.08 && !a.over) { s.two += dt; if (Math.abs(a.lean) > 0.2 && s.t > (s.warned || 0)) { tell('Two wheels!', 'Ease off the steering.', 1); s.warned = s.t + 6; } }
    if (a.over) { if (!s.wait) { s.wait = 1.9; s.tips++; sound?.thud(5); tell('Tipped over.', 'Everyone out, push it back up.', 1.9); hands.shake(1); } s.wait -= dt; if (s.wait <= 0) { const b = start(road, Math.max(4, a.at - 6)); Object.assign(a, b); s.wait = 0; scene?.jump(); } }
    const n = passed(a.at); if (n > s.told) { s.told = n; if (n % TEN && n < first(s.leg) + TEN) { $('count').classList.remove('pop'); void $('count').offsetWidth; $('count').classList.add('pop'); } } $('count').textContent = s.told; $('speed').textContent = Math.round(Math.abs(a.v) * 3.6); $('time').textContent = clock(s.time); if (a.at >= endAt(s.leg)) finish();
  } else if (s.mode === 'done') { a.stopping = true; step(a, road, { stop: 1, turn: driver(a, road).turn }, Math.min(dt, 0.03), { grip }); s.orbit += dt * 0.25; } else s.orbit += dt * 0.12;
  sound?.set({ v: Math.abs(a.v), go: s.mode === 'drive' && !a.over && !a.stopping ? 1 : 0, slip: a.slip + (Math.abs(a.lean) > 0.05 ? 1.5 : 0), wet: wetness, on: s.mode === 'drive' });
  if (paint && scene) scene.draw(a, dt, s.t, { bends: s.mode === 'drive' ? s.told : passed(a.at), mode: a.over ? 'tip' : s.mode === 'drive' ? 'drive' : 'show', orbit: a.face + s.orbit });
}
let sharp = 2; function size() { W = innerWidth; H = innerHeight; scene?.size(W, H, Math.min(sharp, devicePixelRatio || 1)); }
place(5); await document.fonts.load('40px Bungee').catch(() => 0); await document.fonts.load('40px Tamil', 'வ').catch(() => 0);
try { scene = world($('stage'), road); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, road, tick, drive, place, go, scene, driver, hands, start };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { slow += ((n - was > 30) - slow) * 0.02; if (slow > 0.6 && sharp > 1 && s.t > 4) { sharp = 1; slow = 0; size(); } tick(Math.min(0.1, (n - was) / 1000)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
