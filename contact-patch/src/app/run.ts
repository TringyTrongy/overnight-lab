// One session being played: the race, plus everything that listens to it (view for the HUD, telemetry, ghosts, replay). No DOM, no drawing.
import type { LiveView } from './api';
import type { Assists, LapRecord, LapTelemetry, RaceResult, SimEvent } from '../core/types';
import { PHYS_DT, Snap } from '../core/types';
import { lerpSnapshot, writeSnapshot } from '../core/snapshot';
import { fillLiveView, makeLiveView } from '../race/live';
import type { AiLike, RaceSession } from '../race/session';
import { SessionTelemetry, toReference } from '../race/telemetry';
import { GhostPlayer, GhostRecorder, type Ghost } from '../race/ghost';
import { Replay } from '../race/replay';
import type { ReferenceLap } from '../race/timing';
import type { TrackModel } from '../track/model';

const S = Snap.SIZE;
export interface FinishedLap { record: LapRecord; telemetry: LapTelemetry | null; /** 30 Hz snapshots of the lap. Only good until the next lap ends. */ frames: { frames: Float32Array; n: number } | null }
export interface RunOptions {
  /** Names a lap; the app owns ids and dates. */
  lapId(): { id: string; date: number };
  onLap?(l: FinishedLap): void;
  /** Called after every physics step with the player's steering torque. */
  onStep?(torque: number): void;
  replayBytes?: number;
}
/** Times at even distances, read off a ghost: the lap to compare with when only the ghost is known. */
export function ghostReference(g: GhostPlayer, length: number, lapTime: number): ReferenceLap {
  const ds = 5, n = Math.ceil(length / ds - 1e-6), times = new Float32Array(n), a = new Float32Array(S), dt = 1 / 60; let k = 1, s0 = 0, t0 = 0;
  for (let t = dt; t < lapTime && k < n; t += dt) { g.sample(t, a); let s = a[Snap.S]; if (s < s0 - length / 2) s += length; if (s <= s0 || s > s0 + length / 2) { t0 = t; continue; } while (k < n && k * ds <= s) { times[k] = t0 + ((k * ds - s0) / (s - s0)) * (t - t0); k++; } s0 = s; t0 = t; }
  for (; k < n; k++) times[k] = times[k - 1] + (lapTime - times[k - 1]) / (n - k + 1); return { ds, n, times, lapTime };
}

export class LiveRun {
  readonly ses: RaceSession; readonly track: TrackModel; readonly view: LiveView; readonly count: number; readonly player: number;
  telemetry: SessionTelemetry; replay: Replay; ghost: GhostPlayer | null = null; ghostLap: LapRecord | null = null;
  /** Drives the player's car in place of the player: after the flag, and in scripted tests. */
  stand: AiLike | null = null;
  /** Cars as drawn: between the last two physics steps. The ghost, if there is one, is the last. */
  readonly snaps: Float32Array; carCount: number;
  result: RaceResult | null = null; steps = 0;
  /** What the last frame's steps cost, ms. */
  simMs = 0;
  private readonly o: RunOptions; private readonly prev: Float32Array; private readonly cur: Float32Array; private acc = 0; private readonly ghostRec: GhostRecorder; private lapStart = NaN; private evA: SimEvent[] = []; private evB: SimEvent[] = []; private greenTold = false; private readonly every: number; private readonly spare = new Float32Array(S);

