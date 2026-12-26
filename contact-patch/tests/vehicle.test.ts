import { describe, expect, it } from 'vitest';
import { G, quat, quatFromForwardUp, v3 } from '../src/core/math';
import { Rng } from '../src/core/rng';
import { PHYS_DT } from '../src/core/types';
import { CARS, carById, defaultSetup } from '../src/cars';
import { Vehicle } from '../src/physics/vehicle';
import { TrackModel } from '../src/track/model';
import { testOval } from './fixtures';
import { aids, calm, car, pad, PathDriver, radiusRun, bodySide, rollAngle } from './vehicle-bench';

const flat = pad(), env = calm(), run = (v: Vehicle, sec: number, each?: (t: number) => void, tr = flat) => { for (let i = 0, n = Math.round(sec / PHYS_DT); i < n; i++) { each?.(i * PHYS_DT); v.step(PHYS_DT, tr, env); } };
const finite = (v: Vehicle) => { const s = v.state; return [s.pos, s.vel, s.angVel, s.quat].every(o => Object.values(o).every(Number.isFinite)) && s.wheels.every(w => Object.values(w).every(x => typeof x !== 'number' || Number.isFinite(x))) && Number.isFinite(s.steerTorque + s.rpm + s.gLat + s.gLong + s.gVert); };
const kinetic = (v: Vehicle) => { const s = v.state; let e = 0.5 * v.mass * (s.vel.x ** 2 + s.vel.y ** 2 + s.vel.z ** 2); for (let k = 0; k < 4; k++) e += 0.5 * (k < 2 ? v.spec.tyres.front : v.spec.tyres.rear).inertia * s.wheels[k].omega ** 2; return e; };

describe('at rest', () => {
  it.each(CARS.map(c => [c.id, c] as const))('%s: wheel loads match the weight split and nothing moves for 10 s', (_id, spec) => {
    const v = car(spec, flat, 0, { setup: { fuel: 0 } }), W = v.mass * G, s = v.state;
    if (spec.engine.kind === 'ice') { expect(s.wheels[0].load + s.wheels[1].load).toBeCloseTo(W * spec.frontWeight, -1.3); expect(v.mass).toBeCloseTo(spec.mass, 6); }
    expect(s.wheels.reduce((a, w) => a + w.load, 0) / W).toBeCloseTo(1, 3); expect(s.wheels[0].load).toBeCloseTo(s.wheels[1].load, 6);
    run(v, 0.5); const a = { ...s.pos }; let jitter = 0; run(v, 10, () => { jitter = Math.max(jitter, Math.abs(s.vel.y), Math.abs(s.angVel.x), Math.abs(s.angVel.z)); });
    expect(Math.hypot(s.pos.x - a.x, s.pos.z - a.z)).toBeLessThan(1e-3); expect(Math.abs(s.pos.y - a.y)).toBeLessThan(1e-4); expect(jitter).toBeLessThan(1e-3);
    expect(s.pos.y).toBeCloseTo(v.cgHeight, 2); expect(s.gVert).toBeCloseTo(1, 3);
  });
  it('holds on an 8 % slope with the brake and rolls back without it', () => {
    const tr = pad({ gx: 0.08 }), v = new Vehicle(carById('tamarin-kite'), defaultSetup(carById('tamarin-kite')), aids({ abs: 'factory' })), q = quatFromForwardUp(1, 0.08, 0, -0.08, 1, 0, quat()); v.place(tr, v3(), q);
    v.controls.brake = 0.6; run(v, 1, undefined, tr); const x = v.state.pos.x; run(v, 5, undefined, tr); expect(Math.abs(v.state.pos.x - x)).toBeLessThan(0.02);
    v.controls.brake = 0; run(v, 2, undefined, tr); expect(v.state.speed).toBeLessThan(-0.8);
  });
  it('stands on a banked road without sliding down', () => {
    const tr = pad({ gz: -0.12 }), c = carById('brannock-bulwark-gt'), v = new Vehicle(c, defaultSetup(c), aids()); v.place(tr, v3(), quatFromForwardUp(1, 0, 0, 0, 1, 0.12, quat())); v.controls.brake = 1; run(v, 1, undefined, tr); const z = v.state.pos.z; run(v, 5, undefined, tr); expect(Math.abs(v.state.pos.z - z)).toBeLessThan(0.02);
    expect(v.state.wheels[1].load + v.state.wheels[3].load).not.toBeCloseTo(v.state.wheels[0].load + v.state.wheels[2].load, -2);
  });
});

