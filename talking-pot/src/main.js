import { Studio, GLAZES } from './scene.js';
import { RATE, TURN, FOOT, prepare, silhouette, split, toSTL, stlPoints, trace, listen } from './pot.js';
import { listenTo, drums, bird, wav } from './sound.js';
const $ = s => document.querySelector(s), MAX = 6; let studio; try { studio = new Studio($('#stage')); } catch { document.body.classList.add('flat'); say('This page needs WebGL 2, which this browser has turned off.'); throw Error('no WebGL'); }
studio.shift = 0; studio.band = .5; let mode = 'rest', ctx = null, heard = null, stop = null, from = 0, clip = 1, node = null, fired = 0, peak = 0, tier = 0, slow = 0, quiet = matchMedia('(prefers-reduced-motion: reduce)').matches, manual = null, last = 0, rubbed = false;
const audio = () => { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
function say(t) { $('#note').textContent = t; }
const secs = n => (n / RATE).toFixed(1) + ' seconds';
function ui() { document.body.dataset.mode = mode; const R = $('#rec'), P = $('#play'); R.querySelector('span').textContent = mode === 'throw' ? 'Stop' : 'Speak to the clay'; P.querySelector('span').textContent = mode === 'play' ? 'Stop' : 'Play the pot'; P.querySelector('path').setAttribute('d', mode === 'play' ? 'M7 6h10v12H7z' : 'M8 5l11 7-11 7z'); P.disabled = mode === 'throw' || mode === 'fire'; R.disabled = mode === 'fire' || mode === 'ask'; for (const b of document.querySelectorAll('#save,#open,[data-ex],#rub')) b.disabled = mode === 'throw' || mode === 'fire' || mode === 'ask'; }

// ---- making a pot ----
function make(raw, { play = true, hot = true } = {}) { const s = prepare(Float32Array.from(raw)); if (!s) return false; finish(s, silhouette(s), play, hot); return true; }
let after = false; function finish(sound, body, play, hot) { halt(); studio.live.visible = true; studio.set(sound, body); rubbed = false; after = play; if (hot && !quiet) { mode = 'fire'; fired = 0; studio.u.fire.value = -30; } else { studio.u.fire.value = 1e4; studio.u.heat.value = 0; mode = 'rest'; if (play) start(); } ui(); facts(); }
function facts() { const n = studio.sound.length; say(`${secs(n)} of sound in ${((n - 1) / TURN)} turns of the wheel`); }
async function record() {
  if (mode === 'throw') return done(); halt(); if (!navigator.mediaDevices?.getUserMedia) return say('This app gives pages no microphone. Open the page in Safari or Chrome to use your voice. The three pots below still talk.'); mode = 'ask'; ui(); say('Allow the microphone, then say something.');
  try { const c = audio(); peak = .02; stop = await listenTo(c, o => { heard = o; if (mode === 'throw' && o.length > MAX * RATE) done(); }); heard = []; mode = 'throw'; studio.live.visible = false; studio.u.fire.value = -30; studio.u.heat.value = 0; say('The clay is listening. Up to six seconds.'); }
  catch (e) { mode = 'rest'; say(e.name === 'NotAllowedError' ? 'The microphone is blocked here. Allow it in the site settings, or open the page in Safari or Chrome.' : 'No microphone found. The three pots below still talk.'); } ui();
}
function done() { const raw = stop(); stop = null; mode = 'rest'; let top = 0; for (const v of raw) top = Math.max(top, Math.abs(v)); if (raw.length < RATE * .3 || top < .004 || !make(raw)) { say('The clay heard nothing. Try again, a little closer.'); load('hello', false); say('The clay heard nothing. Try again, a little closer.'); } }

// ---- playing it: the sound comes from the shape on screen, never from the recording ----
export function voice() { const p = studio.live.geometry.attributes.position.array; return listen(trace(p)); }
function sheet(c, s) { let b, up = 1; try { b = c.createBuffer(1, s.length, RATE); } catch { up = 6; b = c.createBuffer(1, s.length * up, RATE * up); } const o = b.getChannelData(0); for (let i = 0; i < o.length; i++) { const q = i / up, a = q | 0; o[i] = .9 * (s[a] + ((s[a + 1] ?? s[a]) - s[a]) * (q - a)); } return b; }  // some browsers refuse 8,000 a second
function start() { const c = audio(), s = voice(), b = sheet(c, s); node = c.createBufferSource(); node.buffer = b; node.connect(c.destination); node.onended = () => { if (mode === 'play') halt(); }; from = c.currentTime + .25; node.start(from); clip = b.duration; mode = 'play'; ui(); }
function halt() { if (node) { node.onended = null; try { node.stop(); } catch {} node = null; } if (mode === 'play') mode = 'rest'; ui(); }
$('#play').onclick = () => mode === 'play' ? halt() : start(); $('#rec').onclick = record;

// ---- glazes, examples, files ----
for (const [k, g] of Object.entries(GLAZES)) { const b = document.createElement('button'); b.setAttribute('role', 'radio'); b.setAttribute('aria-label', g.name); b.title = g.name; b.style.setProperty('--c', g.flat); b.style.setProperty('--d', g.pool); b.dataset.g = k; b.onclick = () => dress(k); $('#glazes').append(b); }
function dress(k) { const g = studio.glaze(k), r = document.documentElement.style; r.setProperty('--wall', g.wall); r.setProperty('--table', g.table); r.setProperty('--ink', g.ink); r.setProperty('--glaze', g.flat); document.querySelectorAll('[data-g]').forEach(b => b.setAttribute('aria-checked', b.dataset.g === k)); document.querySelector('meta[name=theme-color]').content = g.wall; }
const EX = { hello: () => wav('media/hello.wav'), drums: async () => drums(), bird: async () => bird() };
async function load(k, play = true) { make(await EX[k](), { play, hot: play }); }
document.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => { audio(); load(b.dataset.ex); });
$('#save').onclick = () => { const g = studio.live.geometry, a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toSTL({ points: g.attributes.position.array, tris: g.index.array })], { type: 'model/stl' })); a.download = 'talking-pot.stl'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); say('Saved. Anyone who opens the file here can hear it.'); };
async function open(f) { try { const { sound, body } = split(trace(stlPoints(await f.arrayBuffer()))); audio(); finish(sound, body, true, true); } catch { say('That file isn’t a talking pot. It has to be an STL saved from this page.'); } }
$('#open').onclick = () => $('#file').click(); $('#file').onchange = e => { if (e.target.files[0]) open(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => { e.preventDefault(); }); addEventListener('drop', e => { e.preventDefault(); if (mode !== 'throw' && mode !== 'fire' && e.dataTransfer.files[0]) open(e.dataTransfer.files[0]); });

// ---- hands ----
const st = $('#stage'); let rubOn = false, drag = null; $('#rub').onclick = () => { rubOn = !rubOn; $('#rub').setAttribute('aria-pressed', rubOn); document.body.classList.toggle('rubbing', rubOn); if (rubOn) say('Drag a thumb over the pot, then play it.'); else facts(); };
const press = e => { if (rubOn && mode === 'rest' && studio.live.visible) { if (studio.rub(e.clientX, e.clientY)) { rubbed = true; return true; } } return false; };
st.addEventListener('pointerdown', e => { if (!e.isPrimary || e.button) return; st.setPointerCapture(e.pointerId); if (rubOn && mode === 'play') halt(); drag = { x: e.clientX, y: e.clientY, rub: press(e) }; }); st.addEventListener('pointermove', e => { if (!drag) return; if (drag.rub) press(e); else { studio.turn -= (e.clientX - drag.x) * .008; studio.tilt = Math.max(.02, Math.min(.95, studio.tilt + (e.clientY - drag.y) * .005)); } drag.x = e.clientX; drag.y = e.clientY; }); for (const k of ['pointerup', 'pointercancel']) st.addEventListener(k, () => { drag = null; });
st.addEventListener('keydown', e => { const d = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, .08], ArrowDown: [0, -.08] }[e.key]; if (d) { studio.turn += d[0]; studio.tilt = Math.max(.02, Math.min(.95, studio.tilt + d[1])); e.preventDefault(); } });
$('#openHow').onclick = () => $('#how').showModal(); $('#how').onclick = e => { if (e.target === $('#how')) $('#how').close(); };