  constructor(ses: RaceSession, o: RunOptions) {
    this.ses = ses; this.track = ses.track; this.o = o; this.count = ses.entries.length; this.player = Math.max(0, ses.player); const n = (this.count + 1) * S; this.snaps = new Float32Array(n); this.prev = new Float32Array(n); this.cur = new Float32Array(n); this.carCount = this.count;
    this.every = this.count > 1 ? 5 : 1; this.view = makeLiveView(ses); this.ghostRec = new GhostRecorder(this.track.length); this.telemetry = this.newTelemetry(); this.replay = this.newReplay(); this.settle(); this.takeEvents();
  }
  private newTelemetry(): SessionTelemetry {
    const all = this.ses.entries.map(e => e.index); return new SessionTelemetry(this.track.length, this.count, all, (car, raw) => {
      const c = this.ses.timing.cars[car], e = this.ses.entries[car]; if (!raw.complete || !(Math.abs(raw.time - c.lastLap) < 0.1)) return null;
      const n = this.o.lapId(); return { id: n.id, date: n.date, trackId: this.track.def.id, carId: e.grid.carId, driver: e.grid.name, time: c.lastLap, sectors: [...c.sectorTimes], valid: c.lastValid, setup: { ...e.setup }, env: { ...this.ses.world.env } };
    }, car => (car === this.player ? 60 : 3));
  }
  private newReplay(): Replay {
    const c = this.ses.config; return new Replay({ track: c.track, trackLength: this.track.length, cars: this.ses.entries.map(e => ({ name: e.grid.name, carId: e.grid.carId, paint: e.grid.paint ?? e.spec.body.defaultPaint, number: e.grid.number, human: e.human })), title: this.track.def.name }, this.o.replayBytes ? { maxBytes: this.o.replayBytes } : {});
  }
  private write(o: Float32Array): void { const E = this.ses.entries; for (let i = 0; i < E.length; i++) writeSnapshot(E[i].vehicle.state, o, i * S); }
  /** Both snapshots show the present: nothing to interpolate from. */
  private settle(): void { this.write(this.cur); this.prev.set(this.cur); this.snaps.set(this.cur); this.acc = 0; }

  get playerState() { return this.ses.entries[this.player].vehicle.state; }
  /** Session clock at the drawn moment, s. */
  get time(): number { return Math.max(0, this.ses.clock - PHYS_DT + this.acc); }

