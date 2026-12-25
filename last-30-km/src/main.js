import { lander, step, plan, safe, pilot, hurry, PATH, PHASES } from './descent.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const s = { mode: 'show', t: 0, l: lander(), held: false, auto: false, quiet: false, best: 0, trail: [], over: 0, off: 0, said: -9 }; let scene = null, sound = null, spare = 0;
try { s.best = Number(localStorage.getItem('last-30-km')) || 0; } catch {}

function ready() { s.l = lander(); s.l.burn = 0; s.trail = []; s.over = 0; s.off = 0; s.shake = 0; s.phase = -1; s.tick = 0; s.held = false; s.on = false; spare = 0; document.body.classList.remove('down'); scene?.jump(); }
function go(mode) { s.mode = mode; document.body.dataset.mode = mode; }
function play(auto = false) { const x = s.mode === 'show' ? s.l.x : 0; ready(); s.shift = x; s.auto = auto; go('play'); sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); if (auto) say('The computer has it.', 'It’s following the line below.', 5); else say('Hold to climb. Let go to sink.', 'Keep the dot on Vikram’s path.', 9); }
let gone = 0; function say(a, b = '', long = 3) { $('note').innerHTML = ''; const h = document.createElement('b'); h.textContent = a; $('note').append(h, b ? ` ${b}` : ''); $('note').className = 'up'; gone = s.t + long; s.said = s.t; }
const hush = () => { $('note').className = ''; gone = 0; };
function finish() {
  const { sink, how, slide } = s.l.down, left = Math.round(s.l.fuel), hit = Math.hypot(sink, slide), good = how === 'soft'; $('sum').textContent = good ? 'You’re on the Moon' : how === 'firm' ? 'Down, with a bump' : slide > 30 ? 'You hit the Moon' : 'Too fast'; if (s.auto && how !== 'crash') $('sum').textContent = 'It’s on the Moon';
  const near = s.off < 950 ? `${Math.max(50, Math.round(s.off / 50) * 50)} metres` : `${(s.off / 1000).toFixed(1)} km`; let line = how === 'crash' ? (hit > 100 ? `You were still doing ${Math.round(hit)} metres a second.` : `${hit.toFixed(1)} metres a second is more than the legs can take. They’re good for 3.`) : `Touchdown at ${sink.toFixed(1)} metres a second, with ${left} kg of fuel left. ${s.auto ? 'It' : 'You'} stayed within ${near} of Vikram’s path.`;
  if (how !== 'crash' && !s.auto) { if (left > s.best) { if (s.best) line += ' That’s the most fuel you’ve saved.'; s.best = left; try { localStorage.setItem('last-30-km', left); } catch {} } else line += ` Your best is ${s.best} kg.`; } if (how === 'crash' && s.l.fuel <= 0) line += ' The tanks ran dry on the way.'; $('how').textContent = line; go('done'); hush();
}

