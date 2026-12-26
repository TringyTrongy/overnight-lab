import { describe, expect, it } from 'vitest';
import { G } from '../src/core/math';
import type { CarSetup } from '../src/core/types';
import { applySetup, applyUpgrades, CARS, carById, clampSetup, defaultSetup, setupLimits, setupValue, SETUP_FIELDS } from '../src/cars';
import { rideFrequency } from '../src/physics/suspension';
import { braking, radiusRun, sprint, understeer } from './vehicle-bench';

const each = CARS.map(c => [c.id, c] as const);

describe('car data', () => {
  it('has a varied roster with unique ids', () => { expect(CARS.length).toBeGreaterThanOrEqual(8); expect(new Set(CARS.map(c => c.id)).size).toBe(CARS.length); expect(new Set(CARS.map(c => c.class)).size).toBe(5); expect(new Set(CARS.map(c => c.drive)).size).toBe(3); expect(() => carById('nope')).toThrow(); });
  it.each(each)('%s is coherent', (_id, c) => {
    const s = c.suspension, W = c.mass * G; const bands = { club: [1.2, 2.1], sport: [1.5, 2.6], gt: [2.4, 3.8], proto: [3, 5.5], formula: [3, 6.5] }[c.class];
    for (const [a, share, t] of [[s.front, c.frontWeight, c.tyres.front], [s.rear, 1 - c.frontWeight, c.tyres.rear]] as const) {
      const load = (W * share) / 2 - t.mass * G, f = rideFrequency(a.spring, load), crit = 2 * Math.sqrt((a.spring * load) / G); expect(f).toBeGreaterThan(bands[0]); expect(f).toBeLessThan(bands[1]);
      expect((a.bump + a.rebound) / 2 / crit).toBeGreaterThan(0.25); expect((a.bump + a.rebound) / 2 / crit).toBeLessThan(0.75); expect(a.rebound).toBeGreaterThan(a.bump); expect(a.arb).toBeGreaterThanOrEqual(0); expect(t.verticalRate).toBeGreaterThan(a.spring);
      expect(load / a.spring).toBeGreaterThan(0.005); expect(t.fz0 / ((W * share) / 2)).toBeGreaterThan(0.7);
    }
    expect(c.inertia.x).toBeLessThan(c.inertia.z); expect(c.inertia.y).toBeGreaterThan(c.inertia.z * 0.8); expect(Math.sqrt(c.inertia.y / c.mass) / c.wheelbase).toBeGreaterThan(0.35); expect(Math.sqrt(c.inertia.y / c.mass) / c.wheelbase).toBeLessThan(0.6);
    const r = c.gearbox.ratios; for (let i = 1; i < r.length; i++) { expect(r[i]).toBeLessThan(r[i - 1]); expect(r[i - 1] / r[i]).toBeLessThan(1.85); expect(r[i - 1] / r[i]).toBeGreaterThan(1.05); }
    expect(c.engine.rpm.length).toBe(c.engine.torque.length); for (let i = 1; i < c.engine.rpm.length; i++) expect(c.engine.rpm[i]).toBeGreaterThan(c.engine.rpm[i - 1]); expect(c.engine.rpm.at(-1)!).toBeGreaterThanOrEqual(c.engine.limiter);
    // The body box stands on its ride height and covers both axles
    expect(c.cgHeight + c.boxCentre.y - c.halfExtents.y).toBeCloseTo(c.aero.refRideHeight, 3); expect(c.boxCentre.x + c.halfExtents.x).toBeGreaterThan((1 - c.frontWeight) * c.wheelbase + 0.3); expect(c.boxCentre.x - c.halfExtents.x).toBeLessThan(-c.frontWeight * c.wheelbase - 0.3);
    expect(c.blurb.length).toBeGreaterThan(20); expect(c.tyres.compounds).toContain('wet');
  });
});

