// A rigid body with the shape of Vehicle for the race world tests: no tyres, just mass, an optional push and an optional hover at ride height.
import { copy3, integrateQuat, rotate, unrotate, type Quat, type V3 } from '../src/core/math';
import { defaultAssists, makeControls, type CarSpec, type CarState, type Environment, type TrackDef, type WheelState } from '../src/core/types';
import { testOval } from './fixtures';
import { makeGroundSample, type TrackModel } from '../src/track/model';
const wheel = (): WheelState => ({ travel: 0, travelVel: 0, omega: 0, spin: 0, steer: 0, camber: 0, load: 0, fx: 0, fy: 0, mz: 0, slipRatio: 0, slipAngle: 0, slip: 0, slideSpeed: 0, tempIn: 80, tempMid: 80, tempOut: 80, tempCore: 80, pressure: 180, wear: 0, brakeTemp: 100, contact: true, surface: 0, cx: 0, cy: 0, cz: 0 });
export const makeState = (): CarState => ({ pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, vel: { x: 0, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 }, wheels: [wheel(), wheel(), wheel(), wheel()], speed: 0, gLong: 0, gLat: 0, gVert: 1, rpm: 0, gear: 1, shifting: false, limiter: false, throttle: 0, brake: 0, clutch: 0, steer: 0, handbrake: 0, absActive: false, tcActive: false, scActive: false, fuel: 0, boost: 0, damage: { front: 0, rear: 0, left: 0, right: 0, aero: 0, engine: 0, suspension: 0 }, steerTorque: 0, s: 0, lat: 0, downforce: 0, drag: 0, draft: 0 });
export const mockSpec = (mass = 1300, over: Partial<CarSpec> = {}): CarSpec => ({ mass, inertia: { x: 480, y: 2000, z: 1850 }, halfExtents: { x: 2.25, y: 0.55, z: 0.95 }, boxCentre: { x: 0.05, y: 0.2, z: 0 }, wheelbase: 2.65, frontWeight: 0.5, cgHeight: 0.46, trackFront: 1.6, trackRear: 1.6, tyres: { front: { width: 0.25 }, rear: { width: 0.28 } }, aero: { area: 2, cd: 0.36 }, ...over }) as unknown as CarSpec;
const g = makeGroundSample(), t = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
export class MockCar {
  readonly spec: CarSpec; readonly state = makeState(); readonly controls = makeControls(); assists = defaultAssists();
  draftDrag = 1; draftFront = 1; draftRear = 1;
  /** hover: held at ride height and upright, as if on wheels. free: nothing at all. */
  mode: 'hover' | 'free'; force: V3 = { x: 0, y: 0, z: 0 }; /** Ground friction of the locked wheels in hover mode, m/s^2. */ brake = 0; yawDamp = 0; private hint = -1; private readonly at = { s: 0, lat: 0 };
  constructor(spec = mockSpec(), mode: 'hover' | 'free' = 'hover') { this.spec = spec; this.mode = mode; }
  get mass() { return this.spec.mass + this.state.fuel; }
  place(track: TrackModel, pos: V3, quat: Quat, speed = 0): void {
    const s = this.state, up = { x: 0, y: this.spec.cgHeight, z: 0 }; Object.assign(s.quat, quat); rotate(quat, up, up); s.pos.x = pos.x + up.x; s.pos.y = pos.y + up.y; s.pos.z = pos.z + up.z;
    s.vel.x = speed; s.vel.y = 0; s.vel.z = 0; rotate(quat, s.vel, s.vel); s.angVel.x = s.angVel.y = s.angVel.z = 0; s.speed = speed; this.hint = -1; const o = { s: 0, lat: 0 }; this.hint = track.project(s.pos.x, s.pos.z, -1, o); s.s = o.s; s.lat = o.lat;
  }
  step(dt: number, track: TrackModel, _env: Environment): void {
    const s = this.state, v = s.vel, w = s.angVel, m = this.mass, I = this.spec.inertia;
    v.x += (this.force.x / m) * dt; v.y += (this.force.y / m) * dt; v.z += (this.force.z / m) * dt;
    if (this.mode === 'hover') { v.y = 0; w.x = 0; w.z = 0; const sp = Math.hypot(v.x, v.z), k = sp > 0 ? Math.max(0, 1 - (this.brake * dt) / sp) : 0; v.x *= k; v.z *= k; w.y *= Math.max(0, 1 - this.yawDamp * dt); if (this.brake > 0) w.y -= Math.sign(w.y) * Math.min(Math.abs(w.y), this.brake * dt * 0.8); }
    else { copy3(b, w); unrotate(s.quat, b, b); const L = { x: I.x * b.x, y: I.y * b.y, z: I.z * b.z }; b.x += ((L.y * b.z - L.z * b.y) / I.x) * dt; b.y += ((L.z * b.x - L.x * b.z) / I.y) * dt; b.z += ((L.x * b.y - L.y * b.x) / I.z) * dt; rotate(s.quat, b, w); }
    s.pos.x += v.x * dt; s.pos.y += v.y * dt; s.pos.z += v.z * dt; integrateQuat(s.quat, w, dt);
    if (this.mode === 'hover') { this.hint = track.sample(s.pos.x, s.pos.z, this.hint, g); s.pos.y = g.height + this.spec.cgHeight; }
    const o = this.at; this.hint = track.project(s.pos.x, s.pos.z, this.hint, o); s.s = o.s; s.lat = o.lat;
    t.x = 1; t.y = 0; t.z = 0; rotate(s.quat, t, t); s.speed = v.x * t.x + v.y * t.y + v.z * t.z;
  }
}
/** Linear momentum, kinetic energy and angular momentum about the world origin of a set of cars. */
export function totals(cars: MockCar[]) {
  const P = { x: 0, y: 0, z: 0 }, H = { x: 0, y: 0, z: 0 }; let E = 0;
  for (const c of cars) {
    const { pos: p, vel: v, angVel: w, quat: q } = c.state, m = c.mass, I = c.spec.inertia, o = { x: 0, y: 0, z: 0 }; unrotate(q, w, o); E += 0.5 * (m * (v.x ** 2 + v.y ** 2 + v.z ** 2) + I.x * o.x ** 2 + I.y * o.y ** 2 + I.z * o.z ** 2);
    o.x *= I.x; o.y *= I.y; o.z *= I.z; rotate(q, o, o); P.x += m * v.x; P.y += m * v.y; P.z += m * v.z; H.x += o.x + m * (p.y * v.z - p.z * v.y); H.y += o.y + m * (p.z * v.x - p.x * v.z); H.z += o.z + m * (p.x * v.y - p.y * v.x);
  }
  return { P, H, E };
}
/** The test oval without hills or banking, so that a level mock car sits flat on it. */
export const flatOval = (over: Partial<TrackDef> = {}): TrackDef => { const d = testOval(over); for (const p of d.points) { p.y = 0; p.bank = 0; } return d; };
