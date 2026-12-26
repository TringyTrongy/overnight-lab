import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { mod } from '../src/core/math';
import type { TrackDef } from '../src/core/types';
import { TrackModel } from '../src/track/model';
import * as D from '../src/ui/editor/doc';
import { History, weighDef } from '../src/ui/editor/history';
import { Shape, crossings } from '../src/ui/editor/shape';
import { redrawSection, relaxTight, removeCrossings, simplify } from '../src/ui/editor/fit';
import { testOval } from './fixtures';
import { sanitizeTrack } from '../src/track/validate';

const freeze = <T>(o: T): T => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) freeze(v); } return o; };
export function wavy(seed = 3, N = 26, R = 420): TrackDef {
  const r = new Rng(seed), d = D.blank('w', Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2, q = R * (1 + 0.16 * Math.sin(a * 3 + seed) + 0.07 * Math.cos(a * 5)); return { ...D.newPoint(Math.cos(a) * q, Math.sin(a) * q, 6 * Math.sin(a * 2)), wl: r.range(5, 7), wr: r.range(5, 7), bank: r.range(-2, 2) }; }));
  return { ...d, startU: 3.4, sectors: [11.2, 19.7], kerbs: [{ from: 4.2, to: 5.1, side: 'L', type: 'flat', width: 1 }, { from: 25.3, to: 0.6, side: 'R', type: 'ripple', width: 1.2 }], runoff: [{ from: 8.1, to: 10.4, side: 'R', surface: 4, width: 14 }], walls: [{ from: 24.5, to: 2.5, side: 'L', offset: 8, type: 'tyres' }, { from: 0, to: 0, side: 'R', offset: 20, type: 'armco' }], pit: { side: 'R', from: 1.2, to: 5.7, offset: 12, boxes: 6, speedLimit: 16 }, scenery: { ...d.scenery, grandstands: [{ u: 3.5, side: 'L', length: 60 }] }, corners: [{ u: 7.3, name: 'Kettle' }] };
}
const allU = (d: TrackDef) => [d.startU, ...d.sectors, ...[...d.kerbs, ...d.runoff, ...d.walls].flatMap(r => [r.from, r.to]), ...(d.pit ? [d.pit.from, d.pit.to] : []), ...d.scenery.grandstands.map(g => g.u), ...(d.corners ?? []).map(c => c.u)];
const world = (d: TrackDef, u: number) => { const t = new TrackModel(d, { terrain: false }), s = t.sOfU(u); return { x: t.interp(t.x, s), z: t.interp(t.z, s) }; };
const valid = (d: TrackDef) => { expect(d.points.length).toBeGreaterThanOrEqual(4); for (const u of allU(d)) { expect(u).toBeGreaterThanOrEqual(0); expect(u).toBeLessThan(d.points.length); } for (const p of d.points) for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true); };

describe('Shape', () => {
  it('agrees with TrackModel', () => {
    const d = wavy(), s = new Shape(d.points), t = new TrackModel(d, { terrain: false }); expect(Math.abs(s.length - t.length)).toBeLessThan(0.2);
    for (let u = 0; u < 26; u += 0.37) { const p = s.pos(u), q = world(d, u); expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.25); expect(s.at(s.k, u)).toBeCloseTo(t.interp(t.curvature, t.sOfU(u)), 3); }
  });
  it('finds the closest place, side and span', () => { const s = new Shape(wavy().points); for (let u = 0.1; u < 26; u += 0.7) { const p = s.pos(u, 5), h = s.nearest(p.x, p.z); expect(h.lat).toBeCloseTo(5, 1); expect(Math.min(mod(h.u - u, 26), mod(u - h.u, 26))).toBeLessThan(0.02); } const e = s.span(25, 1); expect(e.count).toBeGreaterThan(3); expect(s.span(2, 2).count).toBe(s.n + 1); });
  it('is quick for a 6 km circuit', () => { const P = wavy(2, 60, 880).points; new Shape(P); const t0 = performance.now(); let s!: Shape; for (let i = 0; i < 40; i++) s = new Shape(P); const ms = (performance.now() - t0) / 40; expect(s.length).toBeGreaterThan(5500); expect(ms).toBeLessThan(8); });
});

