// The race itself: grid, lights, green, flag, results. Owns the world, the timing, the stewards and the pit lane.
// Everything it drives comes in through SessionDeps, so tests can run it with mock cars and it never imports the physics or the AI.
import { clamp, loopDelta, mod, quat, v3, type Quat, type V3 } from '../core/math';
import { Rng } from '../core/rng';
import { PHYS_DT, defaultEnvironment, makeControls, type Assists, type CarSetup, type CarSpec, type CarState, type CompoundId, type DriverControls, type Environment, type GridEntry, type RaceConfig, type RaceResult, type RaceResultRow, type RacingLine, type SimEvent } from '../core/types';
import type { PitPlan } from '../app/api';
import type { TrackModel } from '../track/model';
import { fuelForLap } from './fuel';
import { uniqueCodes } from './names';
import { PitLaneControl, PitState, Strategy } from './pits';
import { RULES, Rules, RuleState } from './rules';
import { Timing, type ReferenceLap } from './timing';

// ─── what the session needs from others. The real classes fit these shapes.
export interface VehicleLike {
  readonly spec: CarSpec; readonly setup: CarSetup; readonly state: CarState; readonly controls: DriverControls; assists: Assists;
  place(track: TrackModel, pos: V3, quat: Quat, speed?: number): void;
  /** Pit stop: kg in the tank afterwards, or new tyres of a compound, warm from the blankets. */
  service?(o: { fuel?: number; compound?: CompoundId }): void;
}
export interface WorldLike { readonly vehicles: VehicleLike[]; env: Environment; readonly events: SimEvent[]; time: number; add(v: VehicleLike): number; step(): void;
  /** Used when there: put a car somewhere, take it out of the simulation, let it pass through others for a moment. */
  teleport?(i: number, s: number, lat: number, speed?: number): void; remove?(i: number): void; ghostFor?(i: number, seconds: number): void }
export interface AiLike { drive(self: VehicleLike, index: number, world: WorldLike, dt: number): void }
export interface AiRequest { entry: GridEntry; index: number; skill: number; aggression: number; seed: number; spec: CarSpec; setup: CarSetup; vehicle: VehicleLike; world: WorldLike; track: TrackModel }
export interface SessionDeps {
  track: TrackModel;
  /** Car data with the entry's upgrades applied. */
  car(entry: GridEntry): CarSpec;
  setup(spec: CarSpec, entry: GridEntry): CarSetup;
  /** The world applies config.weather and config.timeScale itself. Called again on restart. */
  createWorld(track: TrackModel, env: Environment, config: RaceConfig): WorldLike;
  createVehicle(spec: CarSpec, setup: CarSetup, assists: Assists): VehicleLike;
  createAi(o: AiRequest): AiLike;
  /** Racing line for a car, if known: used for the rolling start. */
  line?(index: number): RacingLine | null;
}
export interface SessionOptions {
  /** Seconds on the grid before the first light, default 2. */
  gridTime?: number;
  /** Stay on the grid until begin() is called, for loading screens and grid shots. */
  waitForBegin?: boolean;
  /** Call the computer drivers every n steps, default 1. */
  aiEvery?: number;
}

