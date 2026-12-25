import { school, MOST } from './school.js';
let s, on = false, seen = 0, time = 0, right = 0, mark = 0, lastQuiz = 0, lastTell = 0, loss = 0, tail = null, prompt = '';
const ready = fetch(new URL('lm.wasm', import.meta.url)).then(r => r.arrayBuffer()).then(school).then(x => { s = x; });
function sample(n) { let t = s.start(Math.random()), o = ''; for (let i = 0; i < n; i++) { const x = s.next(t, Math.random()); t.push(x.id); o += x.ch; } return o; }
function tell() { postMessage({ type: 'news', rounds: s.rounds, right, loss, time, weights: s.weights }); }
function test() { const r = s.quiz(); right = right ? right * .6 + r * .4 : r; while (mark < 20 && right >= (mark + 1) * .05) { mark++; postMessage({ type: 'mark', level: mark * 5, rounds: s.rounds, time, text: sample(150) }); } }
function learn() { if (!on) return; const t0 = performance.now(); while (performance.now() - t0 < 24) { const l = s.round(); loss = loss ? loss * .98 + l * .02 : l; } const now = performance.now(); time += now - t0; if (s.rounds < 60 || now - lastQuiz > 700) { test(); lastQuiz = performance.now(); } if (now - lastTell > 120) { tell(); lastTell = now; } if (s.rounds >= MOST) { on = false; test(); tell(); postMessage({ type: 'grown', time }); return; } setTimeout(learn); }
onmessage = async ({ data: q }) => { await ready;
  if (q.type === 'read') { s.read(q.text, q.seed || 3); right = mark = loss = time = 0; tail = null; postMessage({ type: 'mark', level: 0, rounds: 0, time: 0, text: sample(150) }); test(); tell(); if (!on && !q.hold) { on = true; learn(); } }
  else if (q.type === 'pause') { if (q.value) on = false; else if (!on && s.rounds < MOST) { on = true; learn(); } }
  else if (q.type === 'write') { if (!tail || q.fresh) { tail = q.start ? [...s.start(.5), ...s.ids(q.start)] : s.start(Math.random()); } const o = []; for (let i = 0; i < q.n; i++) { const x = s.next(tail, Math.random()); tail.push(x.id); if (tail.length > 60) tail.shift(); o.push({ ch: x.ch, p: x.p, top: x.top }); } postMessage({ type: 'wrote', o, id: q.id }); }
  else if (q.type === 'run') { on = false; const t = performance.now(); for (let i = 0; i < q.n; i++) { const l = s.round(); loss = loss ? loss * .98 + l * .02 : l; } time += performance.now() - t; test(); tell(); postMessage({ type: 'ran' }); }  // fixed amounts, for the clip recorder
};
