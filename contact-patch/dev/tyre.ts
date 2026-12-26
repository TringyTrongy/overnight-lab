// Curves of the tyre model, drawn from the real step()/heat() code. Open dev/tyre.html.
import { TYRE_PRESETS, coldPressureFor } from '../src/cars/tyres';
import { makeTyreInput, makeTyreOutput, Tyre } from '../src/physics/tyre';
import type { CompoundId, TyreSpec } from '../src/core/types';
type Line = { name: string; pts: [number, number][] };
const COL = ['#5aa9e6', '#7fc97f', '#f2c14e', '#e4572e', '#c49bd8', '#dddddd'], root = document.getElementById('g')!;
function plot(title: string, lines: Line[]) {
  const c = document.createElement('canvas'), W = (c.width = 620), H = (c.height = 440), g = c.getContext('2d')!; root.append(c);
  let x0 = Infinity, x1 = -Infinity, y0 = 0, y1 = -Infinity; for (const l of lines) for (const [x, y] of l.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const X = (x: number) => 55 + ((x - x0) / (x1 - x0)) * (W - 70), Y = (y: number) => H - 35 - ((y - y0) / (y1 - y0)) * (H - 80);
  g.font = '15px sans-serif'; g.fillStyle = '#ddd'; g.fillText(title, 10, 20); g.strokeStyle = '#333'; g.fillStyle = '#999';
  for (let k = 0; k <= 5; k++) { const a = x0 + ((x1 - x0) * k) / 5, b = y0 + ((y1 - y0) * k) / 5; g.beginPath(); g.moveTo(X(a), Y(y0)); g.lineTo(X(a), Y(y1)); g.moveTo(X(x0), Y(b)); g.lineTo(X(x1), Y(b)); g.stroke(); g.fillText(+a.toPrecision(3) + '', X(a) - 12, H - 12); g.fillText(+b.toPrecision(3) + '', 5, Y(b) + 5); }
  lines.forEach((l, k) => { g.strokeStyle = g.fillStyle = COL[k % 6]; g.lineWidth = 2; g.beginPath(); l.pts.forEach(([x, y], j) => (j ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); g.fillText(l.name, 70 + (k % 6) * 92, 42); });
}
const i = makeTyreInput(), o = makeTyreOutput(), D = 180 / Math.PI;
const at = (t: Tyre, load: number, sr: number, tan: number, over = {}, v = 40) => { t.settle(); Object.assign(i, makeTyreInput(), { load, vx: v, vy: v * tan, omega: (v * (1 + sr)) / t.spec.radius }, over); for (let k = 0; k < 150; k++) t.step(i, o, 0.002); return o; };
const range = (a: number, b: number, n = 120) => Array.from({ length: n + 1 }, (_, k) => a + ((b - a) * k) / n);
const gt = TYRE_PRESETS.gt.front, P = Object.entries(TYRE_PRESETS) as [string, { front: TyreSpec }][], cmp = (n: string): CompoundId => (n === 'club' || n === 'sport' ? 'road' : 'medium');
plot('Side grip fy/load against slip angle, deg', P.map(([name, p]) => { const t = new Tyre(p.front, cmp(name), 1); return { name, pts: range(0, 25).map(a => [a, -at(t, p.front.fz0, 0, Math.tan(a / D)).fy / p.front.fz0]) }; }));
plot('Drive grip fx/load against slip ratio', P.map(([name, p]) => { const t = new Tyre(p.front, cmp(name), 1); return { name, pts: range(-1, 1).map(a => [a, at(t, p.front.fz0, a, 0).fx / p.front.fz0]) }; }));
plot('GT side force, N, by load', [2000, 4000, 6000, 8000, 12000].map(L => { const t = new Tyre(gt, 'medium', 1); return { name: L + ' N', pts: range(0, 20).map(a => [a, -at(t, L, 0, Math.tan(a / D)).fy]) }; }));
plot('GT aligning moment, N m, by load', [2000, 4000, 6000, 8000, 12000].map(L => { const t = new Tyre(gt, 'medium', 1); return { name: L + ' N', pts: range(0, 15).map(a => [a, -at(t, L, 0, Math.tan(a / D)).mz]) }; }));
plot('GT fy against fx at fixed slip angle (friction ellipse)', [1, 3, 6, 10, 20].map(a => { const t = new Tyre(gt, 'medium', 1); return { name: a + ' deg', pts: range(-1, 1, 400).map(s => { at(t, 4200, s ** 3, Math.tan(a / D)); return [o.fx, -o.fy]; }) }; }));
plot('Peak side grip against wetness at 40 m/s (GT, road = club)', (['road', 'soft', 'medium', 'hard', 'wet'] as CompoundId[]).map(c => { const s = c === 'road' ? TYRE_PRESETS.club.front : gt, t = new Tyre(s, c, 1); return { name: c, pts: range(0, 1, 60).map(w => [w, at(t, s.fz0, 0, 0.1, { wetness: w }).muY]) }; }));
plot('GT 4 deg step steer: fy/load against metres, 3 speeds', [5, 20, 60].map(v => { const t = new Tyre(gt, 'medium', 1); t.settle(); Object.assign(i, makeTyreInput(), { load: 4200, vx: v, vy: v * 0.07, omega: v / gt.radius }); const pts: [number, number][] = [[0, 0]]; const h = 0.01 / v; for (let d = 0.01; d < 2; d += 0.01) { t.step(i, o, h); pts.push([d, -o.fy / 4200]); } return { name: v + ' m/s', pts }; }));
{ // Ten minutes of corners on a GT medium
  const t = new Tyre(gt, 'medium', -1); t.reset(25, coldPressureFor(gt)); const L: Line[] = ['inner', 'middle', 'outer', 'core'].map(name => ({ name, pts: [] })), h = 0.005;
  for (let T = 0, k = 0; T < 600; T += h, k++) { const p = T % 28, V = 42; let load = 4200, vx = 59, al = 0.01, ka = 0.02, cam = 0.045; if (p < 5) { load = 6100; vx = V; al = -0.095; ka = 0; cam = 0; } else if (p >= 11 && p < 13) ka = -0.08; else if (p >= 13 && p < 18) { load = 2300; vx = V; al = 0.095; ka = 0; cam = 0.09; } else if (p >= 26) ka = -0.08;
    Object.assign(i, makeTyreInput(), { load, vx, vy: vx * al, omega: (vx * (1 + ka)) / gt.radius, camber: cam }); t.step(i, o, h); t.heat(i, o, 24, 34, 1, h); if (k % 200 === 0) [t.tempIn, t.tempMid, t.tempOut, t.tempCore].forEach((v, j) => L[j].pts.push([T, v])); }
  plot('GT temperatures over ten hard minutes, °C', L);
}
(window as any).__ready = true;