export class Entry {
  readonly index: number; readonly grid: GridEntry; readonly human: boolean; readonly short: string; readonly spec: CarSpec; readonly setup: CarSetup;
  vehicle: VehicleLike; ai: AiLike | null = null; ownAssists: Assists | null = null;
  status: 'running' | 'finished' | 'retired' = 'running'; retireReason = '';
  /** 1 = first. */
  position = 1; gridPosition = 1; toldPosition = 1;
  penalty = 0; pits = 0; compound: CompoundId;
  finishTime = NaN; finishLaps = 0; stoppedAt = 0; parkedAt = 0;
  /** Lifted off the circuit and parked. */
  removed = false; frozen = false;
  /** Held on the brakes until this session time. */
  holdUntil = -1; reaction = 0;
  /** Ground speed and speed along the track after this step and before it, m/s. */
  speed = 0; vTrack = 0; prevVTrack = 0;
  /** Seconds, updated 20 times a second. NaN when unknown. In practice: differences of best laps. */
  gapAhead = NaN; gapLeader = NaN; lapsDown = 0;
  fuelPerLap = 0; fuelGuess = -1; wearPerLap = 0; fuelMark = 0; wearMark = 0; markProgress = 0; fuelled = false; tyresChanged = false;
  readonly toFront: number; readonly toRear: number; readonly halfTrack: number; readonly length: number;
  readonly rules = new RuleState(); readonly pit = new PitState(); readonly strategy = new Strategy();
  constructor(index: number, grid: GridEntry, short: string, spec: CarSpec, setup: CarSetup, vehicle: VehicleLike) {
    this.index = index; this.grid = grid; this.human = grid.ai === null; this.short = short; this.spec = spec; this.setup = setup; this.vehicle = vehicle; this.compound = setup.compound;
    this.toRear = spec.frontWeight * spec.wheelbase; this.toFront = spec.wheelbase - this.toRear; this.halfTrack = Math.min(spec.trackFront, spec.trackRear) / 2; this.length = spec.halfExtents.x * 2;
  }
  wear(): number { const w = this.vehicle.state.wheels; return Math.max(w[0].wear, w[1].wear, w[2].wear, w[3].wear); }
  isHeld(now: number): boolean { return this.holdUntil > now || this.pit.state === 'box'; }
}

const RULE_STEPS = 5, SLOW_STEPS = 25;
const pose = { pos: v3(), quat: quat(), s: 0, lat: 0 };

export class RaceSession {
  readonly config: RaceConfig; readonly track: TrackModel; world: WorldLike; readonly entries: Entry[] = [];
  readonly timing: Timing; readonly rules: Rules; readonly pits: PitLaneControl;
  phase: 'grid' | 'lights' | 'green' | 'finished' = 'grid';
  /** Session time, s, from the first step. Never read from a clock. */
  clock = 0; steps = 0;
  /** Session time of the green light, NaN before. */
  greenAt = NaN;
  /** Red lights lit, 0..5. */
  lights = 0;
  /** Set when the leader has completed the distance. */
  flagOut = false; flagAt = NaN;
  /** Every car is home or out. The session can still be stepped. */
  complete = false;
  /** Index of the human's entry, or -1. */
  readonly player: number;
  /** The app writes the player's inputs here, once a frame. The session passes them on every step and clears the shift flags it has used. */
  readonly playerInput: DriverControls = makeControls();
  /** Drive the player's car through the pits (after requestPit). */
  autoPit = false;
  /** Switch the limiter on at the start of the lane without being asked. */
  autoLimiter = true;
  /** Cars in order, first to last. */
  readonly order: Int16Array;
  private readonly deps: SessionDeps; private readonly opts: Required<SessionOptions>; private readonly rng = new Rng(1);
  private begun = false; private lightsAt = 0; private goAt = 0; private readonly aiAssists: Assists;
  private bufA: SimEvent[] = []; private bufB: SimEvent[] = [];

  constructor(config: RaceConfig, deps: SessionDeps, opts: SessionOptions = {}) {
    this.config = config; this.deps = deps; this.track = deps.track; this.opts = { gridTime: opts.gridTime ?? 2, waitForBegin: opts.waitForBegin ?? false, aiEvery: Math.max(1, opts.aiEvery ?? 1) };
    // Computer cars live with the same wear, fuel and damage as the player
    this.aiAssists = { ...config.assists, abs: 'factory', tc: 'factory', stability: false, autoGears: true, autoClutch: true, steerHelp: 0, racingLine: 'off' };
    this.world = deps.createWorld(this.track, this.startEnv(), config); const codes = uniqueCodes(config.entries.map(e => e.name));
    config.entries.forEach((g, i) => { const spec = deps.car(g), setup = g.setup ?? deps.setup(spec, g), e = new Entry(i, g, codes[i], spec, setup, deps.createVehicle(spec, setup, this.assistsFor(g))); this.entries.push(e); this.world.add(e.vehicle); });
    this.player = this.entries.findIndex(e => e.human); this.order = new Int16Array(this.entries.length);
    this.timing = new Timing(this.track, this.entries.length, { onSector: (c, k, time, delta) => this.emit({ type: 'sector', car: c, sector: k, time, delta }), onLap: (c, lap, time, valid, pb, sb, at) => this.onLap(c, lap, time, valid, pb, sb, at), onMissed: c => this.warn(c, 'Lap not counted: too much of the circuit was missed') });
    this.timing.loose = config.kind !== 'race'; this.rules = new Rules(this); this.pits = new PitLaneControl(this); this.setUp();
  }
  private startEnv(): Environment { return { ...defaultEnvironment(), ...this.track.def.defaultEnv, ...this.config.env }; }
  private assistsFor(g: GridEntry): Assists { return g.ai ? this.aiAssists : { ...this.config.assists }; }

