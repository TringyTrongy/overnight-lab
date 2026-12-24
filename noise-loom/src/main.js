import { Loom } from './loom.js';
const $ = q => document.querySelector(q), base = new URL('.', import.meta.url), params = new URLSearchParams(location.search);
const INKS = { black: '#1b1b1f', blue: '#2746ff', red: '#f0322a', green: '#0b9a5c', orange: '#ff8a00' }, N = Math.min(innerWidth, innerHeight) < 600 ? 900 : 1400;
let loom; try { loom = new Loom($('#loom'), N); } catch (e) { $('#blurb').textContent = 'This browser could not start WebGL 2, which draws the threads. Try a recent version of Chrome, Edge, Firefox or Safari.'; throw e; }
const seed = 1 + Math.floor(Math.random() * 1e9), pipe = new MessageChannel(), mk = () => new Worker(new URL('worker.js', base), { type: 'module' }), learner = mk(), weaver = mk();
learner.postMessage({ type: 'role', role: 'learn', seed, port: pipe.port1 }, [pipe.port1]); weaver.postMessage({ type: 'role', role: 'weave', seed, n: N, port: pipe.port2 }, [pipe.port2]);
for (const w of [learner, weaver]) w.onerror = () => { $('#blurb').textContent = 'The network could not start. It needs WebAssembly SIMD, which recent versions of Chrome, Edge, Firefox and Safari have.'; };

// ---- the pad: strokes are lists of points from -1.65 to 1.65, typed words are sampled from their letters ----
const pad = $('#pad'), g = pad.getContext('2d'), R = 1.65; let strokes = [], word = null, ink = 'black', pen = null, info = {}, auto = true, T = 0, touched = false;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 127.5 - 1);
function paint() {
  const r = Math.min(2, devicePixelRatio), s = Math.round(pad.clientWidth * r); if (pad.width !== s) pad.width = pad.height = s; g.clearRect(0, 0, s, s); g.lineCap = g.lineJoin = 'round'; g.lineWidth = s * .016; const X = v => (v / R + 1) / 2 * s, Y = v => (1 - v / R) / 2 * s;
  for (const { c, p } of strokes) { g.strokeStyle = INKS[c]; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); if (p.length === 1) g.lineTo(X(p[0][0]) + .1, Y(p[0][1])); g.stroke(); }
  if (word) { g.fillStyle = INKS[word.c]; letters(g, s, word.text); } $('#empty').hidden = strokes.length > 0 || !!word;
}
function letters(k, s, text) { k.textAlign = 'center'; k.textBaseline = 'alphabetic'; let f = s * .6; k.font = `${f}px YoungSerif, serif`; f = Math.min(f, f * s * .92 / k.measureText(text).width); k.font = `${f}px YoungSerif, serif`; const m = k.measureText(text); k.fillText(text, s / 2, s / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2); }
function points() {
  const out = [], j = () => (Math.random() - .5) * .022;
  if (word) { const s = 220, o = new OffscreenCanvas(s, s), k = o.getContext('2d'); letters(k, s, word.text); const d = k.getImageData(0, 0, s, s).data, c = rgb(INKS[word.c]); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (d[(y * s + x) * 4 + 3] > 128) out.push(((x + .5) / s * 2 - 1) * R, (1 - (y + .5) / s * 2) * R, ...c); }
  for (const { c, p } of strokes) { const q = rgb(INKS[c]); if (p.length === 1) for (let i = 0; i < 12; i++) out.push(p[0][0] + j(), p[0][1] + j(), ...q); for (let i = 1; i < p.length; i++) { const [a, b] = p[i - 1], [x, y] = p[i], n = Math.max(1, Math.round(Math.hypot(x - a, y - b) / .0045)); for (let k = 0; k < n; k++) { const f = (k + Math.random()) / n; out.push(a + (x - a) * f + j(), b + (y - b) * f + j(), ...q); } } }
  const max = 23000 * 5; if (out.length <= max) return Float32Array.from(out); const n = out.length / 5, r = new Float32Array(max); for (let i = 0; i < 23000; i++) { const k = Math.floor((i + Math.random()) / 23000 * n) * 5; for (let c = 0; c < 5; c++) r[i * 5 + c] = out[k + c]; } return r;
}
function teach() { paint(); const d = points(); weaver.postMessage({ type: 'data', data: d }); learner.postMessage({ type: 'data', data: d, hold: window.nl.freeze }); }
const at = e => { const b = pad.getBoundingClientRect(), k = v => Math.max(-R, Math.min(R, v)); return [k(((e.clientX - b.left) / b.width * 2 - 1) * R), k((1 - (e.clientY - b.top) / b.height * 2) * R)]; };
let lastTeach = 0;
pad.addEventListener('pointerdown', e => { if (!e.isPrimary || e.button) return; e.preventDefault(); pad.setPointerCapture(e.pointerId); if (!touched || word) { strokes = []; word = null; $('#say').value = ''; } touched = true; pen = { c: ink, p: [at(e)] }; strokes.push(pen); paint(); });
pad.addEventListener('pointermove', e => { if (!pen || !e.isPrimary) return; for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const p = at(q), l = pen.p.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) > .012) pen.p.push(p); } paint(); if (performance.now() - lastTeach > 350) { lastTeach = performance.now(); teach(); } });
for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, e => { if (pen && e.isPrimary) { pen = null; teach(); } });
$('#inks').innerHTML = Object.entries(INKS).map(([k, c]) => `<button role="radio" aria-checked="${k === ink}" aria-label="${k}" data-ink="${k}" style="--c:${c}"></button>`).join('');
document.querySelectorAll('[data-ink]').forEach(b => b.onclick = () => { ink = b.dataset.ink; document.querySelectorAll('[data-ink]').forEach(o => o.setAttribute('aria-checked', o === b)); if (word) { word.c = ink; teach(); } });
$('#clear').onclick = () => { strokes = []; word = null; touched = true; $('#say').value = ''; teach(); };
$('#say').oninput = e => { touched = true; const t = e.target.value.trim().slice(0, 12); strokes = []; word = t ? { text: t, c: ink } : null; teach(); };
$('#forget').onclick = () => { learner.postMessage({ type: 'forget', seed: 1 + Math.floor(Math.random() * 1e9) }); };

