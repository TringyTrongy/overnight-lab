// The stewards: track limits, corner cutting, jump starts, contact, flags, stuck and broken cars.
// Runs at 100 Hz (RULE_STEPS physics steps), never allocates except when something happens.
import { clamp, loopDelta, mod } from '../core/math';
import type { SimEvent } from '../core/types';
import type { TrackModel } from '../track/model';
import type { Entry, RaceSession } from './session';

export const RULES = {
  /** Free warnings before track limits cost time. */
  limitWarnings: 3, limitPenalty: 5,
  jumpPenalty: 5, jumpDistance: 0.25,
  /** Metres of road saved that make a cut, and the time allowed to give it back. */
  cutMetres: 4, giveBackTime: 6,
  /** A cut of this many metres skips a piece of the circuit: lifting cannot repay it, and coming back slowly or by a reset does not excuse it. */
  skipMetres: 60,
  contactDv: 1.2, contactClosing: 2.5, contactPenalty: 5, contactEvery: 3,
  yellowSpeed: 7, yellowAfter: 0.8, yellowHold: 2,
  mandatoryPitPenalty: 45,
  /** Computer drivers: seconds without moving before being put back on the road, and how often. */
  stuckTime: 6, maxResets: 3,
  /** Seconds held after a reset to the track in a race. */
  resetHold: 4,
  /** A knock of at least this, m/s, from another car excuses an excursion that begins within pushTime s. */
  pushDv: 0.4, pushTime: 2,
  /** Seconds without fuel and nearly standing in the pit lane before the car is given up: time to reach the box. */
  dryInLane: 6,
  parkAfter: 8,
} as const;

/** What the stewards remember about one car. */
export class RuleState {
  off = false; offFor = 0; onFor = 0; offAt = 0; vIn = 0; gain = 0; dist = 0; spoiled = false; skipSeen = 0; lastProgress = 0;
  warnings = 0; contacts = 0; owe = 0; oweUntil = 0; cutGain = 0; cuts = 0;
  jumped = false; gridS = 0; pushedAt = -1e9; dryFor = 0;
  slowFor = 0; stuckFor = 0; flipFor = 0; wrongFor = 0; wrongWay = false; resets = 0; blue = false; blueFor = 0; yellowCaused = false;
  reset(): void {
    this.off = this.spoiled = this.jumped = this.wrongWay = this.blue = this.yellowCaused = false;
    this.offFor = this.onFor = this.offAt = this.vIn = this.gain = this.dist = this.skipSeen = this.lastProgress = this.warnings = this.contacts = this.owe = this.oweUntil = this.cutGain = this.cuts = this.gridS = this.slowFor = this.stuckFor = this.flipFor = this.wrongFor = this.resets = this.blueFor = this.dryFor = 0; this.pushedAt = -1e9;
  }
}

export class Rules {
  private readonly ses: RaceSession; private readonly track: TrackModel;
  /** Legal width each side: road, edge line and kerb. */
  readonly edgeL: Float32Array; readonly edgeR: Float32Array;
  /** Sectors under yellow, with the car that caused it (-1 none). */
  readonly yellow: Int16Array = new Int16Array(3).fill(-1); private readonly yellowUntil = new Float64Array(3);
  private readonly pairUntil: Float64Array; private readonly n: number;

  constructor(ses: RaceSession) {
    this.ses = ses; const t = (this.track = ses.track); this.n = ses.entries.length; this.pairUntil = new Float64Array(this.n * this.n);
    this.edgeL = new Float32Array(t.n); this.edgeR = new Float32Array(t.n);
    for (let i = 0; i < t.n; i++) { this.edgeL[i] = t.wl[i] + t.kerbAt(i * t.ds, 'L').width; this.edgeR[i] = t.wr[i] + t.kerbAt(i * t.ds, 'R').width; }
  }
  reset(): void { this.yellow.fill(-1); this.yellowUntil.fill(0); this.pairUntil.fill(0); for (const e of this.ses.entries) { e.rules.reset(); e.rules.gridS = e.vehicle.state.s; } }

