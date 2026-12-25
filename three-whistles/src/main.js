import { cooker, step, turn, lidFree, verdict, share, FOODS, FLAMES } from './cooker.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), MENU = ['dal', 'rice', 'potatoes', 'rajma'];
const NAMES = { raw: 'Still raw', firm: 'A bit hard', right: 'Just right', soft: 'Too soft', mush: 'Mush' };
const s = { mode: 'show', t: 0, dish: 0, c: cooker('dal'), got: [], quiet: false, lid: false, until: 0, first: null, said: -9 }; let scene = null, sound = null; const put = (id, x) => { if ($(id).textContent !== x) $(id).textContent = x; };
const demo = () => { s.c = cooker('dal'); turn(s.c, 'medium'); while (s.c.whistles < 1) step(s.c, 0.25); s.c.news = []; };
// Waiting for water to heat isn't much to watch, so the clock runs faster then, and slows right down for a whistle.
export const pace = (c) => (c.open ? 4 : c.flame === 'off' ? 45 : c.bar < 0.45 ? 45 : c.flame === 'low' ? 26 : 13);

function go(mode) { s.mode = mode; document.body.dataset.mode = mode; }
function serve(k) { s.dish = k; const f = FOODS[MENU[k]]; s.c = cooker(MENU[k]); s.lid = false; s.used = []; s.done = false; scene?.jump(); $('order').innerHTML = `<b>${f.name[0].toUpperCase() + f.name.slice(1)}.</b> The recipe says ${f.says}.`; $('flames').className = ''; count(); lit(); go('cook'); if (k === 0) say('Pick a flame.', 'Turn it off when you think it’s had enough.', 99); else say('Pick a flame.', '', 99); }
function play() { s.got = []; sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); serve(0); }
let gone = 0; function say(a, b = '', long = 3) { $('note').innerHTML = ''; const h = document.createElement('b'); h.textContent = a; $('note').append(h, b ? ` ${b}` : ''); $('note').className = 'up'; gone = s.t + long; s.said = s.t; } const hush = () => { $('note').className = ''; gone = 0; };
const lit = () => document.querySelectorAll('#flames button').forEach((b) => { const on = b.dataset.f === s.c.flame; b.setAttribute('aria-pressed', on && on !== 'off'); if (b.dataset.f === 'off') b.disabled = s.c.flame === 'off'; }); const count = () => { put('n', String(s.c.whistles)); put('word', s.c.whistles === 1 ? 'whistle' : 'whistles'); };
function flame(f) { const c = s.c; if (s.mode !== 'cook' || s.lid || f === c.flame) return; turn(c, f); sound?.click(); lit(); if (f !== 'off') { if (s.used[s.used.length - 1] !== f) s.used.push(f); hush(); } else { s.at = c.whistles; $('flames').className = 'done'; say('The flame’s off.', c.T > 100.6 ? 'It’s still hot in there, so it’s still cooking.' : 'It never got up to pressure.', 99); } }
const pc = (x) => `${Math.round(x * 100)}%`;
function result() {
  const c = s.c, v = verdict(c), k = share(c), used = s.used.join(', then '), w = c.whistles; s.got.push(v); go('result'); hush(); $('end').dataset.v = v; put('sum', NAMES[v]); sound?.plate(v);
  const why = v === 'right' ? '' : v === 'raw' || v === 'firm' ? (s.used.length === 1 && s.used[0] === 'high' && w > 0 ? ' On a high flame the whistles come quickly, so they don’t add up to much time.' : ' It needed longer.') : s.used.includes('low') ? ' On a low flame each whistle takes minutes to come, and it’s cooking all the while.' : k > 0.3 ? ' Turn it off before it looks done.' : ' It had long enough well before that.';
  $('how').textContent = `${w} ${w === 1 ? 'whistle' : 'whistles'} on ${used}, off after ${Math.round(c.off / 60)} minutes. ${pc(k)} of the cooking happened after you turned it off.${why}`; $('next').textContent = s.dish < MENU.length - 1 ? `Now the ${FOODS[MENU[s.dish + 1]].name}` : 'See how you did'; chart(c);
}
function finish() { const n = s.got.filter((v) => v === 'right').length; go('done'); $('end').dataset.v = n > 2 ? 'right' : ''; put('sum', `${n} of 4 just right`); $('how').textContent = 'Whistle counts like these work out on a medium flame. On high, whistles come about twice as fast, and on low about three times slower. So three whistles can be anything from a quick steam to a long cook.'; $('next').textContent = 'Cook it all again'; }
// How fast it was cooking, minute by minute. The blue part is after the flame went off.
function chart(c) {
  const q = $('chart'), g = q.getContext('2d'), k = Math.min(2, devicePixelRatio || 1), W = q.clientWidth, H = q.clientHeight; if (!W) return; q.width = W * k; q.height = H * k; g.setTransform(k, 0, 0, k, 0, 0); const L = c.log, end = L[L.length - 1][0], X = (m) => 2 + (m / end) * (W - 4), Y = (v) => H - 20 - (v / 4.6) * (H - 34), split = c.off / 60;
  for (const after of [false, true]) { g.beginPath(); let a = null; for (const [m, v] of L) { if (after ? m < split - 0.06 : m > split + 0.06) continue; if (a === null) { a = m; g.moveTo(X(m), H - 20); } g.lineTo(X(m), Y(v)); a = Math.max(a, m); } if (a === null) continue; g.lineTo(X(a), H - 20); g.fillStyle = after ? '#1f4fe0' : '#f0b429'; g.fill(); }
  g.fillStyle = '#17302a'; g.fillRect(0, H - 20, W, 2); g.font = '700 13px Mukta'; g.fillText('Flame on', 2, H - 4); const x = X(split), t = 'Flame off'; g.fillText(t, Math.min(W - g.measureText(t).width, x), H - 4); g.fillRect(x - 1, 12, 2, H - 32); g.fillText('How fast it’s cooking', 2, 11);
}
function tick(real, paint = true) {
  s.t += real; if (gone && s.t > gone) hush(); const dt = Math.min(real, 0.1), c = s.c; if (s.mode === 'show' || (s.mode === 'cook' && !s.lid)) {
    let left = dt; while (left > 1e-6) { const p = pace(c), h = Math.min(left, 0.25 / p); step(c, h * p); left -= h; for (const n of c.news.splice(0)) { if (s.mode === 'show') continue; if (n === 'whistle') { sound?.whistle(1); count(); $('count').className = ''; void $('count').offsetWidth; $('count').className = 'up'; if (c.whistles === 1 && s.dish === 0) say('That’s one.', 'The weight lifts, lets some steam go, and drops back.', 4); } else sound?.clink(); } }
    if (s.mode === 'show' && c.whistles > 40) demo(); if (s.mode === 'cook') { put('mins', String(Math.floor(c.t / 60))); put('temp', `${Math.round(c.T)}°C inside`); if (c.flame !== 'off' && (c.cooked > c.f.gone * 1.9 || c.gone > c.f.water * 0.62)) { flame('off'); say('It’s catching at the bottom.', 'I turned it off for you.', 99); } if (c.off !== null && lidFree(c)) { s.lid = true; s.until = s.t + 1.8; sound?.lid(); say('The pressure’s gone, so the lid comes off.', '', 99); } }
  } else if (s.mode === 'cook' && s.t > s.until) result();
  if (s.t - (s.heard || 0) > 0.04) { s.heard = s.t; const on = s.mode === 'cook' && !s.lid; sound?.set({ flame: on ? FLAMES[c.flame] / 1100 : 0, near: on && c.flame !== 'off' ? clamp((c.bar - 0.8) * 5) : 0, boil: on ? clamp((c.T - 90) / 14) * (0.15 + (FLAMES[c.flame] / 1100) * 0.55 + (c.open ? 0.5 : 0)) : 0 }); }
  if (paint && scene) { const wide = innerWidth > innerHeight, side = s.mode !== 'cook'; scene.draw(c, dt, s.t, { title: s.mode === 'show', lid: s.lid, calm: s.mode === 'show', shift: side && wide ? 0.19 : 0, rise: !wide ? (side ? -0.2 : -0.02) : side ? 0 : -0.07 }); }
}
function clamp(x) { return Math.max(0, Math.min(1, x)); }

