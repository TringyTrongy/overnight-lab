import { Snap, type CarState } from './types';
import { slerp, lerp, TAU, type Quat } from './math';
const P = Snap;
export const makeSnapshot = () => new Float32Array(P.SIZE);
export function writeSnapshot(c: CarState, o: Float32Array, at = 0): void {
  o[at] = c.pos.x; o[at + 1] = c.pos.y; o[at + 2] = c.pos.z;
  o[at + 3] = c.quat.x; o[at + 4] = c.quat.y; o[at + 5] = c.quat.z; o[at + 6] = c.quat.w;
  o[at + 7] = c.vel.x; o[at + 8] = c.vel.y; o[at + 9] = c.vel.z;
  o[at + P.RPM] = c.rpm; o[at + P.GEAR] = c.gear; o[at + P.THROTTLE] = c.throttle; o[at + P.BRAKE] = c.brake; o[at + P.STEER] = c.steer;
  o[at + P.S] = c.s; o[at + P.LAT] = c.lat; o[at + P.BOOST] = c.boost; o[at + P.LIMITER] = c.limiter ? 1 : 0;
  const d = c.damage; o[at + P.DAMAGE] = Math.max(d.front, d.rear, d.left, d.right);
  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i], k = at + P.WHEELS + i * P.WHEEL_STRIDE;
    o[k] = w.travel; o[k + 1] = w.spin % (TAU * 64); o[k + 2] = w.steer; o[k + 3] = w.slip; o[k + 4] = w.slideSpeed; o[k + 5] = w.load; o[k + 6] = w.contact ? w.surface : -1; o[k + 7] = w.omega;
  }
}
const qa: Quat = { x: 0, y: 0, z: 0, w: 1 }, qb: Quat = { x: 0, y: 0, z: 0, w: 1 }, qo: Quat = { x: 0, y: 0, z: 0, w: 1 };
/** o = a..b at t. `loop` is the track length, so S wraps the short way. */
export function lerpSnapshot(a: Float32Array, b: Float32Array, t: number, o: Float32Array, loop = 0, ai = 0, bi = 0, oi = 0): void {
  for (let k = 0; k < P.SIZE; k++) o[oi + k] = lerp(a[ai + k], b[bi + k], t);
  qa.x = a[ai + 3]; qa.y = a[ai + 4]; qa.z = a[ai + 5]; qa.w = a[ai + 6]; qb.x = b[bi + 3]; qb.y = b[bi + 4]; qb.z = b[bi + 5]; qb.w = b[bi + 6];
  slerp(qa, qb, t, qo); o[oi + 3] = qo.x; o[oi + 4] = qo.y; o[oi + 5] = qo.z; o[oi + 6] = qo.w;
  o[oi + P.GEAR] = t < 0.5 ? a[ai + P.GEAR] : b[bi + P.GEAR];
  if (loop > 0) { let d = b[bi + P.S] - a[ai + P.S]; if (d > loop / 2) d -= loop; else if (d < -loop / 2) d += loop; o[oi + P.S] = (((a[ai + P.S] + d * t) % loop) + loop) % loop; }
  for (let i = 0; i < 4; i++) {
    const k = P.WHEELS + i * P.WHEEL_STRIDE, m = TAU * 64; let d = b[bi + k + 1] - a[ai + k + 1]; if (d > m / 2) d -= m; else if (d < -m / 2) d += m;
    o[oi + k + 1] = a[ai + k + 1] + d * t; o[oi + k + 6] = t < 0.5 ? a[ai + k + 6] : b[bi + k + 6];
  }
}
