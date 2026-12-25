import { road, drive, height, LONG, BASE } from './road.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), put = (id, x) => { if ($(id).textContent !== x) $(id).textContent = x; };
const s = { mode: 'show', t: 0, v: 40, now: 40 / 3.6, step: 0, quiet: false, buses: 0, ride: 0, air: 0, tall: 0, since: 0 }; let scene = null, sound = null;
// The road, a fast invisible bus that stands in for all the others, and the two axles of the one you can see.
const axle = (x) => Object.assign(road(7), { h: s.r.h, x }); function fresh(ready) { s.r = road(7); s.ghost = s.r; if (ready) { const v = 40 / 3.6; while (s.r.passes < 420) drive(s.r, v, 0.05); } s.f = axle(BASE + 1); s.k = axle(1); s.buses = 0; s.ride = s.air = 0; s.tall = height(s.r) * 1000; }
function go(mode) { s.mode = mode; document.body.dataset.mode = mode; }
const say = (a, b = '') => { const h = `<span><b>${a}</b> ${b}</span>`; if (s.said !== h) { s.said = h; $('note').innerHTML = h; } };
function set(v) { s.v = clamp(Math.round(v), 5, 100); $('v').value = s.v; put('kmh', String(s.v)); }
function start() { sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); fresh(); s.step = 1; s.since = 0; s.best = 0; set(40); s.now = s.v / 3.6; go('drive'); scene?.jump(); }
// How many buses go by each second, besides yours. Slower while you're trying speeds out, so the road doesn't change under you.
const traffic = () => (s.mode === 'show' ? 0 : s.step === 2 ? 1 : 18);
function coach(dt) {
  s.since += dt; const slow = s.v <= 15, tall = s.tall, v = s.v;
  if (s.step === 1) {
    if (tall > 37 && v > 15) { s.step = 2; s.since = 0; s.best = Math.max(s.ride, 1); sound?.good(); } else if (slow) say('Too slow for bumps.', 'The dirt settles faster than the wheels can dig it up. Speed up a bit.'); else if (tall < 3) say('A fresh dirt road.', `It’s flat. Keep it at ${v} and watch the edge.`); else if (tall < 11) say('Look at the edge.', 'You haven’t braked or swerved. The bumps are growing by themselves.'); else say('Every wheel bounces a little,', 'and comes down harder in the dips. That digs them deeper for the next one.'); }
  if (s.step === 2) {
    s.best = Math.max(s.best, s.ride); if (v >= 68 && s.ride < s.best * 0.75 && s.since > 1.5) { s.skim = (s.skim || 0) + dt; say('Smoother, isn’t it?', s.air > 0.06 ? `The wheels are skipping across the tops. ${Math.round(s.air * 100)}% of the time they’re in the air, where they can’t steer or brake.` : 'The wheels are skipping across the tops, so they barely grip.'); if (s.skim > 8) { s.step = 3; s.since = 0; s.skim = 0; } }
    else { s.skim = 0; if (v < 30) say('Slow feels better too.', 'Now try going fast.'); else say('That’s called washboard.', `You made it, with ${Math.round(s.buses / 50) * 50} other buses. Is there a faster speed that shakes less?`); } }
  if (s.step === 3) say('Now get rid of the bumps.', slow && s.since > 4 ? 'Slowing down stops the digging, but it hardly fills them in. It takes a machine. Scrape the road flat.' : 'Try slowing down. If that doesn’t do it, scrape the road flat.');
  if (s.step === 4) { if (tall > 6) { s.held = 0; say('They’re back already.', 'Scrape it again, and find a speed where it stays flat.'); } else if (slow) { s.held = (s.held || 0) + dt; say('This works.', `${Math.floor(s.buses)} buses, and it’s still flat.`); if (s.held > 9) { s.step = 5; s.since = 0; sound?.good(); } } else say('Flat again.', 'Can you find a speed that keeps it that way?'); }
  if (s.step === 5) { if (slow) say('Up to about 15 km/h, the road stays flat.', 'Nobody wants to drive it that slowly. So it gets scraped, and the bumps come back.'); else if (tall > 20) say(`At ${v} km/h,`, `the bumps settle about ${far(v)} apart. The faster the traffic, the further apart they get.`); else say('It’s your road now.', 'Try any speed.'); }
}
const far = (v) => (v < 25 ? '70 cm' : v < 35 ? '1.1 metres' : v < 50 ? '1.5 metres' : v < 70 ? '2 metres' : '3 metres');
const FEEL = [[0.35, 'None'], [1.2, 'A little'], [2.6, 'Rough'], [4.4, 'Bad'], [99, 'Awful']];
function tick(real, paint = true) {
  s.t += real; const dt = Math.min(real, 0.1), want = (s.mode === 'show' ? 38 : s.v) / 3.6; s.now += clamp(want - s.now, -14 * dt, 9 * dt);
  // The rest of the traffic: whole passes at the speed you've chosen, as many as fit.
  let n = traffic() * dt + (s.owed || 0); while (n >= 1 / 24) { drive(s.ghost, want, LONG / 24 / want); n -= 1 / 24; } s.owed = n; s.buses = s.r.passes; if (s.mode === 'drive') s.tall += (height(s.r) * 1000 - s.tall) * (1 - Math.exp(-dt * 6));
  for (const w of [s.f, s.k]) { w.h = s.r.h; const a0 = w.air, s0 = w.seen, k0 = w.shake; let F0 = w.F ?? 1, hit = 0, left = dt; while (left > 1e-6) { const h = Math.min(left, 1 / 240); drive(w, s.now, h, 0); if (F0 <= 0 && w.F > 0) hit = 1; hit = Math.max(hit, 0); w.top = Math.max((w.top || 0) * 0.995, w.F); F0 = w.F; left -= h; } if (dt) { const k = 1 - Math.exp(-dt * 1.1); s.ride += (Math.sqrt((w.shake - k0) / dt) - s.ride) * k; s.air += ((w.air - a0) / Math.max(1e-6, w.seen - s0) - s.air) * k; } if (sound && s.mode === 'drive' && s.t - (w.beat || 0) > 0.07) { const j = w.F / 29600 - 1; if (hit || j > 0.55) { w.beat = s.t; sound.knock(clamp(hit ? 0.75 : j * 0.4)); } } }
  if (s.mode === 'drive') { coach(dt); $('fresh').className = s.step === 3 || (s.step === 4 && s.tall > 6) ? 'want' : ''; put('many', String(Math.floor(s.buses))); put('tall', `${s.tall < 2.5 ? 0 : Math.round(s.tall)} mm`); const f = FEEL.findIndex((q) => s.ride < q[0]); put('shake', FEEL[f][1]); $('shake').className = f > 2 ? 'hot' : f === 0 ? 'good' : ''; put('air', `${Math.round(s.air * 100)}%`); $('air').className = s.air > 0.08 ? 'hot' : ''; if (sound && scene?.goat > 0.03 && s.t - (s.baa || 0) > 3.4) { s.baa = s.t; sound.bleat(); } }
  sound?.set({ v: s.mode === 'drive' ? s.now : 0 });
  if (s.mode === 'show' && letters.length && !calm) letters.forEach((l, i) => { const a = s.t * 8 - i * 0.95; l.style.transform = `translateY(${(Math.sin(a) * 7).toFixed(1)}%) rotate(${(Math.cos(a) * 3).toFixed(1)}deg)`; });
  if (paint && scene) { const tall = innerHeight > innerWidth, low = innerHeight < 521; scene.draw(s.r, s.f, s.k, dt, s.t, s.now, { rise: tall ? -0.16 : low ? -0.15 : -0.13 }); }
}
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; $('card').querySelector('h1').innerHTML = [['Nobody', 'Built'], ['These', 'Bumps']].map((l) => `<em aria-hidden="true">${l.map((w) => [...w].map((c) => `<span>${c}</span>`).join('')).join('<i></i>')}</em>`).join('<i></i>'); const letters = [...document.querySelectorAll('h1 span')];