describe('ranges on a loop', () => {
  it('subtract and clip share a range between them, wrapping or not', () => { const r = new Rng(5), m = 20; for (let k = 0; k < 4000; k++) { const a = { from: r.range(0, m), to: r.range(0, m) }, c = { from: r.range(0, m), to: r.range(0, m) }, out = D.subtract(a, c.from, c.to, m), inn = D.clip(a, c.from, c.to, m); for (let j = 0; j < 12; j++) { const u = r.range(0, m), near = [a.from, a.to, c.from, c.to].some(q => Math.abs(q - u) < 0.02); if (near) continue; const A = D.inRange(a, u, m), C = D.inRange(c, u, m); expect(out.some(q => D.inRange(q, u, m))).toBe(A && !C); expect(inn.some(q => D.inRange(q, u, m))).toBe(A && C); } } });
  it('painting replaces what was there and joins equal neighbours', () => {
    let d = { ...wavy(), kerbs: [] as TrackDef['kerbs'] }; const k = { side: 'L' as const, type: 'flat' as const, width: 1 }; d = D.paint(d, 'kerbs', { ...k, from: 4, to: 6 }).def; d = D.paint(d, 'kerbs', { ...k, from: 6, to: 8 }).def; expect(d.kerbs).toHaveLength(1); expect(d.kerbs[0]).toMatchObject({ from: 4, to: 8 });
    d = D.paint(d, 'kerbs', { ...k, type: 'sausage', from: 5, to: 6 }).def; expect(d.kerbs).toHaveLength(3); d = D.paint(d, 'kerbs', { ...k, side: 'R', from: 3, to: 9 }).def; expect(d.kerbs).toHaveLength(4); d = D.erase(d, 'kerbs', 'L', 24, 10); expect(d.kerbs).toHaveLength(1); });
});

describe('positions follow the road', () => {
  it('kerbs stay within 1 m when points are inserted elsewhere, many times', () => {
    for (let seed = 1; seed <= 8; seed++) { const r = new Rng(seed * 77); let d = wavy(seed); const before = d.kerbs.map(k => [world(d, k.from), world(d, k.to)]);
      for (let k = 0; k < 14; k++) { let u = 0; do u = r.range(0, d.points.length); while (d.kerbs.some(q => D.inRange({ from: q.from - 1.2, to: q.to + 1.2 }, u, d.points.length))); d = D.insertAt(d, u).def; }
      expect(d.points.length).toBe(40); d.kerbs.forEach((k, i) => [k.from, k.to].forEach((u, e) => { const p = world(d, u), q = before[i][e]; expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1); })); } });
  it('kerbs stay within 1 m when the point goes into the kerb itself', () => { for (let seed = 1; seed <= 6; seed++) { const d = wavy(seed), r = new Rng(seed); for (const k of d.kerbs) { const u = mod(k.from + r.next() * D.spanOf(k, 26), 26), e = D.insertAt(d, u).def, i = d.kerbs.indexOf(k); for (const w of ['from', 'to'] as const) { const p = world(d, k[w]), q = world(e, e.kerbs[i][w]); expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1); } } } });
  it('insert then delete gives the same positions back', () => { const d = wavy(); for (const u of [0.5, 7.7, 25.6]) { const a = D.insertAt(d, u), b = D.removePoints(a.def, [a.index]); expect(b.points.length).toBe(26); allU(b).forEach((v, i) => { const w = allU(d)[i]; expect(Math.min(mod(v - w, 26), mod(w - v, 26))).toBeLessThan(1e-3); }); } });
  it('deleting point 0 keeps everything in place', () => { const d = wavy(), e = D.removePoints(d, [0]); valid(e); const far = d.runoff[0], p = world(d, far.from), q = world(e, e.runoff[0].from); expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1); });
  it('reversing twice is the identity, once keeps every spot and swaps sides', () => {
    const d = wavy(), r = D.reverse(d), b = D.reverse(r); valid(r); allU(b).forEach((v, i) => expect(v).toBeCloseTo(allU(d)[i], 9)); expect(b.points).toEqual(d.points.map(p => ({ ...p })));
    const p = world(d, d.kerbs[0].from), q = world(r, r.kerbs[0].to); expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.3); expect(r.kerbs[0].side).toBe('R'); });
  it('renumbering changes nothing on the road', () => { const d = wavy(), e = D.rotateIndex(d, 9); expect(D.spanOf(e.kerbs[1], 26)).toBeCloseTo(D.spanOf(d.kerbs[1], 26), 9); const p = world(d, d.startU), q = world(e, e.startU); expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.01); });
  it('replacing all points carries positions over by place', () => { const d = wavy(), s = new Shape(d.points), pts = Array.from({ length: 48 }, (_, i) => { const p = s.pos(s.uOfA((i * s.length) / 48)); return D.newPoint(p.x, p.z, p.y); }), e = D.replaceAll(d, pts); const p = world(d, d.kerbs[0].from), q = world(e, e.kerbs[0].from); expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1.5); });
});