// ---- each frame ----
function step(dt, wall = dt) {
  if (mode === 'throw' && heard) { const n = heard.length, s = Float32Array.from(heard); let p = 0; for (const v of s) p = Math.max(p, Math.abs(v)); peak += (Math.max(p, .02) - peak) * .2; for (let i = 0; i < n; i++) s[i] /= peak; studio.throwing(s, .25); $('#rec').style.setProperty('--p', Math.min(1, n / RATE / MAX)); }
  if (mode === 'fire') { fired += wall / 1.7; const q = Math.min(1, fired); studio.u.fire.value = -6 + (studio.top + 22) * q * q * (3 - 2 * q); studio.u.heat.value = Math.sin(Math.PI * Math.min(1, q * 1.02)) * 1.5; if (q >= 1) { studio.u.fire.value = 1e4; studio.u.heat.value = 0; mode = 'rest'; ui(); if (after && !manual) start(); } }
  let t = -1; if (manual && manual.t >= 0) t = manual.t; else if (mode === 'play') t = Math.max(0, Math.min(1, (ctx.currentTime - from) / clip));
  const want = drag || (rubOn && mode === 'rest') || (quiet && mode !== 'play' && mode !== 'throw') ? 0 : mode === 'throw' ? 7 : mode === 'play' || t >= 0 ? 5 : .5; studio.rate += (want - studio.rate) * (1 - Math.exp(-dt * 5)); studio.draw(dt, t);
}
function fit() { const p = $('#panel').getBoundingClientRect(), h = $('header').getBoundingClientRect(); studio.shift = innerWidth / innerHeight < .9 ? ((innerHeight - p.top) - h.bottom) / 2 / innerHeight : 0; studio.band = (p.top - h.bottom) / innerHeight; studio.size(tier); }
function loop(now) { if (!hook.freeze) { const dt = Math.min(.1, (now - last) / 1000); if (dt > .05) slow++; else slow = Math.max(0, slow - .25); if (slow > 24 && tier < 2) { tier++; slow = 0; fit(); } step(dt, Math.min(.6, (now - last) / 1000)); } last = now; requestAnimationFrame(loop); }
const hook = window.pot = { studio, step, make, voice, load, dress, open, split, freeze: false, info: () => ({ mode, n: studio.sound?.length, rubbed, tier, turns: studio.sound ? (studio.sound.length - 1) / TURN : 0 }), at: t => { manual = t === null ? null : { t }; }, tier: t => { tier = t; fit(); }, feed: (o, m) => { heard = o; if (m) { mode = m; studio.u.fire.value = -30; ui(); } } };
dress(new URLSearchParams(location.search).get('glaze') in GLAZES ? new URLSearchParams(location.search).get('glaze') : 'celadon'); new ResizeObserver(fit).observe(document.body); fit(); load('hello', false).then(() => { document.body.classList.add('ready'); requestAnimationFrame(t => { last = t; loop(t); }); }); document.fonts.ready.then(fit);
