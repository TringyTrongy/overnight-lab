import { describe, expect, it } from 'vitest';
import type { TrackDef } from '../src/core/types';
import { TRACKS } from '../src/track/library';
import { decodeTrack, encodeTrack } from '../src/track/share';
import { validateTrack } from '../src/track/validate';
import * as D from '../src/ui/editor/doc';
import { autoPit, fixAll, inspect } from '../src/ui/editor/checks';
import { overtakingSpots, dress, pitLat } from '../src/ui/editor/core';
import { readDrafts, writeDraft, dropDraft } from '../src/ui/editor/drafts';
import { simplify } from '../src/ui/editor/fit';
import { Shape } from '../src/ui/editor/shape';
import { TrackModel } from '../src/track/model';
const oval = (over: Partial<TrackDef> = {}): TrackDef => ({ ...D.placeLines(D.blank('t', D.oval(90, 330))), ...over });
const errors = (d: TrackDef) => validateTrack(d).filter(i => i.level === 'error'), codes = (d: TrackDef) => validateTrack(d).map(i => i.code);
/** Applies every offered repair for errors until none is left, as a person pressing the buttons would. */
function repair(d: TrackDef, max = 6): TrackDef { for (let g = 0; g < max; g++) { const p = inspect(d).filter(q => q.bad && q.fix); if (!p.length) break; d = p[0].fix!.run(d); } return d; }
describe('templates', () => { it('the oval can be raced as it is', () => expect(errors(oval())).toEqual([])); });
describe('one-click repairs', () => {
  const base = oval(), move = (ids: number[], dx: number, dz: number) => D.movePoints(base, ids, dx, dz);
  const cases: [string, string, TrackDef][] = [
    ['a tight corner', 'radius', move([5], 60, 45)], ['a steep hill', 'grade', D.editPoints(base, [2, 3], p => ({ ...p, y: 70 }))], ['too narrow', 'width', { ...base, points: base.points.map((p, i) => (i === 3 ? { ...p, wl: 2.6, wr: 2.6 } : p)) }], ['two points in one place', 'points', { ...base, points: base.points.map((p, i) => (i === 2 ? { ...base.points[1], x: base.points[1].x + 0.5 } : p)) }],
    ['a start line in a corner', 'grid', D.setStart(base, 6)], ['sector lines together', 'sectors', { ...base, sectors: [3, 3.01] }], ['too small', 'length', D.scaleToLength(base, 500)], ['a pit lane through a corner', 'pit', { ...base, pit: { side: 'R', from: 2, to: 9, offset: 12, boxes: 8, speedLimit: 16 } }], ['a place off the road', 'range', { ...base, startU: 99 }],
    ['two roads side by side', 'gap', D.editPoints(base, [2, 3, 4], p => ({ ...p, z: 58 }))], ['a road running into itself', 'crossing', D.editPoints(base, [2, 3, 4], p => ({ ...p, z: 84 }))], ['a sharp crest', 'crest', D.editPoints(base, [2], p => ({ ...p, y: 27 }))],
  ];
  for (const [name, code, d] of cases) it(`mends ${name}`, () => { expect(codes(d)).toContain(code); const e = repair(d); expect(errors(e).map(i => i.message)).toEqual([]); });
  it('untangles a crossing', () => { const pts = base.points.slice(); [pts[4], pts[5], pts[6], pts[7]] = [pts[7], pts[6], pts[5], pts[4]]; const d = { ...base, points: pts }; expect(errors(d).length).toBeGreaterThan(0); expect(errors(repair(d)).map(i => i.message)).toEqual([]); });
  it('every problem says where, and leaves good circuits alone', () => { for (const p of inspect(move([5], 60, 45))) if (p.bad) expect(p.u).not.toBeNull(); for (const t of TRACKS) expect(inspect(t).filter(p => p.bad)).toEqual([]); });
  it('mends a built-in circuit after one wild drag', () => { for (const [k, i, dx, dz] of [[1, 60, 350, 260], [1, 14, 60, 40], [2, 30, -200, 180], [5, 100, 240, -240]]) { const t = TRACKS[k], d = D.movePoints(t, [i], dx, dz); expect(errors(d).length).toBeGreaterThan(0); const e = fixAll(d); expect(errors(e).map(q => `${t.id}: ${q.message}`)).toEqual([]); } }, 90000);
  it('finds room for a pit lane', () => { const d = autoPit(base); expect(d.pit).toBeDefined(); expect(codes(d).includes('pit')).toBe(false); });
});
describe('built-in copies', () => {
  it('survive fewer points, reversing and the share code', () => { for (const t of TRACKS) { const e = simplify(t), r = D.reverse(t); expect(errors(e).map(i => `${t.id}: ${i.message}`)).toEqual([]); expect(errors(r).map(i => `${t.id}: ${i.message}`)).toEqual([]); expect(e.points.length).toBeLessThanOrEqual(t.points.length); const b = decodeTrack(encodeTrack(e)); expect(b.points.length).toBe(e.points.length); expect(Math.abs(new Shape(b.points).length - new Shape(e.points).length)).toBeLessThan(0.5); } }, 60000);
  it('the map draws the pit lane where the physics puts it', () => { for (const t of TRACKS) { if (!t.pit) continue; const m = new TrackModel(t, { terrain: false }), s = new Shape(t.points); for (let k = 1; k < 20; k++) { const u = s.uOfA(s.aOfU(t.pit.from) + (s.dist(t.pit.from, t.pit.to) * k) / 20), a = m.pitOffset(m.sOfU(u)), b = pitLat(t, s, u); expect(b).not.toBeNull(); expect(Math.abs(a! - b!.lat)).toBeLessThan(0.4); } } });
  it('kerbs, corners and barriers of the last model sit at the same u', () => { const t = TRACKS[0], m = new TrackModel(t, { terrain: false }), d = dress(m); expect(d.corners.length).toBe(m.corners.length); m.kerbs.forEach((k, i) => expect(Math.abs(m.sOfU(d.kerbs[i].from) - (k.s0 % m.length))).toBeLessThan(0.01)); });
});
describe('overtaking places', () => { it('finds the big stop after the long run first', () => { const n = 400, ds = 5, speed = new Float32Array(n).fill(30); for (let i = 0; i < 160; i++) speed[i] = 30 + i * 0.28; for (let i = 160; i < 190; i++) speed[i] = 74.8 - (i - 159) * 1.6; for (let i = 190; i < 230; i++) speed[i] = 27 + (i - 190) * 0.5; for (let i = 230; i < 240; i++) speed[i] = 47 - (i - 229) * 1.7; const L = n * ds, s = overtakingSpots({ n, ds, speed, lat: speed, curvature: speed, lapTime: 1 }, q => q, [{ u: 960, name: 'Kettle' }], (a, b) => (b - a + L) % L, L); expect(s[0].name).toBe('Kettle'); expect(Math.abs(s[0].u - 800)).toBeLessThan(15); expect(s[0].from - s[0].to).toBeGreaterThan(40); }); });
describe('drafts', () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it('keeps, replaces, drops, and limits how many', () => { const s = mem(), doc = { def: oval(), path: null, empty: false }; for (let i = 0; i < 12; i++) expect(writeDraft('d' + i, doc, i, s)).toBe(true); expect(readDrafts(s)).toHaveLength(8); writeDraft('d11', { ...doc, path: [{ x: 1, z: 2 }] }, 99, s); expect(readDrafts(s)[0]).toMatchObject({ id: 'd11', path: [{ x: 1, z: 2 }] }); dropDraft('d11', s); expect(readDrafts(s)).toHaveLength(7); });
  it('survives rubbish and a full disk', () => { const s = mem(); s.setItem('contact-patch.editor.drafts', '{oops'); expect(readDrafts(s)).toEqual([]); s.setItem('contact-patch.editor.drafts', JSON.stringify([{ id: 'a', at: 1, def: { points: 'no' } }, { id: 'b', at: 2, def: oval(), path: [{ x: 'q' }], empty: false }])); expect(readDrafts(s).map(d => d.id)).toEqual(['b']); expect(writeDraft('x', { def: oval(), path: null, empty: false }, 1, { getItem: () => null, setItem: () => { throw new Error('full'); } })).toBe(false); });
});