  /** Same track, same field, from the start. Fast: only the light objects (vehicles, world, drivers) are new, so nothing can leak from the last run
   *  and the result is identical to a new session. Read `world` and `entries[i].vehicle` again afterwards. */
  restart(): void {
    const own = this.player >= 0 ? this.entries[this.player].ownAssists ?? this.entries[this.player].vehicle.assists : null; this.world = this.deps.createWorld(this.track, this.startEnv(), this.config);
    for (const e of this.entries) { e.vehicle = this.deps.createVehicle(e.spec, e.setup, this.assistsFor(e.grid)); if (e.human && own) e.vehicle.assists = own; this.world.add(e.vehicle); }
    this.setUp();
  }
  private setUp(): void {
    const kind = this.config.kind; this.rng.state = this.config.seed ^ 0x72616365; this.clock = this.steps = this.lights = 0; this.phase = 'grid'; this.greenAt = this.flagAt = NaN; this.flagOut = this.complete = this.begun = false; this.bufA.length = this.bufB.length = 0; this.world.events.length = 0;
    this.goAt = 0; this.timing.reset(); Object.assign(this.playerInput, makeControls());
    this.entries.forEach((e, i) => {
      e.status = 'running'; e.retireReason = ''; e.position = e.gridPosition = e.toldPosition = i + 1; this.order[i] = i; e.penalty = e.pits = e.finishLaps = e.stoppedAt = e.speed = e.vTrack = e.prevVTrack = e.lapsDown = 0; e.finishTime = e.gapAhead = e.gapLeader = NaN; e.removed = e.frozen = false; e.holdUntil = -1; e.compound = e.setup.compound; e.ownAssists = null;
      e.fuelPerLap = e.wearPerLap = 0; e.fuelGuess = -1; e.fuelled = e.tyresChanged = false; e.reaction = this.rng.range(0.14, 0.3) + (1 - (e.grid.ai?.skill ?? 1)) * 0.15;
      if (kind === 'timetrial') this.placeRolling(e, i); else { this.track.gridSlot(i, pose); this.put(e, pose.s, pose.lat, 0); }
      this.timing.place(i, e.vehicle.state.s, kind === 'race' && e.vehicle.state.s < this.track.length / 2); e.fuelMark = e.vehicle.state.fuel; e.wearMark = 0; e.markProgress = this.timing.cars[i].progress;
      e.ai = e.grid.ai ? this.deps.createAi({ entry: e.grid, index: i, skill: e.grid.ai.skill, aggression: e.grid.ai.aggression, seed: e.grid.ai.seed ^ this.config.seed, spec: e.spec, setup: e.setup, vehicle: e.vehicle, world: this.world, track: this.track }) : null;
      if (kind === 'practice') e.holdUntil = i * 2.5; this.measure(e, 0);
    });
    this.rules.reset(); this.pits.reset(); if (kind !== 'race') { this.phase = 'green'; this.greenAt = 0; this.emit({ type: 'flag', flag: 'green', car: null, sector: null }); }
  }
  private put(e: Entry, s: number, lat: number, speed: number): void {
    if (this.world.teleport) this.world.teleport(e.index, s, lat, speed); else { this.track.poseAt(s, lat, pose); e.vehicle.place(this.track, pose.pos, pose.quat, speed); } const st = e.vehicle.state; st.s = mod(s, this.track.length); st.lat = lat; const c = e.vehicle.controls; Object.assign(c, HOLD);
  }
  /** Time trial: on the road before the line, already at racing speed. Later cars start further back. */
  private placeRolling(e: Entry, i: number): void {
    const t = this.track, L = t.length, line = this.deps.line?.(i) ?? null, from = L - Math.min(320, L * 0.2); let v = 0, lat = 0, go = from;
    // Not in the middle of a bend: go on to where the next 60 m are nearly straight, if that comes in time
    for (let q = from; q < L - 90; q += 10) { let bend = 0; for (let d = 0; d <= 60; d += 10) bend = Math.max(bend, Math.abs(t.curvature[t.index(q + d)])); if (bend < 0.003) { go = q; break; } } const s = go - i * 40;
    if (line) { const k = Math.floor(mod(s, L) / line.ds) % line.n; v = line.speed[k] * 0.96; lat = line.lat[k]; }
    else { v = 62; for (let d = 600; d >= 0; d -= 5) { const k = Math.abs(t.curvature[t.index(s + d)]); v = Math.min(Math.sqrt(v * v + 2 * 7 * 5), Math.sqrt(8.5 / Math.max(k, 0.002))); } lat = (t.interp(t.wr, s) - t.interp(t.wl, s)) / 2; }
    this.put(e, s, lat, v);
  }
  /** Leaves the grid when waitForBegin is set. */
  begin(): void { this.begun = true; }

