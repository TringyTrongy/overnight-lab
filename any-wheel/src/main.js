import { N, SHAPES, bites, flat, middle, pack, rim, road, unpack, wheel, where } from './wheel.js';
import { chai } from './chai.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step');
const INK = '#0b3b32', RUST = '#ff6a3d', PAPER = '#fffdf4', LEAF = '#148060', SUN = '#ffd23f', TEA = '#b8622c', RED = '#e0123c';
const canvas = $('ride'), c = canvas.getContext('2d'), pad = $('pad'), p = pad.getContext('2d');
let W = 1, H = 1, dpr = 1, unit = 60, line = 0, PW = 1, PH = 1, sunTop = 0;

const s = { r: null, track: null, last: null, blend: 1, points: null, axle: null, key: 'square', own: true, mix: 1, x: 0, turns: [0, 1.3], tall: 1, bite: null, pen: null, hold: false, show: 0, wait: 0, t: 0 };
const glass = chai(), FAST = 3.1;

// ---------- making a wheel ----------

function use(r, now = false) { s.last = s.blend > 0.5 ? s.track : s.last; s.r = r; s.track = road(r); s.blend = now || !s.last ? 1 : 0; s.tall = Math.max(...r); s.bite = bites(r, s.track); let h = 0; for (let i = 0; i < 40; i++) h += flat(r, (i / 40) * 2 * Math.PI).height / 40; s.flatY = -h; s.turns = [where(s.track, s.x).turn, s.turns[1]]; }
function pick(key) { const f = SHAPES[key]; s.key = key; s.points = f.points; s.axle = f.axle || middle(f.points); use(wheel(s.points, s.axle)); mark(); }
function mark() { for (const b of $('shapes').children) b.setAttribute('aria-pressed', b.dataset.key === s.key); paintPad(); }

/** Smooth out a shaky hand a little, and space the points evenly. */
function tidy(raw) {
  const loop = [...raw, raw[0]], long = [0]; for (let i = 1; i < loop.length; i++) long.push(long[i - 1] + Math.hypot(loop[i][0] - loop[i - 1][0], loop[i][1] - loop[i - 1][1]));
  const M = 160, total = long[long.length - 1], even = []; let k = 0;
  for (let i = 0; i < M; i++) { const d = (i / M) * total; while (k < long.length - 2 && long[k + 1] < d) k++; const f = (d - long[k]) / (long[k + 1] - long[k] || 1); even.push([loop[k][0] + (loop[k + 1][0] - loop[k][0]) * f, loop[k][1] + (loop[k + 1][1] - loop[k][1]) * f]); }
  return even.map((_, i) => { let x = 0, y = 0, w = 0; for (let j = -2; j <= 2; j++) { const q = even[(i + j + M) % M], g = [6, 4, 1][Math.abs(j)]; x += q[0] * g; y += q[1] * g; w += g; } return [x / w, y / w]; });
}

function fit() { const xs = s.points.map((q) => q[0]), ys = s.points.map((q) => q[1]), a = Math.min(...xs), b = Math.max(...xs), l = Math.min(...ys), u = Math.max(...ys), k = Math.min(PW * 0.76 / (b - a), PH * 0.7 / (u - l)); return { k, x: PW / 2 - ((a + b) / 2) * k, y: PH / 2 + ((l + u) / 2) * k }; }
function paintPad() {
  p.clearRect(0, 0, PW, PH); p.lineJoin = p.lineCap = 'round';
  p.fillStyle = 'rgba(11,59,50,.13)'; for (let x = 14; x < PW; x += 20) for (let y = 14; y < PH; y += 20) { p.beginPath(); p.arc(x, y, 1.6, 0, 7); p.fill(); }
  if (s.pen) { p.strokeStyle = RUST; p.lineWidth = 7; p.beginPath(); s.pen.forEach(([x, y]) => p.lineTo(x, y)); p.stroke(); if (s.pen.length > 4) { p.setLineDash([3, 11]); p.lineWidth = 4; p.beginPath(); p.moveTo(...s.pen.at(-1)); p.lineTo(...s.pen[0]); p.stroke(); p.setLineDash([]); } return; }
  if (!s.points) return;
  const f = fit(), X = (q) => [f.x + q[0] * f.k, f.y - q[1] * f.k];
  p.beginPath(); s.points.forEach((q) => p.lineTo(...X(q))); p.closePath(); p.fillStyle = RUST; p.fill(); p.lineWidth = 5; p.strokeStyle = INK; p.stroke();
  const [ax, ay] = X(s.axle); p.beginPath(); p.arc(ax, ay, 13, 0, 7); p.fillStyle = SUN; p.fill(); p.lineWidth = 4; p.stroke(); p.beginPath(); p.arc(ax, ay, 3, 0, 7); p.fillStyle = INK; p.fill();
  p.font = '600 15px Baloo'; p.textAlign = 'center'; p.fillStyle = INK; p.fillText(PW > 210 ? 'Draw over it, or drag the dot' : 'Draw over it', PW / 2, PH - 11);
}