  /** Metres by which the car's innermost wheel is beyond the legal edge: positive on the right, negative on the left, 0 when any wheel is legal. */
  beyond(e: Entry): number {
    const st = e.vehicle.state, q = st.quat, t = this.track, i = t.index(st.s), tx = t.tx[i], tz = t.tz[i];
    const fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y), fr = fz * tx - fx * tz, c = Math.abs(fx * tx + fz * tz) * e.halfTrack, a = st.lat + fr * e.toFront, b = st.lat - fr * e.toRear;
    const r = (a < b ? a : b) - c - this.edgeR[i]; if (r > 0) return r; const l = (a > b ? a : b) + c + this.edgeL[i]; return l < 0 ? l : 0;
  }
  /** Is the car on the tarmac of the pit lane, its entry or its exit? */
  inPitArea(s: number, lat: number): boolean { const p = this.track.pit; if (!p) return false; const o = this.track.pitOffset(s); if (o === null) return false; const d = (lat - o) * p.sign; return d > -p.halfWidth - 1.5 && d < p.halfWidth + p.boxDepth + 1.5; }

  /** Before the green light. */
  watchStart(e: Entry): void {
    const r = e.rules, ses = this.ses; if (r.jumped || !ses.config.rules.jumpStart || loopDelta(r.gridS, e.vehicle.state.s, this.track.length) < RULES.jumpDistance) return;
    r.jumped = true; ses.penalise(e.index, RULES.jumpPenalty, 'Jump start');
  }

  tick(dt: number): void {
    const ses = this.ses, now = ses.clock, race = ses.config.kind === 'race', since = now - ses.greenAt, live = ses.phase === 'green' || ses.phase === 'finished';
    if (!live) { if (ses.phase === 'lights') for (const e of ses.entries) this.watchStart(e); return; }
    for (const e of ses.entries) {
      if (e.removed) continue;
      const r = e.rules, st = e.vehicle.state, v = e.speed;
      if (e.status !== 'retired') { this.limits(e, dt, now, race); this.cutting(e, dt, now); }
      // Wrong way
      if (e.vTrack < -3 && v > 3) r.wrongFor += dt; else r.wrongFor = e.vTrack > 1 ? 0 : Math.max(0, r.wrongFor - dt); r.wrongWay = r.wrongFor > 0.7;
      // Slow or stopped where others race
      const i = this.track.index(st.s), w = st.lat > 0 ? this.track.wr[i] : this.track.wl[i], held = e.pit.state !== 'none' || e.pit.auto;
      const danger = !held && since > 12 && v < RULES.yellowSpeed && (Math.abs(st.lat) < w + 2.5 || e.status === 'retired');
      r.slowFor = danger ? r.slowFor + dt : 0;
      if (ses.config.rules.flags && this.n > 1 && r.slowFor > RULES.yellowAfter) { const k = ses.sectorOf(st.s); this.yellowUntil[k] = now + RULES.yellowHold; if (this.yellow[k] < 0) { this.yellow[k] = e.index; ses.emit({ type: 'flag', flag: 'yellow', car: e.index, sector: k }); } }
      if (e.status === 'running') this.health(e, dt, now, since, race, held); else if (e.status === 'retired' && now - e.stoppedAt > RULES.parkAfter) ses.park(e.index);
    }
    for (let k = 0; k < 3; k++) if (this.yellow[k] >= 0 && now > this.yellowUntil[k]) { this.yellow[k] = -1; ses.emit({ type: 'flag', flag: 'green', car: null, sector: k }); }
  }

  private limits(e: Entry, dt: number, now: number, race: boolean): void {
    const ses = this.ses, r = e.rules, st = e.vehicle.state, T = ses.timing.cars[e.index]; let b = this.beyond(e); if (b !== 0 && (e.pit.auto || this.inPitArea(st.s, st.lat))) b = 0;
    const step = T.progress - r.lastProgress; r.lastProgress = T.progress;
    if (T.skipped > r.skipSeen + 1) { r.gain += T.skipped - r.skipSeen; if (!r.off && b === 0) this.offStart(e, now); } r.skipSeen = T.skipped;
    if (b !== 0) {
      r.onFor = 0; r.offFor += dt; if (!r.off && r.offFor > 0.035) this.offStart(e, now);
      if (r.off && step > 0 && step < 5) { const i = this.track.index(st.s), k = this.track.curvature[i], left = st.lat < 0; if (k > 0 === left) r.gain += step * Math.abs(k) * Math.max(0, Math.abs(st.lat) - (left ? this.track.wl[i] : this.track.wr[i])); }
    } else {
      r.offFor = 0; if (!r.off) return; r.onFor += dt; if (r.onFor < 0.1) return;
      r.off = false; ses.emit({ type: 'offtrack', car: e.index, on: false }); this.judge(e, now, race);
    }
  }
  private offStart(e: Entry, now: number): void {
    const r = e.rules; r.off = true; r.offAt = now; r.vIn = e.speed; r.spoiled = now - r.pushedAt < RULES.pushTime; r.onFor = 0; r.gain = Math.max(0, r.gain); this.ses.emit({ type: 'offtrack', car: e.index, on: true });
    if (this.ses.config.rules.trackLimits) this.ses.timing.invalidate(e.index);
  }
  private judge(e: Entry, now: number, race: boolean): void {
    const ses = this.ses, r = e.rules, gain = r.gain; r.gain = 0; if (!race || !ses.config.rules.trackLimits || e.status !== 'running') return;
    if (gain > RULES.skipMetres) return this.skipped(e, gain, now - r.offAt);
    const slow = e.speed < r.vIn * 0.8, long = now - r.offAt > 6; if (r.spoiled) return;
    if (gain > RULES.cutMetres && e.speed > r.vIn * 0.55) {
      const g = gain / Math.max(10, (e.speed + r.vIn) / 2); if (e.speed < r.vIn * 0.7 && g < 0.6) return; // the slide cost more than the cut gave
      r.cutGain = Math.max(r.cutGain, g); r.owe = Math.min(3, g + 0.3); r.oweUntil = now + RULES.giveBackTime; ses.warn(e.index, 'Corner cut: slow down to give the time back');
    } else if (!slow && !long && now - ses.greenAt > 15) {
      r.warnings++; if (r.warnings <= RULES.limitWarnings) ses.warn(e.index, `Track limits: warning ${r.warnings} of ${RULES.limitWarnings}`); else ses.penalise(e.index, RULES.limitPenalty, 'Track limits');
    }
  }
  /** A piece of the circuit was left out: the time it takes to drive it, less the time spent off the road, and a bit on top. */
  private skipped(e: Entry, metres: number, spent: number): void { const saved = metres / Math.max(25, e.rules.vIn) - spent; if (saved > 0) this.ses.penalise(e.index, Math.ceil(saved * 1.2) + 1, 'Part of the circuit skipped'); }
  /** The car is about to be put back on the road, which takes `held` seconds. What it cut before that still counts. */
  beforeReset(e: Entry, held: number): void {
    const ses = this.ses, r = e.rules, gain = r.gain + Math.max(0, ses.timing.cars[e.index].skipped - r.skipSeen); if (ses.config.kind === 'race' && ses.config.rules.trackLimits && e.status === 'running' && gain > RULES.skipMetres) this.skipped(e, gain, (r.off ? ses.clock - r.offAt : 0) + held); r.skipSeen = ses.timing.cars[e.index].skipped;
  }
  private cutting(e: Entry, dt: number, now: number): void {
    const r = e.rules; if (r.owe <= 0) return; const st = e.vehicle.state;
    if (st.throttle < 0.3 && e.vehicle.controls.throttle < 0.3) r.owe -= dt * (st.brake > 0.1 ? 1 : 0.5); else if (e.speed < r.vIn * 0.6) r.owe -= dt;
    if (r.owe <= 0) { r.owe = 0; r.cutGain = 0; this.ses.warn(e.index, 'Time given back, thank you'); } else if (now > r.oweUntil) this.settle(e);
  }
  /** Turns a debt still open into a penalty. Also called at the flag. */
  settle(e: Entry): void { const r = e.rules; if (r.owe <= 0) return; r.owe = 0; r.cuts++; this.ses.penalise(e.index, clamp(Math.ceil(r.cutGain * 2), 3, 10), 'Corner cutting'); r.cutGain = 0; }

  /** Who hit whom. Speeds are from before the contact. */
  hit(ev: Extract<SimEvent, { type: 'hit' }>): void {
    const ses = this.ses, a = ses.entries[ev.car]; if (!a) return; if (ev.other === null) { a.rules.spoiled = true; return; }
    const b = ses.entries[ev.other]; if (!b || !ses.config.rules.penalties || ses.config.kind !== 'race' || ses.phase !== 'green') return;
    this.pushed(a, b, ev.impulse); const lo = Math.min(a.index, b.index), k = lo * this.n + Math.max(a.index, b.index), now = ses.clock; if (now < this.pairUntil[k]) return;
    const d = loopDelta(a.vehicle.state.s, b.vehicle.state.s, this.track.length), rear = d > 0 ? a : b, front = d > 0 ? b : a, reach = (a.length + b.length) / 2;
    const closing = rear.prevVTrack - front.prevVTrack, early = now - ses.greenAt < 12 ? 2 : 1;
    if (Math.abs(d) < reach * 0.55 || Math.abs(d) > reach * 1.6 || closing < RULES.contactClosing * early || ev.impulse / Math.min(a.spec.mass, b.spec.mass) < RULES.contactDv * early) return;
    if (front.status === 'retired' || rear.status !== 'running' || front.pit.state !== 'none') return;
    this.pairUntil[k] = now + 4; const r = rear.rules; r.contacts++;
    if (r.contacts % RULES.contactEvery === 0) ses.penalise(rear.index, RULES.contactPenalty, `Avoidable contact with ${front.grid.name}`); else ses.warn(rear.index, `Avoidable contact with ${front.grid.name}`);
  }

  /** Being hit from behind or leaned on is no fault of the driver who then leaves the road. Whoever ran into the back of somebody has no such excuse. */
  private pushed(a: Entry, b: Entry, impulse: number): void {
    const d = loopDelta(a.vehicle.state.s, b.vehicle.state.s, this.track.length), beside = Math.abs(d) < (a.length + b.length) * 0.275, now = this.ses.clock;
    if ((beside || d < 0) && impulse / a.spec.mass > RULES.pushDv) { a.rules.pushedAt = now; a.rules.spoiled = true; }
    if ((beside || d > 0) && impulse / b.spec.mass > RULES.pushDv) { b.rules.pushedAt = now; b.rules.spoiled = true; }
  }

  private health(e: Entry, dt: number, now: number, since: number, race: boolean, held: boolean): void {
    const ses = this.ses, r = e.rules, st = e.vehicle.state, q = st.quat, ai = !e.human, still = e.speed < 1.2 && since > 8 && !e.isHeld(now);
    r.flipFor = 1 - 2 * (q.x * q.x + q.z * q.z) < 0.25 ? r.flipFor + dt : 0;
    r.stuckFor = still && !held ? r.stuckFor + dt : 0;
    if (race) {
      r.dryFor = st.fuel <= 0 && e.speed < 1.5 && since > 5 && e.pit.state !== 'box' ? r.dryFor + dt : 0;
      if (r.dryFor > (e.pit.state === 'lane' && !e.pit.served ? RULES.dryInLane : 0)) return ses.retire(e.index, 'Out of fuel');
      if (st.damage.engine >= 0.995) return ses.retire(e.index, 'Engine failure');
      if (ai && (st.damage.suspension >= 0.97 || st.damage.aero + st.damage.front >= 1.95)) return ses.retire(e.index, 'Accident damage');
    }
    if (ai && (r.stuckFor > RULES.stuckTime || r.flipFor > 3 || r.wrongFor > 6)) { if (++r.resets > RULES.maxResets && race) return ses.retire(e.index, 'Stuck'); ses.resetToTrack(e.index); }
  }

  /** Blue flags, at a low rate: somebody at least most of a lap ahead is close behind. */
  blues(): void {
    const ses = this.ses, L = this.track.length, on = ses.config.kind === 'race' && ses.config.rules.flags && ses.phase === 'green';
    for (const e of ses.entries) {
      const r = e.rules; let blue = false;
      if (on && e.status === 'running' && !e.removed && e.pit.state === 'none') { const p = ses.timing.cars[e.index].progress; for (const o of ses.entries) { if (o === e || o.status !== 'running' || o.pit.state !== 'none' || ses.timing.cars[o.index].progress < p + L * 0.5) continue; const d = mod(e.vehicle.state.s - o.vehicle.state.s, L); if (d < Math.max(25, o.speed * 1.1)) { blue = true; break; } } }
      if (blue && !r.blue) ses.emit({ type: 'flag', flag: 'blue', car: e.index, sector: ses.sectorOf(e.vehicle.state.s) }); r.blue = blue;
    }
  }
}
