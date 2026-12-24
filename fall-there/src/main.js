import { R, heat, layerAt } from './earth.js';
import { straight, quickest, at, weight } from './tunnel.js';
import { slice, look } from './slice.js';
import { paint, readMap } from './paint.js';
import { roads, car, plane, INK } from './road.js';

const $ = (id) => document.getElementById(id);
const byHand = new URLSearchParams(location.search).has('step'); // cranked by a test or a recorder
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PACE = 125; // seconds of falling in a second of watching
const FLIGHT = { cruise: 870 / 3600, ground: 30 * 60 }; // km a second, and the time a plane loses climbing and landing

const [map, list] = await Promise.all([readMap('data/land.webp'), fetch('data/cities.json').then((r) => r.json())]);
const land = new Intl.DisplayNames(['en'], { type: 'region' });
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cities = list.map(([name, code, la, lo]) => ({ name: name.replace(/ City$/, (m) => (name === 'New York City' ? '' : m)), country: land.of(code) ?? code, at: [la, lo], key: '' }));
for (const c of cities) c.key = plain(c.name);

const state = { from: null, to: null, cut: null, trips: null, time: 0, falling: false, yaw: 0.12, tilt: 0.62, cam: null, goal: null, moving: 0 };
const earth = $('earth'), over = $('over'), ctx = over.getContext('2d');

// ---------- the trip ----------

const mins = (s) => { const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const flight = (km) => km / FLIGHT.cruise + FLIGHT.ground;
const hours = (s) => { const m = Math.round(s / 300) * 5; return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`; };
const thousands = (n) => Math.round(n).toLocaleString('en');
const deep = (km) => (km < 1 ? `${Math.round(km * 100) * 10} m` : km < 10 ? `${km.toFixed(1)} km` : `${thousands(km)} km`);

function go(from, to, start = true) {
  if (from === to) return;
  Object.assign(state, { from, to, cut: slice(from.at, to.at) });
  const { spread } = state.cut;
  state.trips = { straight: straight(spread), quickest: quickest(spread), km: spread * R };
  $('from').value = from.name; $('to').value = to.name;
  document.title = `Fall There: ${from.name} to ${to.name} in ${mins(state.trips.quickest.time)}`;
  if (!byHand) history.replaceState(null, '', `#${encodeURIComponent(from.key)}/${encodeURIComponent(to.key)}`);
  $('share').textContent = 'Copy link';
  state.time = 0;
  frame_(); // aim the camera
  state.falling = start;
  words();
}

// ---------- the camera ----------

let area = { x: 0, y: 0, w: 1, h: 1 }, W = 0, H = 0, dpr = 1, small = false;

/** Aim so that both tunnels fill the part of the page left free for them. */
function frame_() {
  if (!state.trips) return;
  const { straight: s, quickest: q, km } = state.trips, half = Math.max(...q.path.map((p) => Math.abs(p.x)));
  const top = R, low = R - q.deepest, whole = km > 6500;
  // a short hop is seen close up; a long one shows the whole Earth
  const wide = whole ? 2 * R * (small ? 1.12 : 1.02) : Math.min(2 * R * 1.02, half * 2.7 + 60), tall = whole ? 2 * R * 0.98 : (top - low) * 1.75 + 40;
  const scale = Math.min(area.w / wide, area.h / tall);
  const midY = whole ? 0 : (top + low) / 2 + (top - low) * 0.05, sx = area.x + area.w / 2 - W / 2, sy = area.y + area.h / 2 - H / 2;
  void s;
  state.goal = { x: 0, y: midY, scale, sx, sy };
  if (!state.cam) state.cam = { ...state.goal };
  state.moving = 1;
}

function camera(k = 1) {
  const g = state.cam, v = look({ yaw: state.yaw, tilt: state.tilt, x: 0, y: 0, scale: 1 });
  const x = g.x * v.right[0] + g.y * v.right[1], y = g.x * v.top[0] + g.y * v.top[1];
  return { ...v, scale: g.scale * k, x: x - g.sx / g.scale, y: y + g.sy / g.scale };
}

function place() {
  W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1);
  small = W <= 860 && H > W;
  if (small) {
    const top = $('trip').getBoundingClientRect().bottom + 6, bottom = $('panel').getBoundingClientRect().top - 2;
    area = { x: 8, y: top + 34, w: W - 16, h: Math.max(80, bottom - top - 40) };
  } else {
    const left = $('panel').getBoundingClientRect().right + 34;
    area = { x: left + 10, y: 46, w: W - left - 30, h: H - 66 };
  }
  over.width = Math.round(W * dpr); over.height = Math.round(H * dpr);
  state.cam = null;
  frame_();
}

