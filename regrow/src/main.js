import { Stage } from './scene.js';

const SPECIES = {
  axolotl: { name: 'axolotl', bg: '#0f5f66', dish: '#1d7f86', shade: '#02282c', yaw: .5, line: 'Real axolotls regrow lost legs. This one regrows a face.' },
  tree: { name: 'Christmas tree', bg: '#232a63', dish: '#3d468f', shade: '#070a2c', yaw: .35, light: '#ffe9c9', line: 'Baubles, snow and star included. Nobody told the cells where those go.' },
  mushroom: { name: 'mushroom', bg: '#3f5d33', dish: '#5d7f4b', shade: '#13220c', yaw: .6, line: 'Two small ones grow beside it, fed through the grass they share.' },
  cactus: { name: 'cactus', bg: '#c4622f', dish: '#e08a50', shade: '#4d1c05', yaw: .3, line: 'Three flowers, two arms and a pot, all from the same rule.' },
  heart: { name: 'heart', bg: '#e9a3ae', dish: '#f6c3c9', shade: '#7a2a3b', yaw: .35, ink: '#4a0f20', line: 'Break it. It mends.' },
};
const READY = ['axolotl', 'tree', 'mushroom', 'cactus', 'heart'];  // creatures whose networks are finished
const SCHOOL = [60, 125, 250, 500, 1000, 2000, 0];
const $ = q => document.querySelector(q), $$ = q => [...document.querySelectorAll(q)];
const params = new URLSearchParams(location.search), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const base = new URL('.', import.meta.url);
let stage; try { stage = new Stage($('#stage')); } catch (e) { $('#blurb').textContent = 'This browser could not start WebGL 2, which draws the creature. Try a recent version of Chrome, Edge, Firefox or Safari.'; throw e; }
const worker = new Worker(new URL('worker.js', base), { type: 'module' });
worker.onerror = () => { $('#blurb').textContent = 'The cells could not start. They need WebAssembly SIMD, which recent versions of Chrome, Edge, Firefox and Safari have.'; };
let sp, id, tool = 'slice', touched = false, hist = [], wounds = [], shown = 0, info = {}, paused = false, curves = null, wasIntact = 0, before = 0;

const bytes = async p => { const r = await fetch(new URL(p, base)); if (!r.ok) throw Error(p + ' ' + r.status); return r.arrayBuffer(); };
const cache = {}; const net = (n, k) => cache[n + k] ??= bytes(`nets/${n}${k ? '.' + k : ''}.bin`).then(b => new Float32Array(b));