// ---- example drawings ----
const arc = (x, y, r, a, b, sy = 1, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const t = (a + (b - a) * i / n) * Math.PI * 2; return [x + Math.cos(t) * r, y + Math.sin(t) * r * sy]; });
const EX = {
  cat: () => [
    { c: 'black', p: [...arc(0, -.15, 1.15, -.63, .13, .84, 60), [.98, 1.25], [.4, .8], [-.4, .8], [-.98, 1.25], arc(0, -.15, 1.15, .37, .37, .84, 1)[0]] },
    { c: 'green', p: arc(-.45, .1, .17, 0, 1, 1.25) }, { c: 'green', p: arc(.45, .1, .17, 0, 1, 1.25) }, { c: 'red', p: [[-.13, -.3], [.13, -.3], [0, -.44], [-.13, -.3]] },
    { c: 'black', p: [[0, -.44], [0, -.56], ...arc(-.17, -.56, .17, 0, -.5, 1, 16)] }, { c: 'black', p: arc(.17, -.56, .17, .5, 1, 1, 16) },
    ...[-1, 1].flatMap(s => [[.62, -.3, 1.5, -.2], [.62, -.45, 1.5, -.5], [.6, -.6, 1.42, -.8]].map(([a, b, c, d]) => ({ c: 'orange', p: [[a * s, b], [c * s, d]] })))],
  rocket: () => [{ c: 'blue', p: [[-.42, -.75], [-.42, .35], [-.36, .7], [-.2, 1.1], [0, 1.45], [.2, 1.1], [.36, .7], [.42, .35], [.42, -.75], [-.42, -.75]] }, { c: 'black', p: arc(0, .42, .2, 0, 1) }, { c: 'red', p: [[-.42, -.1], [-.95, -.8], [-.95, -1.05], [-.42, -.72]] }, { c: 'red', p: [[.42, -.1], [.95, -.8], [.95, -1.05], [.42, -.72]] }, { c: 'orange', p: [[-.28, -.8], [-.34, -1.15], [-.16, -1.02], [0, -1.55], [.16, -1.02], [.34, -1.15], [.28, -.8]] }],
  flower: () => [{ c: 'red', p: Array.from({ length: 161 }, (_, i) => { const a = i / 160 * Math.PI * 2, r = .62 + .3 * Math.cos(a * 6); return [Math.cos(a) * r, .5 + Math.sin(a) * r]; }) }, { c: 'orange', p: arc(0, .5, .2, 0, 1) }, { c: 'green', p: [[0, -.42], [.05, -.8], [.02, -1.2], [-.06, -1.55]] }, { c: 'green', p: [[.03, -1.15], [.3, -.8], [.72, -.72], [.5, -1.08], [.03, -1.15]] }, { c: 'green', p: [[0, -1.3], [-.3, -1], [-.7, -.98], [-.45, -1.28], [0, -1.3]] }],
};
document.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => { strokes = EX[b.dataset.ex](); word = null; touched = false; $('#say').value = ''; teach(); });

