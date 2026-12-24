import { Bridge, NX, NY } from './grow.js';
let b = null, busy = false, target = null, quiet = 0, plank = 1;
function send() { postMessage({ x: Float32Array.from(b.x), u: b.u.map((u) => Float32Array.from(u)), give: b.give, plank, steps: b.steps, moved: b.moved, used: b.used() }); }
function run() { if (busy) return; busy = true; const go = () => { if (!b || quiet > 12) { busy = false; return; } const m = b.step(); quiet = m < 0.03 || b.steps > 260 ? quiet + 1 : 0; send(); setTimeout(go, 0); }; go(); }
onmessage = ({ data: d }) => {
  if (d.shape) { const s = d.shape; if (!b) b = new Bridge(s); else b.shape(s.deck, s.wide, s.wood, d.fresh); plank = b.plank(); quiet = 0; if (d.sent) { b.x.set(d.sent); } run(); }
  if (d.cut && b) { for (const [x, y, r] of d.cut) b.cut(x, y, r); b.steps = 20; quiet = 0; run(); }
};
