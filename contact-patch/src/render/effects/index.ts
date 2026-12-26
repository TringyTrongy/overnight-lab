import * as THREE from 'three';
import type { TrackModel } from '../../track/model';
import { Snap, Surface, type CarSpec } from '../../core/types';
import { clamp, clamp01, lerp, smoothstep } from '../../core/math';
import { Rng } from '../../core/rng';
import type { CarModel, CarVisual, FrameInput, QualitySettings, RenderContext, ScenePart } from '../types';
import { MAX_LAMPS, SharedUniforms } from './shared';
import { Puffs } from './puffs';
import { Streaks, STREAK_DROP, STREAK_FLAME, STREAK_SPARK } from './streaks';
import { Chunks } from './chunks';
import { Skids } from './skids';
import { Rain } from './rain';

export interface EffectsPart extends ScenePart {
  /** Real sizes, exhaust places and paint of the cars. Without it every car is taken as a typical GT. Call again when the models exist. */
  setCars(cars: readonly CarVisual[], models?: readonly CarModel[]): void;
  /** Forgets everything in the air and on the road. Time jumps do it by themselves. */
  clear(): void;
  /** Living instances, for tests and the debug overlay. Slow. */
  stats(now: number): { puffs: number; streaks: number; chunks: number; skids: number; capacity: { puffs: number; streaks: number; chunks: number; skids: number }; drawCalls: number };
}
/** Buffer sizes at particles = 1. */
export const FX_CAPACITY = { puffs: 5000, streaks: 2600, chunks: 700, skids: 9000 };
/** Longest step in session time that still counts as playing on; more is a seek. */
export const JUMP = 0.6;

const S = Snap, W = S.WHEELS, WS = S.WHEEL_STRIDE;
interface Dims { xf: number; xr: number; zf: number; zr: number; rf: number; rr: number; wf: number; wr: number; cg: number; tail: number; nose: number; half: THREE.Vector3; centre: THREE.Vector3; race: boolean; plume: number; lights: boolean; ice: boolean; limiter: number; ghost: boolean; paint: THREE.Color; exhausts: THREE.Vector3[]; closed: boolean }
const GENERIC = (): Dims => ({ xf: 1.35, xr: -1.3, zf: 0.82, zr: 0.82, rf: 0.34, rr: 0.35, wf: 0.28, wr: 0.31, cg: 0.45, tail: -2.2, nose: 2.2, half: new THREE.Vector3(2.2, 0.6, 0.95), centre: new THREE.Vector3(0, 0.15, 0), race: true, plume: 0.6, lights: true, ice: true, limiter: 8000, ghost: false, paint: new THREE.Color(0.5, 0.1, 0.1), exhausts: [new THREE.Vector3(-2.2, -0.15, 0.35)], closed: true });
function dimsOf(v: CarVisual, m?: CarModel): Dims {
  const s: CarSpec = v.spec, d = GENERIC(), st = s.body.style, tail = s.boxCentre.x - s.halfExtents.x;
  d.xf = s.wheelbase * (1 - s.frontWeight); d.xr = -s.wheelbase * s.frontWeight; d.zf = s.trackFront / 2; d.zr = s.trackRear / 2; d.rf = s.tyres.front.radius; d.rr = s.tyres.rear.radius; d.wf = s.tyres.front.width; d.wr = s.tyres.rear.width; d.cg = s.cgHeight;
  d.tail = tail; d.nose = s.boxCentre.x + s.halfExtents.x; d.half.set(s.halfExtents.x, s.halfExtents.y, s.halfExtents.z); d.centre.set(s.boxCentre.x, s.boxCentre.y, s.boxCentre.z);
  d.race = s.class === 'gt' || s.class === 'proto' || s.class === 'formula'; d.plume = st === 'formula' ? 1 : st === 'proto' ? 0.85 : st === 'gt' ? 0.6 : 0.35; d.lights = st !== 'formula'; d.closed = st !== 'formula' && st !== 'roadster';
  d.ice = s.engine.kind === 'ice'; d.limiter = s.engine.limiter; d.ghost = !!v.ghost; try { d.paint.set(v.paint || s.body.defaultPaint); } catch { /* keep the default */ }
  d.exhausts = m && m.anchors.exhausts.length ? m.anchors.exhausts : [new THREE.Vector3(tail - 0.02, 0.28 - s.cgHeight, s.halfExtents.z * 0.45)];
  return d;
}
/** Dust albedo (linear), thickness, and stones thrown, by surface. */
const DUST: Partial<Record<number, { r: number; g: number; b: number; a: number; stones: number; clod: number; rut: number }>> = {
  [Surface.Grass]: { r: 0.30, g: 0.25, b: 0.15, a: 0.15, stones: 0, clod: 1, rut: 1 },
  [Surface.Gravel]: { r: 0.54, g: 0.49, b: 0.42, a: 0.52, stones: 1, clod: 0, rut: 2 },
  [Surface.Sand]: { r: 0.66, g: 0.53, b: 0.38, a: 0.66, stones: 0.25, clod: 0, rut: 2 },
  [Surface.Dirt]: { r: 0.36, g: 0.25, b: 0.16, a: 0.42, stones: 0.4, clod: 0.3, rut: 1 },
  [Surface.Snow]: { r: 0.88, g: 0.92, b: 0.97, a: 0.45, stones: 0, clod: 0, rut: 3 },
};

