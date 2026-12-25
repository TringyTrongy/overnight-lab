import { ride, step, ahead, helper, HALF, SAFE } from './ride.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), put = (id, x) => { if ($(id).textContent !== x) $(id).textContent = x; };
const s = { mode: 'show', t: 0, r: ride(), hold: 0, n: 0, best: 0, lock: false, quiet: false, over: 0, gone: 0, told: 0 }; let scene = null, sound = null;
try { s.best = +localStorage.getItem('milkman-best') || 0; } catch { /* no storage, no best */ }
function go(mode) { s.mode = mode; document.body.dataset.mode = mode; document.body.classList.toggle('locked', s.lock); }
function begin(lock = false) { s.lock = lock; s.n += 1; s.r = ride({ seed: s.n + 1, lock }); s.owed = s.hold = s.over = s.told = 0; s.helped = 0; for (const b of ['left', 'right']) $(b).className = ''; scene?.jump(); }
function start(lock) { sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); begin(lock === true); go('ride'); put('m', '0'); sound?.bell(); if (s.lock) say('The handlebars can’t turn now.', 'Same bicycle, same speed. Watch.', 9); else say('The dots show where it’s heading.', 'Hold left or right to blow on it.', 6); }
function say(a, b = '', long = 4) { $('note').innerHTML = `<b>${a}</b> ${b}`; $('note').className = 'up'; s.gone = s.t + long; }
const blow = (w) => { if (s.mode !== 'ride' || s.lock) return; if (w && w !== s.hold) s.helped += 1; s.hold = w; $('left').className = w < 0 ? 'on' : ''; $('right').className = w > 0 ? 'on' : ''; };
function finish() {
  const r = s.r, m = Math.floor(r.s), top = !s.lock && m > s.best; if (top) { s.best = m; try { localStorage.setItem('milkman-best', String(m)); } catch { /* fine */ } } go('end'); $('note').className = '';
  if (s.lock) { put('sum', `${r.t.toFixed(0)} seconds`); put('how', 'Same speed, same spinning wheels, and it still went over. When a bicycle starts to fall, it turns its handlebars into the fall, and that brings the wheels back underneath it. This one couldn’t.'); put('lock', 'Lock them again'); }
  else { put('sum', `${m} metres`); const how = r.why === 'field' ? 'It ended up in the rice.' : r.v < SAFE[0] ? 'It got too slow, wobbled and fell over.' : 'It went over.'; put('how', `${how} ${top && s.n > 1 ? 'That’s your best yet. ' : s.best > m ? `Your best is ${s.best}. ` : ''}Nobody was holding it up. It balanced by itself, by turning its own handlebars.`); put('lock', 'Lock the handlebars'); }
}
const MOOD = (v) => (v < SAFE[0] ? 'Too slow. It’s wobbling.' : v > SAFE[1] ? 'A bit fast. It’s slow to straighten up.' : 'Balancing by itself');
function tick(real, paint = true) {
  s.t += real; const dt = Math.min(real, 0.1), r = s.r; if (s.gone && s.t > s.gone) { s.gone = 0; $('note').className = ''; }
  if (s.mode === 'show' && (s.think = (s.think || 0) - dt) <= 0) { s.think = 0.12; s.hold = helper(r); } const w = s.mode === 'end' ? 0 : s.hold; s.owed = (s.owed || 0) + dt; while (s.owed >= 1 / 240) { step(r, w); s.owed -= 1 / 240; }
  if (r.down !== null) { if (!s.over) { if (s.mode === 'ride') { if (r.why === 'field') sound?.splash(sound.ctx.currentTime + 0.25); else sound?.crash(); } } s.over += dt; if (s.mode === 'ride') { blow(0); if (s.over > 1.9) finish(); } else if (s.mode === 'show' && s.over > 3) { s.n = 0; begin(); s.n = 0; } }
  const P = r.down === null && !s.lock ? ahead(r, 0, 0, 2.6, 0.2).points.slice(1) : [];
  if (s.mode === 'ride') { put('m', String(Math.floor(r.s))); const v = r.v * 3.6; put('kmh', `${v.toFixed(0)} km/h`); $('pin').style.left = `${clamp((v - 11) / 13) * 100}%`; const off = r.v < SAFE[0] || r.v > SAFE[1]; $('pace').className = off || s.lock ? 'off' : ''; put('feel', s.lock ? 'Handlebars locked' : MOOD(r.v)); if (!s.lock && r.down === null && !s.gone) { if (s.told === 0 && s.helped && r.s > 45) { s.told = 1; say('See the handlebars?', 'They turn into every lean. That’s what keeps it up.', 5); } else if (s.told === 1 && r.v < SAFE[0] - 0.12) { s.told = 2; say('Under 16 km/h it can’t quite catch itself.', 'Blow gently until the path gets steeper.', 5); } } }
  sound?.set({ blow: s.mode === 'ride' ? r.blow : 0, v: s.mode !== 'show' ? (r.down === null ? r.v : Math.max(0, r.v - s.over * 5)) : 0, wobble: s.mode === 'ride' && r.down === null ? Math.abs(r.pp) + Math.abs(r.dd) * 0.35 : 0 });
  if (paint && scene) { const tall = innerHeight > innerWidth, side = s.mode !== 'ride'; scene.draw(r, dt, s.t, { points: P, side: side && !tall ? 0.95 : undefined, off: side && !tall ? 0.2 : undefined, shift: side && !tall ? 0.17 : 0, rise: tall ? (side ? -0.2 : -0.04) : 0 }); }
}

$('safe').style.left = `${((SAFE[0] * 3.6 - 11) / 13) * 100}%`; $('safe').style.width = `${(((SAFE[1] - SAFE[0]) * 3.6) / 13) * 100}%`;
$('go').onclick = () => start(); $('again').onclick = () => start(); $('lock').onclick = () => start(true); $('quit').onclick = () => { s.n = 0; begin(); go('show'); $('note').className = ''; }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
for (const [id, w] of [['left', -1], ['right', 1]]) { const b = $(id); b.onpointerdown = (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* a made-up press */ } blow(w); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => { if (s.hold === w) blow(0); }; b.oncontextmenu = (e) => e.preventDefault(); }
const KEYS = { ArrowLeft: -1, a: -1, A: -1, ArrowRight: 1, d: 1, D: 1 }; addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const w = KEYS[e.key]; if (w && s.mode === 'ride') { e.preventDefault(); if (!e.repeat) blow(w); return; } if (e.repeat) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if (e.key === 'Enter' && !b && s.mode !== 'ride') start(); if (e.key === 'Escape' && s.mode !== 'show') $('quit').click(); }); addEventListener('keyup', (e) => { const w = KEYS[e.key]; if (w && s.hold === w && s.mode === 'ride') blow(0); }); addEventListener('blur', () => blow(0));
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await Promise.all(['40px Yatra', '700 20px Hind'].map((f) => document.fonts.load(f))).catch(() => 0); begin(); s.n = 0; try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, tick, start, begin, blow, go, scene, noises, ride, step, ahead, helper, HALF };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { const gap = (n - was) / 1000; if (gap < 0.5) slow += ((gap > 0.03) - slow) * (1 - Math.exp(-gap * 1.2)); if (slow > 0.6 && sharp > 0.7 && s.t > 1) { sharp = sharp > 1.4 ? 1.3 : sharp > 1 ? 1 : 0.7; slow = 0; size(); } tick(Math.min(0.1, gap)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