describe('signs and frames', () => {
  it('steering right turns right, with the outer (left) wheels loaded, body rolling left and the wheel pulling back left', () => {
    const v = car(carById('corvane-sabrine'), flat, 20), s = v.state; run(v, 2.5, t => { v.controls.steer = Math.min(0.1, t * 0.2); v.controls.throttle = 0.25; });
    expect(s.pos.z).toBeGreaterThan(1); expect(s.angVel.y).toBeLessThan(-0.05); expect(s.gLat).toBeGreaterThan(0.2); expect(s.wheels[0].load).toBeGreaterThan(s.wheels[1].load + 300); expect(s.wheels[2].load).toBeGreaterThan(s.wheels[3].load + 300);
    expect(rollAngle(v)).toBeLessThan(-0.003); expect(s.steerTorque).toBeLessThan(-1); expect(s.wheels[0].travel).toBeGreaterThan(s.wheels[1].travel); const t = car(carById('corvane-sabrine'), flat, 3); t.controls.steer = 0.5; run(t, 0.5); expect(t.state.wheels[1].steer).toBeGreaterThan(t.state.wheels[0].steer + 0.02); // Ackermann: the inner wheel turns more
  });
  it('left and right are mirror images', () => {
    const c = carById('vespera-tramontane-gt'), a = car(c, flat, 30), b = car(c, flat, 30); run(a, 3, t => { a.controls.steer = 0.12 * Math.sin(t * 2); a.controls.throttle = 0.4; }); run(b, 3, t => { b.controls.steer = -0.12 * Math.sin(t * 2); b.controls.throttle = 0.4; });
    expect(a.state.pos.z).toBeCloseTo(-b.state.pos.z, 6); expect(a.state.pos.x).toBeCloseTo(b.state.pos.x, 6); expect(a.state.steerTorque).toBeCloseTo(-b.state.steerTorque, 6);
  });
  it('braking dives, accelerating squats, and the load goes where it should', () => {
    const v = car(carById('wrenfield-wisp'), flat, 30), s = v.state, f0 = s.wheels[0].load; v.controls.brake = 0.5; run(v, 1.4); expect(s.gLong).toBeLessThan(-0.4); expect(s.wheels[0].load).toBeGreaterThan(f0 * 1.15); expect(s.wheels[0].travel).toBeGreaterThan(0.004);
    const dW = s.wheels[0].load + s.wheels[1].load - 2 * f0, pull = s.wheels.reduce((q, w) => q + w.fx, 0); expect(dW / ((-pull * v.cgHeight) / v.spec.wheelbase)).toBeGreaterThan(0.9); expect(dW / ((-pull * v.cgHeight) / v.spec.wheelbase)).toBeLessThan(1.1);
  });
  it('goes backwards in reverse, and changes back to first', () => {
    for (const id of ['tamarin-kite', 'lumen-arc', 'brannock-bulwark-gt']) {
      const v = car(carById(id), flat); v.controls.shiftDown = true; run(v, 0.6); expect(v.state.gear).toBe(-1); v.controls.throttle = 0.4; run(v, 2); expect(v.state.speed).toBeLessThan(-1.5); v.controls.throttle = 0; v.controls.brake = 0.6; run(v, 2); expect(Math.abs(v.state.speed)).toBeLessThan(0.05); v.controls.shiftUp = true; run(v, 0.6); expect(v.state.gear).toBe(1);
    }
  });
});

