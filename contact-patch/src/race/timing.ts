// Lap timing. Works from one number per car per step (s), so it knows nothing about physics.
// Every crossing is interpolated inside the step it happened in, which makes times good to far less than a millisecond.
import { mod } from '../core/math';

/** Distance between the points where each car's passing time is kept, about. The same grid as TELEMETRY_DS. */
const GATE = 5;
/** A lap missing more than this share of the circuit is not counted at all. */
const MISS_LIMIT = 0.25;

export interface TimingSink {
  /** `sector` is 0, 1 or 2. `delta` is against the car's own best sector, null on the first. */
  onSector(car: number, sector: number, time: number, delta: number | null, at: number): void;
  /** `lap` counts from 1. `at` is the session time of the crossing. */
  onLap(car: number, lap: number, time: number, valid: boolean, personalBest: boolean, sessionBest: boolean, at: number): void;
  /** Crossed the line, but skipped so much road that the lap does not count. */
  onMissed(car: number, at: number): void;
}

/** A lap to compare with: seconds since the lap began, at even steps of distance from the line. */
export interface ReferenceLap { ds: number; n: number; times: ArrayLike<number>; lapTime: number }

export class CarTiming {
  s = 0;
  /** Distance raced, m, unwrapped: 0 is the line at the start, negative on the grid. Goes down when reversing. */
  progress = 0;
  /** Completed laps. */
  laps = 0;
  /** True once the lap clock runs. */
  running = false;
  lapStart = 0; valid = true;
  /** 0..2, the sector the car is in. */
  sector = 0; sectorStart = 0;
  lastLap = NaN; lastValid = false; bestLap = NaN; bestLapNumber = 0;
  readonly sectorTimes = new Float64Array(3).fill(NaN);     // of the current lap; keeps the finished lap until sector 1 ends again
  readonly bestSectors = new Float64Array(3).fill(NaN);
  /** Metres of road skipped in this lap by jumping across to another part of the circuit. */
  skipped = 0;
  /** Session time of the latest line crossing. */
  lineAt = NaN;
  // Passing times of the last two laps, ring over gate numbers
  readonly ring: Float64Array; hiGate = 0; loGate = 0;
  /** Progress of the next thing that can happen: one comparison per step decides if there is work to do. */
  next = 0; nextSector = 0; nextLine = 0; lineNo = 0;
  readonly best: Float64Array; hasBest = false;
  constructor(gates: number) { this.ring = new Float64Array(gates * 2); this.best = new Float64Array(gates + 1); }
}

export class Timing {
  readonly length: number; readonly gates: number; readonly gate: number;
  readonly cars: CarTiming[] = [];
  readonly sectorEnd: [number, number];
  sessionBest = NaN; sessionBestCar = -1; readonly sessionBestSectors = new Float64Array(3).fill(NaN);
  private readonly sink: TimingSink;
  private readonly reference: (ReferenceLap | null)[] = [];

  constructor(track: { length: number; sectors: readonly number[] }, count: number, sink: TimingSink) {
    this.length = track.length; this.gates = Math.max(20, Math.round(track.length / GATE)); this.gate = track.length / this.gates; this.sink = sink;
    this.sectorEnd = [track.sectors[1], track.sectors[2]];
    for (let i = 0; i < count; i++) { this.cars.push(new CarTiming(this.gates)); this.reference.push(null); }
  }
  /** Forget everything. External reference laps stay. */
  reset(): void {
    this.sessionBest = NaN; this.sessionBestCar = -1; this.sessionBestSectors.fill(NaN);
    for (const c of this.cars) {
      c.s = c.progress = c.laps = c.lapStart = c.sector = c.sectorStart = c.skipped = c.bestLapNumber = 0; c.running = false; c.valid = true; c.lastValid = false; c.hasBest = false;
      c.lastLap = c.bestLap = c.lineAt = NaN; c.sectorTimes.fill(NaN); c.bestSectors.fill(NaN); c.ring.fill(NaN);
    }
  }
  /** Puts a car at the start: progress is s - length, or s itself for a car beyond the line that should count as already on lap 1. */
  place(car: number, s: number, onLapOne = false): void {
    const c = this.cars[car]; c.s = mod(s, this.length); c.progress = onLapOne ? c.s : c.s - this.length; if (c.progress === 0) c.progress = -1e-9;
    c.hiGate = Math.floor(c.progress / this.gate); c.loGate = c.hiGate + 1; c.lineNo = onLapOne ? 1 : 0; c.sector = 0; this.arm(c);
  }
  /** Starts the lap clock without a line crossing: the green light. */
  start(car: number, at: number): void { const c = this.cars[car]; c.running = true; c.lapStart = c.sectorStart = at; c.valid = true; }
  /** The car was picked up and put down at `s`. The shorter way round is assumed and nothing counts as driven or skipped. */
  teleport(car: number, s: number): void {
    const c = this.cars[car]; let d = mod(s, this.length) - c.s; if (d > this.length / 2) d -= this.length; else if (d < -this.length / 2) d += this.length;
    c.s = mod(s, this.length); c.progress += d;
  }
  invalidate(car: number): void { this.cars[car].valid = false; }

