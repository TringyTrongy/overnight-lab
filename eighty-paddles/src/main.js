import { boat, pound, row, together, drummer, dice, COURSE, LONG } from './boat.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step');
// Three other crews: one careful, one steady, and one that goes off too fast.
const RIVALS = [[(b) => (b.x > COURSE - 60 ? 114 : Math.min(107, 62 + b.t * 3)), 0.028], [(b) => Math.min(101, 58 + b.t * 2.5), 0.02], [(b) => (b.t < 30 ? 120 : 104), 0.035]], GOOD = (b) => (b.x > COURSE - 60 ? 122 : Math.min(109, 62 + b.t * 3.6));
const s = { mode: 'show', t: 0, list: [], hands: [], best: 0, auto: false, quiet: false, seed: 1, place: 1, done: [], said: 0, knock: 0 }; let scene = null, sound = null, spare = 0;
try { s.best = Number(localStorage.getItem('eighty-paddles')) || 0; } catch {}
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`, nth = (n) => ['1st', '2nd', '3rd', '4th'][n - 1];

function line() { s.seed++; s.list = [0, 1, 2, 3].map((k) => boat(s.seed * 10 + k)); s.hands = [drummer(s.list[0], GOOD, 0.012, dice(s.seed + 40)), ...RIVALS.map(([plan, shake], k) => drummer(s.list[k + 1], plan, shake, dice(s.seed * 7 + k)))]; s.done = []; s.place = 1; s.off = false; s.knock = 0; s.told = 0; spare = 0; scene?.jump(); }
function go(mode) { s.mode = mode; document.body.dataset.mode = mode; }
function play() { line(); go('play'); sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); say('Tap to bring the pole down.', 'The crew moves when it lands.', 99); }
let gone = 0; function say(a, b = '', long = 3) { $('note').innerHTML = ''; const h = document.createElement('b'); h.textContent = a; $('note').append(h, b ? ` ${b}` : ''); $('note').className = 'up'; gone = s.t + long; s.said = s.t; }
const hush = () => { $('note').className = ''; gone = 0; };
function hit() { const b = s.list[0]; if (s.mode !== 'play' || s.done[0]) return; if (!s.off) { s.off = true; say('Keep going.', 'An even beat, a little quicker each time.', 4); } pound(b, b.t); s.beat = s.t; sound?.pound(b.beat.gap, together(b)); $('drum').classList.remove('hit'); void $('drum').offsetWidth; $('drum').classList.add('hit'); }
function finish() { const t = s.done[0].t, won = !s.best || t < s.best; if (won && !s.auto) { s.best = t; try { localStorage.setItem('eighty-paddles', t); } catch {} } $('sum').textContent = nth(s.done[0].place); $('how').textContent = `${clock(t)} for ${COURSE} metres. ${won ? 'That’s your best yet.' : `Your best is ${clock(s.best)}.`} ${s.knock > 700 ? 'Paddles kept hitting each other. Try a slower beat.' : s.knock > 200 ? 'A few paddles clashed.' : s.list[0].fresh > 0.45 ? 'They still had plenty left.' : 'They stayed together all the way.'}`; go('done'); hush(); sound?.cheer(); }

const BEAT = 1 / 60;
function tick(real, paint = true) {
  s.t += real; if (gone && s.t > gone) hush(); const dt = Math.min(real, 0.1), me = s.list[0], robot = s.auto || s.mode === 'show'; if (robot) s.off = true; spare += dt;
  while (spare >= BEAT) {
    spare -= BEAT; if (!s.off) continue; if (robot && !s.done[0] && s.hands[0]()) { s.beat = s.t; if (s.mode === 'play') { sound?.pound(me.beat.gap, together(me)); $('drum').classList.remove('hit'); void $('drum').offsetWidth; $('drum').classList.add('hit'); } }
    s.list.forEach((b, k) => { if (k && !s.done[k]) s.hands[k](); row(b, BEAT); if (!s.done[k] && b.x + LONG / 2 >= COURSE) { s.done[k] = { t: b.t, place: s.done.filter(Boolean).length + 1 }; } }); if (me.clash) { s.knock += me.clash; if (s.t - (s.clack || 0) > 0.07 && s.mode === 'play') { s.clack = s.t; sound?.clack(); } }
  }
  if (s.done[0] && s.mode === 'play' && me.t > s.done[0].t + 1.6) finish(); if (s.mode === 'show' && me.x > COURSE + 25) line();
  s.place = s.done[0]?.place || 1 + s.list.filter((b, k) => k && b.x > me.x).length; const rate = me.going ? 60 / me.beat.gap : 0, tight = together(me), rub = (s.rub = (s.rub || 0) * Math.exp(-dt * 0.8) + me.clash * 0.4);
  if (s.mode === 'play') {
    $('place').textContent = nth(s.place); $('left').textContent = `${Math.max(0, Math.ceil(COURSE - me.x - LONG / 2))} m to go`; $('rate').textContent = me.going ? Math.round(rate) : ''; $('tight').style.setProperty('--f', clamp((tight - 0.3) / 0.7).toFixed(3)); $('fresh').style.setProperty('--f', me.fresh.toFixed(3)); $('drum').style.setProperty('--p', me.going ? ((me.beat.at / (Math.PI * 2)) % 1 + 1) % 1 : 0);
    if (s.off && s.t - s.said > 4.5 && !s.done[0]) { if (me.t - me.beat.last > me.beat.gap * 2.2) say('Keep pounding.', 'They’re losing the beat.', 2.4); else if (rub > 7) say('Paddles are hitting.', 'Ease off the beat.', 2.6); else if (me.x + LONG / 2 > COURSE - 70 && s.told < 3) { s.told = 3; say('Nearly there.', me.fresh > 0.15 ? 'Quicker now, use what’s left.' : 'Hold it together.', 3); } else if (me.t > 12 && rate < 88) say('Quicker.', 'They can do more than that.', 2.6); else if (me.fresh < 0.12 && s.told < 2) { s.told = 2; say('They’re worn out.', 'Slow a little and stay together.', 3); } }
  }
  sound?.set({ v: me.v, near: smooth((me.x - 250) / 220), on: s.mode === 'play' && s.off });
  if (paint && scene) { const wide = innerWidth > innerHeight; scene.draw(s.list, dt, s.t, { shift: s.mode === 'play' ? 0 : wide ? -7 : 0 }); }
}
function clamp(x) { return Math.max(0, Math.min(1, x)); } function smooth(x) { x = clamp(x); return x * x * (3 - 2 * x); }

$('go').onclick = $('again').onclick = play; $('quit').onclick = () => { go('show'); line(); hush(); }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
$('pad').onpointerdown = (e) => { if (!e.button) { e.preventDefault(); hit(); } }; $('pad').oncontextmenu = (e) => e.preventDefault();
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if (s.mode === 'play') { if (e.key === 'Escape') $('quit').click(); else if (!['Tab', 'Shift'].includes(e.key) && !b) { e.preventDefault(); hit(); } } else if (e.key === 'Enter' && !b) play(); });
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await document.fonts.load('40px Shrikhand').catch(() => 0); line(); try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, tick, play, go, line, scene, noises, hit, together, pound };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { slow += ((n - was > 30) - slow) * 0.02; if (slow > 0.6 && sharp > 1 && s.t > 4) { sharp = 1; slow = 0; size(); } tick(Math.min(0.1, (n - was) / 1000)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
