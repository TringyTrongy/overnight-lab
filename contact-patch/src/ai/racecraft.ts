// Racing among others: who is around, whom to follow, when and where to pass, when to give room.
// It never touches the pedals. It hands the driver a corridor for the path and a limit on acceleration.
import { clamp, mod, smoothstep } from '../core/math';
import type { RacingLine } from '../core/types';
import type { RaceWorld } from '../physics/world';
import type { Vehicle } from '../physics/vehicle';
import type { Rng } from '../core/rng';
import { overtakingZones, type OvertakingZone } from './raceline';
import { PLAN_MAX, type Plan, type Road } from './grip';

// ─────────────────────────────── Eyes
/** What every driver can see of the cars, worked out once for all of them, 50 times a second. */
export class Traffic {
  n = 0; time = -1; private next = -1;
  readonly s: Float64Array; readonly lat: Float64Array;
  /** Speed along the road and to the right, m/s, acceleration along the road (smooth), m/s^2. */
  readonly v: Float64Array; readonly vLat: Float64Array; readonly a: Float64Array;
  /** Metres driven since the grid (negative before the line). */
  readonly prog: Float64Array;
  /** Half width and half length as they lie on the road (a car across the road is wide), and how far the car points away from the road, rad. */
  readonly hw: Float64Array; readonly hl: Float64Array; readonly turn: Float64Array;
  /** 1 = on the track and solid. */
  readonly on: Uint8Array;
  private readonly road: Road;
  constructor(road: Road, max = 64) { this.road = road; const A = () => new Float64Array(max); this.s = A(); this.lat = A(); this.v = A(); this.vLat = A(); this.a = A(); this.prog = A(); this.hw = A(); this.hl = A(); this.turn = A(); this.on = new Uint8Array(max); }
  look(w: RaceWorld): void {
    if (w.time < this.next) return; const first = this.n === 0, dt = first ? 0.02 : Math.max(1e-3, w.time - this.time); this.time = w.time; this.next = w.time + 0.0195; const R = this.road, t = R.track, L = R.length, V = w.vehicles, n = Math.min(this.s.length, V.length);
    for (let i = 0; i < n; i++) {
      const c = V[i], st = c.state, k = t.index(st.s), tx = t.tx[k], tz = t.tz[k], v = st.vel.x * tx + st.vel.z * tz, q = st.quat, fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y), cs = fx * tx + fz * tz, sn = fz * tx - fx * tz, h = c.spec.halfExtents;
      if (first || i >= this.n) { this.prog[i] = st.s > L / 2 ? st.s - L : st.s; this.a[i] = 0; } else { let d = st.s - this.s[i]; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; this.prog[i] += d; const a = clamp((v - this.v[i]) / dt, -60, 30); this.a[i] += (a - this.a[i]) * Math.min(1, dt / 0.08); }
      this.s[i] = st.s; this.lat[i] = st.lat; this.v[i] = v; this.vLat[i] = -st.vel.x * tz + st.vel.z * tx; this.turn[i] = Math.atan2(sn, cs); const ac = Math.min(1, Math.abs(cs)), as = Math.min(1, Math.abs(sn)), wide = as > 0.35 ? 1 : 0; // small angles matter little and would only make the width flicker
      this.hw[i] = wide ? h.z * ac + h.x * as : h.z; this.hl[i] = wide ? h.x * ac + h.z * as : h.x;
      let on = !w.active || w.active[i] === 1 ? 1 : 0; if (on && w.isGhost && w.isGhost(i)) on = 0;
      if (on) { const e = st.lat > 0 ? R.track.wr[k] : R.track.wl[k]; if (Math.abs(st.lat) > e + 2.2) { const p = t.pitOffset(st.s); if (p !== null && p * st.lat > 0) on = 0; else if (Math.abs(st.lat) > e + 6) on = 0; } } // in the pit lane, or parked far away
      this.on[i] = on;
    }
    this.n = n;
  }
}
const eyes = new WeakMap<object, Traffic>();
export function trafficOf(w: RaceWorld, road: Road): Traffic { let t = eyes.get(w); if (!t) eyes.set(w, (t = new Traffic(road))); return t; }