  /**
   * One step. `s` is the track position at session time `t1`, `dt` after the previous call. `travel` is how far the car moved over the ground:
   * when s moves much further than that, the car has crossed to another part of the circuit and the road between counts as skipped.
   */
  step(car: number, s: number, t1: number, dt: number, travel: number): void {
    const c = this.cars[car], L = this.length; let d = s - c.s; if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
    c.s = s; const p = (c.progress += d); const free = travel * 3 + 0.05;
    if (d <= 0) { if (d < -free && c.skipped > 0) c.skipped = Math.max(0, c.skipped + d); if (this.loose) this.checkReverse(c); return; }
    if (d > free) c.skipped += d - travel;
    if (p >= c.next) this.pass(car, c, p, d, t1, dt);
  }
  /** Races are strict: a car that goes backwards must drive the road again. Set for practice, where turning round simply starts a new lap. */
  loose = false;
  private checkReverse(c: CarTiming): void {
    if (c.lineNo > 0 && c.progress < (c.lineNo - 1.5) * this.length) { c.progress += this.length; c.valid = false; }
  }
  private pass(car: number, c: CarTiming, p: number, d: number, t1: number, dt: number): void {
    while (p >= c.next) {
      const g = (c.hiGate + 1) * this.gate, at = c.next, t = t1 - (dt * (p - at)) / d;
      if (g <= at + 1e-7) { c.hiGate++; c.ring[mod(c.hiGate, this.gates * 2)] = t; if (c.hiGate - c.loGate >= this.gates * 2) c.loGate = c.hiGate - this.gates * 2 + 1; }
      if (c.nextSector <= at) this.sectorDone(car, c, t);
      if (c.nextLine <= at && this.line(car, c, t)) p -= this.length;
      this.arm(c);
    }
  }
  private arm(c: CarTiming): void {
    c.nextLine = c.lineNo * this.length;
    c.nextSector = c.sector < 2 && c.lineNo > 0 ? (c.lineNo - 1) * this.length + this.sectorEnd[c.sector] : Infinity;
    c.next = Math.min(c.nextLine, c.nextSector, (c.hiGate + 1) * this.gate);
  }
  private sectorDone(car: number, c: CarTiming, t: number): void {
    const k = c.sector; if (k === 0) { c.sectorTimes[1] = c.sectorTimes[2] = NaN; }
    c.sector++; if (!c.running) return;
    const time = t - c.sectorStart, old = c.bestSectors[k]; c.sectorTimes[k] = time; c.sectorStart = t;
    if (c.valid) { if (!(old <= time)) c.bestSectors[k] = time; if (!(this.sessionBestSectors[k] <= time)) this.sessionBestSectors[k] = time; }
    this.sink.onSector(car, k, time, Number.isNaN(old) ? null : time - old, t);
  }
  /** Returns true when the lap was thrown out and the car's progress went back by a lap. */
  private line(car: number, c: CarTiming, t: number): boolean {
    if (c.lineNo === 0) { // out of the grid, or the end of an out-lap: lap 1 begins here unless the green light already started it
      c.lineNo = 1; c.sector = 0; c.skipped = 0; c.lineAt = t; if (!c.running) { c.running = true; c.lapStart = c.sectorStart = t; c.valid = true; } return false;
    }
    if (c.skipped > this.length * MISS_LIMIT) {
      const n = this.gates, r = c.ring; for (let i = 0; i < n; i++) { const a = r[i]; r[i] = r[i + n]; r[i + n] = a; }
      c.progress -= this.length; c.hiGate -= n; c.loGate -= n; c.skipped = 0; c.sector = 0; c.sectorStart = t; c.valid = false;
      if (this.loose) { c.lapStart = t; c.valid = true; c.running = true; }
      this.sink.onMissed(car, t); return true;
    }
    this.sectorDone(car, c, t);
    const time = t - c.lapStart, valid = c.valid && c.running, pb = valid && !(c.bestLap <= time), sb = valid && !(this.sessionBest <= time);
    c.laps++; c.lineNo++; c.lineAt = t;
    if (c.running) { c.lastLap = time; c.lastValid = valid; }
    if (pb) {
      c.bestLap = time; c.bestLapNumber = c.laps; c.hasBest = true; const base = c.hiGate - this.gates;
      for (let i = 0; i <= this.gates; i++) c.best[i] = base + i >= c.loGate ? c.ring[mod(base + i, this.gates * 2)] - c.lapStart : 0;
    }
    if (sb) { this.sessionBest = time; this.sessionBestCar = car; }
    const ran = c.running; c.running = true; c.lapStart = c.sectorStart = t; c.valid = true; c.sector = 0; c.skipped = 0;
    if (ran) this.sink.onLap(car, c.laps, time, valid, pb, sb, t);
    return false;
  }

