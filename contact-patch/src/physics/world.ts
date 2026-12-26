// The race world: every car, the ground they share, the air between them and the weather above. One step() is one PHYS_DT.
import { clamp, mod, type Quat, type V3 } from '../core/math';
import { PHYS_DT, type CarSpec, type CarState, type Environment, type SimEvent } from '../core/types';
import type { TrackModel } from '../track/model';
import { CollisionWorld, type CollisionBody } from './collision';
import { Slipstream, type DraftTarget } from './draft';
import type { Vehicle } from './vehicle';
import { WeatherModel, type WeatherOptions } from './weather';

/** The part of `Vehicle` the world uses. Tests run it with a plain rigid body. */
export interface WorldBody extends CollisionBody, DraftTarget {
  readonly spec: CarSpec; readonly state: CarState;
  step(dt: number, track: TrackModel, env: Environment): void;
  place(track: TrackModel, pos: V3, quat: Quat, speed?: number): void;
}
export interface WorldOptions extends WeatherOptions { maxCars?: number }

const DRAFT_EVERY = 5, WEATHER_EVERY = 20, LIMITS_EVERY = 10, NEVER = 1e300;

export class RaceWorld<V extends WorldBody = Vehicle> {
  readonly vehicles: V[] = []; readonly track: TrackModel; env: Environment;
  /** What happened since the reader last emptied it: set `events.length = 0` after reading. Holds the newest 512. */
  readonly events: SimEvent[] = [];
  time = 0; steps = 0;
  readonly collisions: CollisionWorld; readonly weather: WeatherModel;
  /** Per car, 1 = true. Read only: use the methods to change them. */
  readonly active: Uint8Array; readonly offTrack: Uint8Array;
  /** Seconds a car has been on its side or roof. */
  readonly rolledFor: Float32Array;
  private readonly draft = new Slipstream(); private readonly ghostUntil: Float64Array; private readonly offCount: Uint8Array;
  private readonly pose = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 } };

  constructor(track: TrackModel, env: Environment, opts: WorldOptions = {}) {
    const N = Math.min(64, opts.maxCars ?? 64); this.track = track; this.env = env; this.collisions = new CollisionWorld(track, N, this.events); this.weather = new WeatherModel(env, opts);
    this.active = new Uint8Array(N); this.offTrack = new Uint8Array(N); this.offCount = new Uint8Array(N); this.rolledFor = new Float32Array(N); this.ghostUntil = new Float64Array(N);
  }

  /** Adds a car and returns its index, which stays valid for the life of the world. */
  add(v: V, opts: { ghost?: boolean } = {}): number {
    const i = this.vehicles.length; if (i >= this.active.length) throw new Error(`A world holds at most ${this.active.length} cars`);
    this.vehicles.push(v); this.active[i] = 1; if (opts.ghost) this.setGhost(i, true); this.collisions.forget(i); return i;
  }
  /** Takes a car off the track (retired, left the session). It keeps its index and its last state, and is no longer stepped, hit or drafted. */
  remove(i: number): void { this.active[i] = 0; this.vehicles[i].state.draft = 0; }
  restore(i: number): void { this.active[i] = 1; this.collisions.forget(i); }
  /** Ghost cars pass through other cars and leave no wake, but still hit barriers. Switching it off waits until the car overlaps nobody. */
  setGhost(i: number, on: boolean): void { if (on) { this.collisions.ghost[i] = 1; this.ghostUntil[i] = NEVER; } else if (this.collisions.ghost[i]) this.ghostUntil[i] = this.time; }
  /** Ghost for `seconds`, then solid as soon as there is room. */
  ghostFor(i: number, seconds: number): void { this.collisions.ghost[i] = 1; this.ghostUntil[i] = this.time + seconds; }
  isGhost(i: number): boolean { return this.collisions.ghost[i] === 1; }

  /** Puts a car on the road at track coordinates, facing the right way. */
  teleport(i: number, s: number, lat: number, speed = 0): void {
    this.track.poseAt(mod(s, this.track.length), lat, this.pose); this.vehicles[i].place(this.track, this.pose.pos, this.pose.quat, speed);
    this.collisions.forget(i); this.rolledFor[i] = 0; this.offCount[i] = 0;
  }
  /** Back to the road beside where the car is now (or was, when removed), at the nearest place behind with no car on it. Ghost for a few seconds. Returns the s used. */
  resetToTrack(i: number, ghostSeconds = 3): number {
    const t = this.track, v = this.vehicles[i], q = { s: 0, lat: 0 }; let p = v.state.pos; if (!Number.isFinite(p.x + p.z)) p = { x: t.x[0], y: 0, z: t.z[0] };
    t.project(p.x, p.z, -1, q); let s = q.s;
    for (let k = 0; k < 30; k++, s = mod(s - 8, t.length)) if (!this.occupied(s, i, 7)) break;
    const j = t.index(s), lat = clamp(q.lat, -t.wl[j] + 1.8, t.wr[j] - 1.8); this.active[i] = 1; this.teleport(i, s, lat, 0); if (ghostSeconds > 0) this.ghostFor(i, ghostSeconds); return s;
  }
  private occupied(s: number, but: number, room: number): boolean { const L = this.track.length; for (let j = 0; j < this.vehicles.length; j++) if (j !== but && this.active[j]) { const d = mod(this.vehicles[j].state.s - s + room, L); if (d < 2 * room) return true; } return false; }

  /** One PHYS_DT. */
  step(): void {
    const dt = PHYS_DT, V = this.vehicles, A = this.active, C = this.collisions, n = V.length, k = this.steps++;
    if (k === 0) C.locate(V, A);
    if (k % DRAFT_EVERY === 0) this.draft.update(V, C.order, C.count, C.s, C.lat, C.ghost, this.track.length, dt * DRAFT_EVERY);
    if (k % WEATHER_EVERY === 0) { let d = 0; for (let i = 0; i < n; i++) if (A[i]) d += Math.abs(V[i].state.speed); this.weather.step(dt * WEATHER_EVERY, (d * dt * WEATHER_EVERY) / this.track.length); }
    for (let i = 0; i < n; i++) if (A[i]) V[i].step(dt, this.track, this.env);
    this.time += dt;
    C.locate(V, A); C.step(V, dt);
    if (k % LIMITS_EVERY === 0) this.limits(dt * LIMITS_EVERY);
  }

  /** Track limits, rolled cars and the end of ghost mode, 50 times a second. */
  private limits(dt: number): void {
    const t = this.track, C = this.collisions, V = this.vehicles;
    for (let k = 0; k < C.count; k++) {
      const i = C.order[k], v = V[i], q = v.state.quat, h = C.hint[i], s = C.s[i], lat = C.lat[i], sp = v.spec;
      const uy = 1 - 2 * (q.x * q.x + q.z * q.z); this.rolledFor[i] = uy < 0.35 ? this.rolledFor[i] + dt : 0;
      // Off = no part of any tyre on or inside the white line. The wheel closest to the road decides.
      const right = lat > 0, w = right ? t.wr[h] : t.wl[h], a = Math.abs(lat); let off = false;
      if (a > w) {
        const tx = t.tx[h], tz = t.tz[h], fr = -(1 - 2 * (q.y * q.y + q.z * q.z)) * tz + 2 * (q.x * q.z - q.w * q.y) * tx, rr = -2 * (q.x * q.z + q.w * q.y) * tz + (1 - 2 * (q.x * q.x + q.y * q.y)) * tx; // body forward and right along the road's right
        const front = (1 - sp.frontWeight) * sp.wheelbase, rear = sp.frontWeight * sp.wheelbase, hw = Math.max(sp.trackFront + sp.tyres.front.width, sp.trackRear + sp.tyres.rear.width) / 2, sg = right ? 1 : -1;
        off = a - w + Math.min(sg * fr * front, -sg * fr * rear) - Math.abs(rr) * hw > 0;
        if (off) { const pl = t.pitOffset(s); if (pl !== null && Math.abs(lat - pl) < t.pit!.halfWidth + t.pit!.boxDepth + 1) off = false; }
      }
      if (off === (this.offTrack[i] === 1)) this.offCount[i] = 0; else if (++this.offCount[i] >= 2) { this.offCount[i] = 0; this.offTrack[i] = off ? 1 : 0; if (this.events.length > 511) this.events.shift(); this.events.push({ type: 'offtrack', car: i, on: off }); }
      if (C.ghost[i] && this.time >= this.ghostUntil[i]) { let free = true; for (let j = 0; j < V.length && free; j++) if (j !== i && this.active[j] && C.overlaps(V, i, j)) free = false; if (free) C.ghost[i] = 0; }
    }
  }
}