class Effects implements EffectsPart {
  readonly group = new THREE.Group();
  private readonly track: TrackModel; private readonly n: number;
  private readonly sh = new SharedUniforms(); private readonly rainShutter = { value: 1 / 48 };
  private readonly puffs: Puffs; private readonly streaks: Streaks; private readonly chunks: Chunks; private readonly skids: Skids; private readonly rain: Rain;
  private readonly rng = new Rng(20260); private readonly dims: Dims[];
  private q: QualitySettings; private last = NaN; private readonly camPrev = new THREE.Vector3(NaN, 0, 0);
  // Per car and wheel memory, all flat arrays
  private readonly wp: Float64Array;                 // last wheel ground points, 3 per wheel
  private readonly has: Uint8Array;                  // 1 when the car's last state is usable
  private readonly heat: Float32Array; private readonly accS: Float32Array; private readonly accW: Float32Array; private readonly accD: Float32Array; private readonly accC: Float32Array;
  private readonly accP: Float32Array; private readonly pop: Float32Array; private readonly nextPop: Float32Array; private readonly thr: Float32Array;
  private readonly skOn: Uint8Array; private readonly skSlot: Int32Array; private readonly sk: Float64Array; // per wheel: last xyz, half width vector xyz, alpha
  private readonly out = { s: 0, lat: 0 }; private readonly hints: Int32Array;
  private readonly m = new THREE.Matrix4(); private readonly mi = new THREE.Matrix4(); private readonly qt = new THREE.Quaternion(); private readonly v = new THREE.Vector3(); private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly half = new THREE.Vector3();
  private wanted = 0; private scale = 1; private spent = 0;
  private readonly lampD = new Float32Array(MAX_LAMPS / 2); private readonly lampC = new Int32Array(MAX_LAMPS / 2);

  constructor(track: TrackModel, ctx: RenderContext, carCount: number) {
    this.track = track; const n = (this.n = Math.max(1, carCount)); this.q = ctx.quality; this.group.name = 'effects';
    this.puffs = new Puffs(FX_CAPACITY.puffs, this.sh); this.streaks = new Streaks(FX_CAPACITY.streaks, this.sh); this.chunks = new Chunks(FX_CAPACITY.chunks, this.sh); this.skids = new Skids(FX_CAPACITY.skids, this.sh);
    this.rain = new Rain(track, this.sh, this.rainShutter);
    this.group.add(this.skids.mesh, this.chunks.mesh, this.rain.splashes, this.puffs.mesh, this.streaks.mesh, this.rain.streaks, this.rain.lens);
    this.dims = Array.from({ length: n }, GENERIC);
    const F = (k: number) => new Float32Array(n * k);
    this.wp = new Float64Array(n * 12); this.has = new Uint8Array(n); this.heat = F(4); this.accS = F(4); this.accW = F(4); this.accD = F(4); this.accC = F(4); this.accP = F(1); this.pop = F(1); this.nextPop = F(1); this.thr = F(1);
    this.skOn = new Uint8Array(n * 4); this.skSlot = new Int32Array(n * 4).fill(-1); this.sk = new Float64Array(n * 28); this.hints = new Int32Array(n).fill(-1);
    this.setQuality(ctx.quality);
  }
  setCars(cars: readonly CarVisual[], models?: readonly CarModel[]): void { for (let i = 0; i < this.n; i++) if (cars[i]) this.dims[i] = dimsOf(cars[i], models?.[i]); }
  setQuality(q: QualitySettings): void {
    this.q = q; const p = clamp01(q.particles), k = 0.15 + 0.85 * p;
    this.puffs.ring.setLimit(FX_CAPACITY.puffs * k); this.streaks.ring.setLimit(FX_CAPACITY.streaks * k); this.chunks.ring.setLimit(FX_CAPACITY.chunks * k); this.skids.ring.setLimit(FX_CAPACITY.skids * (0.35 + 0.65 * p));
    this.skSlot.fill(-1); this.skOn.fill(0);
  }
  clear(): void {
    this.puffs.ring.clear(); this.streaks.ring.clear(); this.chunks.ring.clear(); this.skids.ring.clear();
    this.has.fill(0); this.skOn.fill(0); this.skSlot.fill(-1); this.heat.fill(0); this.pop.fill(0); this.hints.fill(-1);
    for (const a of [this.accS, this.accW, this.accD, this.accC, this.accP]) a.fill(0);
    this.wanted = 0; this.scale = 1;
  }
  stats(now: number) {
    let dc = 0; for (const c of this.group.children) if (c.visible) dc++;
    return { puffs: this.puffs.ring.countAlive(now), streaks: this.streaks.ring.countAlive(now), chunks: this.chunks.ring.countAlive(now), skids: this.skids.ring.geometry.instanceCount, capacity: { puffs: this.puffs.ring.limit, streaks: this.streaks.ring.limit, chunks: this.chunks.ring.limit, skids: this.skids.ring.limit }, drawCalls: dc };
  }