  // ─── events
  emit(e: SimEvent): void { this.bufA.push(e); }
  /** Everything since the last call. The array is reused by the call after next: read it, do not keep it. */
  drainEvents(): SimEvent[] { const a = this.bufA; this.bufA = this.bufB; this.bufB = a; this.bufA.length = 0; return a; }
  /** A message from the stewards that costs nothing: a penalty event of 0 seconds. */
  warn(i: number, reason: string): void { this.emit({ type: 'penalty', car: i, seconds: 0, reason }); }
  penalise(i: number, seconds: number, reason: string): void { if (this.config.kind !== 'race' || !this.config.rules.penalties) return this.warn(i, reason); this.entries[i].penalty += seconds; this.emit({ type: 'penalty', car: i, seconds, reason }); if (this.entries[i].status === 'finished') this.rank(); }

  // ─── one physics step
  step(): void {
    const t0 = this.clock, kind = this.config.kind; if (this.phase === 'grid' || this.phase === 'lights') this.startProcedure(t0);
    const E = this.entries, n = E.length; for (let i = 0; i < n; i++) this.drive(E[i], t0);
    this.world.step(); this.steps++; const t1 = (this.clock = this.steps * PHYS_DT), T = this.track, inv = 1 / T.ds, racing = this.phase === 'green' || this.phase === 'finished';
    for (let i = 0; i < n; i++) {
      const e = E[i], st = e.vehicle.state, v = st.vel, k = Math.min(T.n - 1, (st.s * inv) | 0); e.prevVTrack = e.vTrack; e.vTrack = v.x * T.tx[k] + v.z * T.tz[k]; e.speed = Math.sqrt(v.x * v.x + v.z * v.z);
      if (!e.removed) this.timing.step(i, st.s, t1, PHYS_DT, e.speed * PHYS_DT);
    }
    const W = this.world.events; if (W.length) { for (let i = 0; i < W.length; i++) { const ev = W[i]; if (ev.type === 'offtrack') continue; /* the stewards have their own, kerbs included */ if (ev.type === 'hit') this.rules.hit(ev); this.bufA.push(ev); } W.length = 0; }
    if (this.steps % RULE_STEPS === 0) { this.rules.tick(RULE_STEPS * PHYS_DT); if (racing) this.pits.tick(RULE_STEPS * PHYS_DT); }
    if (this.steps % SLOW_STEPS === 0) {
      for (let i = 0; i < n; i++) if (E[i].removed && !E[i].frozen && t1 > E[i].parkedAt + 1.5) { E[i].frozen = true; this.world.remove?.(i); } // settled on its springs: no need to simulate it any more
      if (racing) { this.rank(); this.gaps(); this.rules.blues(); } if (kind === 'race' && this.phase !== 'grid' && this.phase !== 'lights') this.checkEnd(); }
  }
  private startProcedure(t: number): void {
    if (this.phase === 'grid') { if (this.opts.waitForBegin && !this.begun) { this.lightsAt = t + this.opts.gridTime; return; } if (!this.opts.waitForBegin) this.lightsAt = this.opts.gridTime; if (t < this.lightsAt - 1e-9) return; this.phase = 'lights'; }
    const lit = Math.min(5, Math.floor(t - this.lightsAt + 1e-9) + 1); if (lit > this.lights) { this.lights = lit; this.emit({ type: 'lights', count: lit }); if (lit === 5) this.goAt = t + this.rng.range(0.6, 2.6); }
    if (this.lights === 5 && t >= this.goAt) { this.phase = 'green'; this.lights = 0; this.greenAt = t; for (const e of this.entries) this.timing.start(e.index, t); this.emit({ type: 'go' }); this.emit({ type: 'flag', flag: 'green', car: null, sector: null }); if (this.config.laps === 1) this.emit({ type: 'flag', flag: 'white', car: this.order[0], sector: null }); }
  }
  private drive(e: Entry, t: number): void {
    const c = e.vehicle.controls, auto = e.pit.auto; if (e.status === 'retired' || e.removed) { copyHold(c); return; }
    const waiting = this.phase === 'grid' || this.phase === 'lights';
    if (e.human) {
      if (!auto) this.passInput(c); else { this.playerInput.shiftUp = this.playerInput.shiftDown = false; }
      // With jump starts on, holding the car during the lights is the driver's job. A car nobody touches is held on the handbrake so it cannot roll.
      if (waiting && (this.phase === 'grid' || !this.config.rules.jumpStart)) holdRevs(c, c.throttle); else if (waiting && e.vehicle.assists.autoClutch && Math.max(c.brake, c.handbrake) > 0.1) holdRevs(c, c.throttle); /* the automatic clutch stays in while the driver holds the car */ else if (waiting && c.throttle < 0.05) c.handbrake = 1;
    } else if (waiting || t < this.greenAt + e.reaction) holdRevs(c, this.lights > 2 || !waiting ? 0.45 : 0);
    else if (!auto && this.steps % this.opts.aiEvery === e.index % this.opts.aiEvery) {
      e.ai!.drive(e.vehicle, e.index, this.world, PHYS_DT * this.opts.aiEvery);
      if (e.rules.owe > 0 && e.speed > 15) c.throttle = 0; if (e.status === 'finished') c.throttle = Math.min(c.throttle, 0.6);
    }
    if (e.holdUntil > t || e.pit.state === 'box') { const r = c.throttle; copyHold(c); if (e.human) c.throttle = r * 0.5; } if (e.pit.limiter) this.pits.limit(e);
  }
  private passInput(c: DriverControls): void {
    const p = this.playerInput; c.steer = p.steer; c.throttle = p.throttle; c.brake = p.brake; c.clutch = p.clutch; c.handbrake = p.handbrake; if (p.gearSelect !== null || c.gearSelect !== null) c.gearSelect = p.gearSelect;
    if (p.shiftUp) { c.shiftUp = true; p.shiftUp = false; } if (p.shiftDown) { c.shiftDown = true; p.shiftDown = false; }
  }

