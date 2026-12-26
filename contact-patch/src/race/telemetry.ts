// Telemetry: channels sampled by distance, so two laps compare index by index. Sample k is at s = k * TELEMETRY_DS.
import { clamp, lerp, loopDelta, mod } from '../core/math';
import { TELEMETRY_DS, type CarState, type LapRecord, type LapTelemetry, type TelemetryChannel } from '../core/types';
import type { TrackModel } from '../track/model';

/** Order of the channels in memory, in files and in CSV. */
export const CHANNELS: readonly TelemetryChannel[] = ['time', 'speed', 'throttle', 'brake', 'steer', 'gear', 'rpm', 'gLat', 'gLong', 'lat', 'tyreTempFL', 'tyreTempFR', 'tyreTempRL', 'tyreTempRR', 'slipF', 'slipR', 'rideF', 'rideR', 'fuel'];
/** Names and units for graphs and CSV. `scale` turns the stored SI value into the shown unit. */
export const CHANNEL_INFO: Record<TelemetryChannel, { label: string; unit: string; scale: number; digits: number }> = {
  time: { label: 'Time', unit: 's', scale: 1, digits: 3 }, speed: { label: 'Speed', unit: 'km/h', scale: 3.6, digits: 1 }, throttle: { label: 'Throttle', unit: '%', scale: 100, digits: 0 }, brake: { label: 'Brake', unit: '%', scale: 100, digits: 0 }, steer: { label: 'Steering', unit: '%', scale: 100, digits: 1 }, gear: { label: 'Gear', unit: '', scale: 1, digits: 0 }, rpm: { label: 'Engine speed', unit: 'rpm', scale: 1, digits: 0 },
  gLat: { label: 'Lateral g', unit: 'g', scale: 1, digits: 3 }, gLong: { label: 'Longitudinal g', unit: 'g', scale: 1, digits: 3 }, lat: { label: 'Offset from centre', unit: 'm', scale: 1, digits: 2 }, tyreTempFL: { label: 'Tyre FL', unit: '°C', scale: 1, digits: 1 }, tyreTempFR: { label: 'Tyre FR', unit: '°C', scale: 1, digits: 1 }, tyreTempRL: { label: 'Tyre RL', unit: '°C', scale: 1, digits: 1 }, tyreTempRR: { label: 'Tyre RR', unit: '°C', scale: 1, digits: 1 },
  slipF: { label: 'Front slip', unit: '× limit', scale: 1, digits: 2 }, slipR: { label: 'Rear slip', unit: '× limit', scale: 1, digits: 2 }, rideF: { label: 'Front ride height', unit: 'mm from static', scale: 1000, digits: 1 }, rideR: { label: 'Rear ride height', unit: 'mm from static', scale: 1000, digits: 1 }, fuel: { label: 'Fuel', unit: 'kg', scale: 1, digits: 2 },
};
const NC = CHANNELS.length, GEAR = CHANNELS.indexOf('gear');
export const telemetrySamples = (trackLength: number) => Math.ceil(trackLength / TELEMETRY_DS - 1e-6);

function readCar(c: CarState, t: number, o: Float64Array): void {
  const w = c.wheels, m = (i: number) => (w[i].tempIn + w[i].tempMid + w[i].tempOut) / 3;
  o[0] = t; o[1] = Math.hypot(c.vel.x, c.vel.y, c.vel.z); o[2] = c.throttle; o[3] = c.brake; o[4] = c.steer; o[5] = c.gear; o[6] = c.rpm; o[7] = c.gLat; o[8] = c.gLong; o[9] = c.lat; o[10] = m(0); o[11] = m(1); o[12] = m(2); o[13] = m(3);
  o[14] = Math.max(w[0].slip, w[1].slip); o[15] = Math.max(w[2].slip, w[3].slip); o[16] = -(w[0].travel + w[1].travel) / 2; o[17] = -(w[2].travel + w[3].travel) / 2; o[18] = c.fuel;
}
/** A lap as it comes out of the recorder: the caller adds the LapRecord. */
export interface RawLap { n: number; ds: number; channels: Record<TelemetryChannel, Float32Array>; start: number; time: number; /** True when every metre was driven without a jump. */ complete: boolean }
export const makeLapTelemetry = (raw: RawLap, record: LapRecord): LapTelemetry => ({ record, n: raw.n, ds: raw.ds, channels: raw.channels });

/**
 * Records one car. Call push() every step (cheap: work happens once per 5 m) and collect finished laps from onLap.
 * Values are interpolated to the exact distance, not taken from the nearest step. Spinning or reversing does not disturb samples already taken.
 */
