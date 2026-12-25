import { grower } from './grower.js';
let g, job = 0, owed = 0; const ready = fetch(new URL('snow.wasm', import.meta.url)).then(r => r.arrayBuffer()).then(grower).then(x => { g = x; });
function send(id) { const p = g.picture().slice(); postMessage({ id, p, letter: g.letter, radius: g.radius, done: g.done }, [p.buffer]); }
// one picture at a time: the page asks for the next when it has shown the last
onmessage = async ({ data: q }) => { await ready; if (q.type === 'plant') { job = q.id; g.plant(q.name); if (q.all) { g.all(q.name); } send(job); } else if (q.type === 'more' && q.id === job && !g.done) { const r = g.radius, t = performance.now(); do g.step(q.by || 1, 150); while (!g.done && g.radius < r + (q.by || 1) && performance.now() - t < 40); send(job); } };