describe('forces and energy', () => {
  it('total steady load includes downforce, and downforce grows with speed squared', () => {
    const v = car(carById('oriole-or12'), flat, 70), s = v.state; v.controls.throttle = 0.6; run(v, 1.5, () => { v.controls.throttle = s.speed < 70 ? 0.8 : 0.3; }); const N = s.wheels.reduce((a, w) => a + w.load, 0); expect(N).toBeGreaterThan(v.mass * G + s.downforce * 0.97); expect(N).toBeLessThan(v.mass * G + s.downforce * 1.03); expect(s.downforce).toBeGreaterThan(v.mass * G);
  });
  it('coasting only loses energy', () => {
    for (const c of CARS) { const v = car(c, flat, 40, { assists: { autoGears: false } }); let e = kinetic(v); v.controls.clutch = 1; run(v, 0.3); e = kinetic(v); for (let k = 0; k < 40; k++) { run(v, 0.1); const n = kinetic(v); expect(n).toBeLessThan(e + 1); e = n; } expect(v.state.speed).toBeGreaterThan(20); }
  });
  it('the engine puts in at least what the car gains, and most of it arrives', () => {
    for (const id of ['wrenfield-wisp', 'lumen-arc', 'vespera-tramontane-gt']) { const v = car(carById(id), flat, 15); let work = 0; const e0 = kinetic(v); run(v, 4, () => { v.controls.throttle = 1; work += Math.max(0, v.drivetrain.engineTorque) * v.drivetrain.we * PHYS_DT; }); const r = (kinetic(v) - e0) / work; expect(r).toBeGreaterThan(0.65); expect(r).toBeLessThan(0.97); }
  });
  it('a dropped car lands, settles and never gains height', () => {
    for (const c of CARS) { const v = car(c, flat), s = v.state; s.pos.y += 0.8; let top = 0, down = false; run(v, 4, t => { if (s.vel.y < -1) down = true; if (down && t > 0.45) top = Math.max(top, s.pos.y); }); expect(top).toBeLessThan(v.cgHeight + 0.45); expect(s.pos.y).toBeCloseTo(v.cgHeight, 1.7); expect(Math.abs(s.vel.y)).toBeLessThan(0.02); expect(v.faults).toBe(0); }
  });
  it('is in free fall when airborne', () => { const v = car(carById('corvane-sabrine'), flat, 20), s = v.state; s.pos.y += 3; const y = s.vel.y; run(v, 0.4); expect(s.vel.y - y).toBeCloseTo(-G * 0.4, 1); expect(s.wheels.every(w => !w.contact)).toBe(true); });
  it('impulses change momentum as they should', () => {
    const v = car(carById('tamarin-kite'), flat, 10), s = v.state, inv = v.invMassAt(s.pos.x + 1.8, s.pos.y, s.pos.z, 0, 0, 1), a = { ...s.vel }; v.applyImpulse(s.pos.x + 1.8, s.pos.y, s.pos.z, 0, 0, 2000);
    expect(s.vel.z - a.z).toBeCloseTo(2000 / v.mass, 6); expect(s.angVel.y).toBeLessThan(-0.5); const u = v.pointVelocity(s.pos.x + 1.8, s.pos.y, s.pos.z, v3()); expect(u.z).toBeCloseTo(2000 * inv, 5);
  });
  it('a big shove rolls the car over and it comes to rest in one piece', () => {
    const v = car(carById('tamarin-kite'), flat, 15), s = v.state; s.pos.y += 0.3; s.angVel.x = 6; s.vel.z = 9; let tipped = false; run(v, 12, () => { if (1 - 2 * (s.quat.x ** 2 + s.quat.z ** 2) < 0) tipped = true; }); expect(tipped).toBe(true); expect(Math.hypot(s.vel.x, s.vel.y, s.vel.z)).toBeLessThan(0.3); expect(s.pos.y).toBeGreaterThan(0.2); expect(v.faults).toBe(0);
  });
});

