import '@fontsource-variable/bricolage-grotesque/standard.css';
import './ui/style.css';
import { Breeder } from './sim/evolve.js';
import { START, STATIONS, LENGTH, FLOOR, cover, shape, outline, HIGH } from './sim/car.js';
import { VIEW } from './sim/smoke.js';
import { mapping, drawCar, drawCargo, drawRoad, RATIO, CLAY } from './ui/draw.js';

const $ = (id) => document.getElementById(id);
const SIZE = 16;
const SETTLE = 2200, AVERAGE = 1600; // steps
const FIRST = { settle: 2600, average: 4500 }; // the start is the yardstick, so measure it for longer
const LAST = 16; // generations before the final comparison
const PROOF = { settle: 5000, average: 20000 };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const byHand = new URLSearchParams(location.search).has('step'); // cranked by a test or a recorder

const state = {
  mode: 'breed', // breed, judge, proof, done, draw
  paused: false,
  origin: 'brick',
  start: null,
  breeder: null,
  designs: [], shown: [], // genes in the tunnels, genes as drawn (easing between generations)
  drag: [], order: [],
  running: Array(SIZE).fill(null),
  progress: Array(SIZE).fill(0),
  base: null, // drag of the starting shape
  history: [], // per generation: { best, genes, all }
  clock: 0,
};

// ---------- workers ----------

const tiles = Array.from({ length: SIZE }, () => {
  const make = (k) => { const c = document.createElement('canvas'); c.width = VIEW.w * k; c.height = VIEW.h * k; return { c, x: c.getContext('2d') }; };
  return { smoke: make(VIEW.fine), field: make(1) };
});
const crew = [];
let epoch = 0; // readings from an abandoned generation are ignored

async function hire() {
  const cores = navigator.hardwareConcurrency || 4;
  const count = Math.max(1, Math.min(SIZE, cores > 4 ? cores - 1 : cores));
  await Promise.all(Array.from({ length: count }, (_, k) => new Promise((ready) => {
    const w = new Worker(new URL('./sim/worker.js', import.meta.url), { type: 'module' });
    const hand = { w, ids: [], busy: false };
    for (let i = k; i < SIZE; i += count) hand.ids.push(i);
    w.onmessage = ({ data }) => {
      if (data.type === 'open') { ready(); return; }
      hand.busy = false;
      hand.done?.();
      receive(data);
    };
    w.postMessage({ type: 'open', ids: hand.ids });
    crew.push(hand);
  })));
}

function receive({ epoch: from, results, frames }) {
  for (const f of frames) {
    const t = tiles[f.i];
    t.smoke.x.putImageData(new ImageData(f.smoke, VIEW.w * VIEW.fine), 0, 0);
    t.field.x.putImageData(new ImageData(f.field, VIEW.w), 0, 0);
    if (from === epoch) { state.progress[f.i] = f.progress; state.running[f.i] = f.running; }
  }
  if (from !== epoch) return;
  for (const r of results) state.drag[r.i] = r.drag;
}

function load(designs, settle, average) {
  epoch++;
  state.drag = [];
  state.running.fill(null);
  state.progress.fill(0);
  for (const hand of crew) {
    const jobs = hand.ids.filter((i) => designs[i]).map((i) => ({ i, genes: designs[i], settle, average }));
    hand.w.postMessage({ type: 'load', epoch, jobs });
  }
}

/** Ask everyone who has answered the last request for new pictures. */
function look() {
  for (const h of crew) if (!h.busy) { h.busy = true; h.w.postMessage({ type: 'look' }); }
}

function hold() {
  for (const h of crew) h.w.postMessage({ type: 'hold' });
}

/** Run a fixed number of steps everywhere, for tests and recordings. */
function crank(steps) {
  return Promise.all(crew.map((h) => new Promise((ok) => { h.done = ok; h.w.postMessage({ type: 'work', steps }); })));
}

// ---------- the breeding programme ----------

