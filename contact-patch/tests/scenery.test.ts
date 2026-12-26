import { describe, expect, test } from 'vitest';
import type { ThemeId, TrackDef } from '../src/core/types';
import { TrackModel } from '../src/track/model';
import { TRACKS } from '../src/track/library';
import { PLANT, planScenery, type Plan } from '../src/render/scenery/plan';
import { Builder } from '../src/render/scenery/builder';
import { overlap } from '../src/render/scenery/field';
import { buildSpecies, HEIGHT } from '../src/render/scenery/plants';
import { generateTvCameras } from '../src/render/camera/tv';
import { Corridor } from '../src/render/corridor';
import { buildTerrain } from '../src/render/terrain';
import { testOval } from './fixtures';

const THEMES: ThemeId[] = ['coast', 'teahills', 'desert', 'forest', 'alpine', 'city'];
const defs: TrackDef[] = [...TRACKS, ...THEMES.map(theme => testOval({ id: 'oval-' + theme, theme }))];
/** Written on its own, not borrowed from the planner: metres beyond the barrier of the nearest piece of road. */
function beyond(t: TrackModel, x: number, z: number) { const o = { s: 0, lat: 0 }; t.project(x, z, -1, o); return Math.abs(o.lat) - t.wallAt(o.s, o.lat > 0 ? 'R' : 'L'); }
const digest = (p: Plan) => { let h = 0; const add = (v: number) => { h = (Math.imul(h, 31) + Math.round(v * 1000)) | 0; }; for (const i of p.items) { add(i.rect.x); add(i.rect.z); add(i.rect.yaw); add(i.y); } for (const l of p.plants.values()) for (const v of l) add(v); p.rows.forEach(add); p.people.forEach(add); p.boats.forEach(add); return h; };