const BEAT = 1 / 60;
function tick(real, paint = true) {
  s.t += real; if (gone && s.t > gone) hush(); const dt = Math.min(real, 0.1), l = s.l;
  if (s.mode === 'show') { l.x += l.vt * dt; l.burn = 0; } else if (!l.down) {
    spare += dt; while (spare >= BEAT && !l.down) { spare -= BEAT; const h = s.auto ? pilot(l) : s.held; s.on = h; for (let k = hurry(l); k-- && !l.down;) step(l, h, BEAT); if (l.phase < 2 && l.vt < 1660) s.off = Math.max(s.off, Math.abs(l.h - plan(l.vt))); }
    const spot = l.phase < 2 ? [l.vt, l.h] : [Math.sqrt(l.h), l.vr], last = s.trail[s.trail.length - 1]; if (l.phase === 2 && s.old !== 2) s.trail = []; if (!last || s.trail.length === 0 || Math.abs(last[0] - spot[0]) > (l.phase < 2 ? 4 : 0.1)) s.trail.push(spot); s.old = l.phase;
    if (l.phase !== s.phase) { s.phase = l.phase; if (l.phase) { sound?.mark(); if (!s.auto) say(PHASES[l.phase], l.phase === 1 ? 'Slower now. The path gets steeper.' : 'The sideways speed is gone. Hold to fire the engines.', 5); } }
    if (l.phase === 2) { s.tick += dt * clamp(9 - Math.sqrt(l.h) * 0.4, 1.2, 9); if (s.tick > 1) { s.tick = 0; sound?.tick(); } }
    if (l.down) { s.over = s.t + (l.down.how === 'crash' ? 1.4 : 3.4); s.shake = l.down.how === 'crash' ? 9 : 2 + l.down.sink; sound?.land(l.down.how); hush(); document.body.classList.add('down'); } else if (!s.auto && s.t - s.said > 3.6 && l.vt < 1600) { const e = l.h - plan(l.vt); if (l.fuel <= 0) say('No fuel left.', '', 3); else if (l.phase < 2) { if (e < -1100 && !s.held) say('Too low.', 'Hold.', 2.2); else if (e > 1100 && s.held) say('Too high.', 'Let go for a bit.', 2.2); } else if (-l.vr > safe(l.h) * 1.35 + 0.8 && !s.held) say('Too fast.', 'Hold.', 1.6); else if (l.vr > 1.5 && s.held) say('You’re going up.', 'Let go.', 2); }
  } else if (s.mode === 'play' && s.t > s.over) finish();
  s.shake *= Math.exp(-dt * 4); l.shake = (s.shake || 0) + (s.mode === 'play' && !l.down ? l.burn * (l.phase < 2 ? 0.5 : 0.3) : 0); l.blow = l.phase === 2 || l.down ? (l.down?.how === 'crash' ? 0.8 * clamp(1.6 - (s.t - s.over + 1.4) * 0.5) : l.down ? clamp(1 - (s.t - s.over + 3.4) * 0.7) * 0.7 : clamp(1.25 - l.h / 26) * (0.15 + 0.85 * l.burn)) : 0;
  if (s.mode === 'play') hud(l); sound?.set({ burn: s.mode === 'play' && !l.down ? l.burn : 0, lift: clamp(l.up / 1.2), dust: l.blow, calm: s.mode === 'play' ? 0 : 0.8 });
  if (paint && scene) { const wide = innerWidth > innerHeight, x = l.x; l.x += s.shift || 0; const still = s.mode !== 'play'; scene.draw(l, dt, s.t, { show: s.mode === 'show', shift: still && wide ? 0.17 : s.mode === 'show' ? -0.13 : 0, rise: still && !wide ? -0.17 : s.mode === 'play' && !l.down ? (wide ? -0.07 : -0.03) : 0, gone: l.down?.how === 'crash' && Math.hypot(l.down.sink, l.down.slide) > 25, lean: l.down?.how === 'crash' ? 0.32 : 0, zoom: still && !wide ? 1.15 : 1 }); l.x = x; }
}
const put = (id, x) => { if ($(id).textContent !== x) $(id).textContent = x; };
function hud(l) {
  put('high', l.h >= 1000 ? (l.h / 1000).toFixed(1) : l.h < 10 ? l.h.toFixed(1) : String(Math.round(l.h))); put('unit', l.h >= 1000 ? 'km up' : 'm up'); put('side', `${Math.round(l.vt).toLocaleString('en-IN')} m/s`); put('downs', l.vr > 0.5 ? 'Climbing' : 'Sinking'); put('sink', `${Math.abs(l.vr).toFixed(l.phase === 2 ? 1 : 0)} m/s`); $('sink').className = l.phase === 2 && -l.vr > safe(l.h) * 1.25 + 0.5 ? 'hot' : ''; put('fuel', `${Math.round(l.fuel)} kg`); $('fuel').className = l.fuel < 60 ? 'hot' : '';
  const name = PHASES[l.phase] + (hurry(l) > 1 ? ` ${hurry(l)} times real speed` : ' Real speed'); if (s.name !== name) { s.name = name; $('stagename').innerHTML = `<b>${PHASES[l.phase]}</b>${hurry(l) > 1 ? `${hurry(l)} times real speed` : 'Real speed'}`; } strip(l);
}
// The strip along the bottom: the line is where Vikram was, and the dot is you. Holding always moves the dot up.
function strip(l) {
  const c = $('strip'), g = c.getContext('2d'), k = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; if (c.width !== Math.round(W * k)) { c.width = W * k; c.height = H * k; } g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); const at = W * 0.34, last = l.phase === 2; let X, Y, back = () => 0, line, band, now;
  if (!last) { const half = l.phase ? 1500 : 2600, wide = l.phase ? 150 : 420, here = plan(l.vt), mid = clamp(l.h - here, -half * 0.5, half * 0.5) * 0.4, lean = l.phase ? 0.35 : 0.4, bend = (h, v) => h - plan(clamp(v, 0, 1680)) * (1 - lean) - here * lean; X = (v) => at + ((l.vt - v) / wide) * W * 0.66; Y = (h, v) => H * 0.46 - ((bend(h, v) - mid) / half) * H * 0.44; back = (px) => l.vt - ((px - at) / (W * 0.66)) * wide; line = (px) => plan(clamp(back(px), 0, 1680)); band = l.phase ? 220 : 420; now = [l.vt, l.h]; }
  else { const q = Math.sqrt(l.h), wide = Math.max(3.5, q * 0.62), top = Math.max(2.4, safe(l.h) * 1.9); X = (v) => at + ((q - v) / wide) * W * 0.66; Y = (v) => H * 0.14 + (-v / top) * H * 0.72; line = (px) => { const v = q - ((px - at) / (W * 0.66)) * wide; return -safe(Math.max(0, v) ** 2); }; band = Math.max(0.5, top * 0.09); now = [q, l.vr]; }
  g.beginPath(); for (let x = 0; x <= W; x += 6) g.lineTo(x, Y(line(x) + band, back(x))); for (let x = W; x >= 0; x -= 6) g.lineTo(x, Y(line(x) - band, back(x))); g.fillStyle = 'rgba(244,240,232,.17)'; g.fill(); g.beginPath(); for (let x = 0; x <= W; x += 6) g.lineTo(x, Y(line(x), back(x))); g.strokeStyle = '#f4f0e8'; g.lineWidth = 2; g.setLineDash([7, 6]); g.stroke(); g.setLineDash([]);
  if (last && X(0) < W) { g.fillStyle = 'rgba(244,240,232,.85)'; g.fillRect(X(0), 0, W, H); }
  g.beginPath(); for (const [a, b] of s.trail) { const x = X(a); if (x > -20) g.lineTo(x, Y(b, a)); } g.lineTo(at, Y(now[1], now[0])); g.strokeStyle = '#eb9a27'; g.lineWidth = 3.5; g.lineJoin = 'round'; g.stroke(); const y = clamp(Y(now[1], now[0]), 9, H - 9), off = Math.abs(now[1] - line(at)) > band * (last ? 2.5 : 2.6); g.beginPath(); g.arc(at, y, s.on ? 10 : 7.5, 0, 7); g.fillStyle = off && !(last && now[1] > line(at)) ? '#ff5a3c' : '#eb9a27'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#f4f0e8'; g.stroke();
  g.font = '600 14px Hind'; g.fillStyle = 'rgba(244,240,232,.9)'; g.fillText(last ? 'How fast to sink' : 'Vikram’s path', 14, H - 12);
}
const hold = (on) => { if (s.mode === 'play' && !s.auto) s.held = on; };
$('go').onclick = () => play(); $('again').onclick = () => { ready(); play(); }; $('watch').onclick = () => play(true); $('quit').onclick = () => { ready(); s.shift = 0; go('show'); hush(); }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
$('pad').onpointerdown = (e) => { if (!e.button) { e.preventDefault(); try { $('pad').setPointerCapture(e.pointerId); } catch {} hold(true); } }; for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) $('pad').addEventListener(n, () => hold(false)); $('pad').oncontextmenu = (e) => e.preventDefault(); addEventListener('blur', () => hold(false));
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if (s.mode === 'play') { if (e.key === 'Escape') $('quit').click(); else if (['Tab', 'Shift'].includes(e.key) || (b && e.target.offsetParent)) return; else { e.preventDefault(); hold(true); } } else if (e.key === 'Enter' && !b && !e.repeat) play(); }); addEventListener('keyup', () => hold(false));
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await Promise.all(['700 40px Khand', '600 14px Hind'].map((f) => document.fonts.load(f))).catch(() => 0); ready(); try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, tick, play, go, ready, scene, noises, PATH, pilot, hurry };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { const gap = (n - was) / 1000; if (gap < 0.5) slow += ((gap > 0.03) - slow) * (1 - Math.exp(-gap * 1.2)); if (slow > 0.6 && sharp > 0.5 && s.t > 1) { sharp = sharp > 1.4 ? 1.3 : sharp > 1 ? 1 : sharp > 0.7 ? 0.7 : 0.5; slow = 0; size(); } tick(Math.min(0.1, (n - was) / 1000)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