  // ─── laps, order, the flag
  private onLap(i: number, lap: number, time: number, valid: boolean, pb: boolean, sb: boolean, at: number): void {
    const e = this.entries[i]; this.emit({ type: 'lap', car: i, lap, time, valid, personalBest: pb, sessionBest: sb }); this.measure(e, 1); if (this.config.kind !== 'race' || e.status !== 'running') return;
    if (!this.flagOut && lap >= this.config.laps) { this.flagOut = true; this.flagAt = at; this.emit({ type: 'flag', flag: 'chequered', car: i, sector: null }); }
    if (this.flagOut) {
      this.rules.settle(e); if (this.config.rules.mandatoryPit && e.pits === 0 && this.pits.available) this.penalise(i, RULES.mandatoryPitPenalty, 'No pit stop made');
      e.status = 'finished'; e.finishTime = at - this.greenAt; e.finishLaps = lap; this.rank(); this.emit({ type: 'finish', car: i, position: e.position, time: e.finishTime + e.penalty }); this.checkEnd();
    } else if (lap === this.config.laps - 1) this.emit({ type: 'flag', flag: 'white', car: i, sector: null });
  }
  /** Fuel and wear used since the last measurement, turned into figures per lap. */
  private measure(e: Entry, laps: number): void {
    const st = e.vehicle.state, wear = e.wear(), p = this.timing.cars[e.index].progress, d = (p - e.markProgress) / this.track.length;
    if (laps && d > 0.5) { if (!e.fuelled) { const f = Math.max(0, e.fuelMark - st.fuel) / d; e.fuelPerLap = e.fuelPerLap > 0 ? e.fuelPerLap * 0.5 + f * 0.5 : f; } if (!e.tyresChanged) { const w = Math.max(0, wear - e.wearMark) / d; e.wearPerLap = e.wearPerLap > 0 ? e.wearPerLap * 0.5 + w * 0.5 : w; } }
    e.fuelMark = st.fuel; e.wearMark = wear; e.markProgress = p; e.fuelled = e.tyresChanged = false;
  }
  /** kg per lap, from completed laps, or from the lap in progress once a third of it is done. 0 when unknown. */
  fuelPerLap(e: Entry): number { if (e.fuelPerLap > 0 || e.fuelled) return e.fuelPerLap; const d = (this.timing.cars[e.index].progress - e.markProgress) / this.track.length; return d > 0.33 ? Math.max(0, e.fuelMark - e.vehicle.state.fuel) / d : 0; }
  /** kg per lap before anything is measured, from the engine, the length of the lap and how hard an average lap works it. For showing only: nobody's strategy uses it. */
  fuelGuess(e: Entry): number {
    if (e.fuelGuess >= 0) return e.fuelGuess; const use = e.vehicle.assists.fuelUse, t = this.deps.line?.(e.index)?.lapTime ?? 0;
    return (e.fuelGuess = use > 0 ? use * fuelForLap(e.spec, t > 1 ? t : this.track.length / 42) : 0);
  }
  sectorOf(s: number): number { const S = this.track.sectors; return s < S[1] ? 0 : s < S[2] ? 1 : 2; }