describe.each(defs.map(d => [d.id, d] as const))('scenery of %s', (_id, def) => {
  const track = new TrackModel(def), plan = planScenery(track);
  test('is the same every time', () => { expect(digest(planScenery(new TrackModel(def)))).toBe(digest(plan)); });
  test('nothing built stands inside the barriers', () => {
    const bad: string[] = []; for (const it of [...plan.items.filter(i => i.margin > -1e8).map(i => ({ kind: i.kind, rect: i.rect, margin: i.margin })), ...plan.spans.flatMap(s => s.legs.map(l => ({ kind: s.kind, rect: l, margin: 0.2 })))]) {
      const { x, z, yaw, hw, hd } = it.rect, c = Math.cos(yaw), s = Math.sin(yaw); let m = 1e9; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const u = hw * (i / 4 - 1), v = hd * (j / 4 - 1); m = Math.min(m, beyond(track, x + u * c + v * s, z - u * s + v * c)); }
      if (m < Math.min(it.margin, 1) - 0.12) bad.push(`${it.kind} ${m.toFixed(2)} < ${it.margin}`);
    } expect(bad).toEqual([]);
  });
  test('the drawn shape stays outside too, or at least 6 m above the road', () => {
    const bad = new Set<string>(); for (const it of plan.items) { if (it.kind === 'gantry' || it.kind === 'bridge') continue; const b = new Builder(new Map()); it.draw(b); for (let i = 0; i < b.nv; i += 3) { const x = b.f[i * 5], y = b.f[i * 5 + 1], z = b.f[i * 5 + 2]; if (y < it.y + 4.2 && beyond(track, x, z) < 0) bad.add(it.kind); } } expect([...bad]).toEqual([]);
    for (const it of plan.items) { if (it.kind !== 'gantry' && it.kind !== 'bridge') continue; const b = new Builder(new Map()); it.draw(b); let low = 1e9; for (let i = 0; i < b.nv; i++) { const x = b.f[i * 5], y = b.f[i * 5 + 1], z = b.f[i * 5 + 2]; if (beyond(track, x, z) < 0) low = Math.min(low, y - track.groundHeight(x, z)); } expect(low, it.kind).toBeGreaterThanOrEqual(it.kind === 'bridge' ? 6 : 6); }
  });
  test('plants and people keep off the road, the runoff and the pit lane', () => {
    let bad = 0; for (const l of plan.plants.values()) for (let i = 0; i < l.length; i += PLANT) if (beyond(track, l[i], l[i + 2]) < 0.45) bad++; expect(bad).toBe(0);
    const o = { s: 0, lat: 0 }; for (let i = 0; i < plan.people.length; i += 5) { const [x, y, z] = [plan.people[i], plan.people[i + 1], plan.people[i + 2]]; if (beyond(track, x, z) < 0.3) { track.project(x, z, -1, o); if (y - track.groundHeight(x, z) < 6) bad++; } } expect(bad).toBe(0);
    for (let i = 0; i < plan.rows.length; i += 8) if (beyond(track, plan.rows[i], plan.rows[i + 2]) < 1) bad++; expect(bad).toBe(0);
  });
  test('trees leave the view through corners open', () => { let bad = 0; for (const [id, l] of plan.plants) if (!['shrub', 'fern', 'dwarf'].includes(id)) for (let i = 0; i < l.length; i += PLANT) if (plan.field.sees(l[i], l[i + 2])) bad++; expect(bad).toBe(0); });
  test('buildings do not grow into each other', () => { const s = plan.items.filter(i => ['stand', 'pit', 'house', 'chalet', 'block', 'pavilion', 'bungalow', 'cabin', 'factory'].includes(i.kind)); let n = 0; for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (Math.hypot(s[i].rect.x - s[j].rect.x, s[i].rect.z - s[j].rect.z) < 60 && overlap(s[i].rect, s[j].rect, -0.1)) n++; expect(n).toBe(0); });
  test('counts stay within budget', () => {
    const b = new Builder(new Map()); for (const i of plan.items) i.draw(b); let plants = 0; for (const l of plan.plants.values()) plants += l.length / PLANT;
    expect(b.tris).toBeLessThan(900_000); expect(b.layers.size).toBeLessThan(40); expect(plants).toBeLessThan(75_000); expect(plan.rows.length / 8).toBeLessThan(43_000); expect(plan.people.length / 5).toBeLessThan(9_000);
    expect(plan.items.filter(i => i.kind === 'stand').length).toBeGreaterThan(0); expect(plan.startLights).not.toBeNull(); expect(plan.flags.filter(f => f.marshal).length).toBeGreaterThan(3);
    if (process.env.STATS) { const k: Record<string, number> = {}; for (const i of plan.items) k[i.kind] = (k[i.kind] ?? 0) + 1; console.log(def.id, def.theme, `L ${track.length | 0} plan ${plan.ms | 0} ms sea ${plan.sea?.toFixed(1)} built tris ${b.tris} layers ${b.layers.size}`, JSON.stringify(k), JSON.stringify([...plan.plants].map(([a, l]) => `${a} ${l.length / PLANT}`)), `rows ${plan.rows.length / 8} people ${plan.people.length / 5} lamps ${plan.lamps.length} boats ${plan.boats.length / 5} mist ${plan.mist.length / 4} spans ${plan.spans.length}`); }
  });
});
test('species stay cheap', () => { for (const id of ['spruce', 'larch', 'pine', 'umbrella', 'oak', 'birch', 'silveroak', 'palm', 'shrub', 'street', 'cypress', 'ghaf', 'fern', 'dwarf'] as const) { const a = buildSpecies(id, 0).tris, b = buildSpecies(id, 1).tris; if (process.env.STATS) console.log(id, a, b, buildSpecies(id, 0).bounds()); expect(a).toBeLessThan(1100); expect(b).toBeLessThan(260); expect(b).toBeLessThan(a); } });

