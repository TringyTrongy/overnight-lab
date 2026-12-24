// Grows a bridge. Start with a thin haze of wood everywhere. Work out how it bends under the people
// walking on it, move wood from where it does little to where it does a lot, and repeat.
import { Solver, energy, stress } from './solve.js';

export const NX = 128, NY = 64, EMPTY = 1e-4, SHARP = 3; // cells across and down; the stiffness left in empty cells; how strongly half-measures are punished
export const DECK = 2, ROOM = 9, DOOR = 9; // cells of path, of headroom kept clear above it, and of doorway at each end where roots may still cross


// how far each cliff reaches into the picture at a given height, in cells. `wide` is the gap at the path.
export function cliffs(deck, wide) {
  const left = new Float64Array(NY + 1), right = new Float64Array(NY + 1), edge = (NX - wide) / 2;
  for (let j = 0; j <= NY; j++) { const d = j - deck, lean = d > 0 ? d * 0.1 + 2.2 * Math.sin(d * 0.21) * Math.min(1, d / 8) : -d * 0.02; const lean2 = d > 0 ? d * 0.13 + 1.8 * Math.sin(d * 0.26 + 1.1) * Math.min(1, d / 8) : -d * 0.02; left[j] = Math.max(2, edge + lean); right[j] = Math.min(NX - 2, NX - edge - lean2); if (d < -14) { left[j] -= (-14 - d) * 0.9; right[j] += (-14 - d) * 0.9; } left[j] = Math.max(1, left[j]); right[j] = Math.min(NX - 1, right[j]); }
  return { left, right };
}

