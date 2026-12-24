import { Bridge, NX, NY, DECK, cliffs } from './grow.js';
import { stress } from './solve.js';
import { scene } from './scene.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step');
const s = { deck: 26, gap: 96, wood: 0.16, shown: new Float32Array(NX * NY), goal: null, u: null, kind: null, give: 1, plank: 1, cutAt: 0, state: 'grow', t: 0, scars: [], chips: [], sag: new Float32Array(2 * (NX + 1) * (NY + 1)), tug: null, fresh: true, worst: 1 };
const art = scene($('gorge'), $('back'), $('front')); let W = 1, H = 1, sharp = 2, worker = null, own = null; if (innerWidth < 700) s.gap = 76;

// ---------- the growing happens in the background, or here in small pieces if it can't ----------
function heard(d) { s.goal = d.x; s.u = d.u; s.give = d.give; s.plank = d.plank; s.steps = d.steps; s.moved = d.moved; grain(); state(); }
try { if (byHand) throw 0; worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); worker.onmessage = (e) => heard(e.data); worker.onerror = () => { worker = null; reshape(true); }; } catch { worker = null; }
function kinds() { const b = own || new Bridge({ deck: s.deck, wide: s.gap, wood: s.wood }); if (b.deck !== s.deck || b.wide !== s.gap) b.shape(s.deck, s.gap, s.wood); own = b; s.kind = b.kind; }
function reshape(fresh = false) {
  kinds(); s.state = 'grow'; if (fresh) s.shown.fill(0); const shape = { deck: s.deck, wide: s.gap, wood: s.wood };
  if (worker) worker.postMessage({ shape, fresh }); else { own.shape(s.deck, s.gap, s.wood, fresh); s.plank = own.plank(); own.quiet = 0; } state();
}
function work() { if (worker || !own || own.quiet > 12) return false; const m = own.step(); own.quiet = m < 0.03 || own.steps > 260 ? (own.quiet || 0) + 1 : 0; heard({ x: own.x, u: own.u, give: own.give, plank: s.plank, steps: own.steps, moved: m }); return true; }
function chop(list) { if (worker) worker.postMessage({ cut: list }); else { for (const c of list) own.cut(...c); own.steps = 20; own.quiet = 0; } for (const [x, y, r] of list) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(NX - 1, x + r); i++) for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(NY - 1, y + r); j++) if (Math.hypot(i + 0.5 - x, j + 0.5 - y) < r && s.kind[i * NY + j] === 0) { const n = i * NY + j; if (s.shown[n] > 0.4 && s.chips.length < 140) s.chips.push({ id: n, x: i + 0.5, y: j + 0.5, vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 16, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 14, r: 0.35 + Math.random() * 0.5, leaf: Math.random() < 0.22 ? 1 + Math.floor(Math.random() * 3) : 0 }); s.shown[n] = 0; } if (s.state === 'done' || s.state === 'healed') s.before = s.give; s.state = 'cut'; s.worst = 1; s.cutAt = s.t; }

function grain() { // short strokes along the strongest push or pull, wherever there's wood
  const out = [], [a, b] = s.u; for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { const n = i * NY + j; if (s.goal[n] < 0.62 || s.kind[n] === 1 || (i * 7 + j * 13) % 5 > 1) continue; const p = stress(a, i, j, NY), q = stress(b, i, j, NY), x = p[0] + q[0], y = p[1] + q[1], z = p[2] + q[2], mid = (x + y) / 2, r = Math.hypot((x - y) / 2, z), pull = Math.abs(mid + r) > Math.abs(mid - r); const th = 0.5 * Math.atan2(2 * z, x - y) + (pull ? 0 : Math.PI / 2); out.push({ x: i + 0.5, y: j + 0.5, dx: Math.cos(th) * 0.95, dy: Math.sin(th) * 0.95, s: pull ? 1 : -1 }); } s.tug = out;
}

// ---------- words ----------
const times = (r) => (r > 1.94 && r < 2.07 ? 'twice' : `${r.toFixed(1)} times`);
const say = (a, b) => { if ($('what').textContent !== a) $('what').textContent = a; if ($('why').textContent !== b) $('why').textContent = b; };
const share = (r) => (r > 0.93 ? 'about as much as' : r > 0.7 ? 'three quarters as much as' : r > 0.58 ? 'two thirds as much as' : r > 0.45 ? 'half as much as' : r > 0.36 ? 'two fifths as much as' : r > 0.28 ? 'a third as much as' : 'a quarter as much as');
function state() {
  const settled = s.steps > 25 && s.moved < 0.05; if (s.state === 'cut' && s.before) { s.worst = Math.max(s.worst, s.give / s.before); if (s.t - s.cutAt > 1 && settled) s.state = 'healed'; } else if (s.state === 'grow' && settled) s.state = 'done';
  if (s.state === 'grow') say('Growing.', 'Wood is moving to wherever it does the most to hold people up.');
  if (s.state === 'done') say('Grown.', `It bends ${share(s.give / s.plank)} a flat plank made from the same wood. Now drag across a root to cut it.`);
  if (s.state === 'cut') say('Ouch.', s.worst > 1.15 ? `It’s bending ${times(s.worst)} as far. Give it a moment.` : 'Give it a moment.');
  if (s.state === 'healed') say('Healed.', s.worst > 1.15 ? `That cut made it bend ${times(s.worst)} as far. Now it’s ${s.give / s.before < 1.03 ? 'as good as before' : `within ${Math.ceil((s.give / s.before - 1) * 100)}% of where it was`}.` : 'That cut hardly mattered. Try a thicker root.');
}