describe('controls and drivetrain', () => {
  it('starts, changes up through the gears and does not stall when stopping', () => {
    for (const c of CARS) { const v = car(c, flat), s = v.state; let max = 0; run(v, 9, () => { v.controls.throttle = 1; max = Math.max(max, s.rpm); }); if (c.gearbox.ratios.length > 1) expect(s.gear).toBeGreaterThan(1); expect(max).toBeLessThan(c.engine.limiter * 1.05); v.controls.throttle = 0; v.controls.brake = 1; run(v, 9); expect(Math.abs(s.speed)).toBeLessThan(0.1); if (c.engine.kind === 'ice') expect(s.rpm).toBeGreaterThan(c.engine.idle * 0.7); }
  });
  it('manual clutch: dumping it at idle in gear stalls, pressing it restarts', () => {
    const v = car(carById('dunmore-stallard'), flat, 0, { assists: { autoClutch: false, autoGears: false, abs: 'off' } }), s = v.state; v.controls.clutch = 1; v.controls.brake = 1; run(v, 0.5); v.controls.clutch = 0; run(v, 2); expect(s.rpm).toBeLessThan(200); v.controls.clutch = 1; run(v, 1.5); expect(s.rpm).toBeGreaterThan(500);
  });
  it('H gate: refuses a gear without the clutch, takes it with', () => {
    const v = car(carById('wrenfield-wisp'), flat, 22, { assists: { autoClutch: false, autoGears: false } }), s = v.state; v.controls.throttle = 0.3; const g = s.gear; v.controls.gearSelect = g + 2; run(v, 0.4); expect(s.gear).toBe(g); v.controls.clutch = 1; run(v, 0.6); expect(s.gear).toBe(g + 2);
  });
  it('over-rev protection refuses a downshift that would burst the engine', () => { const v = car(carById('brannock-bulwark-gt'), flat, 70, { assists: { autoGears: false } }), g = v.state.gear; for (let k = 0; k < 4; k++) { v.controls.shiftDown = true; run(v, 0.15); } expect(v.state.gear).toBeGreaterThanOrEqual(g - 1); expect(v.state.rpm).toBeLessThan(v.spec.engine.limiter * 1.06); });
  it('ABS keeps the wheels turning, without it they lock', () => {
    const lock = (abs: 'off' | 'on' | 'factory') => { const v = car(carById('tamarin-kite'), flat, 30, { assists: { abs } }); let n = 0; run(v, 1.5, () => { v.controls.brake = 1; if (v.state.wheels[0].omega < 5) n++; }); return n / 750; }; expect(lock('off')).toBeGreaterThan(0.6); expect(lock('factory')).toBeLessThan(0.02); expect(lock('on')).toBe(0);
  });
  it('traction control limits wheelspin, handbrake locks the rear', () => {
    const spin = (tc: 'off' | 'factory' | 'on') => { const v = car(carById('vespera-tramontane'), flat, 6, { assists: { tc } }); let m = 0; run(v, 2, t => { v.controls.throttle = 1; if (t > 0.3) m = Math.max(m, v.state.wheels[2].omega * v.spec.tyres.rear.radius - v.state.speed); }); return m; }; const off = spin('off'), fac = spin('factory'), on = spin('on'); expect(off).toBeGreaterThan(5); expect(fac).toBeLessThan(off * 0.5); expect(on).toBeLessThan(2.6);
    const v = car(carById('tamarin-kite'), flat, 20); v.controls.handbrake = 1; run(v, 0.5); expect(v.state.wheels[2].omega).toBeLessThan(3); expect(v.state.wheels[0].omega).toBeGreaterThan(30);
  });
  it('stability control catches a slide that otherwise ends in a spin', () => {
    const spin = (stability: boolean) => { const v = car(carById('corvane-sabrine'), flat, 24, { assists: { stability, tc: 'off' } }); let b = 0; run(v, 4, t => { v.controls.steer = t < 1 ? 0.12 : 0.05; v.controls.throttle = t > 0.8 ? 1 : 0.3; b = Math.max(b, Math.abs(Math.atan2(bodySide(v), v.state.speed))); }); return b; }; expect(spin(false)).toBeGreaterThan(0.5); expect(spin(true)).toBeLessThan(0.25);
  });
  it('fuel burns, lightens the car, and an empty tank stops the engine', () => {
    const c = carById('meridian-nightjar'), v = car(c, flat, 60, { setup: { fuel: 2 }, assists: { fuelUse: 1 } }), m = v.mass; run(v, 10, () => { v.controls.throttle = v.state.speed < 80 ? 1 : 0; }); const used = 2 - v.state.fuel; expect(used).toBeGreaterThan(0.1); expect(used).toBeLessThan(0.6); expect(m - v.mass).toBeCloseTo(used, 1); v.state.fuel = 0; run(v, 2); expect(v.drivetrain.engineTorque).toBeLessThanOrEqual(0);
  });
  it('damage costs downforce, power and straightness', () => {
    const c = carById('vespera-tramontane-gt'), a = car(c, flat, 60), b = car(c, flat, 60), d = b.state.damage; d.aero = 0.8; d.engine = 0.7; d.suspension = 0.6; d.left = 0.8; for (const v of [a, b]) run(v, 3, () => { v.controls.throttle = 1; }); expect(b.state.downforce).toBeLessThan(a.state.downforce * 0.85); expect(b.state.speed).toBeLessThan(a.state.speed - 2); expect(Math.abs(b.state.pos.z)).toBeGreaterThan(Math.abs(a.state.pos.z) + 0.5);
  });
});

describe('steering feel', () => {
  it('is 4 to 12 N m in fast corners, fades past the limit and has no steps in it', () => {
    for (const c of CARS) {
      const r = radiusRun(c, 80, { rate: 0.05 }), t = r.states.map(s => -s.torque), peak = Math.max(...t); expect(peak, c.id).toBeGreaterThan(4); expect(peak, c.id).toBeLessThan(12);
      if (r.states.length > 8 && c.class !== 'proto' && c.id !== 'oriole-or12') expect(t[t.length - 1], c.id).toBeLessThan(peak);
      const v = car(c, flat, 35); let last = 0, jump = 0; run(v, 4, k => { v.controls.steer = 0.06 * Math.sin(k * 3); v.controls.throttle = 0.3; if (k > 0.1) jump = Math.max(jump, Math.abs(v.state.steerTorque - last)); last = v.state.steerTorque; }); expect(jump, c.id).toBeLessThan(0.25);
    }
  });
});

