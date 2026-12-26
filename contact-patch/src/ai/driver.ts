// A computer driver. It has what a person has: a steering wheel, two pedals and a gearbox that shifts by itself.
// Three clocks: hands and feet at 125 Hz or slower steps of the caller, eyes at 50 Hz, a new plan of path and speed about 16 times a second.
import { clamp, mod } from '../core/math';
import { Rng } from '../core/rng';
import type { CarSpec, RacingLine } from '../core/types';
import type { Vehicle } from '../physics/vehicle';
import type { RaceWorld } from '../physics/world';
import { CarControl } from './control';
import { envAt } from './ggv';
import { bumpCaps, CornerBook, GripSense, Plan, PLAN_MAX, pressed, roadFor, type Road } from './grip';
import { Racecraft, trafficOf, type Situation, type Traffic } from './racecraft';

export interface AiDriverOptions {
  /** 0 a careful beginner .. 1 close to the car's limit everywhere. */
  skill: number;
  /** 0 waits for a sure chance .. 1 tries early, follows close, defends. */
  aggression: number;
  seed: number;
  line: RacingLine;
  /** Line that covers the inside, for defending. */
  defend?: RacingLine;
  /** Not used at the moment: passes are planned as a corridor beside the other car. */
  attack?: RacingLine;
}

const CONTROL_DT = 0.008, LOOK_DT = 0.02, PLAN_DT = 0.064;
/** Share of the calculated grip a very good driver uses before learning anything: what each kind of car forgives. */
function trust(s: CarSpec): number { const road = s.class === 'club' || s.class === 'sport'; return road ? (s.assistsBuiltIn.tc || s.assistsBuiltIn.abs ? 0.965 : 0.9) : 0.985; }

export class AiDriver {
  readonly skill: number; readonly aggression: number; readonly line: RacingLine;
  road!: Road; plan!: Plan; hands!: CarControl; sense!: GripSense; craft!: Racecraft; book!: CornerBook; eyes!: Traffic;
  /** Share of the grip this driver plans with, before corner by corner corrections. */
  pace = 0.97;
  private readonly rng: Rng; private readonly guard: RacingLine | null; private self: Vehicle | null = null;
  private wait = 0; private lookIn = 0; private planIn = 0; private senseIn = 0; private fresh = true;
  /** Planned distance from the racing line, by sample. */
  private off!: Float64Array;
  private readonly sit: Situation = { v: 0, free: 0, level: 1, brake: 8, lateral: 10, skill: 1, caution: 0, scale: 1, dirty: 0, aero: 0 };
  /** Kept in hand on a damp or wet road: more in a car that locks its wheels. */
  private rain = 0.03;
  /** Share of the grip at each sample that comes from downforce, and the part of it lost in the wake of another car. */
  private aero!: Float32Array; private wake = 0;
  // Form of the day: a little different in every corner
  private form = 1; private slip: 'none' | 'lock' | 'wide' | 'late' = 'none'; private slipFor = 0;
  // Trouble
  private stuckFor = 0; private back = 0; private lost = false; private holdFor = 0; private waited = 0;

  constructor(o: AiDriverOptions) { this.skill = clamp(o.skill, 0, 1); this.aggression = clamp(o.aggression, 0, 1); this.line = o.line; this.guard = o.defend ?? null; this.rng = new Rng((o.seed ^ 0x5eed) >>> 0); }

  private begin(v: Vehicle, world: RaceWorld, index: number): void {
    this.self = v; const R = (this.road = roadFor(world.track, this.line.n)); this.plan = new Plan(R); this.hands = new CarControl(v); this.sense = new GripSense(v); this.off = new Float64Array(R.n); this.fresh = true;
    this.sense.update(v, world.env.wetness, 5); this.plan.water(v, world.env.wetness); this.limits(v); this.book = new CornerBook(this.line); this.eyes = trafficOf(world, R); this.craft = new Racecraft(R, this.line, this.guard, this.aggression, this.rng);
    const d = 1 - this.skill, B = v.spec.assistsBuiltIn; this.rain = 0.025 + (B.abs ? 0 : 0.03) + (B.tc ? 0 : 0.01); this.sit.scale = 1 - 0.015 - 0.1 * d; this.pace = trust(v.spec) * (1 - (v.spec.class === 'club' ? 0.25 : v.spec.class === 'formula' && v.spec.assistsBuiltIn.tc === false && v.spec.rating > 800 ? 0.16 : 0.2) * d); this.planIn = (index % 8) * (PLAN_DT / 8); this.lookIn = 0; this.wait = 0; this.senseIn = (index % 5) * 0.04;
  }

