// A plain line follower: drives the player's car home after the flag, plays scripted tests, and stands in when no other driver can be made.
import { clamp, mod, v3 } from '../core/math';
import type { RacingLine } from '../core/types';
import type { AiLike, VehicleLike, WorldLike } from '../race/session';
import type { TrackModel } from '../track/model';

export interface FollowerOptions { track: TrackModel; line: RacingLine; /** Share of the line's speed, 0.5 to 1. */ pace: number }
export class Follower implements AiLike {
  pace: number; private readonly o: FollowerOptions; private ease = 1; private readonly p = v3(); private readonly q = v3();
  constructor(o: FollowerOptions) { this.o = o; this.pace = o.pace; }
  private at(a: ArrayLike<number>, s: number): number { const L = this.o.line, q = mod(s, this.o.track.length) / L.ds, i = Math.floor(q) % L.n; return a[i] + (a[(i + 1) % L.n] - a[i]) * (q - Math.floor(q)); }
  drive(self: VehicleLike, index: number, world: WorldLike, dt: number): void {
    const { track: tr, line } = this.o, s = self.state, c = self.controls, spec = self.spec, vt = Math.max(3, Math.hypot(s.vel.x, s.vel.z)), here = s.s, L = tr.length;
    // Somebody slower right ahead: match their speed and keep a car's length
    let cap = Infinity; for (let i = 0; i < world.vehicles.length; i++) { if (i === index) continue; const o = world.vehicles[i].state, d = mod(o.s - here, L); if (d < 6 + vt * 0.9 && Math.abs(o.lat - s.lat) < 2.4) cap = Math.min(cap, Math.max(0, o.speed + (d - 8) * 0.6)); }
    const off = s.lat - this.at(line.lat, here), la = 0.05 * vt + 0.5; tr.pointAt(here + la - 1, this.at(line.lat, here + la - 1), this.p); tr.pointAt(here + la + 1, this.at(line.lat, here + la + 1), this.q);
    const hx = this.q.x - this.p.x, hz = this.q.z - this.p.z, hl = Math.hypot(hx, hz) || 1, cross = (s.vel.x * hz - s.vel.z * hx) / (vt * hl), kap = -this.at(line.curvature, here + la), yaw = -s.angVel.y, w = Math.min(2.6, vt * 0.35);
    const ks = clamp(kap + (2 * w * cross) / vt - (w * w * clamp(off, -4, 4)) / (vt * vt), -0.2, 0.2), a = vt * vt * ks, front = 0.5 * (s.wheels[0].slip + s.wheels[1].slip); this.ease = clamp(this.ease + (1.05 - front) * 12 * dt, 0.3, 1);
    const Q = s.quat, side = s.vel.x * 2 * (Q.x * Q.z + Q.w * Q.y) + s.vel.y * 2 * (Q.y * Q.z - Q.w * Q.x) + s.vel.z * (1 - 2 * (Q.x * Q.x + Q.y * Q.y)), be = s.speed > 3 ? Math.atan2(side, s.speed) : 0;
    c.steer = clamp((Math.atan(spec.wheelbase * ks) + 0.0012 * a + 0.1 * (vt * ks - yaw) * clamp(vt / 12, 0, 1) + (Math.abs(be) > 0.04 ? 1.6 * (be - 0.04 * Math.sign(be)) : 0)) / spec.steerLock, -1, 1) * this.ease;
    let v0 = this.at(line.speed, here) * this.pace; const ahead = 0.08 * vt + 1, v1 = this.at(line.speed, here + ahead) * this.pace; let want = (v1 * v1 - v0 * v0) / (2 * ahead); if (cap < v0) { v0 = cap; want = 0; }
    want += (v0 < vt ? 5 : 2.5) * (v0 - vt); const slip = Math.max(0.5 * (s.wheels[2].slip + s.wheels[3].slip), front - 0.1), lift = clamp(1 - (slip - 1) * 2.2, 0, 1);
    c.throttle = clamp(0.15 + want * 0.22, 0, 1) * lift; c.brake = want < -1.2 ? clamp((-want - 0.6) / 13, 0, 1) * Math.max(0.3, lift) : 0; c.clutch = 0; c.handbrake = 0; if (c.brake > 0) c.throttle = 0;
  }
}