  /** Is a ahead of b in the order? `edge` metres of advantage are needed to change places on the road, so side by side does not flicker. */
  private ahead(a: Entry, b: Entry, edge: number): boolean {
    const ta = this.timing.cars[a.index], tb = this.timing.cars[b.index];
    if (this.config.kind !== 'race') { const x = ta.bestLap, y = tb.bestLap; return x < y || (!Number.isNaN(x) && Number.isNaN(y)); }
    const ra = a.status === 'retired', rb = b.status === 'retired'; if (ra !== rb) return rb; const fa = a.status === 'finished', fb = b.status === 'finished';
    if (!ra && this.flagOut) { // everyone still running finishes the lap they are on
      const la = fa ? a.finishLaps : ta.laps + 1, lb = fb ? b.finishLaps : tb.laps + 1; if (la !== lb) return la > lb;
      if (fa && fb) return a.finishTime + a.penalty < b.finishTime + b.penalty - 1e-9; if (fa !== fb) return fa;
    }
    return ta.progress > tb.progress + edge;
  }
  /** Sorts the order and gives out positions. */
  rank(): void {
    const O = this.order, E = this.entries; for (let i = 1; i < O.length; i++) { const x = O[i]; let j = i - 1; while (j >= 0 && this.ahead(E[x], E[O[j]], 0.3)) { O[j + 1] = O[j]; j--; } O[j + 1] = x; }
    for (let i = 0; i < O.length; i++) E[O[i]].position = i + 1; if (this.clock < this.greenAt + 3) { for (const e of E) e.toldPosition = e.position; return; }
    for (const e of E) if (e.position !== e.toldPosition) { this.emit({ type: 'position', car: e.index, from: e.toldPosition, to: e.position }); e.toldPosition = e.position; }
  }
  private gaps(): void {
    const O = this.order, E = this.entries, C = this.timing.cars, L = this.track.length, race = this.config.kind === 'race', lead = E[O[0]];
    for (let i = 0; i < O.length; i++) {
      const e = E[O[i]]; if (i === 0) { e.gapAhead = e.gapLeader = NaN; e.lapsDown = 0; continue; } const a = E[O[i - 1]];
      if (!race) { e.gapAhead = C[e.index].bestLap - C[a.index].bestLap; e.gapLeader = C[e.index].bestLap - C[lead.index].bestLap; continue; }
      if (e.status === 'retired') { e.gapAhead = e.gapLeader = NaN; continue; }
      e.gapAhead = this.between(a, e); e.gapLeader = this.between(lead, e); e.lapsDown = lead.status === 'finished' ? Math.max(0, lead.finishLaps - (e.status === 'finished' ? e.finishLaps : C[e.index].laps + 1)) : Math.max(0, Math.floor((C[lead.index].progress - C[e.index].progress) / L));
    }
  }
  private between(a: Entry, b: Entry): number {
    if (a.status === 'finished' && b.status === 'finished') return b.finishLaps === a.finishLaps ? b.finishTime + b.penalty - a.finishTime - a.penalty : NaN;
    const g = this.timing.gap(a.index, b.index, this.clock); if (!Number.isNaN(g)) return Math.max(0, g); const d = this.timing.cars[a.index].progress - this.timing.cars[b.index].progress; return d >= 0 && d < 400 ? d / Math.max(15, b.speed) : NaN;
  }
  private checkEnd(): void {
    if (this.complete) return; let home = true; for (const e of this.entries) if (e.status === 'running') home = false;
    const best = this.timing.sessionBest, late = this.flagOut && this.clock > this.flagAt + Math.max(90, (Number.isNaN(best) ? 120 : best) * 2);
    if (home || late) { this.complete = true; this.phase = 'finished'; this.rank(); } else if (this.player >= 0 && this.entries[this.player].status !== 'running') this.phase = 'finished';
  }