  /** Everything that depends on the envelope and is worked out for the whole lap. */
  private limits(v: Vehicle): void { const E = this.sense.env, L = this.line, n = L.n; this.plan.caps = bumpCaps(this.road, L, v, E); this.aero = new Float32Array(n); for (let i = 0; i < n; i++) { const d = pressed(E, L.speed[i]); this.aero[i] = d / (d + 9.81); } }

  drive(self: Vehicle, index: number, world: RaceWorld, dt: number): void {
    if (this.self !== self) { this.begin(self, world, index); this.eyes.look(world); this.think(self, index, world); }
    this.wait -= dt; if (this.wait > 1e-9) return; const h = Math.max(dt, CONTROL_DT), c = self.controls; this.wait += h;
    if ((this.senseIn -= h) <= 0) { this.senseIn += 0.2; this.plan.water(self, world.env.wetness); if (this.sense.update(self, world.env.wetness, 0.2)) this.limits(self); }
    if ((this.lookIn -= h) <= 0) { this.lookIn += LOOK_DT; this.eyes.look(world); const sp = Math.max(1, this.hands.speed); this.craft.watch(index, this.eyes, this.plan, sp, this.sit.brake, 1 - 0.8 * this.sit.dirty, this.sit.lateral, 0.03 + 0.1 * (1 - this.aggression) + 0.06 * (1 - this.skill) + 0.2 * this.sit.caution); }
    if ((this.planIn -= h) <= 0) { this.planIn += PLAN_DT; this.think(self, index, world); }
    const s = self.state, R = this.road, P = this.plan, H = this.hands, F = H.feet; let u = s.s / R.ds - P.i0; if (u < -R.n / 2) u += R.n; else if (u > R.n / 2) u -= R.n;
    c.clutch = 0; c.handbrake = 0; c.gearSelect = null;
    if (this.trouble(self, index, h)) return;
    const j = clamp(Math.floor(u), 0, P.count - 2), path = P.lat[j] + (P.lat[j + 1] - P.lat[j]) * clamp(u - j, 0, 1), d = 1 - this.skill;
    F.brake = 0.97 - 0.12 * d; F.drive = 0.98 - 0.16 * d; F.maxThrottle = 1 - 0.1 * d; F.bias = 0; F.limit = this.craft.aMax; F.share = this.craft.ease;
    if (this.slipFor > 0) { this.slipFor -= h; if (this.slip === 'lock') { F.brake *= 1.5; F.bias = 1.5; } else if (this.slip === 'late') F.bias = 1.2 + 1.8 * d; }
    H.step(self, P, u, s.lat - path, this.sense.env, this.sense.level, h);
    c.steer = H.steer; c.throttle = H.throttle; c.brake = H.brake;
    this.learn(self, h);
  }