let painted = '', job = null;
const put = (image) => { earth.width = image.width; earth.height = image.height; earth.getContext('2d').putImageData(image, 0, 0); };
/** A rough picture while the view moves, then a sharp one, a few rows a frame. */
function backdrop(quick) {
  const k = quick ? Math.min(0.5, Math.sqrt(150000 / (W * H))) : Math.min(dpr, Math.sqrt(3000000 / (W * H)));
  const cam = camera(k), key = [quick, W, H, cam.x, cam.y, cam.scale, state.yaw, state.tilt, state.from.key, state.to.key].join();
  if (key !== painted) { painted = key; job = paint(Math.round(W * k), Math.round(H * k), cam, state.cut, map, Math.max(2.6, 6.5 * k)); }
  if (!job) return;
  const t0 = performance.now();
  let step;
  do step = job.next(); while (!step.done && (quick || byHand || performance.now() - t0 < 7));
  if (step.done) { put(step.value); job = null; }
}

// ---------- each frame ----------

let card = null; // where the readings were in the last frame, so that layer names can make way
const SHORT = { quickest: 'quickest', straight: 'straight' };
function draw() {
  const cam = camera(), { trips, cut, time } = state;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  roads(ctx, cam, W, H, trips, [state.from.name, state.to.name], small, area, card);
  card = null;
  const flown = Math.min(1, Math.max(0, time - FLIGHT.ground / 2) * FLIGHT.cruise / trips.km);
  plane(ctx, cam, W, H, (flown - 0.5) * cut.spread, small);
  for (const way of Object.keys(SHORT).reverse()) {
    const trip = trips[way], p = at(trip, time);
    const q = car(ctx, cam, W, H, p, way === 'quickest' ? '#fff' : '#ff8ba0', small);
    if (way === 'quickest' && time > 0 && time < trip.time) tag(q, p, trip);
  }
}

/** What it's like in there, on a card beside the car. */
function tag(q, p, trip) {
  const felt = weight(trip, state.time, state.cut.axis).total;
  const rows = [[`${thousands(p.depth)} km`, 'down'], [`${thousands(p.v * 3600)} km/h`, ''], [`${thousands(Math.round(heat(p.depth) / 50) * 50)} °C`, 'outside'], [felt < 0.06 ? 'Weightless' : `${felt.toFixed(1)}×`, felt < 0.06 ? '' : 'your weight']];
  const f = small ? 14 : 18, w = small ? 134 : 172, h = rows.length * f * 1.36 + f * 0.9;
  const x = Math.max(area.x + 4, Math.min(area.x + area.w - w - 4, q[0] - w / 2));
  let y = q[1] + (small ? 16 : 24);
  if (y + h > area.y + area.h) y = q[1] - h - (small ? 16 : 24);
  if (y < area.y + 4) y = area.y + area.h - h - 4; // no room above or below the car on a short screen
  card = { x, y, w, h };
  ctx.fillStyle = INK; ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  rows.forEach(([a, b], i) => {
    const ty = y + f * 1.1 + i * f * 1.36;
    ctx.font = `700 ${f}px "Familjen Grotesk Variable", sans-serif`; ctx.fillStyle = '#fff'; ctx.fillText(a, x + f * 0.75, ty);
    const m = ctx.measureText(`${a} `).width; ctx.font = `500 ${f}px "Familjen Grotesk Variable", sans-serif`; ctx.fillStyle = '#f7b7c3'; ctx.fillText(b, x + f * 0.75 + m, ty);
  });
}

