import { kite, fly, touch, drift, rival, facing, gap, SHORT, LONG } from './kites.js';
import { world, PAPERS } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), ROOFS = [[-22, 12, 0], [22, 12, 11], [-44, 12, 11], [44, 12, 0]], EVENING = 170;
const s = { mode: 'show', t: 0, dusk: 0.12, you: null, kites: [], pairs: [], cuts: 0, left: 3, slow: 0, wait: 0, best: 0, auto: false, told: {}, time: 0, seats: [], quiet: false }; let scene = null, sound = null, held = false;
try { s.best = Number(localStorage.getItem('kite-fight')) || 0; } catch {}
const rnd = () => Math.random();

function enter(k) { s.kites.push(k); for (const o of s.kites) if (o !== k && !o.cut) { const p = { a: o, b: k }; s.pairs.push(p); } return k; }
function yours(fresh) { s.you = enter(kite([0, 12, 0], { paper: 0, line: fresh ? 62 : SHORT + 12, high: fresh ? 0.75 : 0.6, nose: 0, spin: 1, skill: 0.92, home: 0, brave: true })); }
function seat(i, first) { const r = ROOFS[i], hard = Math.min(0.9, s.cuts * 0.075 + rnd() * 0.25 - 0.05); s.seats[i] = enter(kite(r, { paper: 1 + Math.floor(rnd() * 7), line: first ? 58 + rnd() * 22 : SHORT + 14, high: 0.62 + rnd() * 0.25, across: (rnd() - 0.5) * 0.3, nose: rnd() * 6, spin: rnd() < 0.5 ? 1 : -1, skill: hard, home: r[0] * 0.7, brave: i < 1 + Math.floor(s.cuts / 2) || s.mode === 'show', seat: i })); s.seats[i].back = 0; }
function clear() { for (const k of s.kites) scene?.strip(k); s.kites = []; s.pairs = []; s.seats = []; yours(true); for (let i = 0; i < 4; i++) seat(i, true); scene?.jump(); }
function go(mode) { s.mode = mode; document.body.dataset.mode = mode; }
let spare = 0;
function play() { s.cuts = 0; s.left = 3; s.time = 0; s.told = {}; s.slow = 0; s.wait = 0; s.dusk = 0; s.hot = false; s.thick = 1; spare = 0; go('play'); clear(); sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); held = false; tally(); say('Hold to pull', 'Your kite flies where its nose points.', 99, 'pull'); }
function tally() { $('cuts').textContent = s.cuts; $('left').innerHTML = '<i></i>'.repeat(s.left); }
let gone = 0; function say(a, b = '', long = 3, id = '') { $('note').innerHTML = ''; const h = document.createElement('b'); h.textContent = a; $('note').append(h, b ? ` ${b}` : ''); $('note').className = 'up'; gone = s.t + long; s.saying = id; }
const hush = () => { $('note').className = ''; gone = 0; s.saying = ''; };
function shout(a) { const e = $('shout'); e.textContent = a; e.className = ''; void e.offsetWidth; e.className = 'on'; }
function over() { const won = s.cuts > s.best; if (won && !s.auto) { s.best = s.cuts; try { localStorage.setItem('kite-fight', s.best); } catch {} } $('sum').textContent = `${s.cuts} cut`; $('how').textContent = s.cuts === 0 ? 'Your string has to keep running. A string that stops gets sawn through in one spot.' : won ? 'That’s your best yet.' : `Your best is ${s.best}.`; go('done'); hush(); }

