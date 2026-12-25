import { start, step, now, hold, alone, CUP, DRINK } from './pour.js';
import { world } from './world.js';
import { noises } from './sound.js';

const $ = (id) => document.getElementById(id), byHand = new URLSearchParams(location.search).has('step'), put = (id, x) => { if ($(id).textContent !== x) $(id).textContent = x; };
const s = { mode: 'card', t: 0, c: start(1), up: false, owed: 0, tries: 0, best: 0, quiet: false, after: 0, spilt: 0, bot: hold(0.95) }; let scene = null, sound = null; try { s.best = +localStorage.getItem('coffee-best') || 0; } catch { /* no storage, no best */ }
const go = (mode) => { s.mode = mode; document.body.dataset.mode = mode; }, hear = () => { sound ||= noises(); if (sound?.ctx.state !== 'running') sound?.ctx.resume(); };
function begin() { hear(); s.tries += 1; s.c = start(s.tries + 1); s.up = false; s.after = 0; s.spilt = 0; scene?.jump(s.c); go('play'); }
const left = (c) => Math.max(0, CUP - c.spilled), secs = (t) => `${Math.round(t)} seconds`;
function finish() {
  const c = s.c, ml = Math.round(left(c)), lost = CUP - ml; go('end'); sound?.set({ on: false, full: 0, h: 0 }); const good = ml >= 120 && c.temp <= DRINK, better = good && (!s.best || c.t < s.best); if (better) { s.best = c.t; try { localStorage.setItem('coffee-best', String(c.t)); } catch { /* fine */ } }
  put('sum', c.temp > DRINK ? 'None left to drink' : ml < 75 ? 'Mostly on the floor' : ml < 120 ? 'A bit short' : `Ready in ${secs(c.t)}`); sound?.[good ? 'done' : 'sad']();
  put('how', `${c.temp > DRINK ? `You spilled nearly all of it in ${c.pours} pours.` : `${c.pours} pours, from as high as ${c.high.toFixed(1)} m, and ${lost < 2 ? 'hardly a drop spilled' : `${lost} ml on the floor`}. ${good ? '' : `It took ${secs(c.t)}. `}Left alone in the cup, it would have taken ${Math.round(alone() / 60)} minutes.`}`);
  put('tip', lost > 30 ? 'Above about 0.85 m the stream breaks into drops, and they scatter. Lift gently, too: his other hand is always a moment behind.' : c.t > 75 ? 'You can go higher than that. The longer it’s in the air, the more it cools.' : better && s.tries > 1 ? 'That’s your quickest full cup.' : s.best && !better ? `Your quickest full cup is ${secs(s.best)}.` : '');
}
function tick(real, paint = true) {
  s.t += real; const dt = Math.min(real, 0.08); s.owed += dt; const c0 = s.c.phase, was = s.c.spilled; while (s.owed >= 1 / 240) { step(s.c, s.mode === 'play' ? s.up : s.bot(s.c)); s.owed -= 1 / 240; }
  const c = s.c, flow = c.air.length > 0 && c.air[0].y < 0.05; if (s.mode === 'play') { sound?.set({ on: flow, full: c.cup[1 - c.from] / CUP, h: c.h, miss: c.spilled - was > 0.02 }); if (c0 !== c.phase && c.phase === 'pour') sound?.clink(); if (c.done) { s.after += dt; if (s.after > 0.5) finish(); } } else if (c.done && s.mode === 'card') { s.c = start(1 + Math.floor(s.t)); scene?.jump(s.c); }
  put('deg', `${Math.round(now(c))}°`); put('high', `${c.h.toFixed(1)} m`); put('ml', `${Math.round(left(c))} ml`); if (s.mode === 'play') put('hint', c.pours === 0 && c.t < 7 ? (s.up ? 'Higher cools it faster. Too high, and it scatters.' : 'Hold to lift. Let go to come down.') : c.spilled - s.spilt > 3 ? 'It’s missing the cup.' : ''); if (Math.floor(c.t * 2) !== s.half) { s.half = Math.floor(c.t * 2); s.spilt = c.spilled; }
  if (paint && scene) { const tall = innerHeight > innerWidth, side = s.mode !== 'play'; scene.draw(c, dt, s.t, { shift: tall ? 0 : side ? 0.2 : 0, play: !side, rise: tall ? (side ? -0.21 : -0.02) : 0, far: tall && side ? 5.6 : undefined }); }
}

$('go').onclick = $('again').onclick = begin; $('mute').onclick = () => { s.quiet = !s.quiet; sound?.mute(s.quiet); $('mute').textContent = s.quiet ? 'Sound is off' : 'Sound is on'; };
addEventListener('pointerdown', (e) => { if (s.mode !== 'play' || e.target.closest('button, a')) return; e.preventDefault(); s.up = true; }, { passive: false }); for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => { s.up = false; }); addEventListener('contextmenu', (e) => { if (s.mode === 'play') e.preventDefault(); });
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const b = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; if ([' ', 'ArrowUp', 'Enter'].includes(e.key) && !(b && s.mode !== 'play')) { e.preventDefault(); if (s.mode === 'play') s.up = true; else if (!e.repeat) begin(); } if (e.key === 'Escape' && s.mode === 'play') { sound?.set({ on: false, full: 0, h: 0 }); s.c = start(1); scene?.jump(s.c); go('card'); } }); addEventListener('keyup', (e) => { if ([' ', 'ArrowUp', 'Enter'].includes(e.key)) s.up = false; });
let sharp = 2; const size = () => scene?.size(innerWidth, innerHeight, Math.min(sharp, devicePixelRatio || 1));
await Promise.all(['40px Lemon', '700 20px Mukta'].map((f) => document.fonts.load(f))).catch(() => 0); try { scene = world($('stage')); } catch (e) { console.warn(e); document.body.classList.add('flat'); } size(); addEventListener('resize', size); document.body.classList.add('ready');
window.lab = { s, tick, begin, go, scene, noises, start, step, hold, now };
if (!byHand && scene) { let was = performance.now(), slow = 0; const loop = (n) => { const gap = (n - was) / 1000; if (gap < 0.5) slow += ((gap > 0.03) - slow) * (1 - Math.exp(-gap * 1.2)); if (slow > 0.6 && sharp > 0.7 && s.t > 1) { sharp = sharp > 1.4 ? 1.3 : sharp > 1 ? 1 : 0.7; slow = 0; size(); } tick(Math.min(0.1, gap)); was = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