let drag = null;
const spot = (e) => { const b = pad.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
pad.addEventListener('pointerdown', (e) => {
  mine(); pad.setPointerCapture(e.pointerId); const q = spot(e), f = s.points && fit();
  if (f && Math.hypot(q[0] - f.x - s.axle[0] * f.k, q[1] - f.y + s.axle[1] * f.k) < 26) drag = { axle: true, f }; else { drag = {}; s.pen = [q]; } paintPad();
});
pad.addEventListener('pointermove', (e) => {
  if (!drag) return; const q = spot(e);
  if (drag.axle) { s.axle = [(q[0] - drag.f.x) / drag.f.k, (drag.f.y - q[1]) / drag.f.k]; use(wheel(s.points, s.axle), true); paintPad(); say(); } else { const l = s.pen.at(-1); if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 2.5) { s.pen.push(q); paintPad(); } }
});
for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => {
  if (!drag) return; const pen = s.pen; s.pen = null;
  if (!drag.axle && pen) {
    const xs = pen.map((q) => q[0]), ys = pen.map((q) => q[1]), big = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (pen.length > 8 && big > 40) { s.points = tidy(pen).map(([x, y]) => [x, -y]); s.axle = middle(s.points); s.key = 'mine'; use(wheel(s.points, s.axle)); mark(); link(); say(); } else { paintPad(); tell('Draw a whole loop.', 'Go round once, like drawing a potato. I’ll close the gap.'); }
  } else { link(); say(); }
  drag = null;
});
function link() { history.replaceState(null, '', `#${s.key in SHAPES && !drag?.axle ? s.key : pack(s.r)}`); }

// ---------- words ----------

function tell(a, b) { $('what').textContent = a; $('why').textContent = b; }
function say() {
  const name = s.key in SHAPES ? SHAPES[s.key].name.toLowerCase() : null;
  if (!s.own) return tell(name ? `The same ${name}, on a flat road.` : 'Your wheel, on a flat road.', 'Hold on to your chai.');
  if (s.bite.share > 0.04) return tell(name ? `A ${name} almost works.` : 'It rides level, almost.', 'Where it glows red, a real wheel would cut into its own road. Sharp corners do that.');
  tell(name ? `${name === 'egg' ? 'An egg-shaped' : `A ${name}`} wheel rides level.` : 'Your wheel rides level.', name === 'egg' ? 'Each bump in the road is as high as the wheel is short, right under the axle.' : 'Every hump in the road fills in exactly where the wheel falls short. Not a drop spilt.');
}

// ---------- the ride ----------

const heights = (x) => { const now = where(s.track, x).y, was = s.blend < 1 && s.last ? where(s.last, x).y : now, own = was + (now - was) * s.blend; return s.flatY + (own - s.flatY) * s.mix; };
function pose() {
  const L = s.track.long, a = where(s.track, s.x).turn, hubs = [0, 1].map((i) => { const f = flat(s.r, s.turns[i]).height + s.flatY; return { x: s.x + i * L, y: f * (1 - s.mix), turn: s.mix > 0.5 ? a + i * 2 * Math.PI : s.turns[i] }; });
  return { hubs, x: s.x + L / 2, y: (hubs[0].y + hubs[1].y) / 2, tilt: Math.atan2(hubs[1].y - hubs[0].y, L) };
}