  // ─────────────────────────────── The plan
  private think(v: Vehicle, me: number, world: RaceWorld): void {
    const R = this.road, n = R.n, L = this.line, s = v.state, P = this.plan, E = this.sense.env, lv = this.sense.level, sp = Math.max(5, Math.abs(s.speed)), here = Math.floor(s.s / R.ds) % n, S = this.sit;
    const lost = 1 - Math.min(v.draftFront, v.draftRear); this.wake += (lost - this.wake) * (lost > this.wake ? 0.35 : 0.08); const foul = pressed(E, sp), dirty = (this.wake * foul) / (foul + 9.81);
    S.v = sp; S.level = lv; S.brake = Math.max(2.5, 0.8 * envAt(E, E.brake, 0.7 * sp, 9.81) * lv); S.lateral = envAt(E, E.lat, sp, 9.81) * lv * (1 - dirty); S.dirty = dirty; S.aero = foul / (foul + 9.81); S.skill = this.skill; S.free = Math.min(this.plan.count ? P.v[2] : 99, L.speed[here]) * (0.9 + 0.1 * this.skill);
    const T = this.eyes, prog = T.prog[me]; S.caution = T.n > 1 && prog < 900 ? clamp(1 - (prog - 500) / 400, 0, 1) : 0;
    P.i0 = mod(here - 2, n); P.count = Math.min(PLAN_MAX, Math.floor(n * 0.9), Math.ceil(((sp * sp) / (2 * S.brake) * 1.2 + sp * 1.4 + 40) / R.ds));
    for (let j = 0, i = P.i0; j < P.count; j++) { P.lat[j] = L.lat[i] + this.off[i]; if (++i === n) i = 0; }
    this.craft.think(me, v, T, P, L, S, PLAN_DT); this.path(s.lat, here, sp);
    const g0 = lv * this.pace * this.form * (1 - 0.05 * S.caution) * (1 - this.rain * Math.min(1, 5 * world.env.wetness) - 0.12 * Math.max(0, world.env.wetness - 0.5)), wide = this.slipFor > 0 && this.slip === 'wide' ? 1.07 : 1, B = this.book;
    for (let j = 0, i = P.i0; j < P.count; j++) { P.lat[j] = L.lat[i] + this.off[i]; let g = g0 * B.at(i) * wide * (1 - 0.75 * this.aero[i] * this.wake); if (P.lat[j] < R.edgeL[i] - 0.6 || P.lat[j] > R.edgeR[i] + 0.6) g *= 0.55; P.grip[j] = g; if (++i === n) i = 0; }
    P.shape(); P.speeds(E, L.speed[(P.i0 + P.count - 1) % n] * Math.sqrt(lv * this.pace), 0.95 - 0.16 * (1 - this.skill) - 0.05 * S.caution + (0.06 + 0.04 * clamp((S.aero - 0.5) * 8, 0, 1)) * this.craft.push);
  }
  /** Bends the path from where the car is towards the racing line, inside the corridor the racecraft allows. Starts afresh when the car has left it. */
  private path(lat: number, here: number, sp: number): void {
    const R = this.road, n = R.n, L = this.line, O = this.off, C = this.craft, e = lat - L.lat[here] - O[here], nx = (here + 1) % n; let x: number, xd: number;
    if (this.fresh || Math.abs(e) > 1.1) { this.fresh = false; x = lat - L.lat[here]; const slope = (O[nx] - O[mod(here - 1, n)]) / (2 * R.ds); xd = clamp(slope * sp + this.hands.errRate, -6, 6); O[mod(here - 1, n)] = x - (xd / sp) * R.ds; O[mod(here - 2, n)] = x - ((2 * xd) / sp) * R.ds; }
    else { x = O[here]; xd = ((O[nx] - x) / R.ds) * sp; }
    const E = this.sense.env, grip = envAt(E, E.lat, sp, 9.81) * this.sense.level, ease = Math.min(0.5 * grip, Math.max(2, 0.2 * grip) * C.urge), hard = 0.6 * grip, m = this.plan.count, lo = C.lo, hi = C.hi; O[here] = x;
    // Limits as distances from the line, closing in no faster than a car can move across
    for (let q = 0, i = this.plan.i0; q < m; q++) { lo[q] -= L.lat[i]; hi[q] -= L.lat[i]; if (++i === n) i = 0; }
    const step = Math.min(0.1, 3 / Math.max(10, sp)) * R.ds; for (let q = m - 2; q >= 0; q--) { if (hi[q] > hi[q + 1] + step) hi[q] = hi[q + 1] + step; if (lo[q] < lo[q + 1] - step) lo[q] = lo[q + 1] - step; if (lo[q] > hi[q]) lo[q] = hi[q] = 0.5 * (lo[q] + hi[q]); }
    for (let j = 1; j < m + 3; j++) {
      const i = (here + j) % n, v = Math.max(8, Math.min(sp, L.speed[i])), dt = R.ds / v, q = Math.min(m - 1, j + 2), p = Math.min(m - 1, q + Math.ceil((0.25 * v) / R.ds)), goal = clamp(0, lo[p], hi[p]);
      const y = L.lat[i] + x + 0.4 * (xd + ((L.lat[(i + 1) % n] - L.lat[i]) / R.ds) * v), gap = goal - x, size = Math.abs(gap), brink = y < R.edgeL[i] + 0.6 && gap > 0 || y > R.edgeR[i] - 0.6 && gap < 0, calm = brink ? Math.max(ease, 0.5 * grip) : ease; // heading over the edge of the road: this is no time for a gentle move
      const go = (gap < 0 ? -1 : 1) * Math.min(size * (brink ? 2 : 1.3), 0.75 * Math.sqrt(2 * calm * size), brink ? 7 : 4.5), use = Math.min(1, (Math.abs(L.curvature[i]) * v * v) / grip), lim = xd * gap < 0 ? hard * (1 - (C.urge > 1.2 ? 0.4 : 0) * use) : calm * (1 - (C.urge > 1.2 ? 0.65 : 0) * use), a = clamp((go - xd) * 3.5, -lim, lim);
      xd += a * dt; x += xd * dt; O[i] = x;
    }
  }