function lost(k) {
  sound?.snap(); scene?.puff(k.at, 10, 9); const by = k.cut.by, you = k === s.you; s.pairs = s.pairs.filter((p) => p.a !== k && p.b !== k); if (s.you === by || you) scene?.shake(1.1);
  if (you) { s.slow = 0.8; if (s.mode === 'play') { s.left--; tally(); sound?.groan(); say('They cut you.', s.told.lost ? '' : 'Your string sat still, or ran out.', 2.6); s.told.lost = 1; } s.wait = 2.4; }
  else { s.seats[k.seat] = { back: 3 + rnd() * 4 }; if (by === s.you) { s.slow = 0.9; if (s.mode === 'play') { s.cuts++; tally(); shout('Kai po che!'); sound?.cheer(); if (!s.told.cut) { s.told.cut = 1; say('You cut it!', 'That’s what they shout in Gujarat.', 3.2); } } } }
}
const BEAT = 1 / 120;
function tick(real, paint = true) {
  s.t += real; if (gone && s.t > gone) hush(); s.slow = Math.max(0, s.slow - real); s.thick = (s.thick ?? 1) + ((s.slow > 0 ? 0.35 : s.hot ? 0.45 : 1) - (s.thick ?? 1)) * Math.min(1, real * 12); const dt = real * s.thick; // time thickens while your string is touching someone else's
  if (s.mode === 'play') { s.time += dt; s.dusk = Math.min(1, s.time / EVENING); } else if (s.mode === 'show') s.dusk = 0.12;
  const robot = s.auto || s.mode !== 'play'; spare += dt;
  while (spare >= BEAT) {
    spare -= BEAT; const you = s.you, near = s.kites.filter((k) => k !== you && !k.cut);
    for (const k of s.kites) { if (k.cut) { drift(k, BEAT); continue; } k.pair = s.pairs.find((p) => p.on && (p.a === k || p.b === k)); const prey = k === you ? near[0] : you; fly(k, k === you && !robot ? (held ? 'pull' : 'loose') : rival(k, prey, BEAT), BEAT); }
    for (const p of [...s.pairs]) { const g = p.on, l = touch(p, BEAT); if (!g && p.on && (p.a === you || p.b === you) && s.mode === 'play') { s.told.met = (s.told.met || 0) + 1; if (s.told.met < 3) say('Strings touching!', 'Keep yours running. Never let it stop.', 2.6, 'met'); } if (l) lost(l); }
    for (const k of s.kites) k.caught = s.pairs.some((p) => p.on && (p.a === k || p.b === k));
  }
  s.kites = s.kites.filter((k) => !(k.cut && (k.cut.t > 16 || k.at[1] < 9) && k !== s.you)); for (let i = 0; i < 4; i++) if (s.seats[i]?.back > 0 && (s.seats[i].back -= dt) <= 0) seat(i);
  if (s.you.cut && (s.wait -= real) <= 0) { if (s.mode === 'play' && s.left <= 0) over(); if (s.mode !== 'done' || s.you.cut.t > 5) { yours(false); } else s.wait = 0.5; }
  const you = s.you, hot = s.pairs.find((p) => p.on && (p.a === you || p.b === you)), full = (you.line - SHORT) / (LONG - SHORT), my = hot ? (hot.a === you ? hot.wa : hot.wb) || 0 : 0;
  s.hot = !!hot;
  if (s.mode === 'play') { $('reel').style.setProperty('--f', full.toFixed(3)); $('reel').className = hot && (full < 0.12 || full > 0.92) ? 'bad' : hot ? 'hot' : ''; if (s.saying === 'pull' && held) { s.held = (s.held || 0) + real; if (s.held > 0.9) { s.held = 0; say('Now let go', 'It spins, and drifts away on the wind.', 99, 'loose'); } } if (s.saying === 'loose' && !held) { s.held = (s.held || 0) + real; if (s.held > 1.1) { s.held = 0; say('Pull again when it points at another kite.', 'Cross their string to cut it.', 5); } } }
  if (paint && scene) for (let i = 0; i < 4; i++) { const k = s.seats[i], e = $('edge').children[i]; let on = false; if (s.mode === 'play' && k?.at && !k.cut) { const [x, y] = scene.where(k.at); if (Math.abs(x) > 1.02 || Math.abs(y) > 1.02) { on = true; const f = 1 / Math.max(Math.abs(x), Math.abs(y)); e.style.left = `${Math.max(26, Math.min(innerWidth - 26, (0.5 + x * f * 0.5) * innerWidth))}px`; e.style.top = `${Math.max(26, Math.min(innerHeight - 26, (0.5 - y * f * 0.5) * innerHeight))}px`; const [a, b] = PAPERS[k.paper]; e.style.background = `linear-gradient(135deg, ${a} 50%, ${b} 50%)`; } } e.className = on ? 'on' : ''; }
  sound?.set({ v: Math.hypot(...you.v), pull: you.mode === 'pull' && !you.cut, touch: !!hot, slide: hot?.slide || 0, heat: my });
  const wide = innerWidth > innerHeight * 1.1; if (paint && scene) scene.draw(s, dt, s.mode === 'show' ? { side: wide ? -11 : 0, low: wide ? 0 : -9 } : s.mode === 'done' ? { side: wide ? -11 : 0, low: wide ? 0 : -9 } : { quick: 7.5 });
}

$('go').onclick = $('again').onclick = play; $('quit').onclick = () => { go('show'); clear(); hush(); }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
const pad = $('pad'); pad.onpointerdown = (e) => { if (e.button) return; held = true; pad.setPointerCapture(e.pointerId); }; pad.onpointerup = pad.onpointercancel = pad.onlostpointercapture = () => { held = false; }; pad.oncontextmenu = (e) => e.preventDefault();
const KEY = (e) => [' ', 'ArrowUp', 'w', 'W'].includes(e.key); addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; if (KEY(e) && s.mode === 'play') { e.preventDefault(); held = true; } if (e.key === 'Escape' && s.mode !== 'show') $('quit').click(); if ((e.key === 'Enter' || (KEY(e) && !e.repeat && s.mode === 'show')) && s.mode !== 'play' && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) { e.preventDefault(); play(); } }); addEventListener('keyup', (e) => { if (KEY(e)) held = false; }); addEventListener('blur', () => { held = false; });
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await document.fonts.load('40px Modak').catch(() => 0); try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } clear(); size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, tick, play, go, scene, clear, noises, facing, gap, hold: (h) => { held = h; } };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { slow += ((n - was > 30) - slow) * 0.02; if (slow > 0.6 && sharp > 1 && s.t > 4) { sharp = 1; slow = 0; size(); } tick(Math.min(0.1, (n - was) / 1000)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
