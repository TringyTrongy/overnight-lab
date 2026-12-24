import { ENGINES, note, rate } from './engines.js';
import { route, drawPipe, drawDial, PIPE } from './stage.js';

const $ = (id) => document.getElementById(id);
const byHand = new URLSearchParams(location.search).has('step'); // cranked by a test or a recorder
const SLOW = 60, FAST = 8500;
const stage = $('stage'), ctx = stage.getContext('2d');

const state = {
  id: 'crossv8', bangs: [], rpm: 72, base: 72, revving: false, on: false,
  hand: 0, glow: [], puffs: [[], []],
};

// ---------- sound ----------

let audio = null, port = null, heard = null;

async function wake() {
  if (!audio) {
    audio = new AudioContext({ latencyHint: 'interactive' });
    await audio.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
    const node = new AudioWorkletNode(audio, 'engine', { numberOfInputs: 0, outputChannelCount: [2] });
    node.connect(audio.destination);
    port = node.port;
    port.onmessage = ({ data }) => { heard = data; };
    port.postMessage({ bangs: state.bangs, rpm: state.rpm });
  }
  await audio.resume();
}

const target = () => (state.revving ? Math.max(7200, state.base) : state.base);
const pull = () => (state.revving ? 1.5 : 1.9);
const tell = () => port?.postMessage({ target: target(), pull: pull() });

async function power(on = !state.on) {
  state.on = on;
  document.body.classList.add('on');
  $('read').hidden = $('count').hidden = false;
  $('start').textContent = on ? 'Turn the sound off' : 'Turn the sound on';
  try { await wake(); tell(); port.postMessage({ on }); } catch { $('start').textContent = "This browser can't play it"; }
}

// ---------- the engine on the bench ----------

const count = (n) => `${n} bang${n === 1 ? '' : 's'}`;

function use(id, bangs, say) {
  const known = ENGINES.find((e) => e.id === id);
  state.id = id;
  state.bangs = (bangs ?? known.bangs).map((b) => [...b]);
  state.glow = state.bangs.map(() => 0);
  $('name').textContent = known?.name ?? 'Your own engine';
  $('say').textContent = known?.say ?? say ?? describe(state.bangs);
  $('many').textContent = count(state.bangs.length);
  $('less').disabled = state.bangs.length <= 1; $('more').disabled = state.bangs.length >= 16;
  for (const b of $('engines').children) b.setAttribute('aria-pressed', b.dataset.id === id);
  port?.postMessage({ bangs: state.bangs });
  history.replaceState(null, '', `${location.search}#${known ? id : state.bangs.map(([a, p]) => `${a}${p ? 'b' : 'r'}`).join('.')}`);
  pads();
}

/** What's going on in an engine nobody built. */
export function describe(bangs) {
  const lumpy = [0, 1].map((p) => {
    const a = bangs.filter((b) => b[1] === p).map((b) => b[0]).sort((x, y) => x - y);
    if (a.length < 2) return null;
    const gaps = a.map((v, i) => (i + 1 < a.length ? a[i + 1] : a[0] + 720) - v);
    return Math.max(...gaps) - Math.min(...gaps);
  });
  const used = lumpy.map((l, p) => bangs.some((b) => b[1] === p));
  const uneven = lumpy.filter((l) => l !== null && l > 20).length;
  const both = used[0] && used[1];
  if (!uneven) return both ? 'Each pipe gets its bangs evenly, so it sings one clean note.' : 'Every gap is the same, so it sings one clean note.';
  return `${both && uneven === 1 ? 'One pipe gets' : both ? 'Both pipes get' : 'The pipe gets'} uneven gaps. That lump comes round once every two turns, and you hear it as a burble.`;
}

function pads() {
  const dial = $('dial');
  while (dial.children.length > state.bangs.length) dial.lastChild.remove();
  while (dial.children.length < state.bangs.length) dial.append(pad(dial.children.length));
  seat();
}

function seat() {
  const { x, y, r } = view.dial;
  state.bangs.forEach(([d, p], i) => {
    const a = (d / 720) * 2 * Math.PI - Math.PI / 2, b = $('dial').children[i];
    b.style.left = `${x + Math.cos(a) * r}px`; b.style.top = `${y + Math.sin(a) * r}px`;
    b.setAttribute('aria-label', `Bang at ${d} degrees, ${p ? 'blue' : 'red'} pipe`);
  });
}

const custom = () => use('own', state.bangs);
const swap = (i) => { state.bangs[i][1] = 1 - state.bangs[i][1]; custom(); };
const turn = (i, d) => { state.bangs[i][0] = ((Math.round(d) % 720) + 720) % 720; custom(); };