function begin(origin, genes) {
  Object.assign(state, {
    origin, start: genes, mode: 'breed', base: null, history: [], order: [], clock: 0,
    breeder: new Breeder(genes, { size: SIZE, seed: (Math.random() * 1e9) | 0 }),
  });
  if (byHand) state.breeder = new Breeder(genes, { size: SIZE, seed: 3 });
  document.body.classList.remove('drawing');
  for (const b of document.querySelectorAll('[data-start]')) b.setAttribute('aria-pressed', b.dataset.start === origin);
  $('drop').textContent = '0%';
  $('dropNote').textContent = 'Measuring the starting shape';
  if (state.paused) pause();
  $('pause').textContent = 'Pause';
  $('hint').classList.remove('on');
  next();
  drawChart();
  drawLine();
}

function next() {
  state.designs = state.breeder.litter();
  if (state.shown.length !== SIZE) state.shown = state.designs.map(() => [...state.start]);
  state.mode = 'breed';
  state.clock = 0;
  if (state.base === null) load(state.designs, FIRST.settle, FIRST.average);
  else load(state.designs, SETTLE, AVERAGE);
}

const NAMES = { brick: 'the brick', saloon: 'the saloon', pickup: 'the pickup', own: 'your drawing' };

function judge() {
  const drag = [...state.drag];
  if (state.base === null) state.base = drag[0];
  state.order = state.breeder.learn(state.designs, drag);
  const top = state.order[0];
  state.history.push({ best: drag[top], genes: state.designs[top], all: drag });
  state.mode = 'judge';
  state.clock = 0;
  const g = state.history.length;
  const best = state.history.reduce((a, b) => (b.best < a.best ? b : a));
  show(best.best / state.base);
  $('dropNote').textContent = `drag against ${NAMES[state.origin]}, after ${g} generation${g > 1 ? 's' : ''}`;
  drawChart();
  drawLine();
}

function show(share) {
  const p = Math.round((share - 1) * 100);
  $('drop').textContent = `${p > 0 ? '+' : p < 0 ? '\u2212' : ''}${Math.abs(p)}%`;
}

/** Long, careful runs of the start and the winner, side by side. */
function prove() {
  state.mode = 'proof';
  state.clock = 0;
  const mean = state.breeder.mean;
  const designs = [];
  designs[0] = state.start;
  designs[1] = mean;
  state.pair = [state.start, mean];
  state.designs = state.designs.map((d, i) => designs[i] ?? d);
  state.shown[0] = [...state.start];
  state.shown[1] = [...mean];
  load(designs, PROOF.settle, PROOF.average);
  $('dropNote').textContent = 'Last check: a longer run of the first and the final shape';
}

function conclude() {
  state.mode = 'done';
  const share = state.drag[1] / state.drag[0];
  show(share);
  $('dropNote').textContent = `drag against ${NAMES[state.origin]}, after ${state.history.length} generations and a longer check`;
  $('pause').textContent = 'Keep breeding';
}

// ---------- drawing on the wall ----------

const wall = $('wall'), ctx = wall.getContext('2d');
const ease = (t) => t * t * (3 - 2 * t);

function layout() {
  const w = wall.clientWidth;
  const single = state.mode === 'draw';
  const pair = state.mode === 'proof' || state.mode === 'done';
  const cols = single || (pair && w > 0) ? 1 : w < 620 ? 2 : 4;
  const rows = single ? 1 : pair ? 2 : SIZE / cols;
  const gap = w < 620 ? 3 : 4;
  const tw = (w - gap * (cols - 1)) / cols;
  let th = tw / RATIO;
  if (rows <= 2) { // big views lose some sky so that they fit on the screen
    const room = innerHeight - wall.getBoundingClientRect().top - scrollY - 40;
    th = Math.max(tw * 0.32, Math.min(th, (room - gap * (rows - 1)) / rows));
  }
  return { cols, rows, gap, tw, th, h: rows * th + (rows - 1) * gap, count: single ? 1 : pair ? 2 : SIZE };
}