  update(f: FrameInput, ctx: RenderContext): void {
    let dt = f.time - this.last;
    if (!(dt >= 0 && dt <= JUMP)) { this.clear(); dt = 0; this.camPrev.x = NaN; }
    this.last = f.time; this.spent = 0; this.sh.update(f, ctx);
    const cam = ctx.camera, count = Math.min(f.carCount, this.n);
    if (dt > 0) {
      const cv = this.sh.u.uCamVel.value, fo = f.focus * S.SIZE;
      if (Number.isNaN(this.camPrev.x)) cv.set(0, 0, 0); else cv.copy(cam.position).sub(this.camPrev).divideScalar(dt);
      if (!(cv.lengthSq() < 150 * 150)) { if (f.camera === 'tv' || f.focus >= count) cv.set(0, 0, 0); else cv.set(f.snaps[fo + S.VX], f.snaps[fo + S.VY], f.snaps[fo + S.VZ]); }
      this.camPrev.copy(cam.position);
      // Keep the living total inside the ring: scale every rate by what the last frame asked for
      const room = this.puffs.ring.limit * 0.85, want = this.wanted; this.scale = Math.min(1, room / Math.max(1, want)); this.wanted = 0;
      if (this.q.particles > 0) for (let c = 0; c < count; c++) this.car(c, f, ctx, dt);
      else for (let c = 0; c < count; c++) this.car(c, f, ctx, dt, true);
      if (this.q.particles > 0) for (let i = 0; i < f.events.length && this.spent < 900; i++) this.event(f, i, count);
    }
    this.lamps(f, ctx, count);
    let cabin: THREE.Matrix4 | null = null;
    if (f.camera === 'cockpit' && f.focus < count && this.dims[f.focus].closed) { this.pose(f.snaps, f.focus * S.SIZE); const d = this.dims[f.focus]; this.mi.copy(this.m).invert(); this.mi.elements[12] -= d.centre.x; this.mi.elements[13] -= d.centre.y; this.mi.elements[14] -= d.centre.z; this.half.copy(d.half); this.half.y += 0.35; cabin = this.mi; }
    this.rain.update(f, ctx, dt, cabin, this.half);
    this.puffs.flush(f.time); this.streaks.flush(f.time); this.chunks.flush(f.time); this.skids.flush(f.time);
  }
  private pose(sn: Float32Array, at: number): THREE.Matrix4 { this.v.set(sn[at], sn[at + 1], sn[at + 2]); this.qt.set(sn[at + 3], sn[at + 4], sn[at + 5], sn[at + 6]); return this.m.compose(this.v, this.qt, this.one); }