// ---- time along the loom ----
const scrub = $('#time'); let cyc = 0; const hold = () => { auto = false; label(); }; scrub.onpointerdown = hold; scrub.onkeydown = e => { if (/Arrow|Home|End|Page/.test(e.key)) hold(); }; scrub.oninput = () => { auto = false; T = scrub.value / 100; label(); }; $('#play').onclick = () => { auto = !auto; cyc = T * 3.2; label(); };
function label() { $('#play').setAttribute('aria-label', auto ? 'Pause' : 'Play'); $('#play path').setAttribute('d', auto ? 'M9 6v12M15 6v12' : 'M8 5l11 7-11 7Z'); }
weaver.onmessage = ({ data: m }) => { if (m.type !== 'paths') return; loom.take(m.out); info = m; $('#rounds').textContent = m.rounds.toLocaleString('en'); $('#off').textContent = (m.off * 100).toFixed(1) + '%'; };
let last = performance.now(), slow = 0, tier = 0;
function step(dt) { if (auto) { cyc = (cyc + dt) % 5.2; const k = Math.min(1, cyc / 3.2); T = k * k * (3 - 2 * k); scrub.value = T * 100; } loom.draw(dt, T); }
function loop(now) { if (window.nl.freeze) return; requestAnimationFrame(loop); const ms = now - last; last = now; if (!document.hidden && ms < 400) { slow = ms > 30 ? slow + 1 : Math.max(0, slow - 2); if (slow > 40 && tier < 2) { tier++; slow = 0; loom.size(tier); } } step(Math.min(.05, ms / 1000)); }
new ResizeObserver(() => { loom.size(tier); paint(); }).observe($('#stage')); document.addEventListener('visibilitychange', () => learner.postMessage({ type: 'pause', value: document.hidden }));
$('#openHow').onclick = () => { $('#how').showModal(); $('#how').scrollTop = 0; }; $('#how').onclick = e => { if (e.target === $('#how')) $('#how').close(); };
if (matchMedia('(prefers-reduced-motion: reduce)').matches) { loom.sway = false; auto = false; T = 1; scrub.value = 100; label(); }
window.nl = { loom, step, learner, EX, word: (t, c) => { strokes = []; word = t ? { text: t, c } : null; $('#say').value = t; teach(); }, info: () => info, teach, strokes: s => { strokes = s; word = null; teach(); }, setTime: t => { auto = false; T = t; scrub.value = t * 100; label(); }, tier: t => { tier = t; loom.size(t); } };
document.fonts.load('40px YoungSerif').then(() => { const q = params.get('say'); if (q) { $('#say').value = q.slice(0, 12); word = { text: q.slice(0, 12), c: 'blue' }; touched = true; } else strokes = (EX[params.get('ex')] || EX.cat)(); teach(); requestAnimationFrame(loop); });