async function choose(k) {
  id = k; sp = SPECIES[k]; const root = document.documentElement.style;
  $$('#species button').forEach(b => { const on = b.dataset.k === k; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
  const [t, w] = await Promise.all([bytes(`targets/${k}.bin`), net(k, 0)]); if (id !== k) return;
  const hd = new Int32Array(t, 0, 4), dims = [hd[0], hd[1], hd[2]], target = new Uint8Array(t, 16);
  root.setProperty('--bg', sp.bg); root.setProperty('--ink', sp.ink || '#fff'); root.setProperty('--on', sp.ink || '#fff'); root.setProperty('--onInk', sp.bg);
  root.setProperty('--panel', sp.ink ? 'rgb(255 255 255 / .38)' : 'rgb(255 255 255 / .14)'); root.setProperty('--line', sp.ink ? 'rgb(74 15 32 / .3)' : 'rgb(255 255 255 / .3)');
  let count = 0; for (let i = 3; i < target.length; i += 4) count += target[i] > 127;
  $('#blurb').textContent = `This ${sp.name} is ${count.toLocaleString('en')} cells. Each one runs the same tiny neural network and can only see its six neighbours. ${sp.line}`;
  stage.load(sp, dims, target); stage.epoch++; hist = []; wounds = []; wasIntact = 0; $('#scr').value = 0; $('#school').value = 6; labels();
  worker.postMessage({ type: 'scramble', value: 0 }); worker.postMessage({ type: 'load', dims, seed: hd[3], target, net: w, epoch: stage.epoch });
  history.replaceState(null, '', k === 'axolotl' && !params.has('s') ? location.pathname + location.search : `?s=${k}`); demoAt = performance.now() + 7500;
}
worker.onmessage = ({ data: m }) => {
  if (m.type !== 'frame' || m.buf.byteLength !== stage.N * 5) return;
  stage.accept(m.buf, m.epoch); info = m; hist.push(m.match); if (hist.length > 900) { hist.shift(); wounds = wounds.map(x => x - 1).filter(x => x >= 0); }
  worker.postMessage({ type: 'recycle', buf: m.buf }, [m.buf]);
  if (wasIntact === 2 && m.match < before - .04) wasIntact = 3; else if (wasIntact === 3 && m.match > before - .025) { wasIntact = 1; if (touched) say('Healed'); }
};

// ---- cutting and turning ----
const cv = $('#stage'); let down = null, last = 0;
function send(cells) { if (!cells.length) return; worker.postMessage({ type: 'kill', cells: Uint32Array.from(cells), epoch: stage.epoch }); if (cells.solid) { wounds.push(hist.length); before = Math.max(info.match, wasIntact > 1 ? before : 0); wasIntact = 2; if (navigator.vibrate && touched) navigator.vibrate(12); } }
const near = (x, y) => { for (let r = 0; r <= 46; r += 23) for (let a = 0; a < 6.2; a += r ? .8 : 9) { const i = stage.pick(x + Math.cos(a) * r, y + Math.sin(a) * r); if (i >= 0) return true; } return false; };
function trail(ax, ay, bx, by, on) { $('#trail path').setAttribute('d', `M${ax} ${ay}L${bx} ${by}`); $('#trail').classList.toggle('on', on); }
cv.addEventListener('pointerdown', e => {
  touch(); if (!e.isPrimary) { if (down) { down = null; trail(0, 0, 0, 0, false); } stage.controls.enabled = true; return; }
  if (e.button !== 0 || !stage.dims) return; const hit = stage.pick(e.clientX, e.clientY);
  if (tool === 'bite' ? hit >= 0 : near(e.clientX, e.clientY)) { stage.controls.enabled = false; down = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); if (tool === 'bite') { send(stage.bite(hit, 4.2)); last = performance.now(); } }
}, true);
cv.addEventListener('pointermove', e => {
  if (!down) { if (e.pointerType === 'mouse' && stage.dims) { const h = tool === 'bite' ? stage.pick(e.clientX, e.clientY) >= 0 : near(e.clientX, e.clientY); cv.classList.toggle('armed', h); cv.classList.toggle('turn', !h); } return; }
  if (!e.isPrimary) return;
  if (tool === 'slice') trail(down.x, down.y, e.clientX, e.clientY, true);
  else if (performance.now() - last > 60) { const h = stage.pick(e.clientX, e.clientY); if (h >= 0) { send(stage.bite(h, 4.2)); last = performance.now(); } }
});
const up = e => { if (!down || !e.isPrimary) return; const d = down; down = null; stage.controls.enabled = true;
  if (tool === 'slice' && e.type === 'pointerup') { const L = Math.hypot(e.clientX - d.x, e.clientY - d.y); if (L > 24) send(stage.slice(d.x, d.y, e.clientX, e.clientY)); else say('Drag across it to slice'); } $('#trail').classList.remove('on'); };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('contextmenu', e => e.preventDefault());

// ---- it demonstrates itself until someone touches it ----
let demoAt = 1e12, side = 1;
function touch() { if (touched) return; touched = true; stage.controls.autoRotate = false; }
function demo(now) {
  if (touched || now < demoAt || paused || !(info.steps > 130)) return; demoAt = now + 8500; side = -side;
  const r = cv.getBoundingClientRect(), p = stage.controls.target.clone().project(stage.camera), x = (p.x + 1) / 2 * r.width, y = (1 - p.y) / 2 * r.height, u = r.height * .2;
  const a = [x - u * 1.3, y - u * .55 * side], b = [x + u * 1.3, y + u * .5 * side]; const t0 = now;
  (function draw() { const k = Math.min(1, (performance.now() - t0) / 240); trail(...a, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, true); if (k < 1) requestAnimationFrame(draw); else { send(stage.slice(...a, ...b)); $('#trail').classList.remove('on'); say(matchMedia('(pointer: coarse)').matches ? 'Now you: swipe across it' : 'Now you: drag across it', 3600); } })();
}
let sayT; function say(t, ms = 1800) { const h = $('#hint'); h.textContent = t; h.classList.add('on'); clearTimeout(sayT); sayT = setTimeout(() => h.classList.remove('on'), ms); }

// ---- controls ----
const radio = (sel, cb) => $$(sel).forEach(b => b.addEventListener('click', () => { $$(sel).forEach(o => o.setAttribute('aria-checked', o === b)); cb(b); }));
radio('[data-tool]', b => { tool = b.dataset.tool; touch(); say(tool === 'slice' ? 'Drag across it to slice' : 'Press and drag to bite'); });
radio('[data-view]', b => { worker.postMessage({ type: 'view', value: +b.dataset.view }); stage.glowGain = +b.dataset.view ? 0 : 1; });
const regrow = () => { hist = []; wounds = []; wasIntact = 0; stage.epoch++; stage.dead.fill(-1); };
$('#again').onclick = () => { touch(); if (paused) setPause(false); regrow(); worker.postMessage({ type: 'restart', epoch: stage.epoch }); };
function setPause(v) { paused = v; $('#pause').setAttribute('aria-pressed', v); $('#pause').setAttribute('aria-label', v ? 'Play' : 'Pause'); $('#pause path').setAttribute('d', v ? 'M8 5l11 7-11 7Z' : 'M9 6v12M15 6v12'); worker.postMessage({ type: 'pause', value: v }); }
$('#pause').onclick = () => setPause(!paused);
$('#labBtn').onclick = () => { const l = $('#lab'); l.hidden = !l.hidden; $('#labBtn').setAttribute('aria-expanded', !l.hidden); document.body.classList.toggle('lab', !l.hidden); stage.lift = !l.hidden; stage.frameCamera(false); touch(); };
function labels() { const k = SCHOOL[+$('#school').value]; $('#schoolOut').value = k ? `${k.toLocaleString('en')} rounds` : 'Finished'; $('#scrOut').value = $('#scr').value + '%'; $('#rateOut').value = $('#rate').value + ' steps/s'; }
$('#school').addEventListener('input', labels); $('#school').addEventListener('change', async e => { const k = id, w = await net(k, SCHOOL[+e.target.value]); if (k !== id) return; regrow(); worker.postMessage({ type: 'net', net: w, restart: true }); });
$('#scr').addEventListener('input', labels); $('#scr').addEventListener('change', e => { regrow(); worker.postMessage({ type: 'scramble', value: e.target.value / 100, reroll: true, restart: true }); });
$('#rate').addEventListener('input', e => { labels(); worker.postMessage({ type: 'rate', value: +e.target.value }); });
$('#openHow').onclick = () => { $('#how').showModal(); $('#how').scrollTop = 0; drawCurve(); }; $('#how').addEventListener('click', e => { if (e.target === $('#how')) $('#how').close(); });
addEventListener('keydown', e => { if (e.target.matches('input') || $('#how').open || e.metaKey || e.ctrlKey) return; if (e.key === 'h') document.body.classList.toggle('clean'); if (e.key === 'r') $('#again').click(); });
$('#species').innerHTML = Object.entries(SPECIES).filter(([k]) => READY.includes(k)).map(([k, s]) => `<button role="radio" data-k="${k}" aria-label="${s.name}" title="${s.name}" style="--sw:${s.bg}"><img src="media/${k}.webp" alt="" width="76" height="76"></button>`).join('');
$$('#species button').forEach(b => b.onclick = () => choose(b.dataset.k));
$('#species').addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const a = $$('#species button'), n = a[(a.indexOf(document.activeElement) + d + a.length) % a.length]; n.focus(); n.click(); });