function words() {
  const { trips, time, from, to } = state, { quickest: q, straight: s, km } = trips, row = (w) => document.querySelector(`[data-way="${w}"]`);
  const set = (w, big, note, won) => { const r = row(w); r.children[2].textContent = big; r.children[3].textContent = note; r.classList.toggle('won', won); };
  set('quickest', mins(Math.min(time || q.time, q.time)), `dives ${deep(q.deepest)}`, time >= q.time);
  set('straight', mins(Math.min(time || s.time, s.time)), `${deep(s.deepest)} down at the middle`, time >= s.time);
  const flown = Math.min(km, Math.max(0, time - FLIGHT.ground / 2) * FLIGHT.cruise);
  set('plane', hours(flight(km)), time ? `${thousands(flown)} km so far, of ${thousands(km)}` : `about, for ${thousands(km)} km round the outside`, flown >= km);
  const p = at(q, time);
  let t;
  if (!time) t = `${from.name} to ${to.name} in ${mins(q.time)}. No engine.`;
  else if (time < q.time) t = { Crust: p.i < q.path.length / 2 ? 'Through the crust, and dropping.' : 'Slowing down. The surface is close.', 'Upper mantle': 'Hot rock on all sides.', 'Lower mantle': 'Solid rock, creeping a few centimetres a year.', 'Outer core': 'This is an ocean of liquid iron.', 'Inner core': 'Solid iron, about as hot as the face of the Sun.' }[layerAt(p.r).name];
  else if (time < s.time) t = `You're in ${to.name}. You stopped by yourself, right at the surface.`;
  else t = `Both tunnels have arrived. The plane is ${flight(km) < s.time ? 'there too' : `only ${thousands(flown)} km from home`}.`;
  if ($('tale').textContent !== t) $('tale').textContent = t;
  $('drop').textContent = state.falling ? 'Hold on' : time ? 'Fall again' : 'Let go';
  if (document.activeElement !== $('clock') || state.falling) $('clock').value = (1000 * time) / (s.time * 1.02);
}

function tick(dt) {
  if (state.moving && state.cam) {
    const k = calm ? 1 : 1 - Math.exp(-dt * 7), a = state.cam, b = state.goal;
    // zoom about a point that stays put on the screen, so that the cities never leave the view
    const was = a.scale, gap = 1 / was - 1 / b.scale;
    a.scale *= (b.scale / was) ** k;
    const j = Math.abs(gap * b.scale) > 0.02 ? (1 / was - 1 / a.scale) / gap : k;
    for (const n of ['x', 'y']) a[n] += (b[n] - a[n]) * j;
    for (const n of ['sx', 'sy']) a[n] += (b[n] - a[n]) * k;
    if (Math.abs(Math.log(b.scale / a.scale)) < 0.002 && Math.abs(b.y - a.y) * a.scale < 0.4) { Object.assign(a, b); state.moving = 0; }
  }
  if (state.falling && !state.moving) {
    state.time += dt * PACE;
    if (state.time >= state.trips.straight.time * 1.02) { state.time = state.trips.straight.time * 1.02; state.falling = false; }
  }
  backdrop(state.moving > 0 || turning);
  draw();
  words();
}

// ---------- controls ----------

$('drop').addEventListener('click', () => { state.time = 0; state.falling = true; });
$('clock').addEventListener('input', () => { state.falling = false; state.time = (+$('clock').value / 1000) * state.trips.straight.time * 1.02; });
$('any').addEventListener('click', () => { const pick = () => cities[Math.floor(Math.random() * 420)]; let a = pick(), b = pick(); while (a === b) b = pick(); go(a, b); });
$('share').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); $('share').textContent = 'Copied'; } catch { $('share').textContent = "Couldn't copy"; }
});
$('trip').addEventListener('submit', (e) => e.preventDefault());