// ---------- walkers: their weight really is what bends it ----------
const SHIRTS = ['#e8443a', '#2f6fdb', '#f0a51e', '#8a3fb0', '#e85d9a', '#ffffff'], TOPS = ['#ff4d3d', '#ffcf2e', '#2d7ff0', '#e94f9b', '#1c1c2b', '#ff8a2b'];
const walkers = Array.from({ length: 11 }, (_, id) => ({ id, x: (id * 47.3) % NX, way: id % 3 === 1 ? -1 : 1, pace: 0.8 + ((id * 37) % 10) / 25, size: id === 4 ? 0.72 : 1, kind: id === 2 ? 'goat' : id % 3 === 0 ? 'knup' : 'brolly', shirt: SHIRTS[id % 6], brolly: TOPS[(id * 5) % 6] }));

function tick(dt, paint = true) {
  s.t += dt; if (!worker && !window.lab?.hold) work(); if (s.goal) { const k = 1 - Math.exp(-dt * 9); for (let a = 0; a < s.shown.length; a++) s.shown[a] += (s.goal[a] - s.shown[a]) * k; }
  let l = 0, r = 0; for (const w of walkers) { w.x += w.way * w.pace * 5 * dt; if (w.x > NX + 12) w.x = -12; if (w.x < -12) w.x = NX + 12; const e = (NX - s.gap) / 2; if (w.x > e && w.x < NX - e) { const m = (w.x - e) / s.gap; l += 1 - m; r += m; } }
  if (s.u) { const all = walkers.length * 0.5, show = 5.2 / s.plank, k = 1 - Math.exp(-dt * 6), a = (l / all) * show, b = (r / all) * show; for (let i = 0; i < s.sag.length; i++) { let v = s.u[0][i] * a + s.u[1][i] * b; v = v > 7 ? 7 : v < -7 ? -7 : v; s.sag[i] += (v - s.sag[i]) * k; } }
  for (const p of s.chips) { p.vy += (p.leaf ? 26 : 78) * dt; if (p.leaf) { p.vx += Math.sin(s.t * 5 + p.id) * 30 * dt; p.vy *= 1 - dt * 1.6; } p.x += p.vx * dt; p.y += p.vy * dt; p.turn += p.spin * dt; } s.chips = s.chips.filter((p) => p.y < NY + 6);
  for (const q of s.scars) q.a -= dt * 1.8; s.scars = s.scars.filter((q) => q.a > 0 || q.live); if (paint) art.draw({ x: s.shown, kind: s.kind, deck: s.deck, gap: s.gap, sag: s.sag, walkers, t: s.t, scars: s.scars.map((q) => ({ p: q.p, a: Math.max(0.15, Math.min(1, q.a)) })), tug: s.tug, chips: s.chips });
}

// ---------- hands ----------
const view = $('gorge'), cuts = new Map();
view.onpointerdown = (e) => { view.setPointerCapture(e.pointerId); const p = art.toCell(e.clientX, e.clientY), scar = { p: [p], a: 1, live: true }; s.scars.push(scar); cuts.set(e.pointerId, scar); };
view.onpointermove = (e) => { const q = cuts.get(e.pointerId); if (!q) return; const p = art.toCell(e.clientX, e.clientY), o = q.p[q.p.length - 1], d = Math.hypot(p[0] - o[0], p[1] - o[1]); if (d < 0.6) return; q.p.push(p); q.a = 1; const list = []; for (let k = 0; k <= d; k += 0.8) list.push([o[0] + ((p[0] - o[0]) * k) / d, o[1] + ((p[1] - o[1]) * k) / d, 1.7]); chop(list); };
view.onpointerup = view.onpointercancel = (e) => { const q = cuts.get(e.pointerId); if (q) { q.live = false; if (q.p.length === 1) chop([[...q.p[0], 2.6]]); } cuts.delete(e.pointerId); };
let later = 0; const slide = (id, key, from) => { $(id).oninput = () => { s[key] = from(Number($(id).value)); clearTimeout(later); if (key !== 'wood') { size(); } later = setTimeout(() => reshape(key !== 'wood'), key === 'wood' ? 30 : 120); }; };
slide('wood', 'wood', (v) => v / 100); slide('high', 'deck', (v) => v); slide('wide', 'gap', (v) => v);
$('again').onclick = () => reshape(true);

function size() { W = innerWidth; H = innerHeight; const phone = W < 700, box = $('panel').getBoundingClientRect(); kinds(); art.size(W, H, Math.min(sharp, devicePixelRatio || 1), phone ? { x: W / 2, top: 150, bottom: box.top - 10, wide: s.gap, up: 16, down: 34, deck: s.deck } : { x: W * 0.5, top: 40, bottom: H, wide: s.gap, up: 24, down: NY - s.deck + 3, deck: s.deck }); }
$('wide').value = s.gap; kinds(); size(); reshape(true); document.fonts?.ready.then(size); addEventListener('resize', size);
window.lab = { s, tick, chop, reshape, size, walkers, get own() { return own; } };
if (!byHand) { let was = performance.now(), slow = 0; const loop = (n) => { slow += ((n - was > 33) - slow) * 0.02; if (slow > 0.6 && sharp > 1) { sharp = 1; slow = 0; size(); } tick(Math.min(0.1, (n - was) / 1000)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