  // ─────────────────────────────── Learning and form
  private learn(v: Vehicle, dt: number): void {
    const H = this.hands, B = this.book, i = Math.floor(v.state.s / this.road.ds) % this.road.n, busy = this.craft.aMax < 5 || this.craft.mode === 'attack' || this.craft.mode === 'defend' || Math.abs(this.off[i]) > 0.8;
    if (!B.watch(i, H.speed - H.want, H.wide, Math.max(0, H.rear - 1.1), Math.max(H.front, H.rear), busy, dt)) return;
    // A new corner: a slightly different day, now and then a mistake
    const d = 1 - this.skill; this.form = clamp(1 + (0.003 + 0.012 * d) * this.rng.gauss(), 0.94, 1.03); const risk = 0.002 + 0.035 * d * Math.sqrt(d), press = (this.craft.mode === 'free' ? 1 : 1.4) + 1.6 * this.craft.pressed, r = this.rng.next(), kind = this.rng.next();
    if (r < risk * press) { this.slip = kind < 0.35 ? 'lock' : kind < 0.7 ? 'wide' : 'late'; this.slipFor = this.slip === 'wide' ? 3 : 0.7; } else if (this.slipFor <= 0) this.slip = 'none';
  }

  // ─────────────────────────────── Trouble: spins, walls, grass
  private trouble(v: Vehicle, me: number, dt: number): boolean {
    const s = v.state, c = v.controls, R = this.road, T = this.eyes, H = this.hands, sp = Math.sqrt(s.vel.x * s.vel.x + s.vel.z * s.vel.z), turn = T.turn[me], k = Math.floor(s.s / R.ds) % R.n, away = Math.abs(turn);
    // Spinning: wheels straight along the way the car is going, both feet down until it slows
    if (sp > 6 && away > 0.9 && Math.abs(H.beta) > 0.7) { this.lost = true; H.speed = sp; const q = s.quat, fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y), side = -s.vel.x * fz + s.vel.z * fx, ahead = s.vel.x * fx + s.vel.z * fz; H.beta = Math.atan2(side, Math.abs(ahead)); c.steer = clamp(H.beta / v.spec.steerLock, -1, 1) * (ahead < 0 ? -1 : 1); c.throttle = 0; c.brake = 1; c.clutch = 1; return true; }
    if (sp < 1.2 && c.brake < 0.3) this.stuckFor += dt; else if (sp > 2.5) this.stuckFor = 0;
    if (this.back > 0) { // backing away from a wall
      this.back -= dt; const lat = s.lat; if (this.near(v, me, -1) < 1.5 - s.speed) { this.back = 0; this.stuckFor = 0; H.reset(); this.fresh = true; c.throttle = 0; c.brake = 1; return true; } c.gearSelect = -1; c.throttle = s.gear === -1 ? 0.45 : 0; c.brake = s.gear !== -1 && s.speed > 0.5 ? 1 : 0; const aim = clamp(turn - clamp(-lat * 0.08, -0.5, 0.5), -1, 1); c.steer = clamp(aim * 1.6, -1, 1) * 1; if (s.speed < -3.5) c.throttle = 0; if (this.back <= 0) { this.stuckFor = 0; H.reset(); this.fresh = true; } return true;
    }
    if (this.stuckFor > 1.1 && this.near(v, me, -1) < 4) this.stuckFor = 0.4; // no room behind: wait
    if (this.stuckFor > 1.1) { this.back = 1.6 + 0.6 * this.rng.next(); this.stuckFor = 0; this.lost = true; return true; }
    if (away > 0.75 && sp < 14 || this.lost && away > 0.3) { // point the car down the road again
      this.lost = true; const mid = 0.5 * (R.edgeL[k] + R.edgeR[k]), goal = clamp((mid - s.lat) * 0.06, -0.5, 0.5), e = goal - turn, tight = Math.abs(e); c.gearSelect = s.gear < 1 ? 1 : null; c.steer = clamp(e * 1.6, -1, 1); const vmax = tight > 1 ? 5 : 9; c.throttle = s.speed < vmax ? (tight > 1 ? 0.35 : 0.5) : 0; c.brake = s.speed > vmax + 3 || s.speed < -0.5 ? 0.6 : 0;
      const W = s.wheels, first = v.spec.drive === 'FWD' ? 0 : 2; if (W[first].slip > 1.5 || W[first + 1].slip > 1.5) c.throttle *= 0.4; H.reset(); H.speed = sp; this.fresh = true; return this.giveWay(v, me, k, dt) || true;
    }
    if (this.lost) { this.lost = false; this.fresh = true; H.reset(); }
    // Still rolling back, or still in reverse: stop first, or the throttle would push the wrong way
    if (s.gear === -1 || s.speed < -0.8 && away < 1) { c.gearSelect = 1; c.throttle = 0; c.brake = s.speed < -0.3 ? 1 : 0; c.steer = 0; H.reset(); H.speed = sp; this.fresh = true; return true; }
    if (s.gear === 0 && sp < 3) c.gearSelect = 1;
    return sp < 6 && this.giveWay(v, me, k, dt);
  }
  /** Free metres to the nearest car straight ahead (1) or behind (-1). */
  private near(v: Vehicle, me: number, way: 1 | -1): number {
    const T = this.eyes, L = this.road.length; let best = 99; for (let i = 0; i < T.n; i++) { if (i === me || !T.on[i]) continue; let d = (T.s[i] - T.s[me]) * way; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; if (d <= 0 || Math.abs(T.lat[i] - v.state.lat) > T.hw[i] + T.hw[me] + 0.3) continue; best = Math.min(best, d - T.hl[i] - T.hl[me]); } return best;
  }
  /** Standing beside the road: waits for a gap before going back on. */
  private giveWay(v: Vehicle, me: number, k: number, dt: number): boolean {
    const s = v.state, R = this.road, T = this.eyes; if (s.lat > R.edgeL[k] + 0.5 && s.lat < R.edgeR[k] - 0.5) { this.waited = 0; this.holdFor = 0; return false; }
    if (this.waited > 5) return false; let coming = false; for (let i = 0; i < T.n; i++) { if (i === me || !T.on[i]) continue; const d = mod(T.s[me] - T.s[i], R.length); if (d < 8 + T.v[i] * 2.2 && T.v[i] > 8) coming = true; }
    if (!coming) { this.waited = 0; return false; } this.waited += dt; const c = v.controls; c.throttle = 0; c.brake = 1; c.steer = 0; return true;
  }
}