describe('robustness', () => {
  const tr = new TrackModel(testOval());
  it('two identical runs end in exactly the same state', () => {
    const go = () => { const v = new Vehicle(carById('brannock-bulwark-gt'), defaultSetup(carById('brannock-bulwark-gt')), aids({ tyreWear: 1, fuelUse: 1 })), o = { pos: v3(), quat: quat(), s: 0, lat: 0 }, r = new Rng(9); tr.gridSlot(3, o); v.place(tr, o.pos, o.quat); for (let i = 0; i < 10000; i++) { if (i % 40 === 0) { v.controls.throttle = r.next(); v.controls.steer = r.range(-0.2, 0.2); v.controls.brake = r.next() < 0.2 ? r.next() : 0; } v.step(PHYS_DT, tr, env); } return JSON.stringify(v.state); };
    expect(go()).toBe(go());
  });
  it.each(CARS.map(c => [c.id, c] as const))('%s survives random driving over road, kerbs and grass', (id, c) => {
    const v = new Vehicle(c, defaultSetup(c), aids({ abs: 'off', tc: 'off', tyreWear: 3, fuelUse: 1 })), o = { pos: v3(), quat: quat(), s: 0, lat: 0 }, r = new Rng(id), s = v.state; tr.gridSlot(0, o); v.place(tr, o.pos, o.quat); let vmax = 0, bad = 0, jumps = 0;
    for (let i = 0; i < 30000; i++) {
      if (i % 60 === 0) { v.controls.throttle = r.next() < 0.7 ? r.next() * 1.4 : 0; v.controls.steer = r.range(-1.2, 1.2) * (r.next() < 0.6 ? 0.15 : 1); v.controls.brake = r.next() < 0.25 ? r.next() : 0; v.controls.handbrake = r.next() < 0.05 ? 1 : 0; v.controls.shiftUp = r.next() < 0.05; v.controls.shiftDown = r.next() < 0.05; }
      if (i % 2500 === 2499) { jumps++; v.applyImpulse(s.pos.x + r.range(-2, 2), s.pos.y + r.range(-0.3, 0.5), s.pos.z + r.range(-1, 1), r.gauss() * 4000, r.next() * 5000, r.gauss() * 4000); }
      if (Math.abs(s.lat) > 60) { tr.poseAt(s.s, 0, o); v.place(tr, o.pos, o.quat, r.range(0, 60)); }
      v.step(PHYS_DT, tr, env); vmax = Math.max(vmax, Math.hypot(s.vel.x, s.vel.y, s.vel.z)); if (i % 50 === 0 && !finite(v)) bad++;
    }
    expect(bad).toBe(0); expect(v.faults).toBe(0); expect(vmax).toBeLessThan(110); expect(jumps).toBe(12); expect(s.pos.y).toBeGreaterThan(tr.groundHeight(s.pos.x, s.pos.z) - 0.3);
  });
  it('shrugs off nonsense input', () => { const v = car(carById('linnet-fj4'), flat, 20); v.controls.steer = NaN; v.controls.throttle = NaN; run(v, 0.5); v.controls.steer = 5; v.controls.throttle = 9; v.controls.brake = -3; run(v, 0.5); expect(finite(v)).toBe(true); expect(v.faults).toBe(0); });
});

describe('drivable', () => {
  const tr = new TrackModel(testOval());
  it.each(CARS.map(c => [c.id, c] as const))('%s laps the oval cleanly behind a plain driver', (_id, c) => {
    const v = new Vehicle(c, defaultSetup(c), aids()), d = new PathDriver(v, 0.7), o = { pos: v3(), quat: quat(), s: 0, lat: 0 }; tr.gridSlot(0, o); v.place(tr, o.pos, o.quat); let i = 0; for (; i < 75000 && d.laps < 2; i++) { if (i % 5 === 0) d.drive(v, tr, 0.01); if (i === 3000) d.worst = 0; v.step(PHYS_DT, tr, env); }
    expect(d.laps).toBe(2); expect(d.worst).toBeLessThan(4); expect(d.bestLap).toBeLessThan(62); expect(d.bestLap).toBeGreaterThan(25);
  });
});
