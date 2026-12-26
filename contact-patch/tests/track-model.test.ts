import { describe, expect, it } from 'vitest';
import { TrackModel, makeGroundSample } from '../src/track/model';
import { testOval } from './fixtures';
import { mod } from '../src/core/math';
describe('TrackModel', () => {
  const t = new TrackModel(testOval());
  it('has a sensible length and closes', () => { expect(t.length).toBeGreaterThan(1500); expect(Math.hypot(t.x[0] - t.x[t.n - 1], t.z[0] - t.z[t.n - 1])).toBeCloseTo(t.ds, 1); });
  it('total turning is one full loop', () => { let a = 0; for (let i = 0; i < t.n; i++) a += t.curvature[i] * t.ds; expect(Math.abs(a)).toBeCloseTo(Math.PI * 2, 2); });
  it('project inverts pointAt', () => { const p = { x: 0, y: 0, z: 0 }, o = { s: 0, lat: 0 }; for (let k = 0; k < 400; k++) { const s = (k * 7.31) % t.length, lat = Math.sin(k) * 9; t.pointAt(s, lat, p); t.project(p.x, p.z, -1, o); expect(Math.abs(mod(o.s - s + 5, t.length) - 5)).toBeLessThan(0.05); expect(o.lat).toBeCloseTo(lat, 1); } });
  it('positive lat is right of travel, positive curvature turns left', () => { const p = { x: 0, y: 0, z: 0 }, d = { x: 0, y: 0, z: 0 }; t.dirAt(10, d); t.pointAt(10, 1, p); const c = { x: 0, y: 0, z: 0 }; t.pointAt(10, 0, c); expect((p.x - c.x) * -d.z + (p.z - c.z) * d.x).toBeCloseTo(1, 3);
    const i = t.curvature.findIndex(k => Math.abs(k) > 0.008), a = { x: t.tx[i], z: t.tz[i] }, b = { x: t.tx[(i + 5) % t.n], z: t.tz[(i + 5) % t.n] }; const turnRight = a.x * b.z - a.z * b.x; expect(Math.sign(turnRight)).toBe(-Math.sign(t.curvature[i])); });
  it('height is continuous across the road and verge', () => { const o = makeGroundSample(), p = { x: 0, y: 0, z: 0 }; for (let s = 0; s < t.length; s += 53) { let prev = NaN; for (let l = -11; l <= 11; l += 0.05) { t.pointAt(s, l, p); if (!Number.isNaN(prev)) expect(Math.abs(p.y - prev)).toBeLessThan(0.05); prev = p.y; } } });
  it('normals match height differences on the road', () => { const o = makeGroundSample(), p = { x: 0, y: 0, z: 0 }; t.pointAt(300, 1, p); t.sample(p.x, p.z, -1, o); const e = 0.5, hx = (t.groundHeight(p.x + e, p.z) - t.groundHeight(p.x - e, p.z)) / (2 * e); expect(-o.nx / o.ny).toBeCloseTo(hx, 2); });
  it('is fast enough', () => { const o = makeGroundSample(), p = { x: 0, y: 0, z: 0 }; let h = 0; t.pointAt(0, 2, p); const n0 = performance.now(); for (let k = 0; k < 200000; k++) { h = t.sample(p.x + (k % 100) * 0.05, p.z, h, o); } const us = ((performance.now() - n0) * 1000) / 200000; console.log('sample us', us.toFixed(2)); expect(us).toBeLessThan(5); });
});