  /** Session time when the car first passed `progress` metres, or NaN when that is out of memory or in its future. `now` belongs to the latest step. */
  timeAt(car: number, progress: number, now: number): number {
    const c = this.cars[car], g = this.gate, h = c.hiGate * g; if (progress > c.progress && progress > h) return NaN;
    const i = Math.floor(progress / g), N = this.gates * 2; if (i < c.loGate) return NaN;
    const a = c.ring[mod(i, N)];
    if (i >= c.hiGate) return c.progress - h > 1e-6 ? a + ((now - a) * (progress - h)) / (c.progress - h) : a;
    return a + (c.ring[mod(i + 1, N)] - a) * (progress / g - i);
  }
  /** Seconds between two cars: how long ago `ahead` was where `behind` is now. NaN when it cannot be known. */
  gap(ahead: number, behind: number, now: number): number { return now - this.timeAt(ahead, this.cars[behind].progress, now); }

  /** Compare this car with an outside lap (a ghost, a saved record) instead of its own best. null returns to its own best. */
  setReference(car: number, ref: ReferenceLap | null): void { this.reference[car] = ref; }
  /** Seconds against the reference at this point of the road, negative when faster. NaN without a reference. */
  delta(car: number, now: number): number {
    const c = this.cars[car], r = this.reference[car]; if (!c.running || c.lineNo < 1 || (!r && !c.hasBest)) return NaN;
    const x = c.progress - (c.lineNo - 1) * this.length; if (x < 0) return NaN;
    const ds = r ? r.ds : this.gate, n = r ? r.n : this.gates + 1, T = r ? r.times : c.best, q = x / ds, i = Math.floor(q);
    const last = r ? r.lapTime : c.bestLap, L = this.length; let ref: number;
    if (i >= n - 1) { const s0 = (n - 1) * ds; ref = L - s0 > 1e-6 ? T[n - 1] + ((last - T[n - 1]) * (x - s0)) / (L - s0) : last; } else ref = T[i] + (T[i + 1] - T[i]) * (q - i);
    return now - c.lapStart - ref;
  }
  /** Time the car's best lap needed from progress a to b, NaN if unknown. */
  expected(car: number, from: number, to: number): number {
    const c = this.cars[car]; if (!c.hasBest) return NaN; const L = this.length, f = (p: number) => { const k = Math.floor(p / L), q = (p - k * L) / this.gate, i = Math.min(this.gates - 1, Math.floor(q)); return k * c.bestLap + c.best[i] + (c.best[i + 1] - c.best[i]) * (q - i); };
    return f(to) - f(from);
  }
}