  // ─── what happens to cars
  retire(i: number, reason = 'Retired'): void {
    const e = this.entries[i]; if (e.status !== 'running') return; this.pits.cancel(e); e.status = 'retired'; e.retireReason = reason; e.stoppedAt = this.clock; this.emit({ type: 'retire', car: i, reason }); this.rank(); if (this.config.kind === 'race' && this.phase === 'green') this.checkEnd();
  }
  /** Lifts a retired car off the road to a quiet place by the barrier. */
  park(i: number): void {
    const e = this.entries[i], t = this.track, s0 = e.vehicle.state.s; if (e.removed) return; e.removed = true; let bs = mod(s0 + 20, t.length), bl = 0, room = -1;
    for (let d = 0; d < t.length; d += 6) {
      const s = mod(s0 + d, t.length), k = t.index(s); for (let q = 0; q < 2; q++) {
        const right = q === 1, half = right ? t.wr[k] : t.wl[k], wall = right ? t.wallR[k] : t.wallL[k], sg = right ? 1 : -1; if (t.pit && t.pit.sign === sg && t.pitOffset(s) !== null) continue; const space = wall - half; if (space <= room) continue;
        const lat = sg * (wall - 1.9); let free = true; for (const o of this.entries) if (o !== e && Math.abs(loopDelta(o.vehicle.state.s, s, t.length)) < 9 && Math.abs(o.vehicle.state.lat - lat) < 4) free = false; if (free) { room = space; bs = s; bl = lat; }
      } if (room > 6) break;
    }
    this.put(e, bs, bl, 0); e.parkedAt = this.clock; e.speed = e.vTrack = 0;
  }
  /** Puts a car back in the middle of the road where it is, or a little before, clear of others. In a race it is held for a few seconds: that is the price. */
  resetToTrack(i: number = this.player, at?: number): void {
    const e = this.entries[i]; if (!e || e.removed || e.status === 'retired' || this.phase === 'grid' || this.phase === 'lights') return; if (e.pit.state !== 'none' || e.pit.auto) this.pits.cancel(e); this.rules.beforeReset(e, e.human ? RULES.resetHold : 1.5); const t = this.track, L = t.length; let s = at ?? e.vehicle.state.s - 5;
    for (let k = 0; k < 40; k++, s -= 6) { let free = true; for (const o of this.entries) if (o !== e && !o.removed) { const d = loopDelta(s, o.vehicle.state.s, L); if (d < 9 && d > -9 - Math.min(40, o.speed * 0.8)) free = false; } if (free) break; }
    s = mod(s, L); this.timing.teleport(i, s); this.timing.invalidate(i); this.put(e, s, (t.interp(t.wr, s) - t.interp(t.wl, s)) / 2, 0); this.world.ghostFor?.(i, 4); e.speed = e.vTrack = e.prevVTrack = 0;
    const r = e.rules; r.off = false; r.gain = r.stuckFor = r.flipFor = r.wrongFor = 0; r.lastProgress = this.timing.cars[i].progress; if (this.config.kind === 'race' && this.phase === 'green') e.holdUntil = this.clock + (e.human ? RULES.resetHold : 1.5);
  }
  /** Fresh tyres in the pits. */
  fitTyres(e: Entry, c: CompoundId): void {
    if (!e.spec.tyres.compounds.includes(c)) c = e.spec.tyres.compounds.includes(e.compound) ? e.compound : e.spec.tyres.compounds[0]; e.compound = c; e.tyresChanged = true; if (e.vehicle.service) e.vehicle.service({ compound: c }); else for (const w of e.vehicle.state.wheels) w.wear = 0; e.wearMark = e.wear();
  }
  /** Ask for a stop at the end of this lap (null takes it back). The plan is copied; `fuel` is kg to ADD. */
  requestPit(plan: PitPlan | null, i: number = this.player): void { const e = this.entries[i]; if (e) this.pits.request(e, plan); }
  setPitLimiter(on: boolean): void { const e = this.entries[this.player]; if (e) e.pit.limiter = on; }
  setAssists(a: Partial<Assists>): void { const e = this.entries[this.player]; if (e) { Object.assign(e.ownAssists ?? e.vehicle.assists, a); if (e.ownAssists) { Object.assign(e.vehicle.assists, a); e.vehicle.assists.autoGears = e.vehicle.assists.autoClutch = true; } } }
  setReference(i: number, ref: ReferenceLap | null): void { this.timing.setReference(i, ref); }

