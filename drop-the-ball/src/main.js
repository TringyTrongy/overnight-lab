import { G, MOON, drop, where } from './physics.js';
import { plan, hang, stops } from './plan.js';
import { TUNES } from './tunes.js';
import { HUNG } from './hung.js';
import { room, strike, clunk } from './sound.js';
import { color, STROBE } from './looks.js';
import { pack, unpack, MOST } from './link.js';
import { stage } from './stage.js';
import { flat } from './flat.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const WAYS = { straight: {}, hair: { nudge: 0.0001 }, mm: { nudge: 0.001 }, moon: { g: MOON } };
const s = { mode: 'show', key: 'jingle', notes: [], run: null, fall: null, t: -1, grown: 0, way: 'straight', dark: 0, taps: [], seen: 0, runs: 0 };
const view = { x: 0, y: 0, high: 3, shift: 0, side: 0 };
let W = 1, H = 1, art, free = [0, 1];

// ---------- sound and time ----------
let ctx = null, out = null, voice = null, mute = false; const clock = { from: 0, audio: 0, lean: 0 };
function wake() { if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; try { ctx = new A(); out = room(ctx); } catch { ctx = null; return; } } if (ctx.state !== 'running') ctx.resume(); }
function hush() { if (voice) { voice.disconnect(); voice = null; } }
function play(fall) {
  hush(); clock.from = performance.now() + 140; clock.lean = 0; clock.audio = 0; if (!ctx) return;
  voice = ctx.createGain(); voice.gain.value = mute ? 0 : 1; voice.connect(out); const t0 = ctx.currentTime + 0.14; clock.audio = t0;
  for (const h of fall.hits) strike(ctx, voice, t0 + h.t, s.run.bars[h.bar].note, h.hard); if (fall.end === 'cup') clunk(ctx, voice, t0 + fall.time + 0.05);
}
function now() { // the screen follows the sound card's clock, eased so that it never jumps
  const t = (performance.now() - clock.from) / 1000; if (!ctx || ctx.state !== 'running' || !clock.audio) return t + clock.lean;
  const heard = ctx.currentTime - clock.audio - (ctx.outputLatency || 0), off = heard - (t + clock.lean); clock.lean += Math.abs(off) > 0.25 ? off : off * 0.06; return t + clock.lean;
}

// ---------- the run ----------
function build(notes, ready) { const run = ready ? hang(stops(notes), ready.tilts, ready.size) : plan(notes); if (!run) return false; s.notes = notes; s.run = run; s.fall = null; s.t = -1; s.grown = still ? 9 : 0; art.build(run); ticks(); go('show'); return true; }
function pick(key) { s.key = key; build(TUNES[key].notes, HUNG[key]); }
const real = () => s.run.bars.filter((b) => b.note !== null).length;
function let_go() {
  wake(); const way = WAYS[s.way], fall = drop(s.run, way), slow = Math.sqrt(G / (way.g || G)); fall.beat = STROBE; fall.of = {}; for (const h of fall.hits) (fall.of[h.bar] ||= []).push(h.t);
  let ok = 0; while (ok < s.run.bars.length && fall.hits[ok]?.bar === ok && Math.abs(fall.hits[ok].t - s.run.bars[ok].due * slow) < 0.06) ok++; fall.ok = ok; fall.slow = slow; fall.right = s.run.bars.slice(0, ok).filter((b) => b.note !== null).length;
  s.fall = fall; s.t = -0.14; s.seen = 0; art.follow(fall, 1); ticks(); play(fall); go('fall');
}
function halt() { hush(); s.fall = null; s.t = -1; art.follow(null); ticks(); go('ready'); }

function ticks() { $('ticks').innerHTML = s.run.bars.filter((b) => b.note !== null).map(() => '<i></i>').join(''); s.marks = [...$('ticks').children]; let k = 0; s.tick = s.run.bars.map((b) => (b.note === null ? null : k++)); }
function mark() { const f = s.fall; while (s.seen < f.hits.length && f.hits[s.seen].t <= s.t) { const i = s.seen++, b = f.hits[i].bar, k = s.tick[b]; if (k === null) continue; const m = s.marks[k]; if (i < f.ok) m.style.background = color(s.run.bars[b].note); else if (!m.style.background) m.className = 'off'; } }

