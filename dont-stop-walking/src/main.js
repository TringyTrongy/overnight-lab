import { street, step, WIDE, HALF } from './street.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step');
export const ROADS = [16, 28, 40, 52, 65, 78]; // vehicles a minute, each way
const NAMES = { scooter: 'scooter', auto: 'auto', car: 'car', bus: 'bus', cycle: 'bicycle' }, YELLS = { horn: ['Dei!', 'Anna!', 'Paathu!', 'Hello!'], brake: ['Paathu po!', 'Yov!', 'Dei dei dei!', 'Aiyo!'] };
const s = { mode: 'show', t: 0, road: 0, st: street(4, 46), held: false, auto: null, quiet: false, best: 0, time: 0, brakes: 0, bumps: 0, phase: 'walk', until: 0, seed: 40, said: -9 }; let scene = null, sound = null, spare = 0, shouts = [], foot = 0;
try { s.best = Number(localStorage.getItem('dont-stop-walking')) || 0; } catch {}
const clock = (t) => (t < 60 ? `${t.toFixed(1)}` : `${Math.floor(t / 60)}:${(t % 60).toFixed(0).padStart(2, '0')}`), many = (n, a, b) => (n === 1 ? `1 ${a}` : `${n} ${b}`), put = (id, x) => { if ($(id).textContent !== x) $(id).textContent = x; };

function go(mode) { s.mode = mode; document.body.dataset.mode = mode; }
function lay(road) { s.road = road; s.seed++; s.st = street(s.seed, ROADS[road]); s.phase = 'walk'; s.steady = true; s.moved = false; s.began = 0; spare = 0; scene?.dress(road + 2); scene?.wipe(); scene?.jump(); clear(); put('which', `Road ${road + 1} of ${ROADS.length}`); }
function play() { s.time = s.brakes = s.bumps = 0; s.held = false; lay(0); go('play'); sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); say('Hold to walk. Let go to stop.', 'They’re steering for where you’ll be, so keep going.', 8); }
let gone = 0; function say(a, b = '', long = 3) { $('note').innerHTML = ''; const h = document.createElement('b'); h.textContent = a; $('note').append(h, b ? ` ${b}` : ''); $('note').className = 'up'; gone = s.t + long; s.said = s.t; }
const hush = () => { $('note').className = ''; gone = 0; };
const clear = () => { $('shouts').innerHTML = ''; shouts = []; };
function shout(kind, m) { if (shouts.length > 3 || shouts.some((q) => q.m === m)) return; const el = document.createElement('span'); el.textContent = YELLS[kind][Math.floor(m.tone * 997) % 4]; if (kind === 'brake') el.className = 'bad'; el.style.opacity = 0; $('shouts').append(el); shouts.push({ el, m, end: s.t + 1.3 }); }
function finish() {
  const won = !s.best || s.time < s.best; if (won) { if (!s.auto) { s.best = s.time; try { localStorage.setItem('dont-stop-walking', s.time); } catch {} } } $('sum').textContent = 'You’re across';
  $('how').textContent = `Six roads in ${clock(s.time)}${s.time < 60 ? ' seconds' : ''}. ${s.brakes ? `${many(s.brakes, 'driver', 'drivers')} had to brake hard` : 'Nobody had to brake hard'}${s.bumps ? `, and you got bumped ${s.bumps === 1 ? 'once' : s.bumps === 2 ? 'twice' : `${s.bumps} times`}` : ''}. ${s.bumps > 1 || s.brakes > 4 ? 'Next time, wait for the buses, then don’t stop.' : won ? 'That’s your best yet.' : `Your best is ${clock(s.best)}.`}`; go('done'); hush(); clear();
}