// ─────────────────────────────── Judgement
export type Mode = 'free' | 'follow' | 'attack' | 'defend' | 'yield';
/** What the driver knows about itself when it thinks about others. */
export interface Situation { v: number; free: number; level: number; brake: number; lateral: number; skill: number; caution: number;
  /** This driver's usual speed as a share of the racing line's. */
  scale: number;
  /** Share of the grip lost in the wake of the cars ahead. */
  dirty: number;
  /** Share of the grip that comes from downforce at this speed: such cars cannot follow closely, so a queue behind one of them is longer. */
  aero: number }

export class Racecraft {
  mode: Mode = 'free';
  /** Limits for the centre of the car at each node of the plan, and how strongly to take them (1 = an easy move, more = now). */
  readonly lo = new Float64Array(PLAN_MAX); readonly hi = new Float64Array(PLAN_MAX); urge = 1;
  /** Highest acceleration allowed by the car ahead, m/s^2. */
  aMax = 99;
  /** Share of the speed to use (yielding, passing a wreck). */
  ease = 1;
  /** A car close behind: 0..1. */
  pressed = 0;
  /** 0..1: braking later than usual to get alongside. */
  push = 0;
  /** Car being followed or attacked, or -1. */
  target = -1; side: -1 | 0 | 1 = 0;
  /** How often this driver started and finished a pass, for statistics. */
  tries = 0; why = ''; readonly ends: Record<string, number> = {};
  readonly aggression: number; private readonly rng: Rng; private readonly road: Road; private readonly line: RacingLine; private readonly zones: OvertakingZone[]; private readonly defend: RacingLine | null;
  /** Building speed in the tow of the car ahead. */
  private run = false; private hazard = 0; private me = -1;
  private lead = -1; private commit = 0; private rest = 0; private guard = 0; private guardZone = -1; private stuck = 0; private far = false; private held = 0; private truce = 0; private lift = false; private yielding = 2; private dawdle = 0; private nerve = 1;
  /** A side chosen for each car while it is near, so that a driver does not change its mind in front of a wreck. */
  private readonly keep: Int8Array = new Int8Array(64);
  constructor(road: Road, line: RacingLine, defend: RacingLine | null, aggression: number, rng: Rng) { this.road = road; this.line = line; this.aggression = aggression; this.rng = rng; this.zones = overtakingZones(road.track, line); this.defend = defend && defend.n === road.n ? defend : null; this.nerve = rng.range(0.85, 1.15); }

  /** Index of the zone whose braking point comes next, and the distance to it (negative while in the zone). */
  private zoneAt(s: number): number { const L = this.road.length; let b = -1, bd = 1e9; for (let i = 0; i < this.zones.length; i++) { const z = this.zones[i], d = mod(z.sBrake - s, L), into = mod(s - z.sBrake, L), len = z.sApex - z.sBrake, x = into < len ? -into : d; if (x < bd) { bd = x; b = i; } } this.zoneDist = bd; return b; }
  private zoneDist = 0;

