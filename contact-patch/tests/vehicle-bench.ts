// Test benches for one car: a flat (or tilted) pad, straight-line runs, a skidpad and a simple driver for circuits. Shared by the tests and tools/drive-*.mjs.
import { clamp, G, loopDelta, v3, quat } from '../src/core/math';
import { defaultAssists, defaultEnvironment, PHYS_DT, type Assists, type CarSetup, type CarSpec, type Environment, type GroundSample } from '../src/core/types';
import { defaultSetup } from '../src/cars';
import type { TrackModel } from '../src/track/model';
import { Vehicle } from '../src/physics/vehicle';

/** Endless plane through the origin, tilted by slopes along X and Z, with an optional bump function. */
export function pad(o: { gx?: number; gz?: number; grip?: number; bump?: (x: number, z: number) => number } = {}): TrackModel {
  const gx = o.gx ?? 0, gz = o.gz ?? 0, l = Math.hypot(gx, 1, gz), nx = -gx / l, ny = 1 / l, nz = -gz / l;
  return {
    length: 1e9, sample(x: number, z: number, _h: number, g: GroundSample) { g.height = gx * x + gz * z + (o.bump ? o.bump(x, z) : 0); g.nx = nx; g.ny = ny; g.nz = nz; g.surface = 0; g.grip = o.grip ?? 1; g.drag = 0.012; g.s = x; g.lat = z; return 0; },
    project(x: number, z: number, _h: number, r: { s: number; lat: number }) { r.s = x; r.lat = z; return 0; },
  } as unknown as TrackModel;
}
export const calm = (): Environment => ({ ...defaultEnvironment(), windX: 0, windZ: 0 });
export const aids = (o: Partial<Assists> = {}): Assists => ({ ...defaultAssists(), tyreWear: 0, fuelUse: 0, ...o });
export function car(spec: CarSpec, track: TrackModel, speed = 0, o: { setup?: Partial<CarSetup>; assists?: Partial<Assists> } = {}): Vehicle {
  const v = new Vehicle(spec, { ...defaultSetup(spec), ...o.setup }, aids(o.assists)); v.place(track, v3(0, 0, 0), quat(), speed); return v;
}
export const kmh = (v: Vehicle) => v.state.speed * 3.6;
/** Keeps the car pointing along +X. */
const straight = (v: Vehicle) => { const s = v.state, dz = s.vel.z, yaw = -Math.atan2(2 * (s.quat.x * s.quat.z - s.quat.w * s.quat.y), 1 - 2 * (s.quat.y ** 2 + s.quat.z ** 2)); v.controls.steer = clamp((yaw * 1.2 - dz * 0.02 - s.pos.z * 0.005 + s.angVel.y * 0.12) / v.spec.steerLock, -1, 1); };

export interface Sprint { t100: number; t200: number; quarter: number; top: number; topGear: number; topRpm: number }
export function sprint(spec: CarSpec, o: { setup?: Partial<CarSetup>; assists?: Partial<Assists>; seconds?: number } = {}): Sprint {
  const tr = pad(), env = calm(), v = car(spec, tr, 0, { ...o, assists: { tc: 'on', ...o.assists } }), r: Sprint = { t100: NaN, t200: NaN, quarter: NaN, top: 0, topGear: 0, topRpm: 0 }, n = (o.seconds ?? 75) / PHYS_DT;
  for (let i = 0; i < n; i++) { v.controls.throttle = 1; straight(v); v.step(PHYS_DT, tr, env); const k = kmh(v), t = (i + 1) * PHYS_DT; if (k >= 100 && !(r.t100 >= 0)) r.t100 = t; if (k >= 200 && !(r.t200 >= 0)) r.t200 = t; if (v.state.pos.x >= 402.3 && !(r.quarter >= 0)) r.quarter = t; if (k > r.top) { r.top = k; r.topGear = v.state.gear; r.topRpm = v.state.rpm; } }
  return r;
}
/** Metres from `from` km/h to standstill. pedal 1 with ABS on, or a pedal force. */
export function braking(spec: CarSpec, from = 100, o: { setup?: Partial<CarSetup>; assists?: Partial<Assists>; pedal?: number } = {}): number {
  const tr = pad(), env = calm(), v = car(spec, tr, from / 3.6, { ...o, assists: { abs: 'on', ...o.assists } }); const x0 = v.state.pos.x;
  for (let i = 0; i < 15 / PHYS_DT && v.state.speed > 0.1; i++) { v.controls.brake = o.pedal ?? 1; straight(v); v.step(PHYS_DT, tr, env); } return v.state.pos.x - x0;
}
/** One steady state on a circle: path lateral g, road-wheel angle and slip angles (rad), wheel loads (N), steering torque (N m). */
export interface Steady { ay: number; steer: number; slipF: number; slipR: number; roll: number; loads: number[]; torque: number; radius: number }
/**
 * Constant-radius test (ISO 4138): a right-hand circle of radius R, speed rising slowly until the car leaves the line.
 * Returns the steady states on the way and the highest lateral g held for half a second.
 */