export class LapRecorder {
  readonly n: number; private L: number; private buf: Float32Array; private a = new Float64Array(NC); private b = new Float64Array(NC); private has = false; private s = 0; private dist = 0; private next = 0; private lapStart = NaN; private clean = true; onLap: (lap: RawLap) => void;
  constructor(trackLength: number, onLap: (lap: RawLap) => void) { this.L = trackLength; this.n = telemetrySamples(trackLength); this.buf = new Float32Array(this.n * NC); this.onLap = onLap; }
  /** Distance driven in this lap, m. */
  get progress() { return this.dist; }
  /** Starts the lap clock before the line: the green light of a race. */
  start(time: number): void { this.lapStart = time; }
  /** Forget the lap in progress, for example after the car was put back on the road by hand. */
  cancel(): void { this.has = false; this.lapStart = NaN; this.next = 0; }
  push(time: number, c: CarState): void {
    const x = this.a; this.a = this.b; this.b = x; readCar(c, time, x); const p = this.a;
    if (!this.has) { this.has = true; this.s = c.s; this.dist = c.s > this.L / 2 ? c.s - this.L : c.s; this.next = this.dist <= 0 ? 0 : this.n; this.clean = this.dist <= 0; return; }
    const d = loopDelta(this.s, c.s, this.L), from = this.dist; this.s = c.s; if (Math.abs(d) > 25) { this.clean = false; if (Math.abs(d) > 0.2 * this.L) { this.cancel(); return; } }
    this.dist = from + d; if (d <= 0) { if (this.dist < -this.L / 2) this.dist += this.L; return; }
    for (;;) {
      const at = this.next < this.n ? this.next * TELEMETRY_DS : this.L; if (this.dist < at) return;
      const u = clamp((at - from) / d, 0, 1), t = lerp(p[0], x[0], u);
      if (this.next >= this.n) { this.finish(t); this.dist -= this.L; this.next = 0; this.lapStart = t; this.clean = true; if (this.dist >= 0) { this.write(0, 0, p, x, u); this.next = 1; } return this.rest(p, x, from - this.L, d); }
      if (this.next === 0 && Number.isNaN(this.lapStart)) this.lapStart = t; this.write(this.next, t - this.lapStart, p, x, u); this.next++;
    }
  }
  private rest(p: Float64Array, x: Float64Array, from: number, d: number): void { while (this.next < this.n && this.dist >= this.next * TELEMETRY_DS) { const u = clamp((this.next * TELEMETRY_DS - from) / d, 0, 1); this.write(this.next, lerp(p[0], x[0], u) - this.lapStart, p, x, u); this.next++; } }
  private write(k: number, t: number, p: Float64Array, x: Float64Array, u: number): void { const o = k * NC, b = this.buf; b[o] = t; for (let i = 1; i < NC; i++) b[o + i] = i === GEAR ? (u < 0.5 ? p[i] : x[i]) : p[i] + (x[i] - p[i]) * u; }
  private finish(t: number): void {
    if (Number.isNaN(this.lapStart)) return; if (!this.clean) return; const n = this.n, ch = {} as Record<TelemetryChannel, Float32Array>; CHANNELS.forEach((c, i) => { const a = new Float32Array(n); for (let k = 0; k < n; k++) a[k] = this.buf[k * NC + i]; ch[c] = a; });
    this.onLap({ n, ds: TELEMETRY_DS, channels: ch, start: this.lapStart, time: t - this.lapStart, complete: this.clean });
  }
}

/** Telemetry of a whole session: every lap of the player, the latest and the best of the others, bounded. */
export class SessionTelemetry {
  private rec: (LapRecorder | null)[]; private laps: LapTelemetry[][]; private cap: (car: number) => number;
  /** `cars` lists the cars to record. `describe` names a finished lap; return null to drop it. */
  constructor(trackLength: number, count: number, cars: readonly number[], describe: (car: number, raw: RawLap) => LapRecord | null, keep: (car: number) => number = () => 40) {
    this.cap = keep; this.laps = Array.from({ length: count }, () => []);
    this.rec = Array.from({ length: count }, (_, i) => (cars.includes(i) ? new LapRecorder(trackLength, raw => { const r = describe(i, raw); if (r) this.add(i, makeLapTelemetry(raw, r)); }) : null));
  }
  private add(car: number, l: LapTelemetry): void { const a = this.laps[car]; a.push(l); if (a.length <= Math.max(2, this.cap(car))) return; const best = bestLap(a); a.splice(a.findIndex(x => x !== best), 1); }
  start(time: number): void { for (const r of this.rec) r?.start(time); }
  push(time: number, car: number, c: CarState): void { this.rec[car]?.push(time, c); }
  cancel(car: number): void { this.rec[car]?.cancel(); }
  of(car: number): LapTelemetry[] { return this.laps[car] ?? []; }
}
export function bestLap(a: readonly LapTelemetry[]): LapTelemetry | null { let b: LapTelemetry | null = null; for (const l of a) if (l.record.valid && (!b || l.record.time < b.record.time)) b = l; return b; }