  /** Ten to twenty times a second. Looks round and sets mode, corridor and the car to follow. */
  think(me: number, self: Vehicle, T: Traffic, P: Plan, line: RacingLine, sit: Situation, dt: number): void {
    const R = this.road, L = R.length, n = R.n, m = P.count, lo = this.lo, hi = this.hi, s = T.s[me], lat = T.lat[me], v = sit.v, hw = self.spec.halfExtents.z, hl = self.spec.halfExtents.x;
    for (let j = 0, i = P.i0; j < m; j++) { lo[j] = Math.min(line.lat[i], R.edgeL[i] + hw + 0.1); hi[j] = Math.max(line.lat[i], R.edgeR[i] - hw - 0.1); if (++i === n) i = 0; }
    this.urge = 1; this.ease = 1; this.push = 0; this.pressed *= 0.97; this.commit -= dt; this.rest -= dt; this.guard -= dt; this.hazard -= dt; this.me = me; let lead = -1, leadGap = 1e9, chase = -1, chaseGap = 1e9, blue = false;
    const reach = Math.max(25, v * 1.6 + 12);
    // ── ahead and behind
    for (let i = 0; i < T.n; i++) {
      if (i === me || !T.on[i]) { this.keep[i] = 0; continue; } let d = T.s[i] - s; if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
      const gap = Math.abs(d) - hl - T.hl[i], wreck = T.v[i] < 9 && v > 5 || T.v[i] < 2.5 && T.prog[me] > 120 || Math.abs(T.turn[i]) > 0.7, far = wreck ? 40 + (v * v) / (1.2 * sit.brake) : reach + Math.max(0, v - T.v[i]) * 1.5; if (d > far || d < -reach) { this.keep[i] = 0; continue; } if (!wreck) this.keep[i] = 0;
      if (d > 0 && gap > 0 && gap < leadGap && !(wreck && this.around(i, d, T, P, lat, hw, v))) { lead = i; leadGap = gap; }
      if (d < 0 && gap > 0 && gap < chaseGap) { chase = i; chaseGap = gap; }
      if (gap <= 1.2 + (d < 0 ? clamp(0.35 * (T.v[i] - v), 0, 5) + (Math.abs(lat - T.lat[i]) > hw + T.hw[i] + 0.2 ? 2.8 : 0) : 0)) this.beside(i, d, T, P, lat, hw, v);
      if (d < 0 && gap < v * 0.9 && T.prog[i] > T.prog[me] + L * 0.5 && T.v[i] > v - 2) blue = true;
    }
    const z = this.zoneAt(s), zd = this.zoneDist, zone = z >= 0 ? this.zones[z] : null, into = zone && zd < 0 ? -zd / Math.max(10, zone.sApex - zone.sBrake) : 0; // how far through the braking zone
    // ── blue flag: hold the line in corners, leave it on the straight, and do not race
    if (blue && chase >= 0) { this.mode = 'yield'; this.target = -1; if (chaseGap < v * 0.5 || zd > 0) this.ease = chaseGap < v * 0.55 ? 0.93 : 1; if (zone && zd > 25 && chaseGap < v * 0.6) this.drift(P, line, zone.dir > 0 ? 1 : -1, zd, 0.5); this.follow(lead, leadGap); return; }

    // ── the car in front
    if (this.mode === 'attack' && (this.target < 0 || this.hazard > 0 || !T.on[this.target] || this.keep[this.target] !== 0)) this.drop(0.5, 'gone'); // off the road, or now just something to steer round
    if (this.mode === 'attack') {
      const i = this.target; let d = T.s[i] - s; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; const gap = d - hl - T.hl[i];
      if (d < -(hl + T.hl[i] + 0.8)) this.drop(0.2, 'done'); // done
      else if (gap > reach) this.drop(1, 'far');
      else if (zd < 0 && gap - Math.max(0, v - T.v[i]) * (1 - into) * Math.max(0, zone!.sApex - zone!.sBrake) / v > (sit.aero > 0.55 ? -0.15 : -0.4) * hl && T.v[i] > 0.6 * v && (into > 0.55 || gap > 4 + 2 * Math.max(0, v - T.v[i]))) this.drop(1.5 + 2 * this.rng.next(), 'corner'); // not far enough alongside when the corner comes: tuck in
      else if (this.commit < 0 && gap > 1 && v - T.v[i] < 0.3 && zd > 2.6 * v) this.drop(1.5, 'slow');
      else { this.pass(i, d, T, P, hw, v); if (gap < 4 + 0.15 * v && d > -hl) this.push = 1 - sit.caution; }
    }
    this.run = this.mode === 'attack' && zd > v * 1.3; this.far = zd > 2 * v;
    if (this.mode !== 'attack') {
      if (lead !== this.lead) this.dawdle = 0;
      if (lead >= 0) {
        const vo = T.v[lead], dv = v - vo, steady = T.a[lead] < 1.2, mine = Math.min(P.v[clamp(Math.round((leadGap + hl + T.hl[lead]) / R.ds) + 2, 0, m - 1)], line.speed[Math.floor(T.s[lead] / R.ds) % n] * sit.scale), crawl = steady && dv > -1 && vo < 0.72 * mine && mine > 8, slow = crawl && (this.dawdle += dt) > 0.7, close = leadGap < 4 + v * (0.35 + 0.35 * this.aggression) || slow && leadGap < 10 + v; this.mode = leadGap < 5 + v ? 'follow' : 'free'; this.target = lead; if (!crawl) this.dawdle = Math.max(0, this.dawdle - 2 * dt);
        const at = Math.floor(T.s[lead] / R.ds) % n, pace = mine - vo; this.stuck = leadGap < 5 + v * 0.3 && (this.aMax < 4 || pace > 0.4) ? this.stuck + dt : Math.max(0, this.stuck - 0.5 * dt); this.run = zd > v * 1.1 && sit.caution < 0.3 && Math.abs(R.k0[at]) * v * v < 0.25 * sit.lateral;
        if (close && this.rest < 0 && this.hazard < 0 && (vo > 5 || v < 5 && T.prog[me] < 120)) this.consider(me, lead, leadGap, into, steady ? Math.max(dv, Math.min(1.5, 0.75 * pace)) : T.a[lead] < 3.5 || zd < 2.2 * v ? dv : 0, dv, slow, zone, zd, T, P, sit, hw, lat);
      } else { this.mode = 'free'; this.target = -1; this.stuck = 0; }
    }
    if (chase >= 0 && chaseGap < 4 + 0.35 * v) this.pressed = Math.min(1, this.pressed + 0.06);
    // Holding up a car, or a queue, with a free road ahead: sooner or later this driver stops fighting and lifts on a straight
    const lap = line.lapTime > 20 ? line.lapTime : 90, gave = this.lift; if ((this.truce -= dt) > 0) this.held = 0;
    this.held = chase >= 0 && chaseGap < 6 + (0.55 + 0.9 * sit.aero * sit.aero) * v && (lead < 0 || leadGap > 1.1 * v) ? this.held + dt : Math.max(0, this.held - 3 * dt);
    this.yielding = 2 + 3 * sit.aero; // lets go only where the other has time to get by before the next braking point: a lift that is too short holds everybody up and helps nobody
    this.lift = this.held > lap * (0.05 + 0.11 * this.aggression) && sit.caution < 0.2 && zd > 0.4 * v && zd < 6 * v && (gave || zd > v * (0.7 + Math.sqrt((2 * (chaseGap + 2.4 * hl + 3)) / (2 + this.yielding)))) && Math.abs(P.k[2]) * v * v < 0.3 * sit.lateral; if (this.lift) { this.guard = 0; this.rest = 12; } // and does not fight back at once
    if (gave && !this.lift && lead >= 0 && leadGap < 0.5 * v) this.truce = 0.5 * lap; // passed: enough given away for half a lap
    // ── the car behind: one move to the inside, early, and then stay there
    if (this.mode !== 'attack' && chase >= 0 && zone) {
      const threat = chaseGap < 3 + v * 0.32 && T.v[chase] > v + 0.4, early = zd > v * 0.9 && zd < v * 5; if (threat && early && this.held < lap * (0.04 + 0.07 * this.aggression) && this.guardZone !== z && this.defend) { this.guardZone = z; this.guard = this.rng.next() < 0.1 + 0.6 * this.aggression ? (zd / Math.max(10, v)) + 1.2 : 0; }
      if (this.guard > 0 && this.guardZone === z && chaseGap < 6 + 0.5 * v) { this.mode = 'defend'; const D = this.defend!; for (let j = 0, i = P.i0; j < m; j++) { const x = line.lat[i] + 0.75 * (D.lat[i] - line.lat[i]); if (zone.dir > 0) hi[j] = Math.max(lo[j], Math.min(hi[j], x + 0.15)); else lo[j] = Math.min(hi[j], Math.max(lo[j], x - 0.15)); if (++i === n) i = 0; } }
    } else if (chase < 0) this.guard = 0;
    this.follow(lead, leadGap);
  }
  private drop(rest: number, why: string): void { this.why = why; this.ends[why] = (this.ends[why] ?? 0) + 1; this.mode = 'follow'; this.target = -1; this.side = 0; this.rest = rest; this.stuck = 0; }
  private follow(i: number, _gap: number): void { this.lead = i; }