/** Height of a triangle mesh below a point, from a coarse grid of its triangles. */
function mesher(list: { pos: number[]; idx: number[] }[]) {
  const G = 32, cells = new Map<number, number[][]>(); for (const m of list) for (let i = 0; i < m.idx.length; i += 3) { const t = [m.idx[i] * 3, m.idx[i + 1] * 3, m.idx[i + 2] * 3].flatMap(k => [m.pos[k], m.pos[k + 1], m.pos[k + 2]]); for (let a = Math.floor(Math.min(t[0], t[3], t[6]) / G); a <= Math.floor(Math.max(t[0], t[3], t[6]) / G); a++) for (let b = Math.floor(Math.min(t[2], t[5], t[8]) / G); b <= Math.floor(Math.max(t[2], t[5], t[8]) / G); b++) { const k = (a + 2048) * 4096 + b + 2048; let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(t); } }
  return (x: number, z: number) => { let top = -1e9; for (const t of cells.get((Math.floor(x / G) + 2048) * 4096 + Math.floor(z / G) + 2048) ?? []) { const d = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]); if (Math.abs(d) < 1e-9) continue; const u = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / d, v = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / d; if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue; top = Math.max(top, u * t[1] + v * t[4] + (1 - u - v) * t[7]); } return top; };
}
describe.each(TRACKS.map(d => [d.id, d] as const))('%s seen from the road and by the cameras', (_id, def) => {
  const track = new TrackModel(def), plan = planScenery(track);
  test('plants and buildings stand on the terrain that is drawn', () => {
    const c = new Corridor(track), land = buildTerrain(c), near = mesher(land.chunks), far = mesher([land.horizon]); let n = 0, worst = 0;
    for (const l of plan.plants.values()) for (let i = 0; i < l.length; i += PLANT * 7) { const h = near(l[i], l[i + 2]); if (h < -1e8) continue; n++; const d = l[i + 1] - h; worst = Math.max(worst, d, -d - 0.75); } expect(n).toBeGreaterThan(200); expect(worst).toBeLessThan(0.12);
    for (const it of plan.items) if (it.margin > 0 && !['jetty', 'rock', 'solar'].includes(it.kind) /* on posts, or sunk on purpose */) { const h = near(it.rect.x, it.rect.z); if (h > -1e8) expect(h - it.y, it.kind).toBeLessThan(0.3); }
    let m = 0, bad = 0; for (const l of plan.far.values()) for (let i = 0; i < l.length; i += PLANT * 11) { const h = far(l[i], l[i + 2]); if (h < -1e8) continue; m++; if (Math.abs(l[i + 1] + 0.6 - h) > 0.7) bad++; } expect(bad / Math.max(1, m)).toBeLessThan(0.01);
  });
  test('TV cameras see their stretch of road', () => {
    const F = plan.field, posts = new Set(['lamp', 'mast', 'gantry', 'bridge', 'stand', 'pit', 'tower', 'camera']), solid = plan.items.filter(i => !posts.has(i.kind)), q = { x: 0, y: 0, z: 0 }; let total = 0, shut = 0; const by = new Set<string>();
    const tops = solid.map(i => { const b = new Builder(new Map()); i.draw(b); return b.maxY; }), trees: number[][] = []; for (const [id, l] of plan.plants) if (HEIGHT[id][0] > 3) for (let i = 0; i < l.length; i += PLANT) trees.push([l[i], l[i + 1] + HEIGHT[id][0] * l[i + 3], l[i + 2], HEIGHT[id][1] * l[i + 3] * 0.5]);
    for (const c of generateTvCameras(track)) for (let s = c.s0; s <= c.s1; s += 15) { track.pointAt(s % track.length, 0, q); total++; const dx = q.x - c.x, dz = q.z - c.z, L = Math.hypot(dx, dz), hit = (x: number, z: number, r: number, top: number) => { const u = ((x - c.x) * dx + (z - c.z) * dz) / (L * L); return u > 0.01 && u < 0.99 && Math.abs((x - c.x) * dz - (z - c.z) * dx) / L < r && c.y + (q.y + 0.5 - c.y) * u < top; };
      const a = trees.some(t => hit(t[0], t[2], t[3], t[1])), e = solid.findIndex((i, k) => hit(i.rect.x, i.rect.z, Math.min(i.rect.hw, i.rect.hd) * 0.9, tops[k])); if (a || e >= 0) { shut++; by.add(a ? 'tree' : solid[e].kind); } } void F;
    expect(shut / total, [...by].join()).toBeLessThan(0.01);
  });
  test('has composed views, and the landmarks in them show above the ground', () => {
    const marks = plan.views.filter(v => v.kind !== 'window'); expect(marks.length).toBeGreaterThanOrEqual(2); const e = { x: 0, y: 0, z: 0 };
    for (const v of marks) { if (v.dist > 600) continue; track.pointAt(v.s, 0, e); let seen = true; for (let u = 0.08; u < 0.9; u += 0.04) { const x = e.x + (v.x - e.x) * u, z = e.z + (v.z - e.z) * u; if (e.y + 1.2 + (v.y - e.y - 1.2) * u < track.groundHeight(x, z)) seen = false; } expect(seen, v.name).toBe(true); }
  });
});