export function radiusRun(spec: CarSpec, R: number, o: { setup?: Partial<CarSetup>; assists?: Partial<Assists>; from?: number; rate?: number } = {}): { states: Steady[]; max: number } {
  let speed = Math.sqrt((o.from ?? 0.25) * G * R); const tr = pad(), env = calm(), v = car(spec, tr, speed, { ...o, assists: { tc: 'on', ...o.assists } }), s = v.state, states: Steady[] = [], base = spec.wheelbase / R;
  let int = 0, thr = 0.1, max = 0, n = 0; const m: Steady = { ay: 0, steer: 0, slipF: 0, slipR: 0, roll: 0, loads: [0, 0, 0, 0], torque: 0, radius: 0 };
  const clear = () => { n = 0; m.ay = m.steer = m.slipF = m.slipR = m.roll = m.torque = m.radius = 0; m.loads = [0, 0, 0, 0]; };
  for (let i = 0; i < 120 / PHYS_DT; i++) {
    const t = i * PHYS_DT, dx = s.pos.x, dz = s.pos.z - R, d = Math.hypot(dx, dz), out = d - R, vt = Math.hypot(s.vel.x, s.vel.z), vr = (s.vel.x * dx + s.vel.z * dz) / d, yaw = -s.angVel.y, be = Math.atan2(bodySide(v), s.speed);
    if (t > 4) speed += ((o.rate ?? (spec.class === 'proto' || spec.class === 'formula' ? 0.04 : 0.02)) * G * R * PHYS_DT) / (2 * speed); // lateral g rises at a steady rate
    const kv = Math.min(1, (20 / vt) ** 2); int = clamp(int + (out * 0.012 + vr * 0.05) * kv * PHYS_DT, -0.5, 0.5); // the faster, the more a degree of steering does
    v.controls.steer = clamp(((base + int) * Math.min(1, t / 0.6) + (out * 0.02 + vr * 0.05) * kv - 0.16 * (yaw - vt / R) * Math.min(1, t) + (be < -0.14 ? 0.9 * (be + 0.14) : 0)) / spec.steerLock, -1, 1);
    thr = clamp(thr + ((speed - vt) * 0.9 - s.gLong * 0.8) * PHYS_DT, 0, 1); v.controls.throttle = clamp(thr + (speed - vt) * 0.25, 0, 1); v.step(PHYS_DT, tr, env);
    if (t > 4 && (Math.abs(out) > 3 || vt < speed - 1.5)) break;
    if (t > 3) {
      n++; m.ay += (s.vel.x ** 2 + s.vel.z ** 2) / d / G; m.steer += v.controls.steer * spec.steerLock; m.slipF += (s.wheels[0].slipAngle + s.wheels[1].slipAngle) / 2; m.slipR += (s.wheels[2].slipAngle + s.wheels[3].slipAngle) / 2; m.roll += rollAngle(v); m.torque += s.steerTorque; m.radius += d; for (let k = 0; k < 4; k++) m.loads[k] += s.wheels[k].load;
      if (n === 250) { const r: Steady = { ay: m.ay / n, steer: m.steer / n, slipF: m.slipF / n, slipR: m.slipR / n, roll: m.roll / n, torque: m.torque / n, radius: m.radius / n, loads: m.loads.map(q => q / n) }; states.push(r); max = Math.max(max, r.ay); clear(); }
    }
  }
  return { states, max };
}
/** Understeer gradient in degrees per g between two lateral accelerations: slope of front minus rear slip angle. Positive = understeer. */
export function understeer(st: Steady[], a0 = 0.3, a1 = 0.6): number {
  let n = 0, sx = 0, sy = 0, xx = 0, xy = 0; for (const s of st) if (s.ay >= a0 && s.ay <= a1) { const y = (Math.abs(s.slipF) - Math.abs(s.slipR)) * 57.29578; n++; sx += s.ay; sy += y; xx += s.ay * s.ay; xy += s.ay * y; }
  return (n * xy - sx * sy) / (n * xx - sx * sx);
}
export const bodySide = (v: Vehicle) => { const q = v.state.quat, V = v.state.vel; return V.x * 2 * (q.x * q.z + q.w * q.y) + V.y * 2 * (q.y * q.z - q.w * q.x) + V.z * (1 - 2 * (q.x * q.x + q.y * q.y)); };
/** Roll toward the right, rad. */
export const rollAngle = (v: Vehicle) => { const q = v.state.quat; return -Math.asin(clamp(2 * (q.y * q.z - q.w * q.x), -1, 1)); };
/** A plain driver that follows the middle of the road: looks ahead, steers at a point, brakes for the corner it can see. `pace` = share of the car's grip. */
export class PathDriver {
  grip: number; private i = 0;
  worst = 0; laps = 0; private lastS = -1; lapTime = 0; bestLap = Infinity; private wasIn = true; pace: number; line: (s: number) => number;
  constructor(v: Vehicle, pace = 0.8, line: (s: number) => number = () => 0) { this.pace = pace; this.line = line; this.grip = Math.min(v.tyres[0].spec.pDy1, v.tyres[2].spec.pDy1) * pace; }
  private readonly o = { s: 0, lat: 0 }; private readonly p = v3();
  drive(v: Vehicle, tr: TrackModel, dt: number): void {
    const s = v.state, c = v.controls, sp = Math.max(2, s.speed), k0 = 0.5 * 1.2 * v.spec.aero.area * (v.phys.clFront + v.phys.clRear) / v.mass; this.worst = Math.max(this.worst, Math.abs(s.lat - this.line(s.s)));
    const ahead = 5 + 0.42 * sp; tr.pointAt(s.s + ahead, this.line(s.s + ahead), this.p); const dx = this.p.x - s.pos.x, dz = this.p.z - s.pos.z, q = s.quat;
    const f = dx * (1 - 2 * (q.y * q.y + q.z * q.z)) + dz * 2 * (q.x * q.z - q.w * q.y), r = dx * 2 * (q.x * q.z + q.w * q.y) + dz * (1 - 2 * (q.x * q.x + q.y * q.y));
    const kap = (2 * r) / (f * f + r * r); // right positive
    const beta = Math.atan2(bodySide(v), sp), want = Math.atan(v.spec.wheelbase * kap) + 0.0022 * sp * sp * kap + (Math.abs(beta) > 0.13 ? 0.9 * (beta - 0.13 * Math.sign(beta)) : 0) + 0.1 * (sp * kap + s.angVel.y);
    c.steer += clamp(clamp(want / v.spec.steerLock, -1, 1) - c.steer, -4 * dt, 4 * dt);
    if (this.i++ % 10 === 0) { // speed target from the curvature ahead
      // The road must be able to push the car round: v^2 k = mu (g + v^2 (crest + downforce))
      let vt = 200; const mu = this.grip, g = G * mu; for (let d = 0; d < 260; d += 6) { const at = s.s + d, k = Math.abs(tr.interp(tr.curvature, at)), crest = (tr.interp(tr.grade, at + 7) - tr.interp(tr.grade, at - 7)) / 14, denom = k - mu * (k0 + crest); const vc = denom > 1e-4 ? Math.sqrt(g / denom) : 200; vt = Math.min(vt, Math.sqrt(vc * vc + 2 * 0.55 * g * Math.max(0, d - 4))); } this.target = vt;
    }
    const e = this.target - s.speed; c.throttle = clamp(e * 0.35 + 0.1, 0, 1); c.brake = clamp(-e * 0.18 - 0.05, 0, 0.8); if (Math.abs(beta) > 0.12) c.throttle *= 0.5;
    this.lapTime += dt; if (this.lastS >= 0 && loopDelta(this.lastS, s.s, tr.length) > 0 && s.s < this.lastS - tr.length / 2) { if (this.laps > 0) this.bestLap = Math.min(this.bestLap, this.lapTime); this.laps++; this.lapTime = 0; } this.lastS = s.s;
  }
  target = 0;
}