  /** Is there a chance to pass this car, and on which side? */
  private consider(me: number, i: number, gap: number, into: number, dv: number, real: number, slow: boolean, zone: OvertakingZone | null, zd: number, T: Traffic, P: Plan, sit: Situation, hw: number, lat: number): void {
    const R = this.road, v = sit.v, k = Math.floor(T.s[i] / R.ds) % R.n, roomL = T.lat[i] - T.hw[i] - R.edgeL[k], roomR = R.edgeR[k] - T.lat[i] - T.hw[i], w = 2 * hw + 0.75; let left = roomL > w, right = roomR > w; if (!left && !right) return;
    const bold = this.aggression * this.nerve; let ok = false, side: -1 | 1 = roomR > roomL ? 1 : -1;
    // Other cars alongside the target take their side
    for (let j = 0; j < T.n; j++) { if (j === i || j === me || !T.on[j]) continue; let d = T.s[j] - T.s[i]; const L = R.length; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; if (d > 9 || d < -gap - 9) continue; if (T.lat[j] > T.lat[i]) { if (T.lat[j] - T.hw[j] - T.lat[i] - T.hw[i] < w + 0.4) right = false; } else if (T.lat[i] - T.hw[i] - T.lat[j] - T.hw[j] < w + 0.4) left = false; }
    if (!left && !right) return;
    const inside: -1 | 1 = zone && zone.dir > 0 ? -1 : 1;
    if (slow) { if (into > 0.4) return; ok = true; if (left && right) side = Math.abs(lat - T.lat[i]) > 0.8 ? (lat > T.lat[i] ? 1 : -1) : zone && zd < v * 3 ? inside : side; else side = left ? -1 : 1; }
    else if (zone && into < 0.25 && Math.abs(R.k0[k]) * v * v < 0.35 * sit.lateral) {
      // No use where the road bends too much to change lanes, or where the other car's own line will close the door before the corner
      for (let j = 2, e = Math.min(P.count - 1, Math.ceil(Math.min(Math.max(zd, 0), 1.6 * v + gap) / R.ds)); j < e; j++) if (Math.abs(P.k[j]) * v * v > 0.45 * sit.lateral) return;
      for (let q = 0; q < 2; q++) { const kb = Math.floor((zone.sBrake + 0.6 * q * (zone.sApex - zone.sBrake)) / R.ds) % R.n, at = this.line.lat[kb] + 0.7 * (T.lat[i] - this.line.lat[k]); if ((q === 0 || zone.dir < 0) && at - T.hw[i] - R.edgeL[kb] < w - 0.3) left = false; if ((q === 0 || zone.dir > 0) && R.edgeR[kb] - at - T.hw[i] < w - 0.3) right = false; } // the outside must stay open longer: that is where the racing line runs
      if (!left && !right) return;
      // On a straight: what closing speed and the tow give until the braking point, plus a little from braking later
      const t = clamp(zd / Math.max(10, v) + 0.7, 0.4, 7), gain = Math.max(0, dv) * t + (0.03 + 0.06 * bold) * (zone.sApex - zone.sBrake) * (1 - sit.caution), want = 1.1 * gap + (1.15 - 0.7 * bold) * 2 + 6 * sit.caution, look = this.stuck > 7 - 5 * bold && zd > 0.5 * v && zd < 2.6 * v && gap < 3 + 0.11 * v && sit.caution < 0.3; if (!look && (gain < want || zd > 3 * v && real < 1 || gap > 3 + 1.4 * Math.max(0, dv) && zd > 3 * v)) return; if (look) this.stuck = 2 - 3 * this.rng.next(); // not yet: stay in the tow
      ok = true; side = inside; if (inside < 0 ? !left : !right) { if (bold < 0.45) return; side = inside < 0 ? 1 : -1; }
    }
    if (gap < 5 && Math.abs(lat - T.lat[i]) > 0.6 * (hw + T.hw[i])) side = lat > T.lat[i] ? 1 : -1; // already half way out
    if (!ok || (side < 0 ? !left : !right)) return; this.mode = 'attack'; this.target = i; this.side = side; this.commit = 1.5; this.tries++;
  }
  /** Corridor beside a car that is being passed. */
  private pass(i: number, d: number, T: Traffic, P: Plan, hw: number, v: number): void {
    const R = this.road, n = R.n, dv = Math.max(1, v - T.v[i]), far = d + 12 + T.v[i] * Math.min(2.5, (d + 10) / dv), need = hw + T.hw[i] + 0.55, f = this.lane(i, T); this.urge = Math.max(this.urge, this.far ? 1.6 : 2.2);
    for (let j = 0, q = P.i0; j < P.count; j++) { const x = (j - 2) * R.ds; if (x > far + 40) break; const w = 1 - smoothstep(far, far + 40, x); this.fence(j, q, this.side, f, need, T.hw[i], hw, w); if (++q === n) q = 0; }
  }
  /** Room for a car that overlaps this one: neither moves into the other's lane, and each leaves the other a car's width at the edge. */
  private beside(i: number, d: number, T: Traffic, P: Plan, lat: number, hw: number, v: number): void {
    const R = this.road, n = R.n, off = lat - T.lat[i], sum = hw + T.hw[i]; if (Math.abs(off) < 0.45 * sum && Math.abs(d) > 0.3) return; // nose to tail, not side by side
    const side: -1 | 1 = off > 0 ? 1 : -1, need = sum + 0.4, f = this.lane(i, T), far = 12 + v * 2.2; if (d > 0.8 && this.mode !== 'attack' && Math.abs(R.k0[Math.floor(T.s[i] / R.ds) % n]) * v * v > 3) this.ease = Math.min(this.ease, 0.965); // the other is in front: let it have the corner
    if (Math.abs(off) < need) this.urge = Math.max(this.urge, 1 + 4 * (need - Math.abs(off)));
    for (let j = 0, q = P.i0; j < P.count; j++) { const x = (j - 2) * R.ds; if (x > far + 30) break; this.fence(j, q, side, f, need, T.hw[i], hw, 1 - smoothstep(far, far + 30, x)); if (++q === n) q = 0; }
  }
  /** Steers round a stopped or spinning car. True when there is room to get by. */
  private around(i: number, d: number, T: Traffic, P: Plan, lat: number, hw: number, v: number): boolean {
    const R = this.road, n = R.n, L = R.length, k = Math.floor(T.s[i] / R.ds) % n; this.hazard = 1.5;
    // Cars standing close together count as one obstacle, or the way round one would lead into the next
    let a = 1e9, b = -1e9, side = this.keep[i]; const t = Math.min(1.2, d / Math.max(5, v)), w = 2 * hw + 0.8;
    for (let round = 0; round < 2; round++) {
      a = 1e9; b = -1e9; for (let q = 0; q < T.n; q++) { if (q !== i && (round === 1 || q === this.me || !T.on[q] || T.v[q] > 7)) continue; let x = T.s[q] - T.s[i]; if (x > L / 2) x -= L; else if (x < -L / 2) x += L; if (Math.abs(x) > 22 || d + x < 0) continue; const y = T.lat[q] + T.vLat[q] * t; a = Math.min(a, y - T.hw[q]); b = Math.max(b, y + T.hw[q]); if (side === 0) side = this.keep[q]; }
      if (Math.max(a - R.edgeL[k], R.edgeR[k] - b) >= w) break;
    }
    const roomL = a - R.edgeL[k], roomR = R.edgeR[k] - b; if (Math.max(roomL, roomR) < w) { this.keep[i] = 0; return false; }
    if (side === 0 || (side < 0 ? roomL : roomR) < w - 0.4) { const j = clamp(Math.round(d / R.ds) + 2, 0, P.count - 1), mine = d < v ? lat : P.lat[j]; side = roomL < w ? 1 : roomR < w ? -1 : (mine - 0.5 * (a + b)) + 0.35 * (roomR - roomL) > 0 ? 1 : -1; }
    this.keep[i] = side; const need = hw + 0.9; this.urge = Math.max(this.urge, 1.8); if (d < v * 2) this.ease = Math.min(this.ease, 0.88);
    for (let j = 0, q = P.i0; j < P.count; j++) { const x = (j - 2) * R.ds, w1 = x > d ? 1 - smoothstep(d + 8, d + 30, x) : smoothstep(d - 12 - 2.4 * v, d - 8 - 0.6 * v, x); if (x > d + 30) break; if (w1 > 0) { if (side > 0) this.lo[j] = Math.min(this.hi[j], Math.max(this.lo[j], this.lo[j] + (b + need - this.lo[j]) * w1)); else this.hi[j] = Math.max(this.lo[j], Math.min(this.hi[j], this.hi[j] + (a - need - this.hi[j]) * w1)); } if (++q === n) q = 0; }
    return true;
  }
  /** Where across the road a car drives, 0 left edge .. 1 right edge, with its sideways motion carried on for a moment. */
  private lane(i: number, T: Traffic): number { const R = this.road, k = Math.floor(T.s[i] / R.ds) % R.n; return clamp((T.lat[i] + 0.25 * T.vLat[i] - R.edgeL[k]) / (R.edgeR[k] - R.edgeL[k]), 0, 1); }
  private fence(j: number, q: number, side: -1 | 0 | 1, f: number, need: number, hwO: number, hw: number, w: number): void {
    const R = this.road, a = R.edgeL[q], b = R.edgeR[q], c = a + (b - a) * f; if (w <= 0) return;
    if (side > 0) { const x = Math.min(b - hw - 0.3, Math.max(c + need, a + 2 * hwO + 0.4 + hw)); this.lo[j] = Math.max(this.lo[j], this.lo[j] + (x - this.lo[j]) * w); if (this.lo[j] > this.hi[j]) this.hi[j] = this.lo[j]; }
    else { const x = Math.max(a + hw + 0.3, Math.min(c - need, b - 2 * hwO - 0.4 - hw)); this.hi[j] = Math.min(this.hi[j], this.hi[j] + (x - this.hi[j]) * w); if (this.hi[j] < this.lo[j]) this.lo[j] = this.hi[j]; }
  }
  /** Moves over to one side for a stretch. */
  private drift(P: Plan, line: RacingLine, side: -1 | 1, until: number, share: number): void { const R = this.road; for (let j = 0, q = P.i0; j < P.count; j++) { const x = (j - 2) * R.ds; if (x > until - 10) break; if (side > 0) this.lo[j] = Math.min(this.hi[j], line.lat[q] + (this.hi[j] - line.lat[q]) * share); else this.hi[j] = Math.max(this.lo[j], line.lat[q] + (this.lo[j] - line.lat[q]) * share); if (++q === R.n) q = 0; } }