export class Bridge {
  constructor({ deck = 26, wide = 96, wood = 0.2 } = {}) { this.x = new Float64Array(NX * NY); this.sore = new Float64Array(NX * NY); this.shape(deck, wide, wood, true); }
  shape(deck, wide, wood, fresh = false) {
    this.deck = deck; this.wide = wide; this.wood = wood; const c = (this.rock = cliffs(deck, wide)), kind = (this.kind = new Uint8Array(NX * NY)), held = new Uint8Array(2 * (NX + 1) * (NY + 1)); // kinds: 0 open air, 1 rock, 2 path, 3 headroom for the people on it
    let open = 0; for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { const m = i + 0.5, y = j + 0.5, a = i * NY + j; kind[a] = m < (c.left[j] + c.left[j + 1]) / 2 || m > (c.right[j] + c.right[j + 1]) / 2 ? 1 : j >= deck && j < deck + DECK ? 2 : j < deck && j >= deck - ROOM && m > c.left[j] + DOOR && m < c.right[j] - DOOR ? 3 : 0; if (!kind[a]) open++; }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) if (kind[i * NY + j] === 1) for (const n of [i * (NY + 1) + j, i * (NY + 1) + j + 1, (i + 1) * (NY + 1) + j, (i + 1) * (NY + 1) + j + 1]) held[2 * n] = held[2 * n + 1] = 1;
    this.open = open; this.held = held; this.solver = new Solver(NX, NY, held, 5); this.E = new Float64Array(NX * NY); this.pull = new Float64Array(NX * NY); this.soft = new Float64Array(NX * NY);
    // two crowds: one on the left half, one on the right. A bridge has to put up with either.
    this.loads = [0, 1].map((side) => { const f = new Float64Array(held.length); let n = 0; for (let i = 0; i <= NX; i++) { const s = 2 * (i * (NY + 1) + deck) + 1; if (held[s]) continue; const t = i / NX, w = side ? t >= 0.5 : t <= 0.5; if (w) { f[s] = 1; n++; } } for (let s = 1; s < f.length; s += 2) f[s] /= n; return f; });
    if (fresh || !this.u) this.u = this.loads.map(() => new Float64Array(held.length));
    for (let a = 0; a < kind.length; a++) this.x[a] = kind[a] === 2 ? 1 : kind[a] ? 0 : fresh ? wood : this.x[a] || 0.01; this.steps = 0; this.moved = 1;
  }
  cut(x, y, r) { for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(NX - 1, x + r); i++) for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(NY - 1, y + r); j++) { const a = i * NY + j; if (!this.kind[a] && Math.hypot(i + 0.5 - x, j + 0.5 - y) < r) { this.x[a] = 0.001; this.sore[a] = 1; } } this.moved = 1; }
  bend(close = 2e-3) {
    const { x, E, kind } = this; for (let a = 0; a < E.length; a++) E[a] = kind[a] === 1 ? 1 : EMPTY + x[a] ** SHARP * (1 - EMPTY); this.solver.stiffness(E);
    let c = 0; this.rounds = 0; for (let k = 0; k < 2; k++) { this.rounds += this.solver.solve(this.loads[k], this.u[k], { close, most: 40 }); const f = this.loads[k], u = this.u[k]; for (let s = 1; s < f.length; s += 2) c += f[s] * u[s]; } return (this.give = c / 2);
  }
  step() {
    this.bend(); const { x, kind, pull, soft, u, sore } = this, R = 1.7;
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { const a = i * NY + j; pull[a] = kind[a] ? 0 : SHARP * x[a] ** (SHARP - 1) * (energy(u[0], i, j, NY) + energy(u[1], i, j, NY)); }
    // blur a little, so that roots have a smallest thickness and no checkerboards appear
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { const a = i * NY + j; if (kind[a]) continue; let s = 0, w = 0; for (let p = Math.max(0, i - 1); p <= Math.min(NX - 1, i + 1); p++) for (let q = Math.max(0, j - 1); q <= Math.min(NY - 1, j + 1); q++) { const b = p * NY + q; if (kind[b] === 1) continue; const h = R - Math.hypot(p - i, q - j); if (h > 0) { w += h; s += h * (kind[b] === 2 ? pull[a] * x[a] : x[b] * pull[b]); } } soft[a] = s / w / Math.max(1e-3, x[a]); }
    let lo = 0, hi = 1e9, moved = 0; const next = this.next || (this.next = new Float64Array(x.length)), goal = this.wood * this.open, most = 0.14;
    while ((hi - lo) / (hi + lo) > 1e-3) { const l = (lo + hi) / 2; let sum = 0; for (let a = 0; a < x.length; a++) { if (kind[a]) { next[a] = x[a]; continue; } const v = Math.max(0.001, x[a] - most, Math.min(1, x[a] + most, x[a] * Math.sqrt(soft[a] / l))); next[a] = v; sum += v; } if (sum > goal) lo = l; else hi = l; if (hi < 1e-12) break; }
    for (let a = 0; a < x.length; a++) { moved = Math.max(moved, Math.abs(next[a] - x[a])); x[a] = next[a]; if (sore[a] > 0) { sore[a] -= 0.125; x[a] = sore[a] > 0 ? 0.001 : 0.3; if (sore[a] < 0) sore[a] = 0; moved = 1; } } this.steps++; return (this.moved = moved);
  }
  used() { let s = 0; for (let a = 0; a < this.x.length; a++) if (!this.kind[a]) s += this.x[a]; return s / this.open; }
  // the same wood laid flat along the path, as one plain plank
  plank() {
    const b = this.flat || (this.flat = { x: new Float64Array(NX * NY) }), keep = this.x, us = this.u; let left = this.wood * this.open; b.x.fill(0); for (let a = 0; a < keep.length; a++) if (this.kind[a] === 2) b.x[a] = 1;
    for (let j = this.deck + DECK; j < NY && left > 0; j++) { let n = 0; for (let i = 0; i < NX; i++) if (!this.kind[i * NY + j]) n++; const v = Math.min(1, left / n); for (let i = 0; i < NX; i++) if (!this.kind[i * NY + j]) b.x[i * NY + j] = Math.cbrt(v); left -= n; }
    this.x = b.x; this.u = this.loads.map(() => new Float64Array(this.held.length)); const g = this.bend(1e-4); this.x = keep; this.u = us; return g;
  }
}
export { stress };
