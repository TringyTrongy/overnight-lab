// Pit lane: who stops when, the drive through the lane, the box and the crew.
// The autopilot here takes a car from racing speed before the entry, through its box, and back out to the road. Computer cars always use it,
// the player can (session.autoPit). Everything runs at 100 Hz.
import { clamp, clamp01, loopDelta, mod, smoothstep } from '../core/math';
import { Rng } from '../core/rng';
import type { Assists, CarSpec, CompoundId } from '../core/types';
import type { PitPlan } from '../app/api';
import { repairDamage, repairSeconds } from '../physics/damage';
import type { TrackModel } from '../track/model';
import type { Entry, RaceSession } from './session';

export const PIT = {
  /** m/s over the limit before the stewards look. */
  tolerance: 1.4, speedPenalty: 5, speedPenaltyBig: 10,
  /** Fuel: s to connect, kg/s. */
  fuelSetup: 1.5, fuelRate: 2.6,
  /** The box centre is this far from the centre of the lane, m, and the swing in and out takes this long, m. */
  boxLat: 4.2, swing: 14,
  /** Wetness at which computer drivers want rain tyres / slicks, before personal taste. */
  wetOn: 0.33, wetOff: 0.16,
} as const;
const STEP = 2;
const tyreTime = (s: CarSpec) => (s.class === 'formula' ? 2.7 : s.class === 'proto' ? 5.5 : s.class === 'gt' ? 6.5 : 8);

export class PitState {
  state: 'none' | 'lane' | 'box' = 'none';
  requested = false;
  readonly plan: PitPlan = { fuel: 0, compound: 'medium', changeTyres: true, repair: true };
  /** Autopilot has the wheel. */
  auto = false; latTake = 0; aTake = 0;
  /** Box reserved for this visit, -1 none. */
  box = -1; home = 0; served = false;
  serviceLeft = 0; elapsed = 0; tyresAt = -1; repairFrom = 0; repairTime = 0; fuelFrom = 0; fuelLeft = 0; standing = 0; waiting = 0;
  overBy = 0; overFor = 0; fined = false; blocked = 0; limiter = false;
  inLane = 0; autoFor = 0;
  /** Share of the throttle the autopilot dares to use: drops when the tyres spin. */
  ease = 1;
  reset(): void { this.state = 'none'; this.requested = this.auto = this.served = this.fined = this.limiter = false; this.box = -1; this.serviceLeft = this.elapsed = this.fuelLeft = this.standing = this.waiting = this.overBy = this.overFor = this.blocked = this.inLane = 0; this.tyresAt = -1; }
}

/** One computer driver's opinions about when to stop. */
export class Strategy {
  wearLimit = 0.7; wetOn = 0.33; wetOff = 0.16; mandatoryLap = 0; bold = 0.5; decidedLap = -1; private rng = new Rng(1);
  init(seed: number, aggression: number, laps: number): void {
    const r = (this.rng = new Rng(seed ^ 0x70697473)); this.wearLimit = clamp(0.7 + 0.05 * r.gauss(), 0.55, 0.84); this.wetOn = PIT.wetOn + r.range(-0.07, 0.09); this.wetOff = PIT.wetOff + r.range(-0.05, 0.05);
    this.mandatoryLap = clamp(Math.round(laps * r.range(0.33, 0.67)), 1, Math.max(1, laps - 1)); this.bold = aggression; this.decidedLap = -1;
  }
  chance(p: number): boolean { return this.rng.next() < p; }
}

export class PitLaneControl {
  private readonly ses: RaceSession; private readonly track: TrackModel;
  /** Path from well before the entry to the exit, every 2 m: sideways position (NaN before the entry) and top speed. */
  private readonly lat: Float64Array; private readonly vmax: Float64Array; private readonly curve: Float64Array; private readonly vpit: Float64Array; private readonly s0: number; private readonly approach: number; private readonly total: number; private readonly n: number;
  private builtWet = -1; private readonly p = { x: 0, y: 0, z: 0 };
  private readonly rng = new Rng(1);
  private readonly easy: (Assists | null)[] = [];
  readonly available: boolean;