  private car(c: number, f: FrameInput, ctx: RenderContext, dt: number, marksOnly = false): void {
    const sn = f.snaps, at = c * S.SIZE, d = this.dims[c], e = this.pose(sn, at).elements, r = this.rng, now = f.time, wet = f.env.wetness, tr = this.track;
    const px = sn[at], py = sn[at + 1], pz = sn[at + 2]; if (!(px === px && py === py && pz === pz) || d.ghost) { this.has[c] = 0; return; }
    const vx = sn[at + S.VX], vy = sn[at + S.VY], vz = sn[at + S.VZ], speed = Math.hypot(vx, vz), cam = ctx.camera, dist = Math.hypot(px - cam.position.x, py - cam.position.y, pz - cam.position.z);
    const near = (dist * Math.tan((cam.fov * Math.PI) / 360)) / 0.46, lod = clamp(75 / Math.max(75, near), 0.12, 1), part = this.q.particles, dens = this.scale * (0.25 + 0.75 * part), farCar = near > 170;
    let hint = this.hints[c]; if (hint < 0) hint = tr.index(sn[at + S.S]); const o = this.out; let fresh = !this.has[c];
    const fx = e[0], fz = e[2], rx = e[8], rz = e[10];
    for (let w = 0; w < 4; w++) {
      const k = at + W + w * WS, i = c * 4 + w, front = w < 2, bx = front ? d.xf : d.xr, bz = (w & 1 ? 1 : -1) * (front ? d.zf : d.zr), j = i * 3;
      const x = px + fx * bx + rx * bz, z = pz + fz * bx + rz * bz, ox = this.wp[j], oy = this.wp[j + 1], oz = this.wp[j + 2];
      hint = tr.project(x, z, hint, o); const s = o.s, lat = o.lat, y = tr.heightAt(s, lat, x, z);
      this.wp[j] = x; this.wp[j + 1] = y; this.wp[j + 2] = z;
      if (fresh || Math.hypot(x - ox, z - oz) > speed * dt * 3 + 4) { fresh = true; this.skOn[i] = 0; this.skSlot[i] = -1; continue; }
      const surf = sn[k + S.W_SURFACE], touching = surf >= 0, slip = sn[k + S.W_SLIP], slide = Math.abs(sn[k + S.W_SLIDE]), load = Math.max(0, sn[k + S.W_LOAD]), dust = touching ? DUST[Math.round(surf)] : undefined, out = bz > 0 ? 1 : -1, tw = front ? d.wf : d.wr;
      const spinV = sn[k + S.W_OMEGA] * (front ? d.rf : d.rr) - (vx * fx + vz * fz);     // tread speed over the ground, positive = spinning up

      // Marks
      let mark = 0, kind = 0;
      if (touching) {
        if (dust) { kind = dust.rut; mark = speed > 0.7 ? clamp01(0.22 + slide * 0.05 + load / 14000) * (kind === 1 ? 0.62 : 0.8) : 0; if (kind === 1) mark *= clamp01(0.25 + slide * 0.12 + wet * 0.6); }
        else mark = clamp01(smoothstep(1.0, 2.4, slip) * smoothstep(0.7, 5, slide) * (0.35 + load / 5500)) * 0.82;
      }
      this.ribbon(i, now, mark, kind, x, y, z, s, lat, fx, fz, tw);
      if (marksOnly) continue;

      // Tyre smoke
      const dry = clamp01(1 - wet * 2.6), burn = touching && !dust ? smoothstep(1.1, 2.6, slip) * smoothstep(1.6, 9, slide) * clamp(load / 3200, 0.25, 1.3) * dry : 0;
      const h = (this.heat[i] += (burn - this.heat[i]) * (1 - Math.exp(-dt / (burn > this.heat[i] ? 0.13 : 0.22))));
      if (h > 0.035) {
        const life = 1.2 + 1.7 * h, rate = (20 + speed * 0.95) * (0.45 + 0.55 * h) * lod * dens; this.wanted += (rate * life) / this.scale; this.accS[i] += rate * dt;
        const big = 1 / Math.sqrt(lod);
        while (this.accS[i] >= 1) {
          this.accS[i] -= 1; const b = Math.min(1, this.accS[i] / (rate * dt)), q = r.next(), kick = clamp(-spinV * 0.12, -5, 2);
          this.puffs.spawn(ox + (x - ox) * (1 - b) - fx * 0.12, y + 0.08, oz + (z - oz) * (1 - b) - fz * 0.12, vx * 0.16 + fx * kick + rx * out * r.range(0.1, 1.1) + r.range(-0.5, 0.5), r.range(0.25, 1.0) + h * 0.5, vz * 0.16 + fz * kick + rz * out * r.range(0.1, 1.1) + r.range(-0.5, 0.5),
            now - b * dt, life * r.range(0.7, 1.2), (0.2 + speed * 0.005) * big, (1.2 + 2.2 * h) * r.range(0.8, 1.25) * big, (0.07 + 0.31 * h) * (1 - 0.22 * smoothstep(15, 65, speed)) * r.range(0.6, 1.1), 0.80, 0.81, 0.83, 0.75, 1.7, 0.42, y, 0.9, q); this.spent++;
        }
      } else this.accS[i] = 0;

      // Dust, stones, turf
      if (dust && speed > 2.5) {
        const damp = clamp01(1 - wet * 1.8), I = smoothstep(2.5, 26, speed) * clamp01(0.35 + slide * 0.09 + Math.abs(spinV) * 0.05), life = 1.4 + 1.9 * I, rate = (10 + speed * 0.95) * lod * dens * damp * (front ? 0.6 : 1);
        this.wanted += (rate * life) / this.scale; this.accD[i] += rate * dt; const big = 1 / Math.sqrt(lod);
        while (rate > 0 && this.accD[i] >= 1) {
          this.accD[i] -= 1; const b = Math.min(1, this.accD[i] / (rate * dt)), t = r.range(0.85, 1.12);
          this.puffs.spawn(ox + (x - ox) * (1 - b), y + 0.1, oz + (z - oz) * (1 - b), vx * 0.28 + rx * out * r.range(0, 1.6) + r.range(-0.8, 0.8), r.range(0.6, 3.4) * (0.5 + I), vz * 0.28 + rz * out * r.range(0, 1.6) + r.range(-0.8, 0.8),
            now - b * dt, life * r.range(0.7, 1.25), (0.3 + speed * 0.006) * big, (1.4 + 3.0 * I) * r.range(0.7, 1.3) * big, dust.a * (0.35 + 0.65 * I) * r.range(0.6, 1.1), dust.r * t, dust.g * t, dust.b * t, 0.85, 1.5, 0.22, y, 0.95, r.next()); this.spent++;
        }
        const cr = (dust.stones * 34 * I + dust.clod * (4 * I + smoothstep(2, 9, slide) * 16) * (1 + wet)) * part * (near < 140 ? 1 : 0); this.accC[i] += cr * dt;
        while (cr > 0 && this.accC[i] >= 1) {
          this.accC[i] -= 1; const g = dust.clod > 0.9, sz = g ? r.range(0.012, 0.05) : r.range(0.008, 0.03), t = r.range(0.6, 1.2), up = r.range(1.5, 5.5) * (0.4 + I), bk = r.range(0.25, 0.8);
          this.chunks.spawn(x, y + 0.08, z, vx * bk + rx * out * r.range(-0.5, 2.4), up, vz * bk + rz * out * r.range(-0.5, 2.4), now, r.range(1.2, 2.6), sz, r.next(), y, r.range(6, 26), (g ? 0.07 : 0.34) * t, (g ? 0.075 : 0.30) * t, (g ? 0.03 : 0.25) * t, 0); this.spent++;
        }
      } else this.accD[i] = this.accC[i] = 0;

      // Spray
      if (wet > 0.04 && touching && speed > 4 && !(farCar && w !== 2)) {
        const I = smoothstep(0.04, 0.75, wet) * smoothstep(4, 48, speed), life = 0.75 + 1.15 * I, rear = front ? 0.6 : 1, rate = (9 + speed * 0.62) * rear * lod * dens; this.wanted += (rate * life) / this.scale; this.accW[i] += rate * dt; const big = farCar ? 1.9 : 1 / Math.sqrt(lod);
        while (this.accW[i] >= 1) {
          this.accW[i] -= 1; const b = Math.min(1, this.accW[i] / (rate * dt)), carry = r.range(0.25, 0.55), up = r.range(0.4, 1.0) * (0.8 + speed * 0.042) * (front ? 0.6 : 1), side = out * r.range(-0.1, 1.0) * (0.6 + speed * 0.035);
          this.puffs.spawn(ox + (x - ox) * (1 - b) - fx * (front ? 0.25 : 0.4), y + 0.16, oz + (z - oz) * (1 - b) - fz * (front ? 0.25 : 0.4), vx * carry + rx * side, up, vz * carry + rz * side, now - b * dt, life * r.range(0.65, 1.2),
            (0.18 + speed * 0.004) * big, (0.9 + 2.0 * I) * r.range(0.75, 1.25) * big, (0.06 + 0.30 * I) * r.range(0.6, 1.1), 0.72, 0.77, 0.82, -0.3, 1.5, -0.35, y, 0.8, r.next()); this.spent++;
        }
        // Heavier water flung off the tread: up the arch line at the back, out to the side at the front
        const dr = near < 70 ? speed * 2.6 * I * rear * part * (0.4 + 0.6 * this.scale) : 0; this.accC[i] += dr * dt;
        while (dr > 0 && this.accC[i] >= 1) {
          this.accC[i] -= 1; const b = Math.min(1, this.accC[i] / (dr * dt)), carry = r.range(0.35, 0.8), up = r.range(0.4, 1) * (1.2 + speed * 0.06);
          this.streaks.spawn(STREAK_DROP, ox + (x - ox) * (1 - b) - fx * 0.3, y + r.range(0.05, 0.3), oz + (z - oz) * (1 - b) - fz * 0.3, vx * carry + rx * out * r.range(-0.3, 2.4), up, vz * carry + rz * out * r.range(-0.3, 2.4), now - b * dt, r.range(0.35, 0.8), 1, 1, 1, r.range(0.003, 0.009), 0.9, y, r.range(0.25, 0.6)); this.spent++;
        }
      } else { this.accW[i] = 0; if (!dust) this.accC[i] = 0; }
    }
    // Rooster tail lifted by the diffuser and wing
    if (!fresh && !marksOnly && wet > 0.08 && speed > 16) {
      const I = smoothstep(0.08, 0.8, wet) * smoothstep(16, 62, speed) * d.plume, life = 1.1 + 1.0 * I, rate = I * (8 + speed * 0.75) * lod * dens; this.wanted += (rate * life) / this.scale; this.accP[c] += rate * dt; const big = 1 / Math.sqrt(lod), tx = px + fx * d.tail, tz = pz + fz * d.tail, g = (this.wp[c * 12 + 7] + this.wp[c * 12 + 10]) / 2;
      while (rate > 0 && this.accP[c] >= 1) {
        this.accP[c] -= 1; const b = this.accP[c] / (rate * dt) * dt, z0 = r.range(-0.5, 0.5) * d.half.z * 1.4, carry = r.range(0.45, 0.68);
        this.puffs.spawn(tx - vx * b + rx * z0, g + r.range(0.2, 0.55), tz - vz * b + rz * z0, vx * carry + r.range(-1, 1), r.range(0.55, 1.0) * (1.5 + speed * 0.07) * (0.6 + 0.6 * d.plume), vz * carry + r.range(-1, 1), now - b, life * r.range(0.7, 1.2), 0.35 * big, (1.5 + 2.1 * I) * r.range(0.8, 1.25) * big, (0.05 + 0.24 * I) * r.range(0.6, 1.1), 0.72, 0.77, 0.82, -0.3, 1.15, -0.5, g, 0.8, r.next()); this.spent++;
      }
    }
    // Pops when a race engine is shut off at high revs, and on the limiter
    const throttle = sn[at + S.THROTTLE], rpm = sn[at + S.RPM];
    if (!fresh && !marksOnly && d.race && d.ice && near < 220) {
      if (this.thr[c] > 0.55 && throttle < 0.15 && rpm > d.limiter * 0.55) { this.pop[c] = r.range(0.25, 0.9); this.nextPop[c] = r.range(0.02, 0.12); }
      if (throttle > 0.3) this.pop[c] = 0; if (sn[at + S.LIMITER] > 0.5 && this.pop[c] <= 0) { this.pop[c] = 0.05; this.nextPop[c] = r.range(0, 0.05); }
      if (this.pop[c] > 0) { this.pop[c] -= dt; this.nextPop[c] -= dt; if (this.nextPop[c] <= 0) { this.nextPop[c] = r.range(0.06, 0.24); this.flame(c, sn, at, now, r.range(0.35, 0.9)); } }
    }
    this.thr[c] += (throttle - this.thr[c]) * (throttle > this.thr[c] ? 1 : 1 - Math.exp(-dt / 0.12));
    this.hints[c] = hint; this.has[c] = 1;
  }

