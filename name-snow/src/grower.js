import { letters, weather, damp } from './weather.js';
export const SIZE = 512, FULL = 236, FIRST = 7, PATIENCE = 5200;
export async function grower(bytes) {
  const w = (await WebAssembly.instantiate(bytes, {})).instance.exports; let L = [], k = 0, spent = 0, steps = 0;
  const it = { plant(name) { L = letters(name); k = spent = steps = 0; const f = L.length ? weather(L[0]) : { air: .5 }; w.seed(f.air); return L; }, get letter() { return k; }, get radius() { return w.radius(); }, get steps() { return steps; }, get done() { return k >= L.length; },
    // a little growth: up to `more` cells further out, within the current letter
    // the air changes every 150 steps exactly, so a fast and a slow device grow the same flake
    step(more = 1, most = 900) { if (it.done) return; const to = Math.round(FIRST + (k + 1) * (FULL - FIRST) / L.length), q = weather(L[k]), r = w.radius(), n = w.grow(Math.min(most, 150 - spent % 150, PATIENCE - spent), Math.min(to, r + more), q.beta, q.alpha, q.theta, q.kappa, q.mu, q.gamma, damp(q, spent - spent % 150)); spent += n; steps += n; if (w.radius() >= to || spent >= PATIENCE) { k++; spent = 0; } },
    all(name) { it.plant(name); while (!it.done) it.step(50, 9000); return it; }, picture() { w.show(); return new Float32Array(w.memory.buffer, w.outPtr(), SIZE * SIZE * 2); } };
  return it;
}