function step(dt) {
  s.t += dt; s.blend = Math.min(1, s.blend + dt * 2.2); const to = s.own ? 1 : 0; s.mix += Math.max(-dt * 2.6, Math.min(dt * 2.6, to - s.mix));
  const go = FAST * dt; s.x += go;
  if (s.mix > 0.5) { const a = where(s.track, s.x).turn; s.turns = [a, a + 1.3]; } else s.turns = s.turns.map((t) => t + go / flat(s.r, t).height);
  const q = pose(), top = s.tall + 0.5; glass.move({ x: q.x - Math.sin(q.tilt) * top, y: q.y + Math.cos(q.tilt) * top, tilt: q.tilt }, dt);
}

function paint() {
  const L = s.track.long, q = pose(), X = (x) => W * (W > 860 ? 0.58 : W > H ? 0.74 : 0.5) + (x - q.x) * unit, Y = (y) => line - y * unit;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.lineJoin = c.lineCap = 'round';
  c.fillStyle = '#a5ecd0'; c.fillRect(0, 0, W, H);
  c.fillStyle = SUN; c.beginPath(); c.arc(W * (W > 860 ? 0.86 : W > H ? 0.88 : 0.78), Math.max(line - unit * 5.4, sunTop + unit * 1.35), unit * 1.35, 0, 7); c.fill();
  // far hills, then near ones
  for (const [far, high, color, wide] of [[0.12, 2.5, '#7fdcb8', 520], [0.3, 1.5, '#52c79b', 340]]) { const off = s.x * unit * far, base = line + unit * 0.6; c.fillStyle = color; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W + 12; x += 12) { const u = (x + off) / wide; c.lineTo(x, base - unit * high * (0.55 + 0.28 * Math.sin(u * 2.1) + 0.17 * Math.sin(u * 5.3 + 1))); } c.lineTo(W, H); c.fill(); }
  // the road
  const from = q.x - W, first = X(from); c.beginPath(); c.moveTo(-9, H + 9); const pts = []; for (let px = -9; px <= W + 9; px += 3) { const x = from + (px - first) / unit; pts.push([px, Y(heights(x))]); } pts.forEach((v) => c.lineTo(...v)); c.lineTo(W + 9, H + 9); c.closePath(); c.fillStyle = LEAF; c.fill();
  c.save(); c.clip(); c.strokeStyle = '#0f6b50'; c.lineWidth = 3; for (let k = 1; k < 12; k++) { c.beginPath(); pts.forEach(([x, y]) => c.lineTo(x, y + k * unit * 0.42 + (k * k * unit) / 60)); c.stroke(); } c.restore();
  c.beginPath(); pts.forEach((v) => c.lineTo(...v)); c.strokeStyle = INK; c.lineWidth = Math.max(9, unit * 0.17); c.stroke(); c.strokeStyle = PAPER; c.lineWidth = Math.max(4, unit * 0.085); c.stroke();
  // one lap of the road, one turn of the wheel
  if (s.mix > 0.9) { const a = Math.floor(q.hubs[0].x / L) * L; for (let i = -2; i < 5; i++) { const x = a + i * L, y = Y(heights(x)); if (X(x) < -20 || X(x) > W + 20) continue; c.fillStyle = SUN; c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.arc(X(x), y + unit * 0.42, unit * 0.11, 0, 7); c.fill(); c.stroke(); } }
  // spilt chai
  c.fillStyle = TEA; for (const d of glass.drops) { c.beginPath(); c.arc(X(d.x), Y(d.y), d.r * unit, 0, 7); c.fill(); }
  // the cart
  c.save(); c.translate(X(q.x), Y(q.y)); c.rotate(-q.tilt); const deck = (s.tall + 0.36) * unit, half = L / 2 * unit; c.strokeStyle = INK; c.lineWidth = unit * 0.15;
  for (const k of [-1, 1]) { c.beginPath(); c.moveTo(k * half - unit * 0.42, -deck); c.lineTo(k * half, 0); c.lineTo(k * half + unit * 0.42, -deck); c.stroke(); }
  c.restore();
  q.hubs.forEach((h) => {
    const out = rim(s.r, h.turn), w = s.mix > 0.95 && s.blend === 1; c.beginPath(); out.forEach(([x, y]) => c.lineTo(X(h.x + x), Y(h.y + y))); c.closePath(); c.fillStyle = RUST; c.fill(); c.strokeStyle = INK; c.lineWidth = unit * 0.085; c.stroke();
    c.save(); c.clip(); c.strokeStyle = 'rgba(11,59,50,.55)'; c.lineWidth = unit * 0.06; for (let k = 0; k < 6; k++) { const a = Math.round((k / 6) * N); c.beginPath(); c.moveTo(X(h.x), Y(h.y)); c.lineTo(X(h.x + out[a][0]), Y(h.y + out[a][1])); c.stroke(); } c.restore();
    if (w && s.bite.share > 0.04) { c.fillStyle = RED; for (let k = 0; k < N; k += 2) { const [x, y] = out[k]; if (heights(h.x + x) - (h.y + y) > 0.03) { c.beginPath(); c.arc(X(h.x + x), Y(h.y + y), unit * 0.1, 0, 7); c.fill(); } } }
    c.fillStyle = SUN; c.strokeStyle = INK; c.lineWidth = unit * 0.075; c.beginPath(); c.arc(X(h.x), Y(h.y), unit * 0.17, 0, 7); c.fill(); c.stroke();
  });
  // the axles' own line: dead level, or not
  c.save(); c.translate(X(q.x), Y(q.y)); c.rotate(-q.tilt);
  c.fillStyle = PAPER; c.strokeStyle = INK; c.lineWidth = unit * 0.085; c.beginPath(); c.roundRect(-half - unit * 0.95, -deck - unit * 0.24, 2 * half + unit * 1.9, unit * 0.36, unit * 0.12); c.fill(); c.stroke();
  tumbler(0, -deck - unit * 0.26); c.restore();
}