  /** Continues or ends the ribbon of wheel i. Pieces share their end points; the newest one stretches until it is long enough to keep. */
  private ribbon(i: number, now: number, a: number, kind: number, x: number, y: number, z: number, s: number, lat: number, fx: number, fz: number, tw: number): void {
    const k = this.sk, o = i * 7, on = this.skOn[i];
    if (on && (on !== kind + 1 || a < 0.03)) { // taper out, then stop
      if (this.skSlot[i] < 0) this.skSlot[i] = this.skids.open(now);
      const dx = x - k[o], dz = z - k[o + 2]; if (Math.hypot(dx, dz) < 6) this.skids.write(this.skSlot[i], now, on - 1, k[o], k[o + 1], k[o + 2], k[o + 3], k[o + 4], k[o + 5], k[o + 6], x, y, z, k[o + 3], k[o + 4], k[o + 5], 0);
      this.skOn[i] = 0; this.skSlot[i] = -1;
    }
    if (a < 0.03) return;
    if (!this.skOn[i]) { this.skOn[i] = kind + 1; this.skSlot[i] = -1; k[o] = x; k[o + 1] = y; k[o + 2] = z; k[o + 3] = k[o + 4] = k[o + 5] = 0; k[o + 6] = 0; return; }
    let dx = x - k[o], dz = z - k[o + 2]; const L = Math.hypot(dx, dz); if (L < 0.08) return; dx /= L; dz /= L;
    // Half width across the direction of travel: a tyre pushed sideways leaves a mark as wide as its patch is long
    const cosA = Math.abs(dx * fx + dz * fz), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA)), hw = 0.5 * (tw * 0.86 * cosA + 0.17 * sinA), lx = -dz * hw, lz = dx * hw, t = this.track, ti = t.index(s), al = -lx * t.tz[ti] + lz * t.tx[ti], as = lx * t.tx[ti] + lz * t.tz[ti];
    const ly = (t.heightAt(s + as, lat + al, x + lx, z + lz) - t.heightAt(s - as, lat - al, x - lx, z - lz)) / 2;
    if (k[o + 3] === 0 && k[o + 5] === 0) { k[o + 3] = lx; k[o + 4] = ly; k[o + 5] = lz; }
    // Long steps (slow frames) are cut so the ribbon follows the ground
    const steps = this.skSlot[i] < 0 ? Math.min(8, Math.ceil(L / 2.4)) : 1; let ax = k[o], ay = k[o + 1], az = k[o + 2], l0x = k[o + 3], l0y = k[o + 4], l0z = k[o + 5], a0 = k[o + 6];
    for (let q = 1; q <= steps; q++) {
      const u = q / steps, bx = k[o] + (x - k[o]) * u, bz = k[o + 2] + (z - k[o + 2]) * u; let by = y; if (q < steps) { t.project(bx, bz, ti, this.out); by = t.heightAt(this.out.s, this.out.lat, bx, bz); }
      const l1x = k[o + 3] + (lx - k[o + 3]) * u, l1y = k[o + 4] + (ly - k[o + 4]) * u, l1z = k[o + 5] + (lz - k[o + 5]) * u, a1 = k[o + 6] + (a - k[o + 6]) * u;
      if (this.skSlot[i] < 0) this.skSlot[i] = this.skids.open(now);
      this.skids.write(this.skSlot[i], now, kind, ax, ay, az, l0x, l0y, l0z, a0, bx, by, bz, l1x, l1y, l1z, a1);
      if (q < steps) this.skSlot[i] = -1; ax = bx; ay = by; az = bz; l0x = l1x; l0y = l1y; l0z = l1z; a0 = a1;
    }
    if (L >= 0.45) { k[o] = x; k[o + 1] = y; k[o + 2] = z; k[o + 3] = lx; k[o + 4] = ly; k[o + 5] = lz; k[o + 6] = a; this.skSlot[i] = -1; }
  }

  private flame(c: number, sn: Float32Array, at: number, now: number, power: number): void {
    const d = this.dims[c], r = this.rng, e = this.pose(sn, at).elements, vx = sn[at + S.VX], vy = sn[at + S.VY], vz = sn[at + S.VZ];
    for (let i = 0; i < d.exhausts.length; i++) {
      if (d.exhausts.length > 1 && r.next() < 0.3) continue; this.v.copy(d.exhausts[i]).applyMatrix4(this.m); const x = this.v.x, y = this.v.y, z = this.v.z, k = r.int(2, 4);
      for (let j = 0; j < k; j++) {
        const hot = r.range(0.5, 1), a = r.range(-0.25, 0.25), bx = -(e[0] * Math.cos(a) - e[8] * Math.sin(a)), bz = -(e[2] * Math.cos(a) - e[10] * Math.sin(a));
        this.streaks.spawn(STREAK_FLAME, x + vx * j * 0.012, y, z + vz * j * 0.012, vx, vy + r.range(-0.2, 0.5), vz, now + j * 0.012, r.range(0.05, 0.12) * (0.7 + power * 0.6), 3.4 * hot, 1.15 * hot, 0.26 * hot, r.range(0.07, 0.13) * (0.7 + 0.6 * power), bx, bz, r.range(0.3, 0.75) * (0.4 + power)); this.spent++;
      }
      this.puffs.spawn(x + -e[0] * 0.2, y, z - e[2] * 0.2, vx * 0.5, 0.4, vz * 0.5, now, 0.7, 0.08, 0.6, 0.10, 0.4, 0.4, 0.42, 0.6, 2.4, 0.5, y - 0.6, 0.9, r.next()); this.spent++;
    }
  }
  private sparks(n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, up: number, now: number, ground: number): void {
    const r = this.rng; n = Math.min(n, 90) * this.q.particles;
    for (let i = 0; i < n; i++) {
      const k = r.range(0.35, 0.95), a = r.next() * 6.283, q = spread * Math.sqrt(r.next()), h = r.range(0.6, 1.2);
      this.streaks.spawn(STREAK_SPARK, x + r.range(-0.15, 0.15), y + 0.03, z + r.range(-0.15, 0.15), vx * k + Math.cos(a) * q, vy * 0.3 + up * Math.pow(r.next(), 1.6), vz * k + Math.sin(a) * q, now - r.next() * 0.012, r.range(0.18, 0.95), 4 * h, 1.7 * h, 0.42 * h, r.range(0.0025, 0.0065), 0.75, ground, 1); this.spent++;
    }
  }
  private event(f: FrameInput, idx: number, count: number): void {
    const ev = f.events[idx], r = this.rng, now = f.time; if (!('car' in ev) || ev.car === null || ev.car === undefined || ev.car < 0 || ev.car >= count) return;
    const c = ev.car, at = c * S.SIZE, sn = f.snaps, d = this.dims[c]; if (d.ghost) return; const vx = sn[at + S.VX], vy = sn[at + S.VY], vz = sn[at + S.VZ], speed = Math.hypot(vx, vz), damp = 1 - 0.6 * f.env.wetness;
    if (ev.type === 'shift') { if (d.race && d.ice && sn[at + S.RPM] > d.limiter * 0.5 && r.next() < 0.7) this.flame(c, sn, at, now, r.range(0.3, 1)); return; }
    if (ev.type !== 'bottom' && ev.type !== 'scrape' && ev.type !== 'hit') return;
    this.track.project(ev.x, ev.z, this.track.index(sn[at + S.S]), this.out); const g = this.track.heightAt(this.out.s, this.out.lat, ev.x, ev.z), y = Math.max(g, ev.y);
    if (ev.type === 'bottom') { const s = clamp01(ev.strength); if (speed > 8) this.sparks((5 + 46 * s) * damp, ev.x, y, ev.z, vx, vy, vz, 1.6 + 2 * s, 1.4 + 3.2 * s, now, g); }
    else if (ev.type === 'scrape') { const s = clamp01(ev.strength); if (speed > 3) this.sparks((3 + 16 * s) * damp, ev.x, y, ev.z, vx, vy, vz, 1.8, 3.2, now, g); }
    else {
      const s = clamp01(ev.impulse / 9000), soft = ev.wall === 'tyres';
      if (!soft && ev.impulse > 250) this.sparks((8 + 80 * s) * damp, ev.x, y, ev.z, vx * 0.7, vy, vz * 0.7, 3 + 5 * s, 3 + 4 * s, now, g);
      const puffs = Math.round((3 + 12 * s) * this.q.particles); if (ev.impulse > 600) for (let i = 0; i < puffs; i++) this.puffs.spawn(ev.x, y, ev.z, vx * 0.2 + ev.nx * r.range(0, 3) + r.range(-1.5, 1.5), r.range(0.4, 2.2), vz * 0.2 + ev.nz * r.range(0, 3) + r.range(-1.5, 1.5), now, r.range(0.9, 2.2), 0.3, r.range(1.2, 2.6), 0.22, 0.42, 0.40, 0.38, 0.8, 1.8, 0.2, g, 0.9, r.next());
      if (ev.impulse > 1800) { const m = Math.round((6 + 40 * s) * this.q.particles); for (let i = 0; i < m; i++) {
        const own = r.next() < 0.45, dark = r.range(0.01, 0.05), kx = r.range(0.2, 0.8), t = r.range(0.6, 1);
        this.chunks.spawn(ev.x + r.range(-0.3, 0.3), Math.max(y, g + 0.1) + r.range(0, 0.4), ev.z + r.range(-0.3, 0.3), vx * kx + ev.nx * r.range(0, 5) + r.range(-2.5, 2.5), r.range(1, 3 + 5 * s), vz * kx + ev.nz * r.range(0, 5) + r.range(-2.5, 2.5), now, r.range(6, 14), r.range(0.015, 0.035 + 0.085 * s), r.next(), g, r.range(4, 22), own ? d.paint.r * t : dark, own ? d.paint.g * t : dark, own ? d.paint.b * t : dark, soft && !own ? 0 : 1);
      } }
      this.spent += puffs;
    }
  }
  /** Head and tail lamps of the nearest cars, so spray and smoke light up. */
  private lamps(f: FrameInput, ctx: RenderContext, count: number): void {
    const u = this.sh.u, D = this.lampD, C = this.lampC, sn = f.snaps, cam = ctx.camera.position, m = D.length, on = Math.max(smoothstep(0.2, 0.6, ctx.night), smoothstep(0.25, 0.5, f.env.rain) * 0.6); D.fill(Infinity); C.fill(-1);
    for (let c = 0; c < count; c++) { if (this.dims[c].ghost) continue; const at = c * S.SIZE, q = (sn[at] - cam.x) ** 2 + (sn[at + 1] - cam.y) ** 2 + (sn[at + 2] - cam.z) ** 2; for (let i = 0; i < m; i++) if (q < D[i]) { for (let j = m - 1; j > i; j--) { D[j] = D[j - 1]; C[j] = C[j - 1]; } D[i] = q; C[i] = c; break; } }
    for (let i = 0; i < m; i++) {
      const h = u.uLampPos.value[i * 2], t = u.uLampPos.value[i * 2 + 1], c = C[i]; if (c < 0) { h.w = t.w = 0; continue; }
      const d = this.dims[c], at = c * S.SIZE, e = this.pose(sn, at).elements, brake = sn[at + S.BRAKE];
      this.v.set(d.nose + 0.1, d.centre.y, 0).applyMatrix4(this.m); h.set(this.v.x, this.v.y, this.v.z, d.lights ? on * lerp(7, 40, ctx.night) : 0); u.uLampDir.value[i * 2].set(e[0], e[1] - 0.04, e[2], 0.72); u.uLampCol.value[i * 2].setRGB(1, 0.95, 0.86);
      this.v.set(d.tail - 0.05, d.centre.y + 0.1, 0).applyMatrix4(this.m); t.set(this.v.x, this.v.y, this.v.z, (on * 1.2 + (brake > 0.05 ? 2.6 : 0)) * lerp(0.45, 1, ctx.night)); u.uLampDir.value[i * 2 + 1].set(-e[0], -e[1], -e[2], 0.1); u.uLampCol.value[i * 2 + 1].setRGB(1, 0.05, 0.02);
    }
  }
  dispose(): void { this.puffs.dispose(); this.streaks.dispose(); this.chunks.dispose(); this.skids.dispose(); this.rain.dispose(); this.group.clear(); }
}
/** Everything that flies, burns or stains. A function of the frames it is given: a jump in time clears it. */
export function createEffects(track: TrackModel, ctx: RenderContext, carCount: number, cars?: readonly CarVisual[], models?: readonly CarModel[]): EffectsPart { const e = new Effects(track, ctx, carCount); if (cars) e.setCars(cars, models); return e; }