// ---- drawing the numbers ----
function fit(c) { const r = Math.min(2, devicePixelRatio), w = Math.round(c.clientWidth * r), h = Math.round(c.clientHeight * r); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); return [g, w / r, h / r]; }
function drawTrace() {
  const [g, w, h] = fit($('#trace')); if (hist.length < 2) return; const col = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(), show = Math.min(hist.length, Math.max(120, Math.round(w / 1.6))), from = hist.length - show, X = i => (i - from) / Math.max(show - 1, Math.round(w / 1.6) - 1) * (w - 8) + 1, Y = v => h - 5 - v * (h - 12);
  g.strokeStyle = g.fillStyle = col; g.lineWidth = 2; g.globalAlpha = .35; g.setLineDash([2, 5]); g.beginPath(); for (const x of wounds) if (x >= from) { g.moveTo(X(x), 2); g.lineTo(X(x), h - 2); } g.stroke(); g.setLineDash([]);
  g.globalAlpha = 1; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath(); for (let i = from; i < hist.length; i++) i === from ? g.moveTo(X(i), Y(hist[i])) : g.lineTo(X(i), Y(hist[i])); g.stroke();
  g.beginPath(); g.arc(X(hist.length - 1), Y(hist.at(-1)), 5, 0, 7); g.fill();
}
async function drawCurve() {
  $('#curveName').textContent = 'the ' + sp.name; curves ??= await bytes('curves.json').then(b => JSON.parse(new TextDecoder().decode(b))).catch(() => null); const d = curves?.[id]; const [g, w, h] = fit($('#curve')); if (!d) return;
  const lo = Math.log(Math.min(...d.map(p => p[1])) * .8), hi = Math.log(1), x1 = d.at(-1)[0], X = x => 46 + x / x1 * (w - 60), Y = v => 8 + (hi - Math.log(v)) / (hi - lo) * (h - 40);
  g.font = '500 13px Bricolage, sans-serif'; g.fillStyle = '#52666a'; g.strokeStyle = '#dfe6e7'; g.lineWidth = 1; for (const v of [1, .1, .01, .001]) if (Math.log(v) > lo) { g.fillText(v, 0, Y(v) + 4); g.beginPath(); g.moveTo(46, Y(v)); g.lineTo(w, Y(v)); g.stroke(); }
  g.fillText('0', 44, h - 8); g.textAlign = 'right'; g.fillText(x1.toLocaleString('en') + ' training rounds', w, h - 8); g.textAlign = 'left';
  g.strokeStyle = sp.bg; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath(); d.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.stroke();
}
let uiAt = 0;
function draw(now) {
  demo(now); stage.render(now);
  if (Math.abs(now - uiAt) > 90) { uiAt = now; shown = Math.round((info.match || 0) * 100); $('#match').textContent = shown; $('#cellsN').textContent = (info.body || 0).toLocaleString('en'); $('#stepsN').textContent = (info.steps || 0).toLocaleString('en'); drawTrace(); }
}
function loop(now) { if (window.regrow.freeze) return; requestAnimationFrame(loop); draw(now); }
addEventListener('resize', () => stage.frameCamera(true)); if (params.has('tier')) stage.tier = +params.get('tier'); if (params.has('clean')) document.body.classList.add('clean');
stage.controls.autoRotate = !calm; choose(READY.includes(params.get('s')) ? params.get('s') : 'axolotl');
window.regrow = { stage, draw, choose, setPause, trail, worker, info: () => info, hist: () => hist, send, touch };
requestAnimationFrame(loop);