// ─── comparing laps
/** Length of the lap the samples came from, m. Exact when the track is given. */
const lengthOf = (l: LapTelemetry, track?: { length: number }) => track?.length ?? l.n * l.ds;
/** Channel value at distance s. Between the last sample and the line, time runs to the lap time and the others hold. */
export function channelAt(l: LapTelemetry, c: TelemetryChannel, s: number, length: number): number {
  const a = l.channels[c], q = clamp(s, 0, length) / l.ds, i = Math.min(l.n - 1, Math.floor(q)); if (i < l.n - 1) return c === 'gear' ? a[Math.round(q)] : lerp(a[i], a[i + 1], q - i); if (c !== 'time') return a[i]; const s0 = i * l.ds; return length > s0 ? lerp(a[i], l.record.time, (clamp(s, 0, length) - s0) / (length - s0)) : a[i];
}
/** Seconds that lap `a` is behind lap `b` at every sample: positive = a is slower. */
export function deltaTime(a: LapTelemetry, b: LapTelemetry): Float32Array { const n = Math.min(a.n, b.n), o = new Float32Array(n), x = a.channels.time, y = b.channels.time; for (let i = 0; i < n; i++) o[i] = x[i] - y[i]; return o; }

export interface CornerRow {
  name: string; dir: 1 | -1; s0: number; apex: number; s1: number;
  entrySpeed: number; minSpeed: number; minAt: number; exitSpeed: number;                 // m/s, and where the minimum is
  /** Where braking for this corner begins, m from the start line, and metres before turn-in. null when the corner needs no braking. */
  brakeAt: number | null; brakeBefore: number | null;
  /** Seconds spent from the end of the previous corner's exit to the end of this one's. */
  time: number;
  /** Against the reference lap, positive = lost. `delta` covers braking zone and corner, `deltaExit` the straight after it. Their sum over all corners is the lap time difference. */
  delta: number | null; deltaExit: number | null; ref: { entrySpeed: number; minSpeed: number; exitSpeed: number; brakeAt: number | null } | null;
}
/** Corner table of a lap, optionally against a reference lap. */
export function cornerTable(lap: LapTelemetry, track: Pick<TrackModel, 'corners' | 'length'>, ref?: LapTelemetry | null): CornerRow[] {
  const L = track.length, C = track.corners; if (!C.length) return []; const n = C.length, seg = (l: LapTelemetry, a: number, b: number) => { const T = (s: number) => channelAt(l, 'time', mod(s, L), L) + Math.floor(s / L) * l.record.time; return T(b) - T(a); };
  // Zones: each corner owns the road from its braking area to the next corner's braking area
  const begin = C.map((c, i) => { const p = C[mod(i - 1, n)], gap = n === 1 ? L - mod(c.s1 - c.s0, L) : mod(c.s0 - p.s1, L); return c.s0 - Math.min(gap > L * 0.98 ? 0 : gap, 220); });
  const stats = (l: LapTelemetry, i: number) => {
    const c = C[i], v = (s: number) => channelAt(l, 'speed', mod(s, L), L), len = mod(c.s1 - c.s0, L), z = begin[i], lead = c.s0 - z; let mn = Infinity, at = c.s0; for (let d = 0; d <= len; d += 1) { const q = v(c.s0 + d); if (q < mn) { mn = q; at = c.s0 + d; } }
    // Braking point: walk back from the slowest point through the braking zone; short lifts of the pedal are bridged
    let on = -1, off = 0; const B = (s: number) => channelAt(l, 'brake', mod(s, L), L); for (let d = at - z; d >= 0; d -= 1) { if (B(z + d) > 0.06) { on = d; off = 0; } else if (on >= 0 && ++off > 25) break; }
    let brakeAt: number | null = null; if (on >= 0) { let d = on; for (; d > on - 6 && d > 0; d -= 0.25) if (B(z + d) <= 0.03) break; brakeAt = mod(z + d, L); } return { entrySpeed: v(c.s0), minSpeed: mn, minAt: mod(at, L), exitSpeed: v(c.s0 + len), brakeAt, brakeBefore: brakeAt === null ? null : loopDelta(brakeAt, c.s0, L), lead, len };
  };
  return C.map((c, i) => {
    const a = stats(lap, i), z = begin[i], e = c.s0 + a.len, nx = begin[(i + 1) % n], zn = z + (n === 1 ? L : mod(nx - z, L)), time = seg(lap, z, zn), b = ref ? stats(ref, i) : null;
    const mid = Math.min(e, zn); return { name: c.name, dir: c.dir, s0: c.s0, apex: c.apex, s1: c.s1, entrySpeed: a.entrySpeed, minSpeed: a.minSpeed, minAt: a.minAt, exitSpeed: a.exitSpeed, brakeAt: a.brakeAt, brakeBefore: a.brakeBefore, time, delta: ref ? seg(lap, z, mid) - seg(ref, z, mid) : null, deltaExit: ref ? seg(lap, mid, zn) - seg(ref, mid, zn) : null, ref: b && { entrySpeed: b.entrySpeed, minSpeed: b.minSpeed, exitSpeed: b.exitSpeed, brakeAt: b.brakeAt } };
  });
}
/** Friction circle: every sample as a point, and the outer edge in 36 directions (g). gLat positive = accelerating right. */
export function gg(lap: LapTelemetry): { lat: Float32Array; long: Float32Array; speed: Float32Array; edge: { angle: number; g: number }[]; maxLat: number; maxBrake: number; maxAccel: number } {
  const x = lap.channels.gLat, y = lap.channels.gLong, e = new Float64Array(36); let maxLat = 0, maxBrake = 0, maxAccel = 0; for (let i = 0; i < lap.n; i++) { const g = Math.hypot(x[i], y[i]), k = mod(Math.round((Math.atan2(y[i], x[i]) / Math.PI) * 18), 36); if (g > e[k]) e[k] = g; maxLat = Math.max(maxLat, Math.abs(x[i])); maxBrake = Math.max(maxBrake, -y[i]); maxAccel = Math.max(maxAccel, y[i]); }
  return { lat: x, long: y, speed: lap.channels.speed, edge: Array.from(e, (g, i) => ({ angle: (i * Math.PI) / 18, g })), maxLat, maxBrake, maxAccel };
}
/** Comma separated text in the units of CHANNEL_INFO, one row per sample, for spreadsheets. */
export function toCsv(lap: LapTelemetry): string {
  const cell = (t: string) => { t = t.replace(/[\r\n]+/g, ' '); if (/^[=+\-@\t]/.test(t)) t = "'" + t; return /[",]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }, r = lap.record, rows = [`Driver,${cell(r.driver)}`, `Track,${cell(r.trackId)}`, `Car,${cell(r.carId)}`, `Lap time (s),${r.time.toFixed(3)}`, `Valid,${r.valid ? 'yes' : 'no'}`, '', ['Distance (m)', ...CHANNELS.map(c => CHANNEL_INFO[c].label + (CHANNEL_INFO[c].unit ? ` (${CHANNEL_INFO[c].unit})` : ''))].join(',')];
  for (let i = 0; i < lap.n; i++) rows.push([(i * lap.ds).toFixed(0), ...CHANNELS.map(c => { const q = CHANNEL_INFO[c]; return (lap.channels[c][i] * q.scale).toFixed(q.digits); })].join(',')); return rows.join('\r\n') + '\r\n';
}
/** The reference for live timing (see ReferenceLap in timing.ts). */
export const toReference = (l: LapTelemetry): { ds: number; n: number; times: Float32Array; lapTime: number } => ({ ds: l.ds, n: l.n, times: l.channels.time, lapTime: l.record.time });

// ─── packing for storage: one Float32Array, channels one after the other
export const packTelemetry = (l: LapTelemetry): { n: number; ds: number; data: Float32Array } => { const d = new Float32Array(l.n * NC); CHANNELS.forEach((c, i) => d.set(l.channels[c].subarray(0, l.n), i * l.n)); return { n: l.n, ds: l.ds, data: d }; };
/** Returns null when the stored block is not what it should be. */
export function unpackTelemetry(v: unknown, record: LapRecord): LapTelemetry | null {
  const o = v as { n: number; ds: number; data: Float32Array } | null; if (!o || typeof o !== 'object' || !Number.isInteger(o.n) || o.n < 8 || o.n > 20000 || o.ds !== TELEMETRY_DS || !(o.data instanceof Float32Array) || o.data.length !== o.n * NC) return null; for (let i = 0; i < o.data.length; i++) if (!Number.isFinite(o.data[i])) return null; for (let i = 1; i < o.n; i++) if (o.data[i] < o.data[i - 1]) return null;
  const ch = {} as Record<TelemetryChannel, Float32Array>; CHANNELS.forEach((c, i) => (ch[c] = o.data.slice(i * o.n, (i + 1) * o.n))); return { record, n: o.n, ds: o.ds, channels: ch };
}
