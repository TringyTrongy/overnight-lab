import { scene } from './scene.js';
import { CART, forces, step } from './cart.js';
import { flat } from './flat.js';
import { spool } from './spool.js';

const $ = (id) => document.getElementById(id);
const WIND = 4.475, GOAL = 2000, PACE = 10, TOP = 1.3; // 10 miles an hour, as on the record run; two kilometres; time runs ten times faster
const query = new URLSearchParams(location.search), byHand = query.has('step');
const s = { V: 0, W: WIND, G: 0, x: 0, b: 0, t: 0, wake: 0, goal: GOAL, pace: PACE, mode: 'show', top: 0, lead: 0, still: 0 };
const kmh = (v) => Math.round(v * 3.6);

let view = null;
try { view = scene($('stage')); } catch { view = flat($('stage')); }

// ---------- the lever ----------

const STOPS = 27, push = new Float32Array(STOPS);
let bestG = 0;
/** How hard each setting of the lever would push right now. This is what the strip shows. */
function feel() {
  let top = -1e9;
  for (let i = 0; i < STOPS; i++) { const g = (i / (STOPS - 1)) * TOP; push[i] = forces(s.V, WIND, g).net - (s.V > 0 ? CART.roll * CART.mass * 9.81 : 0); if (push[i] > top) { top = push[i]; bestG = g; } }
}
const strip = $('strip'), ink = strip.getContext('2d');
function paintStrip() {
  const w = strip.width = strip.clientWidth * 2, h = strip.height = strip.clientHeight * 2, most = Math.max(6, ...push), pad = 26 * 2, col = (w - pad * 2) / (STOPS - 1);
  ink.clearRect(0, 0, w, h);
  // bars: up and yellow for push, short and dark where it holds you back
  for (let i = 0; i < STOPS; i++) {
    const p = push[i], good = p > 0, k = good ? 0.16 + 0.84 * (p / most) : 0.1;
    ink.fillStyle = good ? '#ffd02e' : 'rgba(255,255,255,.28)'; ink.globalAlpha = good ? 0.45 + 0.55 * (p / most) : 1;
    ink.beginPath(); ink.roundRect(pad + i * col - col * 0.36, h - k * h, col * 0.72, k * h, 5); ink.fill();
  }
  ink.globalAlpha = 1;
}

// ---------- the run ----------

function reset(mode) {
  Object.assign(s, { V: 0, G: 0, x: 0, b: 0, t: 0, wake: 0, mode, top: 0, lead: 0, still: 0 });
  $('lever').value = 0; $('end').hidden = true; document.body.dataset.mode = mode;
}

function said() {
  const r = s.V / WIND;
  if (s.mode === 'show' && s.t < 55) return ['Same wind, same start.', 'The balloon can only go as fast as the wind. The cart has no engine.'];
  if (s.mode === 'run' && s.still > 1.6) return ['Move the lever.', s.G < bestG ? 'The tall bars are further right now.' : 'The tall bars are further left. Too steep, and the propeller drags.'];
  if (s.mode === 'run' && r < 0.6) return ['The wind is behind you.', 'Blades flat, it pushes you like a sail. Get ready: the tall bars are about to move.'];
  if (r < 0.92) return ['The wind is behind you.', 'It pushes the cart along, like a sail.'];
  if (r < 1.08) return ['As fast as the wind.', 'The streamer hangs limp. In here there’s no wind at all.'];
  if (r < 1.9) return ['Now it’s in your face.', 'The streamer has flipped. You’re outrunning the wind that drives you.'];
  if (r < 2.7) return ['Still pulling.', 'The wheels turn the propeller, and the propeller pushes back on the air.'];
  return ['Record speed.', 'A real cart did this in 2010: 2.8 times as fast as the wind.'];
}

let told = '';
function words() {
  const r = s.V / WIND, n = $('times');
  n.firstChild.data = r.toFixed(1); n.style.fontStretch = `${Math.round(50 + Math.min(1, r / 2.8) * 100)}%`;
  const key = said().join('|');
  if (key !== told) { told = key; [$('what').textContent, $('why').textContent] = said(); }
  $('cartdot').style.left = `${Math.min(100, (s.x / GOAL) * 100)}%`; $('balloondot').style.left = `${Math.min(100, (s.b / GOAL) * 100)}%`;
  const gap = Math.round(Math.abs(s.x - s.b)); $('gap').textContent = gap < 4 ? 'Side by side' : s.x < s.b ? `Balloon ${gap} m ahead` : `You’re ${gap} m ahead`;
  if (s.mode === 'show' && s.x > s.b) $('gap').textContent = `Cart ${gap} m ahead`;
  $('speed').textContent = `${kmh(s.V)} km/h in a ${kmh(WIND)} km/h wind`;
}

