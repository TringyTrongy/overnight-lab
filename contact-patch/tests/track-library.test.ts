import { describe, expect, it } from 'vitest';
import { TRACKS, trackById } from '../src/track/library';
import { TrackModel, makeGroundSample } from '../src/track/model';
import { trackOk, validateTrack } from '../src/track/validate';
import { trackStats } from '../src/track/stats';
import { mod } from '../src/core/math';

const models = new Map(TRACKS.map(d => [d.id, new TrackModel(d)]));
describe('library', () => {
  it('has seven circuits with unique ids, one per theme and a proving ground', () => {
    expect(TRACKS.length).toBe(7); expect(new Set(TRACKS.map(t => t.id)).size).toBe(7); expect(new Set(TRACKS.map(t => t.name)).size).toBe(7); expect(new Set(TRACKS.map(t => t.theme)).size).toBe(6);
    expect(TRACKS.filter(t => t.pit).length).toBeGreaterThanOrEqual(5); expect(trackById('panimalai')!.theme).toBe('teahills'); expect(trackById('nowhere')).toBeUndefined();
  });
  it('the hill road climbs at least 100 m', () => { expect(trackStats(models.get('panimalai')!).elevation).toBeGreaterThan(100); });
  it('the city has a long corner taken flat out', () => { const t = models.get('kestrelquay')!; let run = 0, best = 0; for (let i = 0; i < t.n; i++) { const r = 1 / Math.abs(t.curvature[i]); run = r > 250 && r < 400 ? run + t.ds : 0; best = Math.max(best, run); } expect(best).toBeGreaterThan(400); });
});
describe.each(TRACKS.map(d => [d.name, d] as const))('%s', (_n, def) => {
  const t = models.get(def.id)!, st = trackStats(t);
  it('passes inspection without errors or warnings', () => { expect(validateTrack(def)).toEqual([]); });
  it('is plain JSON', () => { expect(JSON.parse(JSON.stringify(def))).toEqual(def); });
  it('closes, turns once round and has a sensible length', () => {
    expect(Math.hypot(t.x[0] - t.x[t.n - 1], t.z[0] - t.z[t.n - 1])).toBeCloseTo(t.ds, 2); expect(Math.abs(t.y[0] - t.y[t.n - 1])).toBeLessThan(0.15 * t.ds);
    let a = 0; for (let i = 0; i < t.n; i++) a += t.curvature[i] * t.ds; expect(Math.abs(a)).toBeCloseTo(Math.PI * 2, 1); expect(st.length).toBeGreaterThan(1800); expect(st.length).toBeLessThan(7000);
  });
  it('is drivable: radius, grade, width, and no kinks in the curvature', () => {
    expect(st.minRadius).toBeGreaterThan(10); expect(st.maxGrade).toBeLessThan(0.14); expect(st.minWidth).toBeGreaterThanOrEqual(9); expect(st.maxWidth).toBeLessThanOrEqual(15.01);
    // Steering builds up over metres, not at once: a tight hairpin is reached in no less than about 5 m
    for (let i = 0; i < t.n; i++) expect(Math.abs(t.curvature[(i + 1) % t.n] - t.curvature[i]) / t.ds).toBeLessThan(0.016);
    // On straights the spline leaves no ripple a driver could feel (radius beyond 400 m)
    for (const c of t.corners) for (const s of [c.s0 - 14, c.s1 + 14]) { const k = t.curvature[t.index(s)] * c.dir; expect(k).toBeGreaterThan(-1 / 9); }
  });
  it('barriers never touch the road, never fold, and stay clear of every other part of the circuit', () => {
    const o = { s: 0, lat: 0 };
    for (const [W, H, sg] of [[t.wallL, t.wl, -1], [t.wallR, t.wr, 1]] as const) for (let i = 0; i < t.n; i++) {
      expect(W[i]).toBeGreaterThan(H[i] + 0.7); const j = (i + 1) % t.n, ax = t.x[i] - t.tz[i] * sg * W[i], az = t.z[i] + t.tx[i] * sg * W[i], bx = t.x[j] - t.tz[j] * sg * W[j], bz = t.z[j] + t.tx[j] * sg * W[j];
      expect((bx - ax) * t.tx[i] + (bz - az) * t.tz[i]).toBeGreaterThan(0);
      if (i % 5 === 0) { t.project(ax, az, -1, o); const k = t.index(o.s); expect(Math.abs(o.lat)).toBeGreaterThan((o.lat > 0 ? t.wr : t.wl)[k] + 0.7); }
      expect(Math.abs(W[j] - W[i]) / t.ds).toBeLessThan(0.6);
    }
  });
  it('runoff stays in front of the barrier', () => { for (let i = 0; i < t.n; i++) { if (t.runL[i] > 1) expect(t.wallL[i] - t.wl[i]).toBeGreaterThan(Math.min(t.runL[i] * 0.45, 3)); if (t.runR[i] > 1) expect(t.wallR[i] - t.wr[i]).toBeGreaterThan(Math.min(t.runR[i] * 0.45, 3)); } });
  it('the pit lane fits, joins smoothly and clears the corners', () => {
    if (!t.pit) return; const p = t.pit, L = t.length, total = mod(p.sExit - p.sEntry, L); let prev = NaN; expect([10, 12]).toContain(def.pit!.boxes); expect(def.pit!.offset).toBeGreaterThanOrEqual(9); expect(def.pit!.offset).toBeLessThanOrEqual(14);
    for (let d = 0; d < total; d += 1) { const o = t.pitOffset(p.sEntry + d)!; if (!Number.isNaN(prev)) expect(Math.abs(o - prev)).toBeLessThan(0.45); prev = o; expect(Math.abs(t.interp(t.curvature, p.sEntry + d))).toBeLessThan(1 / 150); expect(t.wallAt(p.sEntry + d, p.side)).toBeGreaterThan(Math.abs(o) + p.halfWidth + (t.inPitStraight(p.sEntry + d) ? p.boxDepth : 0) - 0.05); }
    for (const e of [p.sEntry + 0.5, p.sExit - 0.5]) expect(Math.abs(t.pitOffset(e)!) + p.halfWidth).toBeLessThan((p.sign > 0 ? t.interp(t.wr, e) : t.interp(t.wl, e)) + 0.1); // starts and ends inside the road
    expect(p.boxS.length).toBe(def.pit!.boxes); expect(mod(p.boxS[1] - p.boxS[0], L)).toBeGreaterThan(8);
  });
  it('twelve cars fit on the grid, on the road, facing forwards', () => { const g = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, s: 0, lat: 0 }; for (let k = 0; k < 12; k++) { t.gridSlot(k, g); const i = t.index(g.s); expect(Math.abs(g.lat) + 1).toBeLessThan(t.wl[i]); expect(Math.abs(t.curvature[i])).toBeLessThan(1 / 800); } });
  it('every named corner is found by the model', () => { const names = t.corners.map(c => c.name); for (const c of def.corners!) expect(names).toContain(c.name); expect(new Set(names).size).toBe(names.length); });
  it('sectors are fairly even', () => { const [, a, b] = t.sectors; for (const q of [a, b - a, t.length - b]) expect(q / t.length).toBeGreaterThan(0.2); });
  it('ground has no steps between two stretches of road, or anywhere a car can reach', () => {
    const p = { x: 0, y: 0, z: 0 }; let worst = 0, ws = 0, wl = 0;
    for (let s = 0; s < t.length; s += 7.7) { let prev = NaN; for (let l = -t.wallAt(s, 'L'); l <= t.wallAt(s, 'R'); l += 0.25) { t.pointAt(s, l, p); if (!Number.isNaN(prev) && Math.abs(p.y - prev) > worst) { worst = Math.abs(p.y - prev); ws = s; wl = l; } prev = p.y; } }
    expect(worst, `at s ${ws.toFixed(0)} lat ${wl.toFixed(1)}`).toBeLessThan(0.25); // 45 degrees at most, kerb faces included
  });
  it('sampling gives finite ground everywhere, even far outside', () => { const o = makeGroundSample(), b = t.bounds; for (let k = 0; k < 600; k++) { t.sample(b.minX - 300 + ((k * 97.3) % (b.maxX - b.minX + 600)), b.minZ - 300 + ((k * 61.7) % (b.maxZ - b.minZ + 600)), -1, o); expect(Number.isFinite(o.height + o.nx + o.ny + o.nz)).toBe(true); expect(o.ny).toBeGreaterThan(0); } });
});