function pad(i) {
  const b = document.createElement('button');
  b.type = 'button';
  let moved = false, held = false;
  b.addEventListener('pointerdown', (e) => { held = true; moved = false; b.setPointerCapture(e.pointerId); });
  b.addEventListener('pointermove', (e) => {
    if (!held) return;
    const { x, y } = view.dial, a = Math.atan2(e.clientX - x, -(e.clientY - y));
    const d = Math.round((((a / (2 * Math.PI)) * 720 + 720) % 720) / 15) * 15 % 720;
    let off = Math.abs(d - state.bangs[i][0]); off = Math.min(off, 720 - off);
    if (off >= 15 && off < 200) { moved = true; turn(i, d); }
  });
  b.addEventListener('pointerup', () => { if (held && !moved) swap(i); held = false; });
  b.addEventListener('pointercancel', () => { held = false; });
  b.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15 }[e.key];
    if (step) { e.preventDefault(); turn(i, state.bangs[i][0] + step); }
    if (e.key === 'Enter') { e.preventDefault(); swap(i); }
  });
  return b;
}

$('more').addEventListener('click', () => {
  const s = [...state.bangs].sort((a, b) => a[0] - b[0]);
  let best = 0, at = 0;
  s.forEach(([d], i) => { const gap = (i + 1 < s.length ? s[i + 1][0] : s[0][0] + 720) - d; if (gap > best) { best = gap; at = i; } });
  state.bangs.push([Math.round((s[at][0] + best / 2) / 15) * 15 % 720, 1 - s[at][1]]);
  custom();
});
$('less').addEventListener('click', () => { if (state.bangs.length > 1) { state.bangs.pop(); custom(); } });
for (const e of ENGINES) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.id = e.id; b.textContent = e.name;
  b.addEventListener('click', () => { use(e.id); b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); });
  $('engines').append(b);
}

// ---------- throttle ----------

const toRpm = (v) => SLOW * (FAST / SLOW) ** (v / 1000);
const toSlider = (rpm) => (1000 * Math.log(rpm / SLOW)) / Math.log(FAST / SLOW);
const speak = () => $('throttle').setAttribute('aria-valuetext', `${Math.round(state.base)} rpm`);
$('throttle').addEventListener('input', () => { state.base = toRpm(+$('throttle').value); speak(); tell(); });
$('start').addEventListener('click', () => power());
function rev(on) {
  if (state.revving === on) return;
  state.revving = on;
  $('rev').classList.toggle('down', on);
  if (on && !state.on && !byHand) power(true); else tell();
}
$('rev').addEventListener('pointerdown', (e) => { $('rev').setPointerCapture(e.pointerId); rev(true); });
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) $('rev').addEventListener(n, () => rev(false));
$('rev').addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { if (e.key === ' ' && (e.target === document.body || e.target === $('rev') || e.target === $('throttle'))) { e.preventDefault(); rev(true); } });
addEventListener('keyup', (e) => { if (e.key === ' ') rev(false); });
addEventListener('blur', () => rev(false));
document.addEventListener('visibilitychange', () => { if (port) port.postMessage({ on: state.on && !document.hidden }); });

// ---------- where things go ----------

let view = { dial: { x: 0, y: 0, r: 100 } };
function place() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  const tall = w <= 860 && h > w, desk = $('desk').getBoundingClientRect().top, head = document.querySelector('h1').getBoundingClientRect().bottom;
  let dial, pipes, tube, words;
  if (tall) {
    const r = Math.min(w * 0.29, (desk - head) * 0.215);
    dial = { x: w / 2, y: head + 14 + r * 1.2, r };
    tube = Math.max(9, w * 0.034);
    const x0 = tube * 1.9 + 2, low = dial.y + r * 0.62;
    pipes = [[[w / 2 - r * 0.7, low], [x0, low], [x0, desk + 40]], [[w / 2 + r * 0.7, low], [w - x0, low], [w - x0, desk + 40]]];
    words = { left: x0 + tube * 2.6, top: dial.y + r * 1.2 + 10, width: w - 2 * (x0 + tube * 2.6), height: desk - (dial.y + r * 1.2) - 20 };
  } else {
    const room = desk - head, r = Math.min(room * 0.375, w * 0.16);
    dial = { x: clampX(w, r), y: head + room * 0.5, r };
    tube = Math.max(11, r * 0.13);
    const x0 = dial.x + r * 0.8, up = dial.y - r * 0.98, down = dial.y + r * 0.98;
    pipes = [[[x0, dial.y - r * 0.55], [x0 + r * 0.75, dial.y - r * 0.55], [x0 + r * 1.05, up], [w + 60, up]], [[x0, dial.y + r * 0.55], [x0 + r * 0.75, dial.y + r * 0.55], [x0 + r * 1.05, down], [w + 60, down]]];
    words = { left: x0 + r * 1.15, top: up + tube * 2, width: Math.min(560, w - x0 - r * 1.15 - 30), height: down - up - tube * 4 };
  }
  view = { w, h, dpr, dial, tube, pipes: pipes.map((p) => route(p, tube * (tall ? 4 : 5))) };
  stage.width = Math.round(w * dpr); stage.height = Math.round(h * dpr);
  const hub = $('hub').style; hub.left = `${dial.x}px`; hub.top = `${dial.y}px`;
  for (const [k, v] of Object.entries(words)) $('words').style[k] = `${v}px`;
  seat();
}
const clampX = (w, r) => Math.max(r * 1.2 + 24, w * 0.2);