  constructor(ses: RaceSession) {
    this.ses = ses; const t = (this.track = ses.track), p = t.pit; this.available = !!p && p.boxS.length > 0;
    if (!p) { this.lat = this.vmax = this.vpit = this.curve = new Float64Array(0); this.s0 = this.approach = this.total = this.n = 0; return; }
    const lane = mod(p.sExit - p.sEntry, t.length); this.approach = Math.min(560, (t.length - lane) * 0.6); this.s0 = mod(p.sEntry - this.approach, t.length); this.total = this.approach + lane; const n = (this.n = Math.floor(this.total / STEP) + 1);
    this.lat = new Float64Array(n); this.vmax = new Float64Array(n); this.vpit = new Float64Array(n); this.curve = new Float64Array(n); const X = new Float64Array(n), Z = new Float64Array(n);
    for (let i = 0; i < n; i++) { const s = this.s0 + i * STEP; this.lat[i] = i * STEP < this.approach ? NaN : t.pitOffset(s) ?? this.lat[i - 1]; if (!Number.isNaN(this.lat[i])) { t.pointAt(s, this.lat[i], this.p); X[i] = this.p.x; Z[i] = this.p.z; } }
    for (let i = 0; i < n; i++) {
      let k = Math.abs(t.curvature[t.index(this.s0 + i * STEP)]); const a = i - 3, b = i + 3;
      if (a >= 0 && b < n && !Number.isNaN(this.lat[a])) { const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i], cr = ax * bz - az * bx, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); k = (2 * Math.abs(cr)) / (la * lb * Math.hypot(X[b] - X[a], Z[b] - Z[a])); }
      this.curve[i] = k;
    }
    this.speeds(0);
  }
  /** Top speeds along the path for the grip there is. Rebuilt only when the road changes from dry to wet or back. */
  private speeds(wet: number): void {
    const p = this.track.pit!, g = 1 - 0.4 * clamp01(wet), ay = 6 * g, ab = 5.5 * g; this.builtWet = wet; let next = 60, np = 60;
    for (let i = this.n - 1; i >= 0; i--) {
      let v = Math.min(90, Math.sqrt((ay * (i * STEP < this.approach ? 1.5 : 1)) / Math.max(1e-5, this.curve[i]))); if (this.track.inPitStraight(this.s0 + i * STEP)) v = Math.min(v, p.speedLimit - 0.5);
      v = Math.min(v, Math.sqrt(next * next + 2 * ab * STEP)); this.vmax[i] = v; next = v;
      this.vpit[i] = np = i * STEP < this.approach ? Math.sqrt(np * np + 2 * ab * STEP) : v; // the lane alone: when it is time to stop racing
    }
  }
  reset(): void {
    const ses = this.ses, m = this.track.pit?.boxS.length ?? 0; this.rng.state = ses.config.seed ^ 0x626f78;
    ses.entries.forEach((e, i) => {
      e.pit.reset(); e.pit.home = m ? Math.min(m - 1, Math.floor(((ses.entries.length <= m ? i : i % m) * m) / Math.min(m, ses.entries.length))) : 0;
      this.easy[i] = { ...e.vehicle.assists, autoGears: true, autoClutch: true, steerHelp: 0 }; e.strategy.init((e.grid.ai?.seed ?? 1) ^ ses.config.seed, e.grid.ai?.aggression ?? 0.5, ses.config.laps); this.defaultPlan(e);
    });
  }

  // ─── plans
  lapsLeft(e: Entry): number { return this.ses.config.kind === 'race' ? Math.max(0, this.ses.config.laps - this.ses.timing.cars[e.index].laps) : 3; }
  /** What the crew would do if the driver said nothing: fresh tyres for the weather, enough fuel to finish, repairs if needed. */
  defaultPlan(e: Entry): void {
    const p = e.pit.plan, left = this.lapsLeft(e), st = e.vehicle.state; p.compound = this.compoundFor(e, left); p.changeTyres = true; p.repair = repairSeconds(st.damage) > 0;
    const per = this.ses.fuelPerLap(e); p.fuel = per > 0 ? clamp((left + 0.4) * per * 1.03 - st.fuel, 0, e.spec.fuelCapacity - st.fuel) : 0;
  }
  compoundFor(e: Entry, laps: number): CompoundId {
    const c = e.spec.tyres.compounds, wet = this.ses.world.env.wetness, on = e.compound === 'wet' ? e.strategy.wetOff : e.strategy.wetOn; if (wet > on && c.includes('wet')) return 'wet';
    const km = (laps * this.track.length) / 1000, want: CompoundId[] = km < 22 ? ['soft', 'medium', 'hard', 'road'] : km < 60 ? ['medium', 'hard', 'soft', 'road'] : ['hard', 'medium', 'soft', 'road'];
    for (const w of want) if (c.includes(w)) return w; return c[0] ?? e.compound;
  }
  request(e: Entry, plan: PitPlan | null): void {
    const p = e.pit; if (!plan) { if (p.state === 'none' && !p.auto) p.requested = false; return; }
    if (!this.available) return; p.requested = true; p.plan.fuel = plan.fuel; p.plan.compound = plan.compound; p.plan.changeTyres = plan.changeTyres; p.plan.repair = plan.repair;
  }

  /** Should this computer driver come in at the end of this lap? Asked once a lap, before the entry. */
  private decide(e: Entry): void {
    const ses = this.ses, S = e.strategy, T = ses.timing.cars[e.index], race = ses.config.kind === 'race', left = this.lapsLeft(e), st = e.vehicle.state, env = ses.world.env; if (S.decidedLap === T.laps || e.pit.requested) return; S.decidedLap = T.laps; if (!race || left < 2) return;
    let go = false; const per = ses.fuelPerLap(e), wear = e.wear(), wl = e.wearPerLap, toEnd = left - 1 + 0.15;
    if (per > 0 && st.fuel / per < Math.min(toEnd, 1.3)) go = true;
    const c = e.spec.tyres.compounds, wet = e.compound === 'wet';
    if (!wet && c.includes('wet') && env.wetness > S.wetOn && (env.rain > 0.05 || env.wetness > 0.5 || left > 5)) go = true;
    if (wet && c.some(x => x !== 'wet') && env.wetness < S.wetOff && env.rain < 0.1) go = true;
    if (wl > 0 && wear + wl * left > S.wearLimit + 0.15) { // these tyres will not see the flag
      if (wear + wl > S.wearLimit && left > 2) go = true;
      else if (left > 3 && wear > S.wearLimit * 0.6 && e.gapAhead < 1.5 && S.chance(0.15 + 0.4 * S.bold)) go = true; // undercut
    }
    if (st.damage.aero > 0.5 || st.damage.suspension > 0.45) go = go || left > 3;
    if (ses.config.rules.mandatoryPit && e.pits === 0 && (T.laps + 1 >= S.mandatoryLap || left === 2)) go = true;
    if (!go) return;
    this.defaultPlan(e); const p = e.pit.plan; p.changeTyres = p.compound !== e.compound || wear > 0.2 || (wl > 0 && wear + wl * left > S.wearLimit); if (p.compound !== 'wet' && !p.changeTyres) p.compound = e.compound; e.pit.requested = true;
  }

  // ─── 100 Hz
  tick(dt: number): void {
    const pit = this.track.pit; if (!pit) return; const ses = this.ses, t = this.track, L = t.length, lane = this.total - this.approach;
    if (Math.abs(ses.world.env.wetness - this.builtWet) > 0.25) this.speeds(ses.world.env.wetness);
    for (const e of ses.entries) {
      if (e.removed || e.status === 'retired') continue; const p = e.pit, st = e.vehicle.state, a = mod(st.s - this.s0, L), x = a - this.approach;
      // Decide and take over
      if (!e.human && p.state === 'none' && !p.auto && e.status === 'running' && a < this.approach - 60) this.decide(e);
      if (p.requested && !p.auto && p.state === 'none' && e.status === 'running' && a < this.approach - 5 && (!e.human || ses.autoPit)) { if (e.speed > this.vpit[clamp(Math.round(a / STEP), 0, this.n - 1)] * 0.97 || a > this.approach - 100) this.take(e, a); }
      // Which side of the white line
      if (x < 0 || x > lane) { if (p.state !== 'none') this.leave(e); else if (p.auto && x > 0) this.release(e); }
      else {
        const off = t.pitOffset(st.s)!, i = t.index(st.s), w = pit.sign > 0 ? t.wr[i] : t.wl[i], out = pit.sign * st.lat - w, rel = pit.sign * (st.lat - off), straight = t.inPitStraight(st.s), after = !straight && x > lane / 2;
        if (p.state === 'none') { if (out > 0.4 && rel > -pit.halfWidth - 1 && rel < pit.halfWidth + pit.boxDepth + 1 && !after) { p.state = 'lane'; p.served = p.fined = false; p.overBy = p.overFor = p.standing = p.inLane = 0; p.limiter = p.limiter || ses.autoLimiter; if (p.box < 0) p.box = this.allocate(e); ses.emit({ type: 'pit', car: e.index, phase: 'enter' }); } }
        else if (out < -0.4 && (after || x < 20 || !p.auto)) { const want = p.requested && !p.served && !after; this.leave(e); p.requested = want; } // a driver who only ran wide at the entry is back on the road: no limiter, no fine, and the stop is still wanted
        if (p.state !== 'none') {
          p.inLane += dt; const over = straight ? e.speed - pit.speedLimit : 0;
          if (over > PIT.tolerance) { p.overBy = Math.max(p.overBy, over); p.overFor += dt; } else if (p.overFor > 0) p.overFor += dt;
          if (!p.fined && p.overFor > 0.6) { p.fined = true; ses.penalise(e.index, p.overBy > 6 ? PIT.speedPenaltyBig : PIT.speedPenalty, 'Speeding in the pit lane'); }
          if (p.state === 'lane' && !p.served && !p.auto) { p.standing = straight && e.speed < 0.5 && rel > 0.7 ? p.standing + dt : 0; if (p.standing > 0.3) { p.box = this.nearestBox(st.s); this.serve(e); } }
        }
      }
      if (p.state === 'box') this.work(e, dt);
      if (p.auto && (p.state as string) !== 'box') this.drive(e, a, dt);
    }
  }
  private vAt(a: number): number { return this.vmax[clamp(Math.round(a / STEP), 0, this.n - 1)]; }
  private take(e: Entry, a: number): void { const p = e.pit; p.auto = true; p.latTake = e.vehicle.state.lat; p.aTake = a; p.blocked = p.autoFor = 0; p.ease = 1; p.box = this.allocate(e); this.swapAssists(e, true); }
  /** The autopilot always shifts for itself, whatever the driver has chosen. */
  private swapAssists(e: Entry, on: boolean): void { const v = e.vehicle, own = this.easy[e.index]!; if (!e.human) return; if (on) { e.ownAssists = v.assists; v.assists = Object.assign(own, v.assists, { autoGears: true, autoClutch: true, steerHelp: 0 }); } else if (e.ownAssists) { v.assists = e.ownAssists; e.ownAssists = null; } }
  private release(e: Entry): void { const p = e.pit; if (p.auto) this.swapAssists(e, false); p.auto = false; p.box = -1; p.requested = false; p.limiter = false; }
  private leave(e: Entry): void { const p = e.pit; p.state = 'none'; p.served = false; this.release(e); this.ses.emit({ type: 'pit', car: e.index, phase: 'exit' }); }
  /** The car was lifted out of the lane (reset or retired). */
  cancel(e: Entry): void { if (e.pit.state !== 'none') this.leave(e); else this.release(e); }

  private taken(box: number, me: Entry): boolean { for (const o of this.ses.entries) if (o !== me && !o.removed && o.pit.box === box && !(o.pit.served && o.pit.state === 'lane')) return true; return false; }
  private allocate(e: Entry): number { const m = this.track.pit!.boxS.length, h = e.pit.home; for (let k = 0; k < m; k++) { if (h + k < m && !this.taken(h + k, e)) return h + k; if (h - k >= 0 && !this.taken(h - k, e)) return h - k; } return -1; }
  private nearestBox(s: number): number { const B = this.track.pit!.boxS; let b = 0, bd = 1e9; for (let i = 0; i < B.length; i++) { const d = Math.abs(loopDelta(B[i], s, this.track.length)); if (d < bd) { bd = d; b = i; } } return b; }

  // ─── the stop
  private serve(e: Entry): void {
    const p = e.pit, pl = p.plan, st = e.vehicle.state, formula = e.spec.class === 'formula'; if (!p.requested) this.defaultPlan(e);
    p.state = 'box'; p.elapsed = 0; p.waiting = 0; e.pits++;
    const slip = this.rng.next() < 0.04 ? this.rng.range(2, 4.5) : 0, fuel = clamp(pl.fuel, 0, e.spec.fuelCapacity - st.fuel), tf = fuel > 0.05 ? PIT.fuelSetup + fuel / PIT.fuelRate : 0, tt = pl.changeTyres ? tyreTime(e.spec) * this.rng.range(0.94, 1.12) + slip : 0; p.repairTime = pl.repair ? repairSeconds(st.damage) : 0;
    // Single-seaters are refuelled while the tyres are changed. Everyone else may only touch the car once the hose is off. Repairs run beside the tyres.
    const from = formula ? 0 : tf; p.fuelLeft = fuel; p.fuelFrom = PIT.fuelSetup; p.tyresAt = pl.changeTyres ? from + tt : -1; p.repairFrom = from; p.serviceLeft = Math.max(tf, from + tt, from + p.repairTime, 1);
    this.ses.emit({ type: 'pit', car: e.index, phase: 'box' });
  }
  private work(e: Entry, dt: number): void {
    const p = e.pit, st = e.vehicle.state, ses = this.ses; p.elapsed += dt; p.serviceLeft = Math.max(0, p.serviceLeft - dt);
    if (p.fuelLeft > 0 && p.elapsed > p.fuelFrom) { const q = Math.min(p.fuelLeft, PIT.fuelRate * dt); st.fuel = Math.min(e.spec.fuelCapacity, st.fuel + q); p.fuelLeft -= q; e.fuelled = true; if (p.fuelLeft <= 1e-9) e.vehicle.service?.({ fuel: st.fuel }); }
    if (p.repairTime > 0 && p.elapsed > p.repairFrom) { repairDamage(st.damage, dt / p.repairTime); if (p.elapsed > p.repairFrom + p.repairTime) p.repairTime = 0; }
    if (p.tyresAt >= 0 && p.elapsed >= p.tyresAt) { p.tyresAt = -1; ses.fitTyres(e, p.plan.compound as CompoundId); }
    if (p.serviceLeft > 0) return;
    p.waiting += dt; if (!this.clear(e) && p.waiting < 12) return;
    p.state = 'lane'; p.served = true; p.requested = false; p.standing = 0; p.blocked = 0; this.defaultPlan(e); ses.emit({ type: 'pit', car: e.index, phase: 'leave' });
  }
  /** Safe release: nobody coming down the lane who would have to brake. */
  private clear(e: Entry): boolean {
    const L = this.track.length, B = this.track.pit!.boxS; for (const o of this.ses.entries) {
      if (o === e || o.removed || o.pit.state !== 'lane' || o.speed < 1) continue; const d = loopDelta(o.vehicle.state.s, e.vehicle.state.s, L); if (d < -7 || d > o.speed * 1.8 + 8) continue;
      if (!o.pit.served && o.pit.auto && o.pit.box >= 0 && loopDelta(B[o.pit.box], B[Math.max(0, e.pit.box)], L) > 5) continue; return false;
    } return true;
  }

  // ─── autopilot
  /** Sideways position of the path at `a` metres from the start of the approach. */
  private pathLat(e: Entry, a: number): number {
    const p = e.pit, t = this.track, pit = t.pit!; if (a > this.total) a = this.total; let i = a / STEP; const s = this.s0 + a;
    if (a < this.approach) { const edge = this.lat[Math.ceil(this.approach / STEP)], f = smoothstep(Math.min(p.aTake, this.approach - 60), this.approach - 4, a), k = t.index(s); return clamp(p.latTake + (edge - p.latTake) * f, 1.2 - t.wl[k], t.wr[k] - 1.2); }
    i = Math.min(i, this.n - 1.001); const j = i | 0, b = this.lat[Math.min(this.n - 1, j + 1)], c = Number.isNaN(this.lat[j]) ? b : this.lat[j]; let q = c + (b - c) * (i - j);
    if (p.box >= 0) { const d = loopDelta(s, pit.boxS[p.box], t.length), f = d > 0 ? (p.served ? 0 : 1 - smoothstep(1, PIT.swing + 1, d)) : 1 - smoothstep(1, PIT.swing + 1, -d); q += pit.sign * PIT.boxLat * f; } return q;
  }
  private drive(e: Entry, a: number, dt: number): void {
    const t = this.track, pit = t.pit!, L = t.length, p = e.pit, st = e.vehicle.state, c = e.vehicle.controls, v = Math.max(0, st.speed); let vt = this.vAt(a + v * 0.12), stop = -1;
    if (!p.served) { // stop in the box, or short of the first one when all are busy
      if (p.box < 0) p.box = this.allocate(e); const target = p.box >= 0 ? loopDelta(st.s, pit.boxS[p.box], L) : loopDelta(st.s, pit.boxS[0], L) - 22, near = a > this.approach || target < 200;
      if (near && target > -3) {
        stop = target;
        vt = Math.min(vt, Math.sqrt(2 * 3.2 * Math.max(0, target - 0.1)) + (target > 0.25 ? 0.5 : 0)); if (p.box >= 0 && target < 14) vt = Math.min(vt, 9);
        if (p.box >= 0 && target < 0.4 && e.speed < 0.35) { p.standing += dt; if (p.standing > 0.15 && p.state === 'lane') { this.serve(e); return; } } else p.standing = 0;
        if (target < 0.25) vt = 0;
      } else if (near && target <= -3) p.served = true; // overshot: carry on, it can come again
    }
    for (const o of this.ses.entries) { if (o === e || o.removed) continue; const d = loopDelta(st.s, o.vehicle.state.s, L); if (d <= 0 || d > 45) continue; const merging = o.pit.auto && o.pit.state === 'none' && p.state === 'none'; /* everyone coming in ends up in one line: whoever is behind makes room early */ if (!merging && Math.abs(o.vehicle.state.lat - (d < 12 ? st.lat : this.pathLat(e, a + d))) > 2.3) continue; const free = d - (e.length + o.length) / 2 - 2.5; vt = Math.min(vt, free > 0 ? Math.sqrt(o.speed * o.speed + 7 * free) : Math.max(o.speed * 0.7, o.speed - 2.5)); }
    p.autoFor += e.vTrack < -0.5 ? dt * 6 : p.box >= 0 ? dt : 0; if (p.autoFor > 80) { this.ses.resetToTrack(e.index, a > this.approach ? mod(pit.sExit + 8, L) : undefined); return; } // spun or lost
    p.blocked = e.speed < 0.3 && p.state === 'lane' && vt < 0.5 && p.box >= 0 ? p.blocked + dt : 0; if (p.blocked > 20) { this.ses.resetToTrack(e.index, mod(pit.sExit + 8, L)); return; }
    // Steering: pure pursuit on the path
    const look = clamp(v * 0.75, 5, 26), q = st.quat; t.pointAt(this.s0 + a + look, this.pathLat(e, a + look), this.p); const dx = this.p.x - st.pos.x, dz = this.p.z - st.pos.z;
    const fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y), h = Math.sqrt(fx * fx + fz * fz) || 1, right = (dz * fx - dx * fz) / h, d2 = dx * dx + dz * dz;
    c.steer = clamp(Math.atan((e.spec.wheelbase * 2 * right) / Math.max(4, d2)) / e.spec.steerLock, -1, 1);
    const err = vt - v; c.handbrake = 0; c.clutch = 0; c.throttle = err > 0 ? clamp01(0.12 + err * 0.3) * (Math.abs(c.steer) > 0.6 ? 0.6 : 1) : err > -0.4 ? 0.05 : 0; c.brake = err < -0.4 ? clamp((-err - 0.4) * 0.22, 0.03, 0.75) : 0; 
    // The path slows down ahead: brake for it in advance instead of chasing the error
    const dd = Math.max(4, v * 0.45), va = this.vAt(a + dd), ff = va < v ? (v * v - va * va) / (2 * dd) : 0; if (ff > 1.5 && err < 0.6) { c.throttle = 0; c.brake = Math.max(c.brake, clamp((ff - 0.8) / 11 - err * 0.12, 0, 0.8)); }
    if (a < this.approach && this.curve[Math.round(a / STEP)] > 1 / 250) c.brake = Math.min(c.brake, 0.4); // do not stamp on it in a corner
    if (stop > 0 && stop < 30 && v > 0.4) { const need = (v * v) / (2 * Math.max(0.05, stop - 0.05)); if (need > 2.2) { c.throttle = 0; c.brake = Math.max(c.brake, clamp(need / 11, 0, 0.9)); } }
    let slip = 0; for (const w of st.wheels) if (w.slipRatio > 0 && w.slip > slip) slip = w.slip; p.ease = slip > 1 ? Math.max(0.04, p.ease * (slip > 2 ? 0.7 : 0.88)) : Math.min(1, p.ease + 0.01); c.throttle *= p.ease;
    if (vt < 0.05) { c.throttle = 0; c.brake = Math.max(c.brake, 0.6); }
  }
  /** Speed limiter: runs every step on the controls the car is about to get. */
  limit(e: Entry): void {
    const pit = this.track.pit!, c = e.vehicle.controls, over = e.speed - (pit.speedLimit - 0.3); if (!this.track.inPitStraight(e.vehicle.state.s)) return;
    if (over > 0) { c.throttle = 0; if (over > 0.3) c.brake = Math.max(c.brake, 0.12); } else if (over > -1.5) c.throttle = Math.min(c.throttle, 0.1 - over * 0.6);
  }
}
