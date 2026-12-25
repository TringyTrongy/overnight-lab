import { line, needed, beside, size, weight, TALLEST } from './fall.js';
import { show, moment } from './play.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), put = (id, x) => { if ($(id).textContent !== x) $(id).textContent = x; }, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const s = { mode: 'set', t: 0, r: 1.5, gap: 0.6, L: line(1.5, undefined, 0.6), P: null, at: 0, u: 0, best: 0, quiet: false, tries: 0 }; let scene = null, sound = null; try { s.best = +localStorage.getItem('bigger-best') || 0; } catch { /* no storage, no best */ }
function go(mode) { s.mode = mode; document.body.dataset.mode = mode; }
function set() { s.r = Math.round(+$('grow').value * 100) / 100; s.gap = +$('gap').value / 100; put('rv', s.r.toFixed(2)); put('gv', `${Math.round(s.gap * 100)}%`); s.L = line(s.r, undefined, s.gap); s.P = null; put('need', `You’d need ${needed(s.r)} of them.${s.best ? ` Your fewest so far is ${s.best}.` : ''}`); }
function flick() { if (s.mode !== 'set') return; sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); s.P = show(s.r, s.gap); s.L = s.P.L; s.at = -0.35; s.heard = -1; s.fell = false; s.tries += 1; scene?.quiet(); go('run'); sound?.flick(); }
const long = (t) => (t < 60 ? `${t.toFixed(1)} seconds` : `${Math.floor(Math.round(t) / 60)} min ${Math.round(t) % 60} s`);
function finish() {
  const P = s.P, n = P.n, top = P.L.d[n - 1]; go('end');
  if (P.good) { const better = !s.best || n < s.best; if (better) { s.best = n; try { localStorage.setItem('bigger-best', String(n)); } catch { /* fine */ } } put('sum', `${n} dominoes`); put('how', `The first weighed ${weight(P.L.d[0].h)}. The last was ${size(top.h)} tall and weighed ${weight(top.h)}. All you did was flick the first one. For real, it would take ${long(P.t)}. ${n <= 23 ? 'That’s about as few as it can be done with.' : 'Can you do it with fewer?'}`); }
  else { const last = P.L.d[Math.max(0, P.down - 1)], next = P.L.d[Math.min(n - 1, P.down)]; put('sum', P.down < 2 ? 'It stopped straight away' : `It stopped at ${P.down}`); put('how', `The ${size(last.h)} one hit the ${size(next.h)} one, which ${Math.max(0, ...(P.rec[P.down] || []).filter((_, i) => i % 2)) > 0.04 ? 'rocked and settled back' : 'barely moved'}. ${s.gap < 0.6 ? 'They’re close together, so none of them gets much of a swing. Leave a bigger gap, or make each step smaller.' : 'That’s too big a step. Make each one a little smaller.'}`); sound?.no(); }
}
function tick(real, paint = true) {
  s.t += real; const dt = Math.min(real, 0.1); let run = null, t = -1, u = 0;
  if (s.mode === 'set') { u = 0; s.u += (0 - s.u) * (1 - Math.exp(-dt * 5)); }
  else { const P = s.P; s.at += dt; const m = moment(P, Math.max(0, s.at)); run = P; t = s.at < 0 ? -1 : m.t; u = m.p; const goal = Math.min(P.L.d.length - 1, Math.max(0, m.p - 0.1)); s.u += (goal - s.u) * (1 - Math.exp(-dt * 7));
    if (s.mode === 'run') { const i = Math.min(Math.floor(m.p), P.n - 1), p = P.L.d[i]; if (i !== s.heard && s.at >= 0) { for (let k = Math.max(s.heard + 1, i - 2); k <= i; k++) if (k > 0) sound?.knock(P.L.d[k - 1].h); if (P.good && i === P.n - 1) sound?.groan(sound.ctx.currentTime, 3); s.heard = i; } put('h', size(p.h)); put('as', beside(p.h)); put('n', String(i + 1)); put('of', `of ${P.n}`); put('clock', `${t < 0 ? '0.0' : t < 60 ? t.toFixed(1) : `${Math.floor(Math.round(t) / 60)}:${String(Math.round(t) % 60).padStart(2, '0')}`} ${t < 60 ? 'real seconds' : 'real minutes'}`);
      if (P.good && !s.fell && s.at > P.length - 0.25) { s.fell = true; sound?.boom(); scene?.thud(); } if (s.at > P.length + (P.good ? 1.5 : 0.2)) finish(); } }
  if (paint && scene) { const tall = innerHeight > innerWidth, side = s.mode !== 'run'; scene.draw(s.L, run, t, s.u, dt, s.t, { shift: side && !tall ? 0.17 : 0, rise: tall ? (side ? (s.mode === 'set' ? -0.29 : -0.2) : 0.04) : 0.03, far: tall && s.mode === 'set' ? 9.6 : undefined }); }
}

$('grow').oninput = $('gap').oninput = set; $('go').onclick = flick; $('again').onclick = () => { go('set'); set(); scene?.quiet(); }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
// A link carries the two numbers, so whoever opens it gets the same line, ready to flick.
const share = () => `${location.origin}${location.pathname}#${s.r.toFixed(2)}x${Math.round(s.gap * 100)}`, open = () => { const m = /^#(\d\.\d\d)x(\d\d)$/.exec(location.hash); if (!m) return; $('grow').value = m[1]; $('gap').value = m[2]; if (s.mode !== 'set') go('set'); set(); scene?.quiet(); };
$('send').onclick = async () => { const link = share(); history.replaceState(null, '', link); try { await navigator.clipboard.writeText(link); $('send').textContent = 'Copied'; } catch { $('send').textContent = 'It’s in the address bar now'; } setTimeout(() => { $('send').textContent = 'Copy a link to this line'; }, 2600); }; addEventListener('hashchange', open);
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if ((e.key === 'Enter' || (e.key === ' ' && !(e.target instanceof HTMLInputElement))) && !b) { e.preventDefault(); if (s.mode === 'set') flick(); else if (s.mode === 'end') $('again').click(); } if (e.key === 'Escape' && s.mode === 'run') { go('set'); set(); scene?.quiet(); } });
let sharp = 2; const size2 = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await Promise.all(['40px Bowlby', '700 20px Instrument'].map((f) => document.fonts.load(f))).catch(() => 0); set(); open(); try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size2(); addEventListener('resize', size2); document.body.classList.add('ready');
window.lab = { s, tick, flick, set, go, scene, noises, show, moment, TALLEST, clamp };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { const gap = (n - was) / 1000; if (gap < 0.5) slow += ((gap > 0.03) - slow) * (1 - Math.exp(-gap * 1.2)); if (slow > 0.6 && sharp > 0.7 && s.t > 1) { sharp = sharp > 1.4 ? 1.3 : sharp > 1 ? 1 : 0.7; slow = 0; size2(); } tick(Math.min(0.1, gap)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