function finish() {
  const lead = Math.round(s.x - s.b), top = (s.top / WIND).toFixed(1), won = lead > 0; s.lead = lead;
  if (s.mode === 'show') { s.hold = 5; return; }
  s.mode = 'done'; document.body.dataset.mode = 'done';
  $('verdict').textContent = won ? `You beat the balloon by ${lead}\u00a0m` : 'The balloon got there first';
  $('detail').textContent = won ? `Your top speed was ${top} times the wind. A perfect run gets 2.8, and wins by about ${PERFECT}\u00a0m.` : 'Start with the lever at the left. Then keep moving it to where the bars are tallest.';
  $('share').hidden = !won; $('end').hidden = false; $('again').focus({ preventScroll: true });
}
const PERFECT = 530;

let clock = 0, look = 0;
function tick(dt, blind) {
  if (s.hold > 0) { s.hold -= dt; if (s.hold <= 0) { s.hold = 0; reset('show'); } }
  const live = s.mode !== 'done' && !(s.hold > 0);
  if ((clock -= dt) <= 0) { clock = 0.1; feel(); paintStrip(); }
  if (s.mode === 'show') { s.G += (bestG - s.G) * (1 - Math.exp(-dt * 5)); $('lever').value = Math.round((s.G / TOP) * 1000); } else if (s.mode === 'run') s.G = ($('lever').value / 1000) * TOP;
  if (live) {
    const span = dt * PACE, n = Math.max(1, Math.ceil(span / 0.12));
    for (let i = 0; i < n; i++) { s.V = step(s.V, WIND, s.G, span / n); s.x += (s.V * span) / n; s.b += (WIND * span) / n; }
    s.t += span; s.top = Math.max(s.top, s.V); s.wake = Math.max(0, forces(s.V, WIND, s.G).wake);
    if (s.x >= GOAL || s.b >= GOAL) finish();
  }
  if (s.mode === 'run') s.still = push[Math.round((s.G / TOP) * (STOPS - 1))] < 0.45 * Math.max(...push) && s.t > 20 ? s.still + dt : 0;
  // after the line, roll on for a moment
  if (s.mode === 'done' && s.V > 0.05) { s.x += s.V * dt * 4; s.b += WIND * dt * 4; s.V *= Math.exp(-dt * 0.5); }
  view?.draw({ ...s, pace: live ? PACE : 1.5 }, dt, look, blind);
  if (s.mode !== 'done') words();
}

function size() {
  const box = $('hero').getBoundingClientRect(), low = $('deck').getBoundingClientRect().height;
  $('stage').style.height = `${box.height - low}px`; $('hero').style.setProperty('--view', `${box.height - low}px`);
  view?.size(Math.round(box.width), Math.round(box.height - low), devicePixelRatio || 1);
}

const take = () => { reset('run'); $('lever').focus({ preventScroll: true }); };
$('take').addEventListener('click', take); $('again').addEventListener('click', take);
$('lever').addEventListener('pointerdown', () => { if (s.mode === 'show') { reset('run'); } });
$('lever').addEventListener('input', () => { if (s.mode === 'show') { const v = $('lever').value; reset('run'); $('lever').value = v; } });
$('share').addEventListener('click', async () => {
  const text = `I beat a balloon by ${s.lead} m in a cart with no engine, at ${(s.top / WIND).toFixed(1)} times the speed of the wind pushing it. ${location.origin}${location.pathname}`;
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); $('share').textContent = 'Copied'; setTimeout(() => { $('share').textContent = 'Share your run'; }, 1800); } } catch { /* they closed the sheet */ }
});
let grab = null;
$('stage').addEventListener('pointerdown', (e) => { grab = e.clientX; $('stage').setPointerCapture(e.pointerId); });
$('stage').addEventListener('pointermove', (e) => { if (grab !== null) { look = Math.max(-1.2, Math.min(1.2, look + (e.clientX - grab) * 0.005)); grab = e.clientX; } });
for (const n of ['pointerup', 'pointercancel']) $('stage').addEventListener(n, () => { grab = null; });

addEventListener('resize', size); size(); reset('show');
spool($('spool'));
if (byHand) window.lab = { s, tick, reset, feel, push, best: () => bestG };
else {
  let was = performance.now(), seen = true, drawn = 0; const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe($('hero'));
  const loop = (now) => { const dt = Math.min(0.05, (now - was) / 1000); was = now; if (seen && !(calm && s.mode === 'show' && drawn++ > 3)) tick(dt); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
