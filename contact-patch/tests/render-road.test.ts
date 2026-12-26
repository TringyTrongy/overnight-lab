import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TrackModel } from '../src/track/model';
import { TRACKS } from '../src/track/library';
import { Surface } from '../src/core/types';
import { mod } from '../src/core/math';
import { testOval } from './fixtures';
import { Corridor } from '../src/render/corridor';
import { buildRoadChunk, chunkBounds, chooseRows, createRoad, transitions } from '../src/render/road';
import { buildBarrierChunk } from '../src/render/barriers';
import { buildTerrain } from '../src/render/terrain';
import { MeshData } from '../src/render/meshdata';
import { presetQuality } from '../src/render/quality';
import type { RenderContext } from '../src/render/types';

const mixed = () => testOval({ kerbs: [{ from: 1, to: 2, side: 'R', type: 'sausage', width: 1.4 }], runoff: [{ from: 6, to: 11, side: 'R', surface: Surface.Gravel, width: 9 }, { from: 16, to: 19, side: 'L', surface: Surface.RunoffTarmac, width: 7 }], walls: [{ from: 8, to: 10, side: 'R', offset: 15, type: 'tyres' }, { from: 12, to: 14, side: 'L', offset: 6, type: 'fence' }] });
const finite = (m: MeshData, what: string) => { let bad = 0; for (const a of [m.pos, m.nor, ...Object.values(m.extra).map(e => e.data)]) for (const v of a) if (!Number.isFinite(v)) bad++; expect(bad, what).toBe(0); for (const i of m.idx) if (i < 0 || i >= m.count) throw new Error(`${what}: index out of range`); for (const k in m.extra) expect(m.extra[k].data.length, `${what} ${k}`).toBe(m.count * m.extra[k].size); };

