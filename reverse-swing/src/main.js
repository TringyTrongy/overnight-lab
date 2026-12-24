import { bowl, flipped } from './ball.js';
import { scene } from './scene.js';
import { air } from './air.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step');
const SLOW = 0.26;
const s = { kmh: 135, seam: 20, ball: 'new', now: null, t: 0, rate: SLOW, spin: 0, trail: null, wait: 0.8, show: 0, bowled: [], real: false };
const SHOW = [[135, 'Seam towards slip, 135 km/h.', 'It bends away from the batter. That’s swing.'], [148, 'Now 148.', 'Same ball, same grip. It hardly bends.'], [160, 'And 160.', 'It bends the other way. That’s reverse swing.']];
let view = null;
try { view = scene($('stage')); } catch { document.body.classList.add('plain'); }

const cm = (m) => Math.round(Math.abs(m) * 100);
function result(b) {
  const n = cm(b.swing), out = b.swing > 0, back = Math.sign(b.swing) !== Math.sign(b.seam);
  if (n < 6 || !b.seam) return [`${n} cm`, 'Dead straight, near enough'];
  return [`${n} cm`, `${out ? 'away from the batter' : 'into the batter'}${back ? ', reversed' : ''}`];
}
function tell(a, b) { $('what').textContent = a; $('why').textContent = b; }

function reason() {
  const v = s.kmh / 3.6, k = flipped(v, s.ball), way = s.seam > 0 ? 'slip' : 'fine leg';
  if (Math.abs(s.seam) < 3) return ['Seam straight up.', 'Both sides of the ball meet the same air, so nothing pushes it sideways.'];
  if (k < 0.2) return [`It follows the seam, towards ${way}.`, 'The seam stirs up the air on its side, and stirred air clings to the ball for longer.'];
  if (k > 0.8) return ['It goes against the seam.', s.ball === 'old' ? 'The rough side stirs its own air first. The seam only trips the other side up.' : 'At this pace the air is stirred up before it reaches the seam. Now the seam trips it up.'];
  return ['Right on the edge.', 'Watch the trail change colour as the ball slows down in the air.'];
}

function go(real = false) {
  const b = bowl(s.kmh, s.seam, s.ball); s.now = b; s.t = 0; s.rate = real ? 1 : SLOW; s.trail = view?.add(b); $('out').hidden = true;
}
function land() {
  const b = s.now; $('out').hidden = false; [$('far').textContent, $('way').textContent] = result(b); $('out').dataset.way = Math.sign(b.swing) !== Math.sign(b.seam) && b.seam && cm(b.swing) >= 6 ? 'back' : 'on';
  s.bowled = [...s.bowled, b].slice(-7); s.landed = true;
}

function sync(words = true) {
  $('speed').value = s.kmh; $('kmh').textContent = s.kmh; $('angle').textContent = `${Math.abs(s.seam)}° ${s.seam > 0 ? 'to slip' : s.seam < 0 ? 'to leg' : ''}`;
  for (const b of ['new', 'old']) $(b).setAttribute('aria-pressed', s.ball === b);
  if (words) tell(...reason()); view?.board(s.seam, s.ball, s.kmh, s.bowled.filter((b) => b.seam === s.seam && b.ball === s.ball));
}
/** The visitor has taken over. */
function mine() { if (s.show >= 0) { s.show = -1; s.wait = 0; document.body.dataset.mode = 'play'; } }

$('speed').addEventListener('input', () => { mine(); s.kmh = +$('speed').value; sync(); });
$('seam').addEventListener('input', () => { mine(); s.seam = +$('seam').value; s.bowled = []; sync(); });
for (const b of ['new', 'old']) $(b).addEventListener('click', () => { mine(); s.ball = b; s.bowled = []; view?.clear(); sync(); });
$('bowl').addEventListener('click', () => { mine(); go(); }); $('face').addEventListener('click', () => { mine(); go(true); });
const smoke = air($('air'), (v) => { if (v !== undefined && v !== s.seam) { mine(); s.seam = v; $('seam').value = v; s.bowled = []; sync(); } return s.seam; });

function tick(dt, now = performance.now(), blind = false) {
  if (s.wait > 0) { s.wait -= dt; if (s.wait <= 0 && s.show >= 0) { const [k, a, b] = SHOW[s.show % SHOW.length]; if (s.show % SHOW.length === 0) { view?.clear(); s.bowled = []; } s.kmh = k; sync(false); tell(a, b); s.landed = false; go(); } }
  if (s.now) {
    s.t += dt * s.rate; if (s.t < s.now.time) s.spin -= dt * 14; s.trail?.upTo(s.t);
    if (s.t > s.now.line.t && $('out').hidden) { land(); sync(s.show < 0); if (s.show >= 0) { s.show++; s.wait = s.show % SHOW.length === 0 ? 5 : 1.9; } }
  }
  if (blind) return;
  view?.draw(s.now, s.now ? s.t : 0, s.spin, s.ball === 'old');
  smoke(now, s.seam, s.ball, s.kmh / 3.6);
}
function size() { const b = $('hero').getBoundingClientRect(), low = $('deck').getBoundingClientRect().height, h = Math.round(b.height - low); $('stage').style.height = `${h}px`; $('hero').style.setProperty('--view', `${h}px`); view?.size(Math.round(b.width), h, devicePixelRatio || 1); }
addEventListener('resize', size); new ResizeObserver(size).observe($('deck')); size(); document.fonts.ready.then(() => { size(); sync(s.show < 0); }); $('seam').value = s.seam; sync(); tell(SHOW[0][1], SHOW[0][2]);
if (byHand) window.lab = { s, tick, go, sync, mine };
else { let was = performance.now(), seen = true; new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe($('hero')); const loop = (n) => { const dt = Math.min(0.05, (n - was) / 1000); was = n; if (seen) tick(dt, n); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