  /**
   * How hard this car may accelerate (or must brake) because of cars ahead, m/s^2. Runs with every look round, 50 times a second.
   * A car counts when this car's path, or the car itself when close, would run into it.
   */
  watch(me: number, T: Traffic, P: Plan, v: number, brake: number, air: number, lateral: number, headway: number): void {
    const R = this.road, L = R.length, s = T.s[me], lat = T.lat[me], line = this.line.lat; let best = 99; const busy = Math.min(1, (Math.abs(P.k[2]) * v * v) / Math.max(4, lateral)), clean = brake * (1 - 0.45 * busy * busy), b = clean * air; // the car in front brakes in cleaner air
    for (let i = 0; i < T.n; i++) {
      if (i === me || !T.on[i]) continue; let d = T.s[i] - s; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; if (d <= 0) continue; const vo = T.v[i], dv = v - vo, gap = d - T.hl[me] - T.hl[i], far = 15 + v * 0.8 + (dv > 0 ? (dv * dv) / (0.7 * brake) + dv : 0); if (gap > far || gap < -T.hl[me]) continue;
      // Two cars in neighbouring lanes meet at the apex, so only a car that is being passed may be close
      const passing = this.mode === 'attack' && i === this.target || T.v[i] < 6 || (this.keep[i] !== 0), need = T.hw[me] + T.hw[i] + (passing || gap < 0 ? 0.25 : 0.8), j = Math.max(0, Math.min(P.count - 1, Math.round(((T.s[i] - P.i0 * R.ds + L) % L) / R.ds))), tc = dv > 0.5 ? Math.min(2, Math.max(0, gap) / dv) : 0.5,
        now = Math.abs(lat - T.lat[i]),
        // Where the two would meet: the other car is expected to keep its distance from the racing line, or to give it up
        jm = Math.min(P.count - 1, j + Math.round((vo * tc) / R.ds)), kt = Math.floor(T.s[i] / R.ds) % R.n, mine = P.lat[jm] - line[(P.i0 + jm) % R.n], away = T.lat[i] - line[kt], back = passing ? away : away * Math.exp(-tc / 1.2), // a car off the line comes back to it, sooner or later: anywhere between the two is where it may be
        meet = vo > 9 && !(passing && gap < 3 && now > need) ? Math.max(0, mine - Math.max(away, back), Math.min(away, back) - mine) : 99, there = Math.min(meet, Math.abs(P.lat[j] - T.lat[i] - T.vLat[i] * Math.min(0.5, tc)));
      if (gap < 0 ? now > need - 0.15 : there > need && (now > need || gap > 2 + 0.4 * Math.max(0, dv) * (need - now) + 0.12 * v * Math.min(1, need - now))) continue; // clear, or will be in time
      if (gap < 0) { best = Math.min(best, d > 0.5 * (T.hl[me] + T.hl[i]) && !passing ? -1.5 - 2.5 * Math.max(0, dv) : -1.5); continue; } // only the nose beside its tail: back out of it
      // Gipps: slow enough to stop behind it if it stops as hard as a car can. A driver who has pulled close also keeps a small gap in time, except when gathering speed for a pass
      const tow = this.run && (i === this.lead || i === this.target), bl = Math.max(vo > 12 ? (this.far ? (tow ? 0.55 : 0.78) : tow ? 0.75 : 0.98) * (0.4 * b + 0.6 * clean) : 1.5 * brake, Math.min((1.12 - 0.08 * this.aggression) * brake, -T.a[i])), vx = vo > 12 ? 0.25 * vo * vo : 0, safe = Math.sqrt(Math.max(0, vx + ((vo * Math.max(0, vo) - vx) * b) / bl + 2 * b * (gap - 1.3 - (tow ? 0.02 : 0.035) * v))); let a = gap < 1 ? -2 - 2.5 * Math.max(0, dv) + Math.min(0, T.a[i]) : (safe - v) * 3.2; const near = 1.7 + headway * v;
      if (gap < near + 1.5 * Math.max(0, dv) && !(tow && dv < 0.7 * (gap - 1.5))) a = Math.min(a, 1.3 * (gap - near) - 1.9 * dv + T.a[i]);
      if (this.far && vo > 12 && T.a[i] > -3 && gap > 1) a = Math.max(a, -2 - (0.8 * Math.max(0, dv) * dv) / (gap - 0.7) + Math.min(0, T.a[i])); // nobody brakes here: closing in gently is enough
      if (a < best) best = a;
    }
    this.aMax = this.lift ? Math.min(best, -this.yielding) : best;
  }
}