// ---------- words ----------
function tell(a, b = '') { $('what').textContent = a; $('why').textContent = b; }
function words() {
  const n = real(), f = s.fall, name = s.key in TUNES ? TUNES[s.key].name : s.key === 'sent' ? 'a tune someone sent you' : 'your tune';
  if (s.mode === 'tap') return tell(s.taps.length ? `${s.taps.length} note${s.taps.length > 1 ? 's' : ''}` : 'Tap a tune.', s.taps.length < 2 ? 'I’ll hang the bars so that one falling ball plays it back.' : 'Press Drop it when you’re done.');
  if (s.mode === 'show' || s.mode === 'ready') return tell(`${n} bars. One ball.`, { straight: `Let go, and every bounce is the next note of ${name}.`, hair: 'This time the ball starts a tenth of a millimetre to the right. About a hair.', mm: 'This time the ball starts one millimetre to the right.', moon: 'This time gravity is a sixth of ours.' }[s.way]);
  if (s.mode === 'fall') return tell('', '');
  if (s.way === 'moon' && f.right === n) return tell('Still every note, just slower.', 'Weaker gravity slows the whole fall evenly. The ball takes exactly the same path.');
  if (f.right === n) return tell(`All ${n} notes.`, s.way === 'straight' ? 'Nothing steered it. Now start it a hair to the right.' : 'It got away with it. Try a full millimetre.');
  tell(`${f.right} of ${n}.`, `${s.way === 'hair' ? 'A hair’s width' : 'One millimetre'} at the top. Every bounce makes the error about a third bigger.`);
}

// ---------- modes and buttons ----------
function go(mode) {
  s.mode = mode; s.since = 0; document.body.dataset.mode = mode; document.body.classList.toggle('dark', s.way === 'moon'); if (mode === 'done') { s.runs++; document.body.classList.add('ran'); art.follow(s.fall, Math.max(1, fit().high / 1.9)); $('drop').textContent = 'Drop it again'; } else if (mode !== 'fall') $('drop').textContent = s.runs ? 'Drop it' : 'Drop the ball';
  for (const b of $('tunes').children) b.setAttribute('aria-pressed', b.dataset.key === s.key); for (const b of $('ways').children) b.setAttribute('aria-pressed', b.dataset.way === s.way); words(); room4();
}
for (const [key, t] of Object.entries(TUNES)) $('own').insertAdjacentHTML('beforebegin', `<button type="button" data-key="${key}">${t.name}</button>`);
$('tunes').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'own') { wake(); s.taps = []; keys(); s.way = 'straight'; s.fall = null; s.t = -1; art.follow(null); return go('tap'); } history.replaceState(null, '', location.pathname + location.search); s.way = 'straight'; pick(b.dataset.key); };
$('ways').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; s.way = b.dataset.way; s.fall = null; s.t = -1; art.follow(null); ticks(); let_go(); };
$('drop').onclick = let_go; $('stop').onclick = halt;
$('mute').onclick = () => { mute = !mute; $('mute').textContent = mute ? 'Sound is off' : 'Sound is on'; if (voice) voice.gain.value = mute ? 0 : 1; };
$('send').onclick = async () => { const url = `${location.origin}${location.pathname}#${s.key in TUNES ? s.key : pack(s.notes)}`; try { if (navigator.share && matchMedia('(pointer: coarse)').matches) return void (await navigator.share({ title: 'Drop the Ball', url })); await navigator.clipboard.writeText(url); $('send').textContent = 'Link copied'; } catch (e) { if (e.name !== 'AbortError') { history.replaceState(null, '', url); $('send').textContent = 'It’s in the address bar'; } } setTimeout(() => ($('send').textContent = 'Send this tune'), 2200); };

// ---------- the keyboard ----------
const LOW = 72, KEYS = 17, LETTERS = 'awsedftgyhujkolp;', down = new Set(); let laid = false;
function keys() {
  if (laid) return; laid = true; const white = [0, 2, 4, 5, 7, 9, 11]; let k = 0; const total = Array.from({ length: KEYS }, (_, i) => i).filter((i) => white.includes(i % 12)).length;
  $('keys').innerHTML = Array.from({ length: KEYS }, (_, i) => { const w = white.includes(i % 12), left = w ? k++ : k - 0.31; return `<button type="button" class="${w ? '' : 'sharp'}" data-note="${LOW + i}" style="--c:${color(LOW + i)};left:${(left / total) * 100}%;width:${((w ? 1 : 0.62) / total) * 100}%" aria-label="${['C', 'C sharp', 'D', 'D sharp', 'E', 'F', 'F sharp', 'G', 'G sharp', 'A', 'A sharp', 'B'][i % 12]}"></button>`; }).join('');
}
function tap(note) {
  wake(); if (s.taps.length >= MOST) return; if (ctx && !mute) strike(ctx, out, ctx.currentTime, note, 2.6); s.taps.push({ t: performance.now() / 1000, note });
  const b = $('keys').querySelector(`[data-note="${note}"]`); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 160); $('made').disabled = s.taps.length < 2; $('clear').disabled = false; words();
}
$('keys').onpointerdown = (e) => { const b = e.target.closest('button'); if (b) { e.preventDefault(); tap(Number(b.dataset.note)); } };
$('keys').onclick = (e) => { if (e.detail === 0) { const b = e.target.closest('button'); if (b) tap(Number(b.dataset.note)); } }; // Enter or Space on a key
$('clear').onclick = () => { s.taps = []; $('made').disabled = $('clear').disabled = true; words(); };
$('back').onclick = () => { s.grown = 0; go('show'); };
$('made').onclick = () => { const t0 = s.taps[0].t, was = s.key; let t = 0, last = 0; const notes = s.taps.map((n) => { t += Math.min(3, n.t - t0 - last); last = n.t - t0; return { t: Math.round(t * 100) / 100, note: n.note }; }); s.key = 'mine'; if (build(notes)) { s.taps = []; $('made').disabled = $('clear').disabled = true; s.auto = true; history.replaceState(null, '', `${location.pathname}${location.search}#${pack(notes)}`); } else { s.key = was; tell('I couldn’t fit that one.', 'Try it a little slower.'); } };
addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return; const i = LETTERS.indexOf(e.key.toLowerCase()); if (s.mode === 'tap' && i >= 0 && !down.has(i)) { down.add(i); tap(LOW + i); } if (e.key === 'Escape' && s.mode === 'fall') halt(); });
addEventListener('keyup', (e) => down.delete(LETTERS.indexOf(e.key.toLowerCase())));