const BEAT = 1 / 60;
function tick(real, paint = true) {
  s.t += real; if (gone && s.t > gone) hush(); const dt = Math.min(real, 0.1), st = s.st, y = st.you; spare += dt;
  if (s.phase === 'bumped') { spare = 0; if (s.t > s.until) { lay(s.road); say('Back to the kerb.', s.bumps === 1 ? 'Wait for the big ones, then go and keep going.' : 'Once you’re walking, they’re planning round it.', 4); } }
  else while (spare >= BEAT) {
    spare -= BEAT; y.go = s.mode === 'play' && s.phase === 'walk' ? (s.auto ? s.auto(st) : s.held) : s.phase === 'over' ? y.c < WIDE + 1.5 : false; if (y.go) s.moved = true; else if (s.moved && y.c > 0.3 && y.c < WIDE - 0.3) s.steady = false; step(st, BEAT);
    for (const [what, m] of st.news.splice(0)) { const side = Math.max(-1, Math.min(1, (m.dir ? m.x : -m.x) / 8)); if (s.mode === 'show') continue; if (what === 'horn') { sound?.horn(m.kind, side, m.tone); shout('horn', m); } else if (what === 'brake') { s.brakes++; sound?.screech(side); shout('brake', m); } else if (s.phase === 'walk') { s.bumps++; s.phase = 'bumped'; s.until = s.t + 2; s.shake = 1; s.held = false; sound?.bump(); sound?.horn(m.kind, side, m.tone); say(`A ${NAMES[m.kind]} bumped you.`, s.steady ? 'That one couldn’t turn in time.' : 'You stopped, and it was counting on you moving.', 3); } }
    if (s.phase === 'bumped') break;
  }
  if (s.mode === 'play') {
    if (s.phase === 'walk') { s.time += dt; if (y.c > WIDE + 0.45) { s.phase = 'over'; s.until = s.t + (s.road === ROADS.length - 1 ? 3.6 : 3); sound?.across(s.road / 2); const b = st.brakes; say(s.steady ? 'Straight across.' : 'Across.', b ? `${many(b, 'driver', 'drivers')} had to brake hard.` : 'They went round you.', 3); } else if (s.t - s.said > 5 && !gone) { if (y.c < 0 && s.t - s.said > 9) say('It never stops.', 'Pick a moment and walk.', 3); else if (y.c > 1 && y.c < WIDE - 1 && !y.go && y.v < 0.1) say('Keep going.', 'They can’t guess which way you’ll move.', 2.4); } }
    else if (s.phase === 'over' && s.t > s.until) { if (s.road < ROADS.length - 1) lay(s.road + 1); else finish(); }
    put('clock', clock(s.time)); if (y.v > 0.4 && (foot += y.v * dt) > 0.68) { foot = 0; sound?.step(); }
  }
  s.shake = (s.shake || 0) * Math.exp(-dt * 5); if (s.t - (s.heard || 0) > 0.05) { s.heard = s.t; sound?.set(s.mode === 'play' ? st.cars : []); }
  if (paint && scene) {
    const wide = innerWidth > innerHeight, over = s.phase === 'over' && s.mode !== 'show'; scene.draw(st, s.phase === 'bumped' ? 0 : dt, s.t, { title: s.mode === 'show', over, shake: s.shake, shift: s.mode === 'show' && wide ? 0.16 : 0, rise: s.mode === 'show' && !wide ? -0.2 : s.mode === 'done' && !wide ? -0.16 : 0 });
    shouts = shouts.filter((q) => { const at = scene.spot(q.m.dir ? q.m.x : -q.m.x, q.m.kind === 'bus' ? 3.4 : 2.1, -q.m.c); if (s.t > q.end || !at) { q.el.remove(); return false; } q.el.style.opacity = 1; q.el.style.transform = `translate(${Math.max(8, Math.min(innerWidth - 130, at[0])).toFixed(1)}px, ${Math.max(80, at[1] - 34).toFixed(1)}px)`; return true; });
  }
}
const hold = (on) => { if (s.mode === 'play' && !s.auto) s.held = on; };
$('go').onclick = $('again').onclick = play; $('quit').onclick = () => { s.st = street(4, 46); s.phase = 'walk'; scene?.wipe(); scene?.dress(1); scene?.jump(); go('show'); hush(); clear(); }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
$('pad').onpointerdown = (e) => { if (!e.button) { e.preventDefault(); try { $('pad').setPointerCapture(e.pointerId); } catch {} hold(true); } }; for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) $('pad').addEventListener(n, () => hold(false)); $('pad').oncontextmenu = (e) => e.preventDefault(); addEventListener('blur', () => hold(false));
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if (s.mode === 'play') { if (e.key === 'Escape') $('quit').click(); else if (['Tab', 'Shift'].includes(e.key) || (b && e.target.offsetParent)) return; else { e.preventDefault(); if (!e.repeat) hold(true); } } else if (e.key === 'Enter' && !b && !e.repeat) play(); }); addEventListener('keyup', () => hold(false));
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await Promise.all([document.fonts.load('800 40px Baloo'), document.fonts.load('800 40px "Baloo Tamil"', 'டீ')]).catch(() => 0); try { scene = world($('stage')); scene.dress(1); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, tick, play, go, lay, scene, noises, street, step, HALF, WIDE };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { const gap = (n - was) / 1000; if (gap < 0.5) slow += ((gap > 0.03) - slow) * (1 - Math.exp(-gap * 1.2)); if (slow > 0.6 && sharp > 0.7 && s.t > 1) { sharp = sharp > 1.4 ? 1.3 : sharp > 1 ? 1 : 0.7; slow = 0; size(); } tick(Math.min(0.1, (n - was) / 1000)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