function size() {
  const { h } = layout();
  const dpr = Math.min(2, devicePixelRatio || 1);
  wall.style.height = `${h}px`;
  const W = Math.round(wall.clientWidth * dpr), H = Math.round(h * dpr);
  if (wall.width !== W || wall.height !== H) { wall.width = W; wall.height = H; }
  return dpr;
}

function paint(dt) {
  const dpr = size();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, wall.clientWidth, wall.clientHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const L = layout();
  if (state.mode === 'draw') { paintSketch(L); return; }
  const k = calm ? 1 : 1 - Math.exp(-dt * 7);
  state.shown.forEach((s, i) => s.forEach((v, j) => { s[j] = v + (state.designs[i][j] - v) * k; }));
  for (let i = 0; i < L.count; i++) {
    const x = (i % L.cols) * (L.tw + L.gap), y = Math.floor(i / L.cols) * (L.th + L.gap);
    const full = L.tw / RATIO, top = y + L.th - full;
    const map = mapping(x, top, L.tw);
    const t = tiles[i];
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, L.tw, L.th); ctx.clip();
    ctx.drawImage(t.field.c, x, top, L.tw, full);
    ctx.drawImage(t.smoke.c, x, top, L.tw, full);
    drawRoad(ctx, x, L.tw, map);
    drawCar(ctx, state.shown[i], map, { detail: L.tw > 200 });
    label(i, x, y, L, map);
    ctx.restore();
  }
}

