import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { fitCircuit, touches, type P2 } from '../src/ui/editor/fit';
import { Shape, crossings, isTight, tightest } from '../src/ui/editor/shape';
/** A hand: a smooth closed shape, sampled at uneven speed, with tremor and slow drift, ending past or short of the start. */
function stroke(seed: number, R: number, noise: number, over: number): P2[] {
  const r = new Rng(seed), H = [2, 3, 4, 5, 6].map(k => [k, r.range(-0.3, 0.3) / Math.sqrt(k - 1), r.range(0, 6.28)]), out: P2[] = []; let dx = 0, dz = 0, a = 0; const end = Math.PI * 2 + over;
  while (a < end) { let q = R; for (const [k, m, p] of H) q += R * m * Math.sin(k * a + p); dx = dx * 0.94 + r.gauss() * noise * 0.34; dz = dz * 0.94 + r.gauss() * noise * 0.34; out.push({ x: Math.cos(a) * q * 1.4 + dx * 0.5 + r.gauss() * noise * 0.4, z: Math.sin(a) * q + dz * 0.5 + r.gauss() * noise * 0.4 }); a += r.range(0.008, 0.05); } return out;
}
const good = (p: P2[], noise: number) => { const f = fitCircuit(p, { noise }); expect(f.problem).toBeNull(); const s = new Shape(f.points); expect(crossings(s)).toHaveLength(0); let bad = 0; for (let i = 0; i < s.n; i++) if (isTight(s, i)) bad++; expect(bad).toBe(0); return { f, s }; };
describe('freehand fitting', () => {
  it('gives clean circuits from 60 noisy strokes', () => { let worst = 1e9; for (let k = 1; k <= 60; k++) { const R = 180 + (k % 5) * 130, noise = R * (0.006 + 0.004 * (k % 4)), { f, s } = good(stroke(k, R, noise, [-0.25, 0, 0.3][k % 3]), noise); worst = Math.min(worst, tightest(s).radius); expect(f.points.length).toBeGreaterThanOrEqual(8); expect(f.points.length).toBeLessThan(90); } expect(worst).toBeGreaterThan(12); }, 120000);
  it('stays close to what was drawn', () => { for (let k = 1; k <= 12; k++) { const p = stroke(k, 420, 4, 0), { s } = good(p, 4); let sum = 0, mx = 0; for (const q of p) { const d = s.nearest(q.x, q.z).dist; sum += d; mx = Math.max(mx, d); } expect(sum / p.length).toBeLessThan(12); expect(mx).toBeLessThan(75); } });
  it('untangles a figure of eight and cuts small loops', () => { const e = Array.from({ length: 200 }, (_, i) => { const a = (i / 200) * Math.PI * 2; return { x: Math.sin(a) * 500, z: Math.sin(2 * a) * 260 }; }); good(e, 5); const c = Array.from({ length: 300 }, (_, i) => { const a = (i / 300) * Math.PI * 2, l = Math.max(0, 1 - Math.abs(i - 150) / 12); return { x: Math.cos(a) * 400 + Math.sin(l * 6.28) * 40 * l, z: Math.sin(a) * 400 + (1 - Math.cos(l * 6.28)) * 40 }; }); good(c, 5); });
  it('keeps straights straight', () => { const r = new Rng(4), p: P2[] = []; const add = (x0: number, z0: number, x1: number, z1: number) => { for (let i = 0; i < 40; i++) p.push({ x: x0 + ((x1 - x0) * i) / 40 + r.gauss() * 3, z: z0 + ((z1 - z0) * i) / 40 + r.gauss() * 3 }); }; add(0, 0, 900, 0); add(900, 0, 900, 400); add(900, 400, 0, 400); add(0, 400, 0, 0); const { s } = good(p, 5); let flat = 0; for (let i = 0; i < s.n; i++) if (Math.abs(s.k[i]) < 1 / 900) flat += 4; expect(flat).toBeGreaterThan(900); });
  it('says why when there is nothing to fit', () => { expect(fitCircuit([{ x: 0, z: 0 }, { x: 1, z: 1 }]).problem).toMatch(/short/); expect(fitCircuit(Array.from({ length: 50 }, (_, i) => ({ x: Math.cos(i / 8) * 20, z: Math.sin(i / 8) * 20 }))).problem).toMatch(/850 m/); expect(fitCircuit(Array.from({ length: 100 }, (_, i) => ({ x: i * 9, z: 0 }))).problem).toMatch(/line/); });
  it('touches() sees two roads side by side', () => { expect(touches(good(stroke(3, 400, 3, 0), 3).s, 6)).toBe(false); });
});
