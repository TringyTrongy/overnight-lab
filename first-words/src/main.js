const $ = s => document.querySelector(s), W = new Worker('worker.js', { type: 'module' }), quiet = matchMedia('(prefers-reduced-motion: reduce)').matches, TOP = 60;
let info = { rounds: 0, right: 0, time: 0 }, queue = [], line = [], asked = 0, busy = false, start = '', shown = 0, acc = 0, paused = false, grown = false, rest = 0, own = '', book = '', fresh = true, last = 0, marks = [], held = null;
const age = ms => ms < 950 ? 'under 1 s' : ms < 59500 ? Math.round(ms / 1000) + ' s' : `${Math.floor(ms / 60000)} min ${String(Math.round(ms / 1000) % 60).padStart(2, '0')} s`;

// ---- the door frame: a pencil line for every five points ----
const wall = $('#marks'), y = v => (1 - v / TOP) * 100;
for (let v = 0; v <= TOP; v += 1) { const t = document.createElement('i'); t.style.top = y(v) + '%'; if (v % 5 === 0) t.className = 'five'; $('#ticks').append(t); }
function mark(m) { marks.push(m); const d = document.createElement('div'); d.className = 'mark'; d.style.top = y(m.level) + '%'; const b = document.createElement('b'), p = document.createElement('p'); b.textContent = m.level ? `${m.level}%, ${age(m.time)}` : 'newborn'; p.textContent = m.text.replace(/\s+/g, ' ').trim(); d.append(b, p); wall.append(d); if (m.level > TOP) d.hidden = true; }

// ---- what it is writing now ----
const live = $('#live'); function letter(x, given) { const s = document.createElement('span'); s.textContent = x.ch; if (given) s.className = 'given'; else { s.style.setProperty('--p', (.38 + .62 * Math.sqrt(x.p)).toFixed(2)); s.x = x; } return s; }
function begin() { fresh = true; queue = []; line = []; shown = 0; live.replaceChildren(...Array.from(start, ch => letter({ ch }, true))); peek(null); rest = 0; }
function more() { if (busy) return; busy = true; W.postMessage({ type: 'write', n: 14, fresh, start, id: ++asked }); fresh = false; }
function put() { const x = queue.shift(); if (!x) return; const s = letter(x); live.append(s); line.push(x); shown++; if (!held) peek(x); const box = live.getBoundingClientRect(), r = s.getBoundingClientRect(); if (shown > 40 && r.bottom > box.bottom + 2) { s.remove(); rest = 2.2; } }
const nice = c => c === ' ' ? 'space' : c === '\n' ? 'new line' : c;
function peek(x) { const g = $('#guess'); if (!x) { g.replaceChildren(); return; } const picked = x.top.some(([c]) => c === x.ch) ? x.top : [...x.top.slice(0, 4), [x.ch, x.p]]; g.replaceChildren(...picked.map(([c, p]) => { const d = document.createElement('div'); d.className = c === x.ch ? 'pick' : ''; d.innerHTML = '<b></b><i></i><span></span>'; d.children[0].textContent = nice(c); d.children[1].style.setProperty('--w', p); d.children[2].textContent = p < .005 ? '<1%' : Math.round(p * 100) + '%'; return d; })); }
live.addEventListener('pointerover', e => { const s = e.target; if (!s.x) return; held?.classList.remove('held'); held = s; s.classList.add('held'); peek(s.x); $('#about').textContent = 'Its best guesses for this letter'; }); const let_go = () => { held?.classList.remove('held'); held = null; $('#about').textContent = 'Its best guesses for the next letter'; }; live.addEventListener('pointerleave', let_go);

W.onmessage = ({ data: m }) => { if (m.type === 'news') { info = m; news(); } else if (m.type === 'mark') mark(m); else if (m.type === 'wrote') { busy = false; if (m.id === asked) queue.push(...m.o); } else if (m.type === 'grown') { grown = true; news(); } else if (m.type === 'ran') hook.ran?.(); };
function news() { const v = info.right * 100; $('#now').style.top = y(Math.min(TOP, v)) + '%'; $('#score').textContent = v.toFixed(0) + '%'; $('#age').textContent = grown ? `fully grown after ${age(info.time)}` : `${age(info.time)} old, ${(info.rounds * 64).toLocaleString('en')} letters practised`; }
function read(text) { marks = []; wall.replaceChildren(); grown = false; paused = false; ui(); W.postMessage({ type: 'read', text, seed: 1 + Math.random() * 1e6 | 0 }); busy = false; asked++; begin(); }
function ui() { $('#pause').textContent = paused ? 'Carry on' : 'Pause'; document.querySelectorAll('[data-book]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.book === 'own') === (book === 'own'))); }

$('#pause').onclick = () => { paused = !paused; W.postMessage({ type: 'pause', value: paused }); ui(); }; $('#again').onclick = () => read(book === 'own' ? own : shakes);
$('#say').oninput = e => { start = e.target.value; busy = false; asked++; begin(); }; $('#form').onsubmit = e => { e.preventDefault(); busy = false; asked++; begin(); };
let shakes = ''; $('[data-book=shakes]').onclick = () => { book = 'shakes'; read(shakes); }; $('[data-book=own]').onclick = () => { $('#paste').showModal(); $('#text').focus(); count(); };
function count() { const n = $('#text').value.trim().length; $('#teach').disabled = n < 300; $('#count').textContent = n < 300 ? `${n} letters. It needs at least 300.` : n < 20000 ? `${n.toLocaleString('en')} letters. It will learn some of this by heart. 20,000 or more works better.` : `${n.toLocaleString('en')} letters. That is plenty.`; } $('#text').oninput = count; $('#teach').onclick = () => { own = $('#text').value; book = 'own'; $('#paste').close(); read(own); };
$('#openHow').onclick = () => $('#how').showModal(); for (const d of ['#how', '#paste']) $(d).onclick = e => { if (e.target === $(d)) $(d).close(); };

function step(dt) { if (rest > 0) { rest -= dt; if (rest <= 0 && !held) { busy = false; asked++; begin(); } else if (rest <= 0) rest = .3; return; } if (held) return; acc += dt * (quiet ? 60 : 17); while (acc >= 1) { acc -= 1; if (queue.length) put(); if (rest > 0) { acc = 0; break; } } acc = Math.min(acc, 3); if (queue.length < 6 && info.rounds + marks.length > 0) more(); }
function loop(t) { if (!hook.freeze) step(Math.min(.1, (t - last) / 1000)); last = t; requestAnimationFrame(loop); }
const hook = window.fw = { step, freeze: false, info: () => ({ ...info, marks: marks.length, grown, paused, text: live.textContent }), marks: () => marks, read, W, run: n => new Promise(ok => { hook.ran = ok; W.postMessage({ type: 'run', n }); }), hold: t => { W.postMessage({ type: 'pause', value: true }); W.postMessage({ type: 'read', text: t || shakes, seed: 4, hold: true }); }, busy: () => busy, clear: () => { marks = []; wall.replaceChildren(); grown = false; begin(); }, shakes: () => shakes };
fetch('texts/shakespeare.txt').then(r => r.text()).then(t => { shakes = t; book = 'shakes'; read(t); requestAnimationFrame(loop); });