describe('shaping', () => {
  it('straighten puts the run on a line', () => { const e = D.straighten(wavy(), [24, 25, 0, 1, 2]), P = [24, 25, 0, 1, 2].map(i => e.points[i]); for (const p of P) expect(Math.abs((P[4].x - P[0].x) * (p.z - P[0].z) - (P[4].z - P[0].z) * (p.x - P[0].x)) / Math.hypot(P[4].x - P[0].x, P[4].z - P[0].z)).toBeLessThan(1e-6); });
  it('constant radius gives one radius, on the same side, for either turn', () => { for (const rev of [false, true]) { const d = rev ? D.reverse(wavy()) : wavy(), ids = rev ? [15, 16, 17, 18, 19, 20] : [6, 7, 8, 9, 10, 11], e = D.constantRadius(d, ids), c = D.fitCircle(ids.map(i => e.points[i]))!; for (const i of ids) expect(Math.hypot(e.points[i].x - c.x, e.points[i].z - c.z)).toBeCloseTo(c.r, 3); const old = new Shape(d.points); for (const i of ids) expect(old.nearest(e.points[i].x, e.points[i].z).dist).toBeLessThan(60); const f = D.constantRadius(d, ids, 500), g = D.fitCircle(ids.map(i => f.points[i]))!; expect(g.r).toBeCloseTo(500, 1); } });
  it('constant radius handles more than half a circle', () => { const P = Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * 4.6; return D.newPoint(80 * Math.cos(a) + (i % 2), 80 * Math.sin(a)); }); P.push(D.newPoint(200, -200), D.newPoint(260, -60)); const e = D.constantRadius(D.blank('x', P), [0, 1, 2, 3, 4, 5, 6, 7, 8]); for (let i = 0; i < 9; i++) expect(Math.hypot(e.points[i].x - P[i].x, e.points[i].z - P[i].z)).toBeLessThan(6); });
  it('even grade runs straight between its ends', () => { const e = D.evenGrade(wavy(), [3, 4, 5, 6, 7]), y = [3, 4, 5, 6, 7].map(i => e.points[i].y); const up = Math.sign(y[4] - y[0]); for (let i = 1; i < 5; i++) expect(Math.sign(y[i] - y[i - 1])).toBe(up); });
  it('suggested banking helps the car round', () => { const d = wavy(), b = D.suggestBank(d, d.points.keys()), s = new Shape(d.points); let n = 0; for (const [i, v] of b) { if (v === 0) continue; n++; expect(Math.sign(v)).toBe(-Math.sign(s.k[s.seg[i]])); expect(Math.abs(v)).toBeLessThanOrEqual(4); } expect(n).toBeGreaterThan(5); });
  it('a soft drag fades along the road and leaves the far side alone', () => { const d = wavy(), w = D.softWeights(new Shape(d.points), [25], 260), e = D.pull(d, w, 50, 0); expect(w.get(25)).toBe(1); expect(w.get(0)!).toBeGreaterThan(w.get(1)!); expect(e.points[12]).toBe(d.points[12]); expect(e.points[25].x - d.points[25].x).toBeCloseTo(50, 6); });
  it('fewer points keep the road and what is beside it', () => { const base = wavy(), s = new Shape(base.points), dense = D.replaceAll(base, Array.from({ length: 160 }, (_, i) => { const u = s.uOfA((i * s.length) / 160), p = s.pos(u); return { ...D.newPoint(p.x, p.z, p.y), wl: s.at(s.wl, u), wr: s.at(s.wr, u) }; })), e = simplify(dense); expect(e.points.length).toBeLessThan(90); const a = new Shape(dense.points), b = new Shape(e.points); for (let i = 0; i < a.n; i += 5) expect(b.nearest(a.x[i], a.z[i]).dist).toBeLessThan(0.75); for (const w of ['from', 'to'] as const) { const p = world(dense, dense.kerbs[0][w]), q = world(e, e.kerbs[0][w]); expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1); } });
  it('scale to length', () => expect(new Shape(D.scaleToLength(wavy(), 5000).points).length).toBeCloseTo(5000, 0));
  it('fixes a crossing and a kink', () => { const d = wavy(); const pts = d.points.slice(); [pts[8], pts[9], pts[10], pts[11]] = [pts[11], pts[10], pts[9], pts[8]]; const e = { ...d, points: pts }; expect(crossings(new Shape(pts)).length).toBeGreaterThan(0); const f = removeCrossings(e); valid(f); expect(crossings(new Shape(f.points))).toHaveLength(0); });
  it('eases tight corners', () => { const d = D.movePoints(wavy(), [8], 260, -240), k = (q: TrackDef) => Math.max(...new Shape(q.points).k.map(Math.abs)); expect(1 / k(d)).toBeLessThan(15); expect(1 / k(relaxTight(d))).toBeGreaterThan(14); });
  it('redraws a section between two places on the road', () => { const d = wavy(), s = new Shape(d.points), a = s.pos(8.3), b = s.pos(12.2), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, l = Math.hypot(mx, mz); const st = Array.from({ length: 60 }, (_, i) => { const t = i / 59, o = Math.sin(t * Math.PI) * 150; return { x: a.x + (b.x - a.x) * t + (mx / l) * o, z: a.z + (b.z - a.z) * t + (mz / l) * o }; }); for (const raw of [st, st.slice().reverse()]) { const e = redrawSection(d, raw)!; expect(e).not.toBeNull(); valid(e); const q = new Shape(e.points).nearest(mx + (mx / l) * 150, mz + (mz / l) * 150); expect(q.dist).toBeLessThan(15); expect(crossings(new Shape(e.points))).toHaveLength(0); const p0 = world(d, d.kerbs[1].from), p1 = world(e, e.kerbs[1].from); expect(Math.hypot(p0.x - p1.x, p0.z - p1.z)).toBeLessThan(1); } });
});