// ---------- each frame ----------

/** The picture can't keep up with a real engine, so it's shown slowed down. */
const shown = (rpm) => (rpm <= 100 ? rpm : 100 * (rpm / 100) ** 0.27);

function frame(dt) {
  state.rpm += (target() - state.rpm) * (1 - Math.exp(-pull() * Math.min(1, dt)));
  dt = Math.min(0.05, dt);
  if (heard && state.on) state.rpm = heard.rpm;
  const vis = shown(state.rpm), before = state.hand;
  state.hand += vis * 6 * dt;
  if (heard && state.on && state.rpm < 102) { let off = heard.angle - (state.hand % 720); off -= 720 * Math.round(off / 720); state.hand += off * Math.min(1, dt * 5); if (state.hand < before) state.hand = before; }
  const fast = 460 * (view.tall ? 0.7 : 1) * (vis / 100) ** 0.75 * (view.w / 1440) ** 0.35;
  state.bangs.forEach(([d, p], i) => {
    const gone = Math.floor((state.hand - d) / 720) - Math.floor((before - d) / 720);
    if (gone > 0) { const late = ((((state.hand - d) % 720) + 720) % 720) / (vis * 6); state.glow[i] = 1; state.puffs[p].push({ s: late * fast, size: 1 }); }
    else state.glow[i] *= Math.exp(-dt * 9);
  });
  state.hand %= 720 * 1000;
  for (const [k, list] of state.puffs.entries()) { for (const q of list) q.s += fast * dt; state.puffs[k] = list.filter((q) => q.s < view.pipes[k].length_ + 80); }
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  view.pipes.forEach((p, k) => {
    const used = state.bangs.some((b) => b[1] === k);
    ctx.globalAlpha = used || state.puffs[k].length ? 1 : 0.28;
    drawPipe(ctx, p, view.tube, state.puffs[k], view.w);
    const q = p[Math.min(p.length - 1, Math.round((view.dial.r * 0.62) / 9))]; // a clamp in the pipe's own colour
    ctx.strokeStyle = PIPE[k]; ctx.lineWidth = view.tube * 0.55; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(q.x - q.nx * view.tube * 1.28, q.y - q.ny * view.tube * 1.28); ctx.lineTo(q.x + q.nx * view.tube * 1.28, q.y + q.ny * view.tube * 1.28); ctx.stroke();
    ctx.globalAlpha = 1;
  });
  drawDial(ctx, view.dial, state.bangs, state.glow, state.hand % 720, 0.25 + 1.6 * Math.min(1, (vis - 60) / 260));
  tellTale();
}

let said = '';
function tellTale() {
  $('rpm').textContent = state.rpm < 1000 ? Math.round(state.rpm) : (Math.round(state.rpm / 20) * 20).toLocaleString('en');
  const hz = rate(state.bangs, state.rpm), slow = state.rpm / shown(state.rpm);
  let s = hz < 14 ? `${hz < 10 ? hz.toFixed(1) : Math.round(hz)} bangs a second. You can count it.`
    : hz < 28 ? `${Math.round(hz)} bangs a second. Too fast to count, too slow to hum.`
      : `${Math.round(hz)} bangs a second: a note, about ${note(hz)}.`;
  if (slow > 1.5) s += ` The picture is slowed ${Math.round(slow)} times.`;
  if (s !== said) $('hear').textContent = said = s;
  $('mid').textContent = state.revving ? 'Revving' : 'How fast?';
}

let last = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = (now - last) / 1000;
  last = now;
  frame(dt);
}

function open() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (ENGINES.some((e) => e.id === h)) return use(h);
  const own = h.split('.').map((t) => /^(\d{1,3})([rb])$/.exec(t)).filter(Boolean).map((m) => [Math.min(719, +m[1]), m[2] === 'b' ? 1 : 0]).slice(0, 16);
  return own.length ? use('own', own) : use('crossv8');
}

$('throttle').value = toSlider(state.base);
speak();
open();
place();
const chosen = document.querySelector('#engines [aria-pressed="true"]');
if (chosen) $('engines').scrollLeft = chosen.offsetLeft - ($('engines').clientWidth - chosen.offsetWidth) / 2;
addEventListener('resize', place);
addEventListener('hashchange', open);
document.fonts?.ready.then(place);
if (byHand) window.lab = { state, frame, use, rev, place, power, toSlider, get view() { return view; } };
else requestAnimationFrame((t) => { last = t; loop(t); });
