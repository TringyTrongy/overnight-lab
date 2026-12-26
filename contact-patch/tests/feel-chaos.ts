// Twelve cars, nobody sensible at the wheel: random controls, shoves and restarts, on a whole circuit. Used by tests/feel.test.ts and tools/feel-chaos.mjs.
import { clamp, quat } from '../src/core/math';
import { Rng } from '../src/core/rng';
import { defaultAssists, defaultEnvironment, PHYS_DT } from '../src/core/types';
import { CARS, defaultSetup } from '../src/cars';
import { Vehicle } from '../src/physics/vehicle';
import { RaceWorld } from '../src/physics/world';
import type { TrackModel } from '../src/track/model';

export interface Chaos { nan: number; faults: number; /** deepest the CG was under the ground, m */ under: number; /** longest time beyond the barriers, s, and how far out, m */ outside: number; outBy: number; hits: number; rolled: number; vmax: number; hash: string; notes: string[] }
/** FNV-1a over the exact bits of positions, attitudes, speeds and tyres. */
export function stateHash(w: RaceWorld): string {
  const f = new Float64Array(1), b = new Uint8Array(f.buffer); let h = 0x811c9dc5; const add = (x: number) => { f[0] = x; for (let i = 0; i < 8; i++) h = Math.imul(h ^ b[i], 0x01000193); };
  for (const v of w.vehicles) { const s = v.state; add(s.pos.x); add(s.pos.y); add(s.pos.z); add(s.vel.x); add(s.vel.y); add(s.vel.z); add(s.angVel.x); add(s.angVel.y); add(s.angVel.z); add(s.quat.w); add(s.rpm); add(s.fuel); add(s.steerTorque); for (const q of s.wheels) { add(q.omega); add(q.load); add(q.tempMid); add(q.wear); add(q.brakeTemp); } } return (h >>> 0).toString(16);
}
export function chaos(tr: TrackModel, seconds: number, seed = 1): Chaos {
  const w = new RaceWorld(tr, defaultEnvironment(), { seed }), r = new Rng(seed), g = { pos: { x: 0, y: 0, z: 0 }, quat: quat(), s: 0, lat: 0 }, o: Chaos = { nan: 0, faults: 0, under: 0, outside: 0, outBy: 0, hits: 0, rolled: 0, vmax: 0, hash: '', notes: [] }, out = new Float32Array(12), style = new Float32Array(12);
  for (let i = 0; i < 12; i++) { const c = CARS[i % CARS.length], v = new Vehicle(c, defaultSetup(c), { ...defaultAssists(), abs: i % 3 ? 'factory' : 'off', tc: i % 2 ? 'factory' : 'off', stability: i % 4 === 0, tyreWear: 2 }); w.add(v); tr.gridSlot(i, g); w.teleport(i, g.s, g.lat, 0); }
  for (let k = 0; k < seconds / PHYS_DT; k++) {
    for (let i = 0; i < 12; i++) if ((k + i * 7) % 100 === 0) {
      const c = w.vehicles[i].controls, s = w.vehicles[i].state; if (r.next() < 0.08) style[i] = r.next(); const a = tr.index(s.s), q = s.quat, hx = 1 - 2 * (q.y * q.y + q.z * q.z), hz = 2 * (q.x * q.z - q.w * q.y), across = -hx * tr.tz[a] + hz * tr.tx[a];
      // Some of the time they roughly follow the road, so that the pack gets round the circuit, the rest is noise
      c.steer = style[i] < 0.75 ? clamp(-across * 1.4 - s.lat * 0.03 - tr.curvature[tr.index(s.s + s.speed * 0.6)] * 6 + r.range(-0.15, 0.15), -1, 1) : r.range(-1, 1); c.throttle = r.next() < 0.75 ? r.next() * 1.3 : 0; c.brake = r.next() < (s.speed > 45 ? 0.4 : 0.15) ? r.next() : 0; c.handbrake = r.next() < 0.03 ? 1 : 0; c.shiftUp = r.next() < 0.03; c.shiftDown = r.next() < 0.03;
    }
    if (k % 1500 === 1499) { const v = w.vehicles[r.int(0, 11)], p = v.state.pos; v.applyImpulse(p.x + r.range(-2, 2), p.y + r.range(-0.3, 0.5), p.z + r.range(-1, 1), r.gauss() * v.mass * 3, r.next() * v.mass * 3, r.gauss() * v.mass * 3); }
    if (k % 4000 === 2999) { const i = r.int(0, 11), a = r.next() * tr.length, j = tr.index(a), wide = Math.min(tr.wl[j], tr.wr[j]) - 1.5; w.teleport(i, a, r.range(-wide, wide), r.range(40, 85)); w.vehicles[i].controls.steer = r.range(-0.5, 0.5); } // flat out at a wall
    w.step(); for (const e of w.events) if (e.type === 'hit') o.hits++; w.events.length = 0;
    if (k % 25 === 0) for (let i = 0; i < 12; i++) {
      const s = w.vehicles[i].state, sum = s.pos.x + s.pos.y + s.pos.z + s.vel.x + s.vel.y + s.vel.z + s.angVel.x + s.angVel.y + s.angVel.z + s.quat.x + s.quat.w + s.rpm + s.steerTorque + s.wheels[0].load + s.wheels[1].tempMid + s.wheels[2].omega + s.wheels[3].travel; if (!Number.isFinite(sum)) { o.nan++; continue; }
      o.vmax = Math.max(o.vmax, Math.hypot(s.vel.x, s.vel.y, s.vel.z)); const deep = tr.groundHeight(s.pos.x, s.pos.z) - s.pos.y; if (deep > o.under) { o.under = deep; if (deep > 0.1 && o.notes.length < 9) o.notes.push(`car ${i} ${deep.toFixed(2)} m under at ${s.s.toFixed(0)}, lat ${s.lat.toFixed(1)}`); }
      const past = Math.abs(s.lat) - tr.wallAt(s.s, s.lat > 0 ? 'R' : 'L'); if (past > 0) { out[i] += 0.05; o.outBy = Math.max(o.outBy, past); if (out[i] > o.outside) o.outside = out[i]; } else out[i] = 0;
      if (w.rolledFor[i] > 3) { o.rolled++; w.resetToTrack(i); } else if (out[i] > 3) { o.notes.push(`car ${i} ${past.toFixed(1)} m outside for 3 s at ${s.s.toFixed(0)}`); w.resetToTrack(i); out[i] = 0; }
    }
  }
  for (const v of w.vehicles) o.faults += v.faults; o.hash = stateHash(w); return o;
}
/** Twelve cars nose to tail, steered round the road by a plain rule: what a race start costs. */
export function pack(tr: TrackModel, seconds: number): string {
  const w = new RaceWorld(tr, defaultEnvironment(), { seed: 1 }); for (let i = 0; i < 12; i++) { const c = CARS[i % CARS.length]; w.add(new Vehicle(c, defaultSetup(c), defaultAssists())); w.teleport(i, 400 - i * 9, i % 2 ? 1.8 : -1.8, 30); }
  for (let k = 0; k < seconds / PHYS_DT; k++) { if (k % 10 === 0) for (const v of w.vehicles) { const s = v.state, c = v.controls, a = tr.index(s.s), q = s.quat, hx = 1 - 2 * (q.y * q.y + q.z * q.z), hz = 2 * (q.x * q.z - q.w * q.y); c.steer = clamp((hx * tr.tz[a] - hz * tr.tx[a]) * 1.2 - s.lat * 0.02 - tr.curvature[tr.index(s.s + s.speed * 0.3)] * 7, -1, 1); const top = Math.min(45, Math.sqrt(8 / Math.max(1e-4, Math.abs(tr.curvature[tr.index(s.s + s.speed)])))); c.throttle = clamp((top - s.speed) * 0.4, 0, 1); c.brake = clamp((s.speed - top) * 0.15, 0, 1); } w.step(); w.events.length = 0; }
  return stateHash(w);
}