/** Honest bands for each car, from what real cars of the kind do. Seconds, km/h, metres, g. */
const BANDS: Record<string, { t100: [number, number]; top: [number, number]; stop: [number, number]; pad: [number, number] }> = {
  'tamarin-kite': { t100: [6, 7.6], top: [220, 245], stop: [35, 42], pad: [0.88, 1.08] },
  'wrenfield-wisp': { t100: [5.9, 7.3], top: [212, 235], stop: [35, 43], pad: [0.92, 1.16] },
  'dunmore-stallard': { t100: [5.5, 7.3], top: [215, 248], stop: [42, 55], pad: [0.7, 0.9] },
  'corvane-sabrine': { t100: [4, 5], top: [275, 305], stop: [32, 38], pad: [0.98, 1.2] },
  'lumen-arc': { t100: [2.8, 3.8], top: [245, 265], stop: [32, 38], pad: [0.95, 1.18] },
  'vespera-tramontane': { t100: [2.8, 3.6], top: [315, 345], stop: [28, 34], pad: [1.05, 1.35] },
  'linnet-fj4': { t100: [2.8, 3.8], top: [220, 250], stop: [22, 30], pad: [1.35, 1.9] },
  'brannock-bulwark-gt': { t100: [2.7, 3.6], top: [265, 295], stop: [23, 30], pad: [1.35, 1.75] },
  'vespera-tramontane-gt': { t100: [2.6, 3.5], top: [265, 295], stop: [23, 30], pad: [1.35, 1.75] },
  'meridian-nightjar': { t100: [2.3, 3.2], top: [300, 340], stop: [19, 27], pad: [1.7, 2.3] },
  'oriole-or12': { t100: [2.1, 2.9], top: [320, 355], stop: [16, 24], pad: [2.1, 3.1] },
};
describe('performance', () => {
  it.each(each)('%s: sprint, top speed near the limiter, braking and skidpad are believable', (id, c) => {
    const b = BANDS[id], s = sprint(c), stop = braking(c, 100), pad = radiusRun(c, 50); const inside = (v: number, [lo, hi]: [number, number], what: string) => { expect(v, what).toBeGreaterThan(lo); expect(v, what).toBeLessThan(hi); };
    inside(s.t100, b.t100, '0-100'); inside(s.top, b.top, 'top speed'); inside(stop, b.stop, '100-0'); inside(pad.max, b.pad, 'skidpad'); expect(s.topGear).toBe(c.gearbox.ratios.length); expect(s.topRpm / c.engine.limiter).toBeGreaterThan(0.9); expect(s.topRpm / c.engine.limiter).toBeLessThan(1.02);
    expect(understeer(pad.states), 'mild understeer below the limit').toBeGreaterThan(0.03); expect(understeer(pad.states)).toBeLessThan(3.2);
  });
});

describe('setup', () => {
  const us = (id: string, R: number, s: Partial<CarSetup>, a: number, b: number) => understeer(radiusRun(carById(id), R, { setup: s, rate: 0.05 }).states, a, b);
  it.each([['arbFront', 1], ['springFront', 1], ['arbRear', -1], ['springRear', -1], ['wingFront', -1], ['wingRear', 1], ['toeRear', 1]] as [keyof CarSetup, 1 | -1][])('%s shifts the balance the right way on a GT car', (k, sign) => {
    const lo = us('brannock-bulwark-gt', 80, { [k]: -1 }, 0.4, 1.3), hi = us('brannock-bulwark-gt', 80, { [k]: 1 }, 0.4, 1.3); expect((hi - lo) * sign).toBeGreaterThan(0.08);
  });
  it('final drive, wings and brakes do what the labels say', () => {
    const c = carById('brannock-bulwark-gt'), short = sprint(c, { setup: { finalDrive: -1 }, seconds: 45 }), tall = sprint(c, { setup: { finalDrive: 1 }, seconds: 45 }); expect(short.t200).toBeLessThan(tall.t200 + 0.4); expect(short.top).toBeLessThan(tall.top - 8);
    expect(sprint(c, { setup: { wingRear: 1, finalDrive: 0.6 }, seconds: 60 }).top).toBeLessThan(sprint(c, { setup: { wingRear: -1, finalDrive: 0.6 }, seconds: 60 }).top - 3);
    expect(braking(c, 100, { pedal: 0.3, setup: { brakePressure: 1 } })).toBeLessThan(braking(c, 100, { pedal: 0.3, setup: { brakePressure: -1 } }) - 5);
  });
  it('every field has limits, a value, and survives rubbish', () => {
    for (const c of CARS) {
      const d = defaultSetup(c); expect(SETUP_FIELDS.map(f => f.key).sort()).toEqual(Object.keys(d).sort()); expect(clampSetup(c, d)).toEqual(d);
      for (const f of SETUP_FIELDS) { const l = setupLimits(c, f.key), v = setupValue(c, d, f.key); if (f.key === 'compound') { expect(c.tyres.compounds).toContain(v); continue; } expect(Number.isFinite(v)).toBe(true); expect(d[f.key]).toBeGreaterThanOrEqual(l.min); expect(d[f.key]).toBeLessThanOrEqual(l.max); if (f.key !== 'arbFront' && f.key !== 'arbRear') expect(setupValue(c, { ...d, [f.key]: l.max }, f.key)).not.toBe(setupValue(c, { ...d, [f.key]: l.min }, f.key)); }
      const p = applySetup(c, { ...d, springFront: 99, fuel: -4, arbRear: NaN, compound: 'nope' } as unknown as CarSetup); expect(p.springFront).toBeCloseTo(c.suspension.front.spring * 1.35, 3); expect(p.fuel).toBe(0); expect(Object.values(p).every(v => typeof v === 'string' || Number.isFinite(v))).toBe(true);
    }
  });
  it('upgrades make the car faster and leave the original alone', () => {
    const c = carById('tamarin-kite'), before = JSON.stringify(c), u = applyUpgrades(c, { engine: 3, brakes: 3, weight: 3, aero: 3, tyres: 3, gearbox: 3 }); expect(JSON.stringify(c)).toBe(before); expect(applyUpgrades(c)).toBe(c); expect(u.rating).toBeGreaterThan(c.rating * 1.1);
    expect(sprint(u, { seconds: 12 }).t100).toBeLessThan(sprint(c, { seconds: 12 }).t100 - 0.3); expect(radiusRun(u, 50).max).toBeGreaterThan(radiusRun(c, 50).max + 0.02); expect(braking(u, 100)).toBeLessThan(braking(c, 100) - 0.8);
  });
});