$('go').onclick = play; $('next').onclick = () => { if (s.mode === 'done') play(); else if (s.dish < MENU.length - 1) serve(s.dish + 1); else finish(); }; $('quit').onclick = () => { demo(); s.lid = false; scene?.jump(); go('show'); hush(); }; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
document.querySelectorAll('#flames button').forEach((b) => { b.onclick = () => flame(b.dataset.f); });
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if (s.mode === 'cook') { const f = { h: 'high', 1: 'high', m: 'medium', 2: 'medium', l: 'low', 3: 'low', o: 'off', 0: 'off', 4: 'off' }[e.key.toLowerCase()]; if (f) flame(f); else if (e.key === ' ' && !b && s.c.flame !== 'off') { e.preventDefault(); flame('off'); } else if (e.key === 'Escape') $('quit').click(); } else if (e.key === 'Enter' && !b) (s.mode === 'show' ? $('go') : $('next')).click(); });
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await Promise.all(['40px Modak', '700 13px Mukta'].map((f) => document.fonts.load(f))).catch(() => 0); demo(); try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', () => { size(); if (s.mode === 'result') chart(s.c); }); document.body.classList.add('ready');
window.lab = { s, tick, play, go, serve, flame, scene, noises, cooker, step, turn, result, demo, pace };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { const gap = (n - was) / 1000; if (gap < 0.5) slow += ((gap > 0.03) - slow) * (1 - Math.exp(-gap * 1.2)); if (slow > 0.6 && sharp > 0.7 && s.t > 1) { sharp = sharp > 1.4 ? 1.3 : sharp > 1 ? 1 : 0.7; slow = 0; size(); } tick(Math.min(0.1, gap)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