  /** Race time since the green light, s. */
  get time(): number { return Number.isNaN(this.greenAt) ? 0 : this.clock - this.greenAt; }

  /** The classification now. Times include penalties. For cars still running after the flag the time is an estimate and the status says 'running'. bestLap is 0 when there is none. */
  result(): RaceResult {
    this.rank(); const L = this.track.length, race = this.config.kind === 'race', rows: RaceResultRow[] = []; let fast: RaceResult['fastestLap'] = null;
    for (const i of this.order) {
      const e = this.entries[i], c = this.timing.cars[i]; let time = e.finishTime, laps = c.laps; if (e.status === 'finished') laps = e.finishLaps;
      if (e.status === 'retired') time = e.stoppedAt - this.greenAt; else if (e.status === 'running') { time = this.time; if (race && this.flagOut) { const left = (c.laps + 1) * L - c.progress; time += left / clamp(c.progress / Math.max(1, this.time), 10, 100); laps = c.laps + 1; } }
      if (!Number.isNaN(c.bestLap) && (!fast || c.bestLap < fast.time)) fast = { entry: i, time: c.bestLap };
      rows.push({ entry: i, name: e.grid.name, carId: e.grid.carId, position: e.position, grid: e.gridPosition, laps, time: (Number.isNaN(time) ? 0 : time) + e.penalty, bestLap: Number.isNaN(c.bestLap) ? 0 : c.bestLap, penalty: e.penalty, status: e.status, pits: e.pits, human: e.human });
    }
    // Between the flag and the last car home a penalty already counts: places go by the time each car is going to have
    if (race && this.flagOut && !this.complete) { rows.sort((a, b) => Number(a.status === 'retired') - Number(b.status === 'retired') || (a.status === 'retired' ? a.position - b.position : b.laps - a.laps || a.time - b.time)); rows.forEach((r, i) => (r.position = i + 1)); }
    return { trackId: this.track.def.id, kind: this.config.kind, laps: this.config.laps, rows, fastestLap: fast };
  }
}
const HOLD: DriverControls = { steer: 0, throttle: 0, brake: 1, clutch: 1, handbrake: 1, shiftUp: false, shiftDown: false, gearSelect: null };
function copyHold(c: DriverControls): void { c.steer = 0; c.throttle = 0; c.brake = 1; c.clutch = 1; c.handbrake = 1; c.shiftUp = c.shiftDown = false; }
function holdRevs(c: DriverControls, throttle: number): void { c.throttle = throttle; c.brake = 1; c.clutch = 1; c.handbrake = 1; }