type Op = [string, (d: TrackDef, r: Rng) => TrackDef];
const some = (d: TrackDef, r: Rng) => { const n = r.int(1, 6), a = r.int(0, d.points.length - 1); return Array.from({ length: n }, (_, i) => (a + i) % d.points.length); };
const side = (r: Rng) => (r.next() < 0.5 ? 'L' : 'R') as 'L' | 'R', U = (d: TrackDef, r: Rng) => r.range(0, d.points.length);
const OPS: Op[] = [
  ['move', (d, r) => D.movePoints(d, some(d, r), r.range(-60, 60), r.range(-60, 60))], ['insert', (d, r) => D.insertAt(d, U(d, r)).def], ['insert', (d, r) => D.insertAt(d, U(d, r)).def], ['delete', (d, r) => D.removePoints(d, some(d, r))],
  ['turn', (d, r) => D.transform(d, some(d, r), 0, 0, r.range(-0.4, 0.4), r.range(0.8, 1.2))], ['straighten', (d, r) => D.straighten(d, some(d, r))], ['arc', (d, r) => D.constantRadius(d, some(d, r))], ['smooth', (d, r) => D.smooth(d, some(d, r))], ['grade', (d, r) => D.evenGrade(d, some(d, r))],
  ['kerb', (d, r) => D.paint(d, 'kerbs', { from: U(d, r), to: U(d, r), side: side(r), type: r.pick(['flat', 'ripple', 'sausage'] as const), width: 1 }).def], ['wall', (d, r) => D.paint(d, 'walls', { from: U(d, r), to: U(d, r), side: side(r), type: 'tyres', offset: r.range(1, 30) }).def], ['runoff', (d, r) => D.paint(d, 'runoff', { from: U(d, r), to: U(d, r), side: side(r), surface: 4, width: 10 }).def],
  ['erase', (d, r) => D.erase(d, r.pick(['kerbs', 'walls', 'runoff'] as const), side(r), U(d, r), U(d, r))], ['reverse', d => D.reverse(d)], ['start', (d, r) => D.setStart(d, U(d, r))], ['sectors', d => D.repairSectors(d)], ['name', (d, r) => D.setName(d, U(d, r), 'Bend ' + r.int(1, 9))], ['heights', (d, r) => D.editPoints(d, some(d, r), p => ({ ...p, y: p.y + r.range(-3, 3), wl: p.wl + r.range(-4, 4), bank: p.bank + r.range(-9, 9) }))],
  ['untangle', (d, r) => D.untangle(d, r.int(0, d.points.length - 1), r.int(0, d.points.length - 1))], ['bad numbers', d => D.editPoints(d, [0], p => ({ ...p, y: NaN, wl: Infinity }))], ['uncross', d => removeCrossings(d)], ['relax', d => relaxTight(d)],
];
describe('random edits', () => {
  it('always leave a circuit that builds, never change the old state, and undo exactly', () => {
    for (let seed = 1; seed <= 25; seed++) { const r = new Rng(seed), h = new History<TrackDef>(freeze(wavy(seed)), weighDef), log: { s: TrackDef; json: string }[] = [{ s: h.present, json: JSON.stringify(h.present) }];
      for (let k = 0; k < 40; k++) { const [name, f] = r.pick(OPS), n = freeze(f(h.present, r)); try { valid(n); } catch (e) { throw new Error(`seed ${seed} step ${k} ${name}: ${e}`); } if (h.push(n, name)) log.push({ s: n, json: JSON.stringify(n) }); if (k % 13 === 0) { const clean = sanitizeTrack(n); expect(clean.points.length).toBe(n.points.length); expect(allU(clean)).toEqual(allU(n)); const t = new TrackModel(clean, { terrain: false, ds: 8 }); expect(Number.isFinite(t.length)).toBe(true); expect(t.x.every(Number.isFinite)).toBe(true); } }
      for (let i = log.length - 1; i > 0; i--) { expect(h.present).toBe(log[i].s); h.undo(); expect(h.present).toBe(log[i - 1].s); expect(JSON.stringify(h.present)).toBe(log[i - 1].json); } expect(h.undo()).toBeNull(); for (let i = 1; i < log.length; i++) { h.redo(); expect(h.present).toBe(log[i].s); } }
  }, 120000);
});
describe('History', () => {
  it('joins quick edits with the same key, and drags are one step', () => { const h = new History({ v: 0 }); h.push({ v: 1 }, 'a', 'k', 0); h.push({ v: 2 }, 'a', 'k', 100); expect(h.depth).toBe(1); h.push({ v: 3 }, 'a', 'k', 5000); expect(h.depth).toBe(2); h.preview({ v: 4 }); h.preview({ v: 5 }); expect(h.commit('drag')).toBe(true); expect(h.depth).toBe(3); h.undo(); expect(h.present.v).toBe(3); h.preview({ v: 9 }); h.cancel(); expect(h.present.v).toBe(3); });
  it('stays inside its memory budget', () => { let d = wavy(); const h = new History<TrackDef>(d, weighDef, 400_000); const r = new Rng(2); for (let i = 0; i < 3000; i++) { d = D.movePoints(d, [r.int(0, 25)], 1, 0); h.push(d, 'm'); } expect(h.depth).toBeGreaterThan(300); expect(h.depth).toBeLessThan(1500); });
});