function tumbler(x, y) {
  const w = unit * 0.36, h = unit * 1.05, low = 0.72, full = glass.full, tip = Math.tan(glass.lean) * w; c.save(); c.translate(x, y);
  const side = () => { c.beginPath(); c.moveTo(-w, -h); c.lineTo(-w * low, 0); c.lineTo(w * low, 0); c.lineTo(w, -h); };
  side(); c.closePath(); c.fillStyle = 'rgba(255,253,244,.75)'; c.fill(); c.save(); c.clip(); c.fillStyle = TEA; c.beginPath(); c.moveTo(-w * 1.2, -h * full + tip); c.lineTo(w * 1.2, -h * full - tip); c.lineTo(w * 1.2, 9); c.lineTo(-w * 1.2, 9); c.fill(); c.strokeStyle = '#e3a368'; c.lineWidth = unit * 0.07; c.beginPath(); c.moveTo(-w * 1.2, -h * full + tip); c.lineTo(w * 1.2, -h * full - tip); c.stroke(); c.restore();
  c.strokeStyle = 'rgba(11,59,50,.25)'; c.lineWidth = unit * 0.035; for (const k of [-0.45, 0, 0.45]) { c.beginPath(); c.moveTo(k * w, -h * 0.94); c.lineTo(k * w * low, -h * 0.1); c.stroke(); }
  side(); c.strokeStyle = INK; c.lineWidth = unit * 0.075; c.stroke();
  if (s.mix > 0.9 && full > 0.5) { c.strokeStyle = 'rgba(255,253,244,.9)'; c.lineWidth = unit * 0.06; for (const k of [-0.4, 0.15, 0.7]) { c.beginPath(); for (let i = 0; i <= 8; i++) c.lineTo(k * w + Math.sin(i * 0.9 + s.t * 3 + k * 5) * unit * 0.07, -h * 1.12 - i * unit * 0.07); c.stroke(); } }
  c.restore();
}

