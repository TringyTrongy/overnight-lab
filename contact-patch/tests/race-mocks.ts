// Stand-ins for the physics and the AI: a kinematic car that obeys controls, and a driver that follows a lane at a set speed.
import { clamp, loopDelta, mod, quatFromForwardUp, type Quat, type V3 } from '../src/core/math';
import { defaultAssists, makeControls, PHYS_DT, type Assists, type CarSetup, type CarSpec, type CarState, type CompoundId, type Environment, type GridEntry, type RaceConfig, type SimEvent, type WheelState } from '../src/core/types';
import { WeatherModel } from '../src/physics/weather';
import { RaceSession, type AiLike, type AiRequest, type SessionDeps, type SessionOptions, type VehicleLike, type WorldLike } from '../src/race/session';
import { TrackModel } from '../src/track/model';
import { testOval } from './fixtures';

const wheel = (): WheelState => ({ travel: 0, travelVel: 0, omega: 0, spin: 0, steer: 0, camber: 0, load: 3000, fx: 0, fy: 0, mz: 0, slipRatio: 0, slipAngle: 0, slip: 0, slideSpeed: 0, tempIn: 80, tempMid: 80, tempOut: 80, tempCore: 80, pressure: 180, wear: 0, brakeTemp: 300, contact: true, surface: 0, cx: 0, cy: 0, cz: 0 });
export const mockSpec = (over: Partial<CarSpec> = {}): CarSpec => ({ id: 'mock', name: 'Mock', maker: 'Mock', class: 'gt', blurb: '', year: 2026, price: 0, mass: 1300, wheelbase: 2.7, frontWeight: 0.48, trackFront: 1.65, trackRear: 1.65, steerLock: 0.5, fuelCapacity: 100, halfExtents: { x: 2.3, y: 0.6, z: 0.95 }, tyres: { compounds: ['soft', 'medium', 'hard', 'wet'] }, engine: { kind: 'ice' }, body: { defaultPaint: '#888' }, ...over }) as unknown as CarSpec;
export class MockVehicle implements VehicleLike {
  readonly spec: CarSpec; readonly setup: CarSetup; assists: Assists; readonly controls = makeControls(); readonly state: CarState; hint = -1; yaw = { x: 1, z: 0 };
  /** When set, the car slides along s at exactly this speed whatever the controls say. */
  rail: number | null = null; wearRate = 0; fuelRate = 0; fits: CompoundId[] = [];
  constructor(spec: CarSpec, setup: CarSetup, assists: Assists) {
    this.spec = spec; this.setup = setup; this.assists = assists; const v = () => ({ x: 0, y: 0, z: 0 });
    this.state = { pos: v(), quat: { x: 0, y: 0, z: 0, w: 1 }, vel: v(), angVel: v(), wheels: [wheel(), wheel(), wheel(), wheel()], speed: 0, gLong: 0, gLat: 0, gVert: 1, rpm: 0, gear: 1, shifting: false, limiter: false, throttle: 0, brake: 0, clutch: 0, steer: 0, handbrake: 0, absActive: false, tcActive: false, scActive: false, fuel: setup.fuel, boost: 0, damage: { front: 0, rear: 0, left: 0, right: 0, aero: 0, engine: 0, suspension: 0 }, steerTorque: 0, s: 0, lat: 0, downforce: 0, drag: 0, draft: 0 };
  }
  place(track: TrackModel, pos: V3, q: Quat, speed = 0): void {
    const st = this.state; Object.assign(st.pos, pos); Object.assign(st.quat, q); const x = 1 - 2 * (q.y * q.y + q.z * q.z), z = 2 * (q.x * q.z - q.w * q.y), l = Math.hypot(x, z); this.yaw.x = x / l; this.yaw.z = z / l; st.speed = speed; st.vel.x = this.yaw.x * speed; st.vel.z = this.yaw.z * speed; this.hint = track.project(pos.x, pos.z, -1, st);
  }
  step(dt: number, t: TrackModel, wet: number): void {
    const st = this.state, c = this.controls; Object.assign(st, { throttle: c.throttle, brake: c.brake, steer: c.steer });
    if (this.rail !== null) { st.s = mod(st.s + this.rail * dt, t.length); const k = t.index(st.s); st.speed = Math.abs(this.rail); st.vel.x = t.tx[k] * this.rail; st.vel.z = t.tz[k] * this.rail; this.yaw.x = t.tx[k]; this.yaw.z = t.tz[k]; quatFromForwardUp(t.tx[k], 0, t.tz[k], 0, 1, 0, st.quat); return; }
    const a = (c.clutch > 0.5 || st.fuel <= 0 ? 0 : c.throttle * Math.max(0, 9 - st.speed * 0.11)) - 0.15 - 0.0009 * st.speed * st.speed; let v = st.speed + a * dt; const b = (c.brake * 13 + c.handbrake * 5) * (1 - 0.3 * wet) * dt; v = v > 0 ? Math.max(0, v - b) : Math.min(0, v + b); if (c.throttle < 0.02 && v < 0.02) v = 0; st.speed = v;
    const yr = clamp((v * Math.tan(c.steer * this.spec.steerLock)) / this.spec.wheelbase, -14 / Math.max(1, v), 14 / Math.max(1, v)) * dt, { x, z } = this.yaw, cs = Math.cos(yr), sn = Math.sin(yr); this.yaw.x = x * cs - z * sn; this.yaw.z = z * cs + x * sn; // turning right: x towards z
    st.vel.x = this.yaw.x * v; st.vel.z = this.yaw.z * v; st.pos.x += st.vel.x * dt; st.pos.z += st.vel.z * dt; quatFromForwardUp(this.yaw.x, 0, this.yaw.z, 0, 1, 0, st.quat); this.hint = t.project(st.pos.x, st.pos.z, this.hint, st);
    const d = v * dt; st.fuel = Math.max(0, st.fuel - this.fuelRate * d); for (const w of st.wheels) w.wear = Math.min(1, w.wear + this.wearRate * d);
  }
  service(o: { fuel?: number; compound?: CompoundId }): void { if (o.fuel !== undefined) this.state.fuel = o.fuel; if (!o.compound) return; this.fits.push(o.compound); for (const w of this.state.wheels) w.wear = 0; }
}
export class MockWorld implements WorldLike {
  readonly vehicles: MockVehicle[] = []; env: Environment; readonly events: SimEvent[] = []; time = 0; n = 0; readonly weather: WeatherModel; readonly track: TrackModel; removed = new Set<number>();
  constructor(t: TrackModel, env: Environment, c: RaceConfig) { this.track = t; this.env = env; this.weather = new WeatherModel(env, { weather: c.weather, timeScale: c.timeScale, seed: c.seed }); }
  add(v: VehicleLike): number { this.vehicles.push(v as MockVehicle); return this.vehicles.length - 1; }
  step(): void { if (this.n++ % 20 === 0) this.weather.step(PHYS_DT * 20, 0); for (let i = 0; i < this.vehicles.length; i++) if (!this.removed.has(i)) this.vehicles[i].step(PHYS_DT, this.track, this.env.wetness); this.time += PHYS_DT; }
  remove(i: number): void { this.removed.add(i); }
}
/** Follows a constant offset from the centreline at a constant speed. */
export class MockDriver implements AiLike {
  readonly t: TrackModel; readonly v: number; lat: number; private p = { x: 0, y: 0, z: 0 };
  constructor(o: AiRequest, v: number) { this.t = o.track; this.v = v; this.lat = (o.index % 3) * 2.4 - 2.4; }
  drive(self: VehicleLike): void {
    const st = self.state, c = self.controls, y = (self as MockVehicle).yaw, look = Math.max(6, st.speed * 0.6); this.t.pointAt(st.s + look, this.lat, this.p); const dx = this.p.x - st.pos.x, dz = this.p.z - st.pos.z, right = dz * y.x - dx * y.z;
    c.steer = clamp(Math.atan((self.spec.wheelbase * 2 * right) / (dx * dx + dz * dz)) / self.spec.steerLock, -1, 1); const e = this.v - st.speed; c.throttle = clamp(0.3 + e * 0.5, 0, 1); c.brake = clamp(-e * 0.3 - 0.2, 0, 1); c.clutch = 0; c.handbrake = 0;
  }
}
export const setupOf = (fuel = 60, compound: CompoundId = 'medium'): CarSetup => ({ compound, fuel }) as CarSetup;
export const ai = (i: number, over: Partial<GridEntry> = {}): GridEntry => ({ name: `Driver Number${String.fromCharCode(65 + i)}`, carId: 'mock', number: i + 1, ai: { skill: 0.8, aggression: 0.5, seed: 100 + i }, setup: setupOf(), ...over });
export const human = (over: Partial<GridEntry> = {}): GridEntry => ({ name: 'Player One', carId: 'mock', number: 77, ai: null, setup: setupOf(), ...over });
export const config = (over: Partial<RaceConfig> = {}): RaceConfig => ({ kind: 'race', track: 'test-oval', laps: 3, entries: [ai(0), ai(1)], env: { wetness: 0, rain: 0 }, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: false, flags: true }, assists: defaultAssists(), timeScale: 1, seed: 42, ...over });
let oval: TrackModel | null = null;
export const track = (): TrackModel => (oval ??= new TrackModel(testOval(), { terrain: false }));
export function session(c: RaceConfig, o: { speeds?: (i: number) => number; spec?: CarSpec; opts?: SessionOptions; vehicle?: (v: MockVehicle) => void; deps?: Partial<SessionDeps> } = {}): RaceSession {
  return new RaceSession(c, { track: track(), car: () => o.spec ?? mockSpec(), setup: () => setupOf(), createWorld: (t, e, k) => new MockWorld(t, e, k), createVehicle: (s, u, a) => { const v = new MockVehicle(s, u, a); o.vehicle?.(v); return v; }, createAi: r => new MockDriver(r, o.speeds?.(r.index) ?? 28), ...o.deps }, o.opts);
}
export function run(s: RaceSession, seconds: number, until?: (s: RaceSession) => boolean, log: SimEvent[] = []): SimEvent[] { const n = Math.round(seconds / PHYS_DT); for (let i = 0; i < n; i++) { s.step(); if (i % 8 === 0) log.push(...s.drainEvents()); if (until?.(s)) break; } log.push(...s.drainEvents()); return log; }
export const car = (s: RaceSession, i: number) => s.entries[i].vehicle as MockVehicle;
export const of = <T extends SimEvent['type']>(log: SimEvent[], type: T) => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
/** Puts a mock car somewhere, facing along the road. */
export function put(s: RaceSession, i: number, at: number, lat = 0, speed = 0, tell = true): void { const p = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 } }, v = car(s, i); s.track.poseAt(at, lat, p); v.place(s.track, p.pos, p.quat, speed); if (tell) s.timing.teleport(i, v.state.s); }
export { loopDelta, mod };