  /** One physics step and everything that has to see every step. */
  step(): void {
    const ses = this.ses, me = ses.entries[this.player];
    if (this.stand && me.human && !me.pit.auto) { const c = me.vehicle.controls, p = ses.playerInput; if (ses.phase === 'green' || ses.phase === 'finished') { this.stand.drive(me.vehicle, this.player, ses.world, PHYS_DT); p.steer = c.steer; p.throttle = c.throttle; p.brake = c.brake; } else { p.steer = p.throttle = 0; p.brake = 1; } p.clutch = p.handbrake = 0; p.shiftUp = p.shiftDown = false; p.gearSelect = null; }
    ses.step(); this.steps++; const t = ses.clock, T = this.telemetry, st = me.vehicle.state, c = ses.timing.cars[this.player];
    if (!this.greenTold && ses.phase === 'green') { this.greenTold = true; if (ses.config.kind === 'race') T.start(ses.greenAt); }
    T.push(t, this.player, st); if (this.steps % this.every === 0) for (let i = 0; i < this.count; i++) if (i !== this.player && !ses.entries[i].removed) T.push(t, i, ses.entries[i].vehicle.state);
    // Ghost of the lap in progress. A lap ends when its clock starts again
    const crossed = c.lapStart !== this.lapStart && c.running; if (crossed || this.steps % 8 === 0) { writeSnapshot(st, this.spare); this.ghostRec.push(t, this.spare); }
    if (crossed) { this.lapStart = c.lapStart; this.lapDone(this.ghostRec.line(c.lapStart)); }
    const ev = ses.drainEvents(); for (let i = 0; i < ev.length; i++) { this.evA.push(ev[i]); this.replay.event(t, ev[i]); }
    if (this.replay.wants(t)) { this.write(this.cur); this.replay.record(t, this.cur); this.replay.environment(t, ses.world.env); }
    this.o.onStep?.(st.steerTorque);
  }
  private told: LapTelemetry | null = null;
  private lapDone(frames: { frames: Float32Array; n: number } | null): void {
    const laps = this.telemetry.of(this.player), last = laps[laps.length - 1] ?? null; if (!last || last === this.told) return; this.told = last;
    const lap: FinishedLap = { record: last.record, telemetry: last, frames: frames && Math.abs((frames.n - 1) / 30 - last.record.time) < 0.1 ? frames : null }; this.o.onLap?.(lap);
  }
  /** Lets `dt` seconds pass. Stops early when `budget` ms are used up: a slow machine gets slower time, never a frozen page. Returns the steps done. */
  advance(dt: number, now: () => number, budget = 40): number {
    this.acc += dt; const want = Math.floor(this.acc / PHYS_DT + 1e-9); if (want <= 0) { this.blend(); return 0; } const t0 = now(); let done = 0;
    while (done < want) { const last = done === want - 1 || ((done & 3) === 3 && now() - t0 > budget); if (last) this.write(this.prev); this.step(); done++; if (last) break; }
    this.acc = done < want ? 0 : Math.max(0, Math.min(PHYS_DT, this.acc - done * PHYS_DT)); this.write(this.cur); this.blend(); this.simMs = now() - t0; this.conclude(); return done;
  }
  /** Many steps at once without drawing, for tests. */
  skip(seconds: number): void { const n = Math.round(seconds / PHYS_DT); for (let i = 0; i < n; i++) this.step(); this.settle(); this.conclude(); }
  private blend(): void {
    const k = Math.min(1, this.acc / PHYS_DT), n = this.count, L = this.track.length;
    for (let i = 0; i < n; i++) { const o = i * S, far = Math.abs(this.cur[o] - this.prev[o]) + Math.abs(this.cur[o + 2] - this.prev[o + 2]) > 2; lerpSnapshot(far ? this.cur : this.prev, this.cur, k, this.snaps, L, o, o, o); }
    this.placeGhost();
  }
  private placeGhost(): void { const c = this.ses.timing.cars[this.player]; if (this.ghost && c.running) { this.ghost.sample(Math.min(this.ghostLap!.time, Math.max(0, this.time - c.lapStart)), this.snaps, this.count * S); this.carCount = this.count + 1; } else this.carCount = this.count; }
  setGhost(g: Ghost | null, record: LapRecord | null, telemetry: LapTelemetry | null = null): void {
    if (!g || !record) { this.ghost = this.ghostLap = null; this.ses.setReference(this.player, null); this.placeGhost(); return; }
    this.ghost = new GhostPlayer(g, this.track); this.ghostLap = record; this.ses.setReference(this.player, telemetry ? toReference(telemetry) : ghostReference(this.ghost, this.track.length, record.time)); this.placeGhost();
  }
  private resultAt = 0; private settled = false;
  private conclude(): void {
    const ses = this.ses; if (ses.phase !== 'finished' || ses.config.kind !== 'race' || this.settled || (this.result && !ses.complete && ses.clock < this.resultAt + 0.5)) return; const r = ses.result(); this.resultAt = ses.clock; this.settled = ses.complete;
    // The same object all along: the results screen pays career money once per object
    if (!this.result) this.result = r; else Object.assign(this.result, r);
  }
  /** Events since the last call, for everything that runs once a frame. The array is reused by the call after next. */
  takeEvents(): readonly SimEvent[] { const a = this.evA; this.evA = this.evB; this.evB = a; this.evA.length = 0; return a; }
  refresh(events: readonly SimEvent[]): LiveView { this.view.record = this.ghostLap?.time ?? null; return fillLiveView(this.ses, this.view, events); }
  restart(): void {
    this.ses.restart(); this.result = null; this.settled = false; this.telemetry = this.newTelemetry(); this.replay = this.newReplay(); this.ghostRec.cancel(); this.lapStart = NaN; this.told = null; this.greenTold = false; this.steps = 0; this.stand = null; this.evA.length = this.evB.length = 0; this.settle(); this.refresh([]);
  }
  resetToTrack(): void { this.ses.resetToTrack(); this.telemetry.cancel(this.player); this.ghostRec.cancel(); this.settle(); this.blend(); }
  setAssists(a: Partial<Assists>): void { this.ses.setAssists(a); }
}