describe('road mesh', () => {
  const t = new TrackModel(mixed()), c = new Corridor(t), B = chunkBounds(t), F = transitions(t);
  it('every paved vertex lies on the height the physics uses', () => {
    let worst = 0, n = 0; for (let l = 0; l < 3; l++) for (let k = 0; k + 1 < B.length; k++) { const m = buildRoadChunk(c, B[k], B[k + 1], l, F).hard, A = m.extra.aA.data; for (let i = 0; i < m.count; i++) { const h = t.heightAt(A[i * 4], A[i * 4 + 1], m.pos[i * 3], m.pos[i * 3 + 2]); worst = Math.max(worst, Math.abs(h - m.pos[i * 3 + 1])); n++; } }
    expect(n).toBeGreaterThan(5000); expect(worst).toBeLessThan(1e-9);
  });
  it('verge vertices inside the barriers do too', () => {
    const o = { s: 0, lat: 0 }; let worst = 0, n = 0; for (let k = 0; k + 1 < B.length; k++) { const m = buildRoadChunk(c, B[k], B[k + 1], 0, F).soft; for (let i = 0; i < m.count; i += 3) { const x = m.pos[i * 3], z = m.pos[i * 3 + 2]; t.project(x, z, -1, o); if (Math.abs(o.lat) > t.wallAt(o.s, o.lat > 0 ? 'R' : 'L')) continue; worst = Math.max(worst, Math.abs(t.heightAt(o.s, o.lat, x, z) - m.pos[i * 3 + 1])); n++; } } expect(n).toBeGreaterThan(1500); expect(worst).toBeLessThan(0.03);
  });
  it('triangles stay close to the road between vertices, and face up', () => {
    const o = { s: 0, lat: 0 }; let worst = 0, down = 0; for (let k = 0; k + 1 < B.length; k++) { const m = buildRoadChunk(c, B[k], B[k + 1], 0, F).hard, P = m.pos; for (let q = 0; q < m.idx.length; q += 3) { const [a, b, d] = [m.idx[q] * 3, m.idx[q + 1] * 3, m.idx[q + 2] * 3], ny = (P[b + 2] - P[a + 2]) * (P[d] - P[a]) - (P[b] - P[a]) * (P[d + 2] - P[a + 2]); if (ny < -1e-9) down++; if (q % 15 || m.extra.aB.data[(m.idx[q]) * 4] > 0.5) continue; const x = (P[a] + P[b] + P[d]) / 3, z = (P[a + 2] + P[b + 2] + P[d + 2]) / 3; t.project(x, z, -1, o); worst = Math.max(worst, Math.abs(t.heightAt(o.s, o.lat, x, z) - (P[a + 1] + P[b + 1] + P[d + 1]) / 3)); } }
    expect(down).toBe(0); expect(worst).toBeLessThan(0.02);
  });
  it('covers the lap without holes: chunks share their end rows', () => { for (let k = 0; k + 1 < B.length; k++) { const r = chooseRows(t, B[k], B[k + 1], 0, F); expect(r[0]).toBe(B[k]); expect(r[r.length - 1]).toBe(B[k + 1]); for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThan(r[i - 1]); } expect(B[B.length - 1]).toBe(t.n); });
  it('meets the terrain: the outer edge has the terrain height, and the terrain starts there', () => { for (let s = 0; s < t.length; s += 17) for (const sg of [-1, 1]) { const e = c.out(s, sg > 0), i = t.index(s), x = t.x[i] - t.tz[i] * e * sg, z = t.z[i] + t.tx[i] * e * sg; expect(Math.abs(c.height(i * t.ds, e * sg, x, z) - t.terrainHeight(x, z))).toBeLessThan(0.05); } });
});
describe('all circuits', () => {
  for (const d of TRACKS) it(`${d.id}: finite and within budget`, () => {
    const t = new TrackModel(d), c = new Corridor(t), B = chunkBounds(t), F = transitions(t), sum = [0, 0, 0]; for (let l = 0; l < 3; l++) for (let k = 0; k + 1 < B.length; k++) { const m = buildRoadChunk(c, B[k], B[k + 1], l, F), w = buildBarrierChunk(c, B[k], B[k + 1], l); for (const [q, a] of Object.entries({ hard: m.hard, soft: m.soft, solid: w.solid, fence: w.fence })) { finite(a, `${q} ${k}.${l}`); sum[l] += a.idx.length / 3; } }
    const T = buildTerrain(c); let tt = T.horizon.idx.length / 3; for (const m of T.chunks) { finite(m, 'terrain'); tt += m.idx.length / 3; } finite(T.horizon, 'horizon');
    const km = t.length / 1000; expect(sum[0] / km).toBeLessThan(62000); expect(sum[1]).toBeLessThan(sum[0] * 0.75); expect(sum[2]).toBeLessThan(sum[1]); expect(tt).toBeLessThan(160000); expect(T.chunks.length).toBeLessThan(260);
    for (const a of [c.line, c.heavy, c.low, c.outL, c.outR]) for (const v of a) if (!Number.isFinite(v)) throw new Error('hint not finite'); for (let i = 0; i < t.n; i += 7) { expect(c.line[i]).toBeGreaterThan(-t.wl[i]); expect(c.line[i]).toBeLessThan(t.wr[i]); }
  });
});
describe('road part', () => {
  it('frees every geometry and material it made', () => {
    const live = new Set<object>(), scene = new THREE.Scene(), ctx = { scene, camera: new THREE.PerspectiveCamera(), quality: presetQuality('medium'), uniforms: {}, envMap: null } as unknown as RenderContext, p = createRoad(new TrackModel(testOval()), ctx); scene.add(p.group);
    p.group.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const x of [m.geometry, m.material as THREE.Material]) if (!live.has(x)) { live.add(x); (x as any).addEventListener('dispose', () => live.delete(x)); } }); expect(live.size).toBeGreaterThan(40); p.dispose(); expect(live.size).toBe(0); expect(scene.children.length).toBe(0);
  });
  it('shows one level of detail per chunk and takes a new rubber line', () => {
    const t = new TrackModel(testOval()), cam = new THREE.PerspectiveCamera(50), ctx = { scene: new THREE.Scene(), camera: cam, quality: presetQuality('medium'), uniforms: {}, envMap: null } as unknown as RenderContext, p = createRoad(t, ctx); cam.position.set(t.x[0], t.y[0] + 1, t.z[0]); cam.updateMatrixWorld(); p.update({ env: { rubber: 0.5 } } as any, ctx);
    const vis = p.group.children.filter(g => /^road\d+\.\d$/.test(g.name) && g.visible).map(g => g.name); expect(new Set(vis.map(n => n.split('.')[0])).size).toBe(vis.length); expect(vis).toContain('road0.0'); expect(vis.some(n => n.endsWith('.2'))).toBe(true);
    p.setRubberLine(new Float32Array(100).fill(1.5), t.length / 100); expect(p.corridor.line[mod(37, t.n)]).toBeCloseTo(1.5); p.dispose();
  });
});