let turning = false, held = null;
over.addEventListener('pointerdown', (e) => { held = [e.clientX, e.clientY]; over.setPointerCapture(e.pointerId); });
over.addEventListener('pointermove', (e) => {
  if (!held) return;
  turning = true;
  state.yaw = Math.max(-0.9, Math.min(0.9, state.yaw - (e.clientX - held[0]) * 0.004));
  state.tilt = Math.max(0.08, Math.min(1.15, state.tilt + (e.clientY - held[1]) * 0.004));
  held = [e.clientX, e.clientY];
});
for (const n of ['pointerup', 'pointercancel']) over.addEventListener(n, () => { held = null; turning = false; });

// picking a city: type a few letters, choose from the list
let open = null, found = [], pick = 0;
function find(text) {
  const t = plain(text.trim());
  if (!t) return cities.slice(0, 8);
  const starts = cities.filter((c) => c.key.startsWith(t)), inside = cities.filter((c) => !c.key.startsWith(t) && (c.key.includes(t) || plain(c.country).startsWith(t)));
  return [...starts, ...inside].slice(0, 30);
}
function show(input) {
  open = input; found = find(input.value); pick = 0;
  const box = $('list');
  box.replaceChildren(...(found.length ? found : [null]).map((c, i) => {
    const li = document.createElement('li');
    li.setAttribute('role', 'option');
    if (!c) { li.textContent = 'Only bigger cities are on the list. Try one nearby.'; return li; }
    li.append(c.name, Object.assign(document.createElement('span'), { textContent: c.country }));
    li.addEventListener('pointerdown', (e) => { e.preventDefault(); choose(i); });
    return li;
  }));
  box.style.top = `${input.parentElement.offsetTop + input.parentElement.offsetHeight + 4}px`;
  box.hidden = false; input.setAttribute('aria-expanded', true);
  mark();
}
function mark() { [...$('list').children].forEach((li, i) => { li.setAttribute('aria-selected', i === pick && found.length > 0); if (i === pick) li.scrollIntoView({ block: 'nearest' }); }); }
function shut() { $('list').hidden = true; if (open) open.setAttribute('aria-expanded', false); open = null; }
function choose(i) {
  const c = found[i], input = open;
  if (!c || !input) return;
  shut(); input.blur();
  const other = input.id === 'from' ? state.to : state.from;
  if (c === other) go(state.to, state.from); else if (input.id === 'from') go(c, state.to); else go(state.from, c);
}
for (const id of ['from', 'to']) {
  const input = $(id);
  input.addEventListener('focus', () => { input.select(); open = input; found = []; });
  input.addEventListener('input', () => show(input));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if ($('list').hidden) show(input); else { pick = (pick + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length; mark(); } }
    if (e.key === 'Enter') { e.preventDefault(); if (!$('list').hidden) choose(pick); }
    if (e.key === 'Escape') input.blur();
  });
  input.addEventListener('blur', () => { shut(); input.value = state[id].name; });
}

// ---------- start ----------

function read() {
  const [a, b] = decodeURIComponent(location.hash.slice(1)).split('/').map((k) => cities.find((c) => c.key === k));
  const by = (k) => cities.find((c) => c.key === k);
  if (a && b && a !== b) go(a, b); else go(by('bengaluru'), by('san francisco'));
}

let last = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  tick(dt);
}
await document.fonts.load('20px "Bagel Fat One"').catch(() => {});
read();
place();
addEventListener('resize', place);
addEventListener('hashchange', read);
if (byHand) window.lab = { state, tick, go, place, cities, by: (k) => cities.find((c) => c.key === k), find };
else requestAnimationFrame((t) => { last = t; loop(t); });
