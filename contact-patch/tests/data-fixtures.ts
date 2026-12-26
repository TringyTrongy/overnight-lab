// A made-up but believable drive for data tests: speed follows the corners, the body moves on its springs, wheels slip a little.
import { G, clamp, lerp, mod, quat, quatFromForwardUp, v3, TAU } from '../src/core/math';
import { Rng, noise2 } from '../src/core/rng';
import { writeSnapshot } from '../src/core/snapshot';
import type { CarState, TrackDef, WheelState } from '../src/core/types';
import type { TrackModel } from '../src/track/model';
import { testOval } from './fixtures';

/** About 5.4 km with tight and fast corners. */
export function longTrack(id = 'test-long'): TrackDef {
  const pts: TrackDef['points'] = [], N = 34; for (let i = 0; i < N; i++) { const a = (i / N) * TAU, r = 640 + 150 * Math.sin(3 * a) + 90 * Math.sin(7 * a + 1); pts.push({ x: r * Math.cos(a) * 1.25, z: -r * Math.sin(a), y: 14 * Math.sin(2 * a), wl: 6, wr: 6, bank: 1.5 * Math.sin(5 * a) }); }
  return testOval({ id, name: 'Test Long', points: pts, startU: 0.5, sectors: [11, 22], pit: undefined });
}
export function makeCarState(): CarState {
  const w = (): WheelState => ({ travel: 0, travelVel: 0, omega: 0, spin: 0, steer: 0, camber: 0, load: 3200, fx: 0, fy: 0, mz: 0, slipRatio: 0, slipAngle: 0, slip: 0, slideSpeed: 0, tempIn: 80, tempMid: 80, tempOut: 80, tempCore: 80, pressure: 180, wear: 0, brakeTemp: 200, contact: true, surface: 0, cx: 0, cy: 0, cz: 0 });
  return { pos: v3(), quat: quat(), vel: v3(), angVel: v3(), wheels: [w(), w(), w(), w()], speed: 0, gLong: 0, gLat: 0, gVert: 1, rpm: 1000, gear: 1, shifting: false, limiter: false, throttle: 0, brake: 0, clutch: 0, steer: 0, handbrake: 0, absActive: false, tcActive: false, scActive: false, fuel: 40, boost: 0, damage: { front: 0, rear: 0, left: 0, right: 0, aero: 0, engine: 0, suspension: 0 }, steerTorque: 0, s: 0, lat: 0, downforce: 0, drag: 0, draft: 0 };
}
export class FakeDriver {
  car = makeCarState(); t = 0; dist: number; private v: Float64Array; private seed: number; private pace: number;
  readonly track: TrackModel; private yawNoise = 0; private rng: Rng; slideAt = -1; private acc = 0;
  constructor(track: TrackModel, o: { seed?: number; pace?: number; start?: number; mu?: number; top?: number } = {}) {
    this.track = track; this.seed = o.seed ?? 1; this.pace = o.pace ?? 1; this.dist = o.start ?? -12; this.rng = new Rng(this.seed); const n = track.n, ds = track.ds, v = (this.v = new Float64Array(n)), mu = (o.mu ?? 1.6) * G, top = o.top ?? 78;
    for (let i = 0; i < n; i++) { let k = 0; for (let q = -6; q <= 6; q++) k += track.curvature[mod(i + q, n)] / 13; v[i] = Math.min(top, Math.sqrt(mu / Math.max(1e-5, Math.abs(k)))) * this.pace; }
    for (let r = 0; r < 2; r++) { for (let i = n - 1; i >= 0; i--) { const b = v[(i + 1) % n]; v[i] = Math.min(v[i], Math.sqrt(b * b + 2 * 13 * ds)); } for (let i = 0; i < n; i++) { const b = v[mod(i - 1, n)]; v[i] = Math.min(v[i], Math.sqrt(b * b + 2 * (8 * (1 - b / 95)) * ds)); } }
    this.step(0);
  }
  step(dt: number): void {
    const T = this.track, c = this.car, L = T.length; let s = mod(this.dist, L); const v0 = Math.max(4, T.interp(this.v, s)); this.dist += v0 * dt; this.t += dt; s = mod(this.dist, L);
    const v = Math.max(4, T.interp(this.v, s)), a = (this.acc += ((dt > 0 ? (v - v0) / dt : 0) - this.acc) * Math.min(1, dt / 0.12)), k = T.interp(T.curvature, s), sd = this.seed, ang = (s / L) * TAU, lat = 3.2 * noise2((Math.cos(ang) * L) / 570 + sd * 9, (Math.sin(ang) * L) / 570, 3) + 1.2 * noise2(this.t * 0.4, sd, 4), shake = (f: number, q: number) => noise2(this.t * f, q + sd * 7, 11);
    const p = v3(), d = v3(); T.pointAt(s, lat, p); T.dirAt(s, d); this.yawNoise = 0.02 * shake(2, 1) - k * 3 + (this.slideAt >= 0 && Math.abs(s - this.slideAt) < 30 ? 0.6 : 0); const cy = Math.cos(this.yawNoise), sy = Math.sin(this.yawNoise), gl = v * v * k / G;
    const ox = c.pos.x, oz = c.pos.z; c.pos.x = p.x; c.pos.z = p.z; c.pos.y = T.centreHeight(s) - lat * T.interp(T.bank, s) + 0.48 + 0.006 * shake(9, 2); const pitch = T.interp(T.grade, s) + a * 0.0012 + 0.003 * shake(7, 3), roll = 0.012 * gl + 0.003 * shake(6, 4), fx = d.x * cy + d.z * sy, fz = d.z * cy - d.x * sy, bk = T.interp(T.bank, s) + roll;
    quatFromForwardUp(fx, pitch, fz, -pitch * fx - bk * fz, 1, -pitch * fz + bk * fx, c.quat); c.vel.x = dt > 0 ? (p.x - ox) / dt : d.x * v; c.vel.z = dt > 0 ? (p.z - oz) / dt : d.z * v; c.vel.y = T.interp(T.grade, s) * v; c.speed = v * cy;
    c.gLong = a / G; c.gLat = -gl; const g = Math.min(6, 1 + Math.floor(v / 13)); c.gear = g; c.rpm = 2500 + (v / 13 - g + 1) * 4500 + 40 * shake(20, 5); c.throttle = clamp(a > -1 ? 0.35 + a / 6 + 0.05 * shake(5, 6) : 0, 0, 1); c.brake = clamp(-(a + 1.5) / 12, 0, 1); c.steer = clamp(-k * 9 + 0.04 * shake(4, 7), -1, 1); c.s = s; c.lat = lat; c.fuel = 40 - this.dist * 0.0006; c.boost = c.throttle * 0.8;
    for (let w = 0; w < 4; w++) { const W = c.wheels[w]; W.travel = 0.012 * (w < 2 ? -a : a) / 10 + 0.01 * gl * (w % 2 ? 1 : -1) + 0.004 * shake(12, 20 + w); const sr = a < -2 && w < 2 ? 0.05 : a > 3 && w > 1 ? 0.06 : 0.01; W.slip = Math.abs(gl) / 1.7 + sr * 4 + 0.1 * Math.abs(shake(10, 30 + w)); W.slideSpeed = Math.max(0, W.slip - 0.9) * 6; W.omega = (v / 0.33) * (1 + (a < 0 ? -sr : sr) * 0.6) + 0.4 * shake(15, 40 + w); W.spin += W.omega * dt; W.steer = w < 2 ? c.steer * 0.5 : 0; W.load = 3200 + 900 * gl * (w % 2 ? 1 : -1); W.surface = Math.abs(lat) > 3.8 ? 2 : 0; W.tempMid = 80 + 10 * Math.abs(gl); }
  }
  snap(o: Float32Array, at = 0) { writeSnapshot(this.car, o, at); }
}
/** Session time at which the line was crossed between two positions. */
export const crossing = (t0: number, d0: number, t1: number, d1: number, line: number) => lerp(t0, t1, (line - d0) / (d1 - d0));
/** Rotation angle between two snapshot quaternions, degrees. */
export function quatAngle(a: Float32Array, ai: number, b: Float32Array, bi: number): number {
  let d = 0, la = 0, lb = 0; for (let k = 3; k < 7; k++) { d += a[ai + k] * b[bi + k]; la += a[ai + k] ** 2; lb += b[bi + k] ** 2; } const c = Math.min(1, Math.abs(d) / Math.sqrt(la * lb)); return (2 * Math.atan2(Math.sqrt(Math.max(0, 1 - c * c)), c) * 180) / Math.PI;
}