// ---------- the show, until someone takes over ----------
const SHOW = [['square', true, 6.5], ['square', false, 5], ['square', true, 3.5], ['heart', true, 5.5], ['flower', true, 5], ['egg', true, 5]];
function mine() { if (s.show >= 0) s.show = -1; }
function perform(dt) { if (s.show < 0) return; s.wait -= dt; if (s.wait > 0) return; const [key, own, sec] = SHOW[s.show % SHOW.length]; if (s.key !== key || !s.r) pick(key); setRoad(own); s.wait = sec; s.show++; say(); if (s.show === 1) tell('Draw a wheel. Any shape.', 'You’ll get the road it rides on without one bump. This is the road for a square.'); }
function setRoad(own) { s.own = own; $('own').setAttribute('aria-pressed', own); $('flat').setAttribute('aria-pressed', !own); }

for (const [key, f] of Object.entries(SHAPES)) {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.key = key; b.setAttribute('aria-label', f.name); const xs = f.points.map((q) => q[0]), ys = f.points.map((q) => q[1]), m = Math.max(...xs, ...ys, -Math.min(...xs), -Math.min(...ys)), cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  b.innerHTML = `<svg viewBox="-1.25 -1.25 2.5 2.5" aria-hidden="true"><path d="M${f.points.map(([x, y]) => `${((x - cx) / m).toFixed(3)} ${(-(y - cy) / m).toFixed(3)}`).join('L')}Z" fill="${RUST}" stroke="${INK}" stroke-width=".16" stroke-linejoin="round"/></svg>`;
  b.addEventListener('click', () => { mine(); pick(key); link(); say(); }); $('shapes').append(b);
}
$('own').addEventListener('click', () => { mine(); setRoad(true); say(); }); $('flat').addEventListener('click', () => { mine(); setRoad(false); say(); });
$('share').addEventListener('click', async () => {
  link(); const url = location.href, text = 'I made a wheel. Here’s the road it rides smoothly on:';
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text, url }); else { await navigator.clipboard.writeText(url); $('share').textContent = 'Link copied'; setTimeout(() => { $('share').textContent = 'Send this wheel'; }, 1800); } } catch { /* they closed the sheet */ }
});

function size() {
  W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1); canvas.width = W * dpr; canvas.height = H * dpr;
  const b = pad.getBoundingClientRect(); PW = b.width; PH = b.height; pad.width = PW * dpr; pad.height = PH * dpr; p.setTransform(dpr, 0, 0, dpr, 0, 0);
  const room = W > 860 || H < 640 ? H * 0.62 : H - $('say').getBoundingClientRect().bottom - 10; unit = Math.min(W / (W > 860 ? 10.4 : 8.7), room / 6.6, 92); line = H - Math.max(unit * 2.75, (room - unit * 5) * 0.55); sunTop = W > 860 || W > H ? 0 : $('say').getBoundingClientRect().bottom + 6; paintPad();
}
function load() { const h = location.hash.slice(1); if (h in SHAPES) { mine(); pick(h); say(); } else { const r = unpack(h); if (r) { mine(); s.key = 'mine'; s.points = r.map((v, i) => { const a = (i / N) * 2 * Math.PI; return [Math.cos(a) * v, Math.sin(a) * v]; }); s.axle = [0, 0]; use(r); mark(); tell('Someone sent you a wheel.', 'This is the road it rides level on. Now draw your own.'); } } }
addEventListener('resize', size); addEventListener('hashchange', load);
pick('square'); load(); size(); document.fonts.ready.then(() => { size(); }); if (s.show >= 0) perform(0);

function tick(dt, blind) { perform(dt); const n = Math.max(1, Math.ceil(dt / 0.009)); for (let i = 0; i < n; i++) step(dt / n); if (!blind) paint(); }
if (byHand) window.lab = { s, tick, pick, setRoad, say, mine, glass };
else { let was = performance.now(); const loop = (now) => { const dt = Math.min(0.05, (now - was) / 1000); was = now; tick(dt); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