function label(i, x, y, L, map) {
  const big = L.count === 2;
  const f = big ? Math.max(17, L.tw * 0.036) : Math.max(13, L.tw * 0.062);
  const base = big ? (state.drag[0] ?? state.running[0]) : state.base;
  const value = state.drag[i] ?? state.running[i];
  ctx.font = `700 ${f}px "Bricolage Grotesque Variable", sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f4faf8';
  let text = '';
  if (big) text = i === 0 ? `Start: ${NAMES[state.origin]}` : `Generation ${state.history.length}`;
  else if (value != null && base && value < 40) { const p = Math.round((value / base - 1) * 100); text = `${p > 0 ? '+' : p < 0 ? '\u2212' : ''}${Math.abs(p)}%`; }
  else if (state.base === null && i === 0) text = 'start';
  if (text) {
    const m = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(9, 38, 47, 0.62)';
    ctx.fillRect(x, y, m + f * 0.9, f * 1.5);
    ctx.fillStyle = '#f4faf8';
    ctx.fillText(text, x + f * 0.45, y + f * 0.32);
  }
  if (big && i === 1 && base && value) {
    const p = Math.round((value / base - 1) * 100), t = `${p < 0 ? '\u2212' : '+'}${Math.abs(p)}% drag`;
    ctx.textAlign = 'right';
    ctx.fillText(t, x + L.tw - f * 0.6, y + f * 0.32);
    ctx.textAlign = 'left';
  }
  if (state.mode === 'judge') {
    const rank = state.order.indexOf(i);
    const t = ease(Math.min(1, state.clock / 0.35));
    if (rank >= SIZE / 2) { ctx.fillStyle = `rgba(211, 220, 217, ${0.72 * t})`; ctx.fillRect(x, y, L.tw, L.th); }
    if (rank === 0) { const b = Math.max(3, L.tw * 0.014); ctx.strokeStyle = '#ffd45c'; ctx.lineWidth = b * 2 * t; ctx.strokeRect(x, y, L.tw, L.th); }
  }
}

function fit(canvas) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { c, w, h };
}

function drawChart() {
  const { c, w, h } = fit($('chart'));
  const n = Math.max(LAST, state.history.length);
  const top = 1.25;
  const X = (g) => 38 + ((g + 0.5) / n) * (w - 42), Y = (v) => 8 + (1 - Math.min(top, v) / top) * (h - 26);
  c.font = '500 12px "Bricolage Grotesque Variable", sans-serif';
  c.fillStyle = '#4b6166'; c.strokeStyle = '#b3c1be'; c.lineWidth = 1;
  for (const v of [0, 0.5, 1]) {
    c.beginPath(); c.moveTo(38, Y(v)); c.lineTo(w, Y(v)); c.stroke();
    c.textAlign = 'right'; c.textBaseline = 'middle';
    c.fillText(`${v * 100}%`, 33, Y(v));
  }
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  c.fillText(w < 200 ? 'drag by generation' : 'drag of every design, by generation', 38, h - 2);
  c.fillStyle = 'rgba(179, 85, 44, 0.42)';
  state.history.forEach((g, i) => { for (const d of g.all) if (d < 40) { c.beginPath(); c.arc(X(i), Y(d / state.base), 2.1, 0, 7); c.fill(); } });
  c.strokeStyle = '#12262b'; c.lineWidth = 2.5; c.lineJoin = 'round';
  c.beginPath();
  let low = Infinity;
  state.history.forEach((g, i) => { low = Math.min(low, g.best); c.lineTo(X(i), Y(low / state.base)); });
  c.stroke();
}

/** Every generation's best outline, oldest faintest, newest solid. */
function drawLine() {
  const { c, w, h } = fit($('line'));
  const H = state.history;
  const tall = Math.max(...[state.start, ...H.map((g) => g.genes)].map((g) => Math.max(...outline(shape(g), 40).map((p) => p[1]))));
  const m = Math.min((w - 6) / LENGTH, (h - 6) / tall);
  const map = { m, X: (v) => (w - LENGTH * m) / 2 + v * m, Y: (v) => h - 3 - v * m };
  drawCar(c, H.length ? H[H.length - 1].genes : state.start, map);
  if (!H.length) return;
  c.lineJoin = 'round';
  [{ genes: state.start }, ...H.slice(0, -1)].forEach((g, i, all) => {
    c.strokeStyle = `rgba(18, 38, 43, ${i === 0 ? 0.85 : 0.1 + 0.3 * (i / all.length)})`;
    c.lineWidth = i === 0 ? 1.75 : 1;
    c.beginPath();
    outline(shape(g.genes), 60).forEach(([x, y], q) => (q ? c.lineTo(map.X(x), map.Y(y)) : c.moveTo(map.X(x), map.Y(y))));
    c.closePath(); c.stroke();
  });
}

// ---------- your own drawing ----------

let sketch = null;

function openSketch() {
  epoch++;
  hold();
  state.mode = 'draw';
  sketch = null;
  $('drop').textContent = '0%';
  $('dropNote').textContent = 'Draw a roof from nose to tail. Wherever it dips into a dashed box, it gets raised.';
  document.body.classList.add('drawing');
  wall.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}

/** Closer in than a tunnel, so that a finger can draw it. */
function sketchMap(L) {
  const m = Math.min((L.tw * 0.86) / LENGTH, (L.th * 0.9) / 2.2);
  const left = (L.tw - m * LENGTH) / 2;
  return { m, X: (v) => left + v * m, Y: (v) => L.th - 2 - v * m };
}

function paintSketch(L) {
  const map = sketchMap(L);
  ctx.fillStyle = '#174e5a'; ctx.fillRect(0, 0, L.tw, L.th);
  drawRoad(ctx, 0, L.tw, map);
  if (sketch && sketch.length > 1) {
    ctx.strokeStyle = '#e08a5b'; ctx.lineWidth = Math.max(4, map.m * 0.05); ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); sketch.forEach(([x, y]) => ctx.lineTo(map.X(x), map.Y(y))); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(244, 250, 248, 0.35)'; ctx.lineWidth = 1;
  for (const x of [0, LENGTH]) { ctx.beginPath(); ctx.moveTo(map.X(x), map.Y(0)); ctx.lineTo(map.X(x), map.Y(1.9)); ctx.stroke(); }
  drawCargo(ctx, map);
}

function toCar(e) {
  const r = wall.getBoundingClientRect(), map = sketchMap(layout());
  return [(e.clientX - r.left - map.X(0)) / map.m, (map.Y(0) - (e.clientY - r.top)) / map.m];
}

/** Roof heights from a stroke: the highest point drawn near each station. */
export function fromSketch(points) {
  const heights = STATIONS.map((s) => {
    let best = null, near = Infinity;
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      if ((x0 - s) * (x1 - s) <= 0 && x0 !== x1) best = Math.max(best ?? -Infinity, y0 + ((y1 - y0) * (s - x0)) / (x1 - x0));
    }
    if (best === null) for (const [x, y] of points) if (Math.abs(x - s) < near) { near = Math.abs(x - s); best = y; }
    return best;
  });
  return [...heights.map((h, i) => Math.min(HIGH[i], Math.max(0, h - cover(STATIONS[i])))), FLOOR, FLOOR];
}

wall.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'draw' || !e.isPrimary) return;
  try { wall.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  sketch = [toCar(e)];
});
wall.addEventListener('pointermove', (e) => {
  if (state.mode !== 'draw' || !sketch || !e.isPrimary || !(e.buttons & 1)) return;
  for (const m of e.getCoalescedEvents?.() ?? [e]) sketch.push(toCar(m));
});
wall.addEventListener('pointerup', () => {
  if (state.mode !== 'draw' || !sketch) return;
  const xs = sketch.map((p) => p[0]);
  if (sketch.length < 5 || Math.max(...xs) - Math.min(...xs) < LENGTH * 0.4) { sketch = null; hint('Draw a longer line, from the nose on the left to the tail on the right.'); return; }
  const genes = fromSketch(sketch);
  sketch = null;
  state.shown = Array.from({ length: SIZE }, () => [...genes]);
  begin('own', genes);
});

// ---------- buttons ----------

let hintTimer;
function hint(text, time = 4000) {
  $('hint').textContent = text;
  $('hint').classList.add('on');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => $('hint').classList.remove('on'), time);
}

function pause() {
  if (state.mode === 'done') { $('pause').textContent = 'Pause'; next(); return; }
  state.paused = !state.paused;
  if (state.paused) hold();
  $('pause').textContent = state.paused ? 'Carry on' : 'Pause';
  $('pause').setAttribute('aria-pressed', state.paused);
}
$('pause').addEventListener('click', pause);
$('own').addEventListener('click', openSketch);
for (const b of document.querySelectorAll('[data-start]')) {
  b.addEventListener('click', () => begin(b.dataset.start, [...START[b.dataset.start]]));
}
addEventListener('resize', () => { if (state.start) { drawChart(); drawLine(); } });

// ---------- each frame ----------

function frame(dt) {
  if (!state.paused) state.clock += dt;
  if (state.mode === 'breed' && Object.keys(state.drag).length === SIZE) judge();
  else if (state.mode === 'judge' && state.clock > (calm ? 0.8 : 1.3)) {
    if (state.history.length === LAST) prove(); else next();
  } else if (state.mode === 'proof' && state.drag[0] && state.drag[1]) conclude();
  paint(dt);
  const count = state.mode === 'proof' ? 2 : SIZE;
  const done = state.mode === 'draw' ? 0 : state.mode === 'judge' || state.mode === 'done' ? 1 : state.progress.slice(0, count).reduce((a, b) => a + b, 0) / count;
  $('bar').style.transform = `scaleX(${done})`;
}

let last = 0, looked = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!state.paused && state.mode !== 'draw' && now - looked > 30) { looked = now; look(); }
  frame(dt);
}

await hire();
begin('brick', [...START.brick]);
if (byHand) window.lab = { state, crank, frame, begin, openSketch, prove, fromSketch, START, hint };
else requestAnimationFrame((t) => { last = t; loop(t); });
