import { Ring, CARS, YOU, DT } from './ring.js';
import { Past, painter } from './past.js';
import { drawRoad, drawGauge } from './cars.js';
import { Judge } from './judge.js';

const $ = (id) => document.getElementById(id);
const PACE = 2; // road seconds per real second
const query = new URLSearchParams(location.search);
const byHand = query.has('step'); // cranked by a test or a recorder

function dice(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

let ring;
const past = new Past();
const judge = new Judge();
const braking = new Float32Array(CARS);
const paintPast = painter($('past'), past);
const road = $('road'), ctx = road.getContext('2d');

function step() {
  ring.step();
  past.record(ring, DT);
  judge.watch(ring, DT);
}
/** Twenty-two evenly spaced cars, left alone until a jam has formed. */
function jam() {
  ring = new Ring({ rand: dice(byHand ? 5 : Math.random() * 1e9) });
  for (let t = 0; t < 175; t += DT) step();
}
jam();

// ---------- where things go ----------

let view;
function place() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  const small = w <= 860 && h >= w;
  const top = small ? $('say').getBoundingClientRect().top : 0;
  const head = small ? document.querySelector('header').getBoundingClientRect().bottom : 0;
  const x = small ? w / 2 : w * 0.62, y = small ? (head + top) / 2 : h / 2;
  const size = small ? Math.min(w, (top - head) * 1.02) : Math.min(h, w * 0.74);
  const r = size * (small ? 0.33 : 0.29), width = r * 0.17;
  const outer = small ? Math.max(w * 0.75, r * 2) : x - $('panel').getBoundingClientRect().right + 90;
  view = { w, h, dpr, x, y, road: r, width, inner: r + width / 2, outer, scale: Math.max(0.62, (outer - r) / 560) };
  road.width = Math.round(w * dpr); road.height = Math.round(h * dpr);
  document.documentElement.style.setProperty('--disc', `${r - width / 2}px`);
  $('hub').style.left = `${x}px`; $('hub').style.top = `${y}px`;
}

// ---------- who is driving ----------

let cheered = false;
function hand(driver) {
  cheered = false;
  document.body.classList.remove('fresh', 'won');
  $('won').hidden = true;
  ring.driver = driver;
  ring.pedal = false;
  judge.begin(ring);
  until = 0;
  for (const b of document.querySelectorAll('[data-driver]')) b.setAttribute('aria-checked', b.dataset.driver === driver);
}

function press(on) {
  if (cheered) return; // the win stays up until you choose what's next
  if (on && ring.driver !== 'you') hand('you');
  ring.pedal = on;
}

for (const b of document.querySelectorAll('[data-driver]')) b.addEventListener('click', () => { hand(b.dataset.driver); b.blur(); });
addEventListener('pointerdown', (e) => { if (!e.target.closest('button') && e.isPrimary) press(true); });
for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, () => press(false));
addEventListener('contextmenu', (e) => e.preventDefault());
const GO = [' ', 'ArrowUp', 'w', 'W'];
addEventListener('keydown', (e) => { if (GO.includes(e.key) && !(e.key === ' ' && e.target.closest?.('button'))) { e.preventDefault(); if (!e.repeat) press(true); } });
addEventListener('keyup', (e) => { if (GO.includes(e.key)) press(false); });

// ---------- a win ----------

function cheer() {
  cheered = true;
  ring.driver = 'robot'; // so that you can let go without the jam coming back
  $('time').textContent = clock(judge.took / PACE);
  $('share').textContent = 'Share your time';
  $('won').hidden = false;
  document.body.classList.add('won');
}

$('share').addEventListener('click', async () => {
  const text = `I cleared the traffic jam in ${clock(judge.took / PACE)} by driving well. Can you?`, url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ title: 'One Good Driver', text, url });
    else { await navigator.clipboard.writeText(`${text} ${url}`); $('share').textContent = 'Copied'; }
  } catch (e) { if (e.name !== 'AbortError') $('share').textContent = "Couldn't copy it"; }
});
$('again').addEventListener('click', () => { jam(); hand('you'); $('again').blur(); });

// ---------- words ----------

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function words() {
  const { driver } = ring, j = judge;
  if (cheered) return 'One good driver was enough. You can let go: the car holds its speed now.';
  const crawl = ring.v.reduce((n, v) => n + (v < 2.2), 0);
  if (j.calm) {
    if (driver === 'robot') return 'Gone. One steady car was enough.';
    return 'It flows, for now. Give it a minute.';
  }
  if (driver === 'people') return crawl ? `${crawl} ${crawl === 1 ? 'car is' : 'cars are'} crawling, for no reason at all.` : 'Everyone closes every gap. Watch it bunch up.';
  if (driver === 'robot') return 'It holds one speed and lets a gap open. The jam runs into the gap.';
  const t = j.since / PACE;
  if (t < 9) return 'Hold anywhere to drive. Let go to slow down.';
  if (ring.gap(YOU) < 6 && ring.v[YOU] < 4) return 'Too close. You just joined the jam.';
  if (ring.gap(YOU) > 55) return "That's plenty of room. Speed up a little.";
  return t < 24 ? "Leave a gap, and arrive after the jam has gone." : 'Try to hold the average speed and never stop.';
}

let spoken = '', until = 0;
function speak(now) {
  $('kmh').textContent = Math.round(ring.v[YOU] * 3.6);
  $('average').textContent = `average: ${Math.round(judge.average * 3.6)}`;
  const s = words();
  if (s !== spoken && now > until) { $('say').textContent = spoken = s; until = now + 1.2; }
}

// ---------- each frame ----------

let owed = 0, clockTime = 0;
function frame(dt) {
  owed += Math.min(0.1, dt) * PACE;
  while (owed >= DT) { step(); owed -= DT; }
  clockTime += dt;
  for (let i = 0; i < CARS; i++) braking[i] += ((ring.a[i] < -0.45 ? 1 : 0) - braking[i]) * Math.min(1, dt * 14);
  paintPast(view);
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  drawRoad(ctx, view, ring, braking);
  if (ring.driver === 'you' && !document.body.classList.contains('won')) drawGauge(ctx, view, ring.v[YOU], judge.average);
  if (judge.calm && ring.driver === 'you' && !cheered) cheer();
  speak(clockTime);
}

let last = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = (now - last) / 1000;
  last = now;
  frame(dt);
}

judge.begin(ring);
document.body.classList.add('fresh');
speak(0.1);
place();
addEventListener('resize', place);
document.fonts?.ready.then(place);
if (byHand) window.lab = { step, get ring() { return ring; }, past, judge, frame, hand, press, place };
else requestAnimationFrame((t) => { last = t; loop(t); });
