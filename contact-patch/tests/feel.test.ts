import { describe, expect, it } from 'vitest';
import { v3, quat } from '../src/core/math';
import { PHYS_DT, type CarSpec, type RacingLine } from '../src/core/types';
import { storedLines } from '../src/ai/lines';
import { CARS, carById, defaultSetup } from '../src/cars';
import { Vehicle } from '../src/physics/vehicle';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';
import { chaos, pack } from './feel-chaos';
import { ffbRig } from './feel-ffb-rig';
import { AIDS, driveLaps, PEOPLE, type Device, type Skill } from './feel-humans';
import { aids, calm, car, pad } from './vehicle-bench';

// A fast sample of docs/feel.md. The whole comparison: tools/feel-*.mjs
const tr = new TrackModel(TRACKS.find(t => t.id === 'thistledown')!), lines = new Map<string, RacingLine>();
async function line(c: CarSpec, grip: number): Promise<RacingLine> { const k = c.id + grip; if (!lines.has(k)) lines.set(k, (await storedLines(tr, c, defaultSetup(c), { grip }))!.ideal); return lines.get(k)!; }
async function drive(id: string, device: Device, skill: Skill, help: keyof typeof AIDS) { const c = carById(id), ideal = await line(c, 1), r = driveLaps(tr, c, ideal, (await line(c, PEOPLE[skill].pace)).speed, device, skill, { assists: AIDS[help], laps: 1, maxSeconds: ideal.lapTime * 4 }); return { r, ratio: r.laps[1] / ideal.lapTime }; }

describe('people driving through the real input', () => {
  it.each(CARS.map(c => c.id))('a keyboard beginner with every aid gets %s round without a spin', async id => {
    const { r, ratio } = await drive(id, 'keyboard', 'beginner', 'full'); expect(r.laps.length).toBe(2); expect(r.spins).toBe(0); expect(r.resets).toBe(0); expect(r.worst).toBeLessThan(35); expect(ratio).toBeLessThan(1.4); expect(r.offTime / r.seconds, 'share of the time off the road').toBeLessThan(0.15);
  }, 20000);
  it.each([['tamarin-kite', 'off'], ['wrenfield-wisp', 'off'], ['corvane-sabrine', 'some'], ['linnet-fj4', 'off'], ['meridian-nightjar', 'off']] as const)('an expert with a wheel laps %s with aids %s', async (id, help) => {
    const { r, ratio } = await drive(id, 'wheel', 'expert', help); expect(r.spins + r.resets + r.hits).toBe(0); expect(ratio).toBeLessThan(1.18);
  }, 20000);
  it('a pad does not wear the thumb out', async () => { const { r } = await drive('brannock-bulwark-gt', 'gamepad', 'beginner', 'full'); expect(r.spins).toBe(0); expect(r.reversals / (r.seconds / 60)).toBeLessThan(45); }, 20000);
});

describe('the car itself', () => {
  it('drives the same after reset and place as when it was new', () => {
    const flat = pad({ bump: x => 0.004 * Math.sin(x) }), env = calm(), help = () => aids({ tyreWear: 3, fuelUse: 3, stability: true, steerHelp: 0.4 });
    const go = (v: Vehicle, n: number, k: number) => { for (let i = 0; i < n; i++) { v.controls.throttle = i % 900 < 600 ? 1 : 0; v.controls.brake = i % 900 > 700 ? 0.9 : 0; v.controls.steer = 0.08 * k * Math.sin(i / 200); v.step(PHYS_DT, flat, env); } };
    for (const c of CARS) { const a = new Vehicle(c, defaultSetup(c), help()), b = new Vehicle(c, defaultSetup(c), help()); for (const v of [a, b]) v.place(flat, v3(), quat()); go(b, 4000, 2); b.controls.throttle = b.controls.brake = b.controls.steer = 0; b.reset(); b.place(flat, v3(), quat()); expect(b.state, c.id).toEqual(a.state); go(a, 1200, 1); go(b, 1200, 1); expect(b.state, c.id).toEqual(a.state); }
  });
  it('resists the wheel when parked, and not once it rolls', () => {
    for (const c of CARS) { const flat = pad(), env = calm(), at = (speed: number) => { const v = car(c, flat, speed); for (let i = 0; i < 400; i++) { v.controls.steer = i * 0.0005; v.step(PHYS_DT, flat, env); } return v.state.steerTorque; }; const parked = at(0); expect(parked, c.id).toBeLessThan(-2); expect(parked, c.id).toBeGreaterThan(-8); expect(Math.abs(at(3)), c.id).toBeLessThan(-parked * 0.75); }
  });
  it('force feedback builds with the corner, goes light before the tyres let go, and does not clip', async () => {
    const c = carById('corvane-sabrine'), flat = pad(), env = calm(), v = car(c, flat, 33.3), full = c.steerLock * c.steerRatio * 57.3; let top = 0, topSlip = 0, jump = 0, last = 0, n = 0, clip = 0; const past: number[] = [];
    await ffbRig(9000, t => { v.controls.steer = Math.max(0, t - 2.6) * 0.045 / c.steerLock; v.controls.throttle = Math.max(0, Math.min(1, 0.3 + (33.3 - v.state.speed) * 0.4)); v.step(PHYS_DT, flat, env); return v; }, () => v.state.steer * full, (s, f, cl) => { const slip = (s.wheels[0].slip + s.wheels[1].slip) / 2, a = Math.abs(f); if (a > top) { top = a; topSlip = slip; } if (slip > 1.35) past.push(a); if (n++ > 700) jump = Math.max(jump, Math.abs(f - last)); last = f; clip = Math.max(clip, cl); });
    expect(top).toBeGreaterThan(0.2); expect(top).toBeLessThan(0.45); expect(topSlip).toBeLessThan(0.8); expect(topSlip).toBeGreaterThan(0.3); expect(past.length).toBeGreaterThan(50); expect(past.reduce((a, b) => a + b, 0) / past.length).toBeLessThan(top * 0.85); expect(jump).toBeLessThan(0.05); expect(clip).toBe(0);
  }, 20000);
});

describe('twelve cars and no sense', () => {
  it.each(['thistledown', 'arvenna', 'kestrelquay'])('%s: nothing breaks, sinks or leaves', id => {
    const t = id === 'thistledown' ? tr : new TrackModel(TRACKS.find(q => q.id === id)!), o = chaos(t, 14, 3); expect(o.nan).toBe(0); expect(o.faults).toBe(0); expect(o.under).toBeLessThan(0.2); expect(o.outside, o.notes.join('; ')).toBeLessThan(1); expect(o.vmax).toBeLessThan(110); expect(o.hits).toBeGreaterThan(5);
  }, 20000);
  it('the same race start twice gives the same bits', () => { expect(pack(tr, 3)).toBe(pack(tr, 3)); });
});