$('go').onclick = start; $('v').oninput = () => set(+$('v').value); $('fresh').onclick = () => { fresh(); sound?.scrape(); s.step = s.step === 3 ? 4 : s.step === 2 ? 1 : s.step; s.since = s.held = 0; }; $('quit').onclick = () => { fresh(true); go('show'); scene?.jump(); }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if (s.mode === 'show') { if (e.key === 'Enter' && !b) start(); return; } const by = { ArrowRight: 2, ArrowUp: 2, ArrowLeft: -2, ArrowDown: -2 }[e.key]; if (by) { e.preventDefault(); set(s.v + by); } else if (e.key === 'Escape') $('quit').click(); });
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await Promise.all(['40px Dela', '700 20px Rubik'].map((f) => document.fonts.load(f))).catch(() => 0); fresh(true); try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, tick, start, set, fresh, go, scene, noises, road, drive, height };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { const gap = (n - was) / 1000; if (gap < 0.5) slow += ((gap > 0.03) - slow) * (1 - Math.exp(-gap * 1.2)); if (slow > 0.6 && sharp > 0.7 && s.t > 1) { sharp = sharp > 1.4 ? 1.3 : sharp > 1 ? 1 : 0.7; slow = 0; size(); } tick(Math.min(0.1, gap)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