// ---------- the camera ----------
function room4() { const top = $('say').getBoundingClientRect().bottom, deck = $('deck').getBoundingClientRect(); free = W > H * 1.25 ? [0.05, s.mode === 'tap' ? Math.max(0.4, deck.top / H) : 0.97] : [Math.min(0.5, (s.mode === 'fall' ? 70 : top + 8) / H), Math.max(0.5, deck.top / H)]; }
function fit() { // the whole run, in the part of the screen that's free
  const xs = s.run.bars.flatMap((b) => [b.x - b.long / 2, b.x + b.long / 2]).concat(0, s.run.cup.x), ys = s.run.bars.map((b) => b.y).concat(0.05, s.run.cup.y - 0.1), a = Math.min(...xs), b = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys), open = Math.max(0.2, free[1] - free[0]);
  return { x: (a + b) / 2, y: (lo + hi) / 2, high: Math.max(((hi - lo) * 1.08) / open, ((b - a) * 1.12 * H) / W) };
}
function aim() {
  const near = Math.max(1.35, (1.0 * H) / W), shift = (free[0] + free[1]) / 2 - 0.5, side = W > H * 1.25 ? 0.13 : 0;
  if (s.mode === 'show' || s.mode === 'done') return { ...fit(), shift, side };
  if (s.mode === 'fall') { let x = 0, y = 0; for (let i = -6; i <= 12; i++) { const p = where(s.fall, Math.max(0, Math.min(s.fall.time, s.t + i * 0.07 * s.fall.slow))); x += p.x / 19; y += p.y / 19; } return { x, y, high: near, shift, side: side * 0.3 }; }
  return { x: 0, y: -0.42 * Math.min(1, near / 1.6), high: near, shift, side };
}

function tick(dt, paint = true) {
  s.grown += dt; s.since += dt; const rest = Math.min(2.1, 1.5 + s.run.bars.length * 0.01);
  if (s.mode === 'show' && s.since > (still ? 0 : rest)) { go('ready'); if (s.auto) { s.auto = false; s.soon = 0.9; } }
  if (s.soon) { s.soon -= dt; if (s.soon <= 0) { s.soon = 0; if (s.mode === 'ready') let_go(); } }
  if (s.mode === 'fall') { s.t = byHand ? s.t + dt : now(); mark(); if (s.t > s.fall.time + (s.fall.end === 'cup' ? 0.7 : 0)) go('done'); } else if (s.fall) s.t += dt;
  const to = aim(), k = 1 - Math.exp(-dt * (s.mode === 'fall' ? 9 : 3.6)); for (const q of ['x', 'y', 'shift', 'side']) view[q] += (to[q] - view[q]) * k; view.high *= (to.high / view.high) ** k;
  s.dark += ((s.way === 'moon' ? 1 : 0) - s.dark) * (1 - Math.exp(-dt * 4)); if (paint) art.draw({ t: s.t, grown: s.mode === 'tap' ? -1 : s.grown, view, dark: s.dark, held: s.mode !== 'fall' && s.mode !== 'done' });
}
function size() { W = innerWidth; H = innerHeight; art.size(W, H, Math.min(2, devicePixelRatio || 1)); room4(); }

try { if (new URLSearchParams(location.search).has('flat')) throw 0; art = stage($('stage')); } catch { const old = $('stage'), fresh = old.cloneNode(); old.replaceWith(fresh); art = flat(fresh); }
function load() { const h = location.hash.slice(1), sent = h in TUNES ? null : unpack(h); if (sent && ((s.key = 'sent'), build(sent))) return; pick(h in TUNES ? h : 'jingle'); }
W = innerWidth; H = innerHeight; load(); size(); Object.assign(view, aim()); document.fonts?.ready.then(size); addEventListener('resize', size); addEventListener('hashchange', load);
window.lab = { free: (a, b) => { free = [a, b]; }, s, view, tick, pick, build, let_go, go, strike, room, clunk, WAYS, tap };
if (!byHand) { let was = performance.now(); const loop = (n) => { tick(Math.min(0.1, (n - was) / 1000)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
