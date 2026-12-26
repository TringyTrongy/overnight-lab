import { describe, expect, it } from 'vitest';
import { packOffsets, solveLines, storedLines, unpackOffsets } from '../src/ai/lines';
import { lineBounds, lineHash, solveRacingLine } from '../src/ai/raceline';
import { buildEnvelope, envAt, envV } from '../src/ai/ggv';
import { CALIBRATION } from '../src/ai/ggv-calibration';
import { CARS, carById, defaultSetup } from '../src/cars';
import { G } from '../src/core/math';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';
import { testOval } from './fixtures';

describe('envelope of the real cars', () => {
  it('stays close to what was measured on the pad: every correction is within 30 %', () => {
    for (const c of CARS) { const k = CALIBRATION[c.id]; expect(k, c.id).toBeDefined(); for (const q of [...k.lat, ...k.brake, ...k.drive, ...k.engine]) { expect(q, c.id).toBeGreaterThan(0.7); expect(q, c.id).toBeLessThan(1.3); } expect(k.lat.reduce((a, b) => a + b) / k.lat.length).toBeGreaterThan(0.92); }
  });
  it('orders things the way racing does', () => {
    const f = carById('oriole-or12'), g = carById('brannock-bulwark-gt'), s = defaultSetup(f), F = buildEnvelope(f, s), H = buildEnvelope(g, defaultSetup(g));
    expect(envAt(F, F.lat, 60, G)).toBeGreaterThan(1.6 * envAt(F, F.lat, 15, G)); expect(envAt(F, F.lat, 40, G)).toBeGreaterThan(envAt(H, H.lat, 40, G)); expect(envAt(H, H.lat, 40, 14)).toBeGreaterThan(envAt(H, H.lat, 40, G));
    const wing = buildEnvelope(f, { ...s, wingFront: 1, wingRear: 1 }); expect(envAt(wing, wing.lat, 60, G)).toBeGreaterThan(envAt(F, F.lat, 60, G)); expect(envV(wing, wing.drag, 60)).toBeGreaterThan(envV(F, F.drag, 60));
    const wet = buildEnvelope(f, s, { wetness: 0.6 }); expect(envAt(wet, wet.lat, 30, G)).toBeLessThan(0.75 * envAt(F, F.lat, 30, G));
    const dry = buildEnvelope(f, { ...s, compound: 'wet' }), rain = buildEnvelope(f, { ...s, compound: 'wet' }, { wetness: 0.6 }); if (f.tyres.compounds.includes('wet')) { expect(envAt(dry, dry.lat, 30, G)).toBeLessThan(envAt(F, F.lat, 30, G)); expect(envAt(rain, rain.lat, 30, G)).toBeGreaterThan(envAt(wet, wet.lat, 30, G)); }
  });
});

describe('stored lines', () => {
  it('pack offsets to 0.01 mm', () => { const a = Float32Array.from({ length: 300 }, (_, i) => 9 * Math.sin(i * 1.7)), b = unpackOffsets(packOffsets(a), 300); for (let i = 0; i < 300; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(7e-6); expect(() => unpackOffsets('AAAA', 2)).toThrow(); });
  it('exist for every circuit and class, inside the road, and are as quick as a fresh solve', async () => {
    for (const d of TRACKS) {
      const t = new TrackModel(d, { terrain: false });
      for (const c of CARS) {
        const l = await storedLines(t, c, defaultSetup(c)); expect(l, `${d.id} ${c.id}: run tools/line-build.ts`).not.toBeNull(); const b = lineBounds(t, l!.ideal.n, 1.6, 0, 1);
        for (const k of ['ideal', 'defend', 'attack'] as const) for (let i = 0; i < l![k].n; i += 3) { expect(l![k].lat[i]).toBeGreaterThan(b.lo[i] - 0.02); expect(l![k].lat[i]).toBeLessThan(b.hi[i] + 0.02); expect(l![k].speed[i]).toBeGreaterThan(4); }
        expect(l!.ideal.lapTime).toBeLessThan(l!.defend.lapTime); expect(l!.ideal.lapTime).toBeLessThan(l!.attack.lapTime);
      }
    }
    const d = TRACKS[0], t = new TrackModel(d, { terrain: false }), c = CARS.filter(q => q.class === 'gt').sort((a, b) => b.rating - a.rating)[0], s = await storedLines(t, c, defaultSetup(c)), f = solveRacingLine(t, c, defaultSetup(c)); expect(Math.abs(s!.ideal.lapTime - f.lapTime)).toBeLessThan(0.1);
  });
  it('are refused for a changed circuit', async () => { const d = structuredClone(TRACKS[1]); d.points[5].x += 1; expect(lineHash(d)).not.toBe(lineHash(TRACKS[1])); const c = CARS[0]; expect(await storedLines(new TrackModel(d, { terrain: false }), c, defaultSetup(c))).toBeNull(); });
  it('are solved on the spot for a user circuit, with progress', () => { let last = 0; const c = CARS[0], l = solveLines(new TrackModel(testOval(), { terrain: false }), { spec: c, setup: defaultSetup(c) }, p => { expect(p).toBeGreaterThanOrEqual(last); last = p; }); expect(last).toBe(1); expect(l.defend.lapTime).toBeGreaterThan(l.ideal.lapTime); });
});
