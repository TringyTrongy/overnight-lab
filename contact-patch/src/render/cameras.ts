import * as THREE from 'three';
import type { TrackModel } from '../track/model';
import { Snap } from '../core/types';
import { clamp, clamp01, damp, lerp, mod, smoothstep, wrapAngle } from '../core/math';
import { noise2 } from '../core/rng';
import type { CameraMode, CarModel, CarVisual, FrameInput, RenderContext } from './types';
import { lag, softLimit, Spring, Tracker } from './camera/spring';
import { Director } from './camera/director';

const S = Snap, DEG = Math.PI / 180;
export interface CameraSettings {
  /** Vertical field of view in degrees, outside cameras and cockpit. */
  fov: number; cockpitFov: number;
  /** 0..1.5: how much the driver's head gives way to acceleration and bumps. */
  headMotion: number;
  /** 0..1: vibration of cameras fixed to the car and of the chase camera at speed. */
  shake: number;
  /** 0..1: turn the head into corners. */
  lookToApex: number;
  /** TV: stay on `focus`, or let the director follow the best fight. */
  director: 'focus' | 'battles';
}
export const defaultCameraSettings = (): CameraSettings => ({ fov: 52, cockpitFov: 58, headMotion: 0.6, shake: 0.5, lookToApex: 0.35, director: 'focus' });
const NEAR: Record<CameraMode, number> = { cockpit: 0.04, hood: 0.08, bumper: 0.08, wheel: 0.05, chase: 0.2, far: 0.3, tv: 0.6, heli: 3, orbit: 0.1, showroom: 0.1, free: 0.15 };
interface CarSize { nose: number; tail: number; halfW: number; height: number; xf: number; zf: number; mass: number }
const TYPICAL: CarSize = { nose: 2.2, tail: -2.2, halfW: 0.95, height: 0.8, xf: 1.35, zf: 0.82, mass: 1200 };

/**
 * All cameras. Positions are always "this frame's car position plus a smooth offset", never a filtered world position,
 * so the car stands perfectly still in the picture at any speed. Every spring uses an exact solution and session time:
 * the same drive gives the same picture at 20 or 240 frames per second, in slow motion and in replays.
 */
export class CameraRig {
  settings = defaultCameraSettings();
  /** True while the picture is taken from inside the focus car. */
  interior = false;
  /** True on a frame that jumps to an unrelated view: reset motion blur, exposure history and shadow caches. */
  cut = true;
  /** Car the TV director shows (equals focus in other modes). */
  subject = 0;
  /** Free camera movement for this frame, -1..1: x right, y up, z forward. The app writes it. */
  readonly fly = { x: 0, y: 0, z: 0, fast: false };
  readonly director: Director;
  readonly track: TrackModel;
  private size: CarSize[] = [];
  // This frame's focus car
  private readonly P = new THREE.Vector3(); private readonly Q = new THREE.Quaternion(); private readonly V = new THREE.Vector3(); private readonly F = new THREE.Vector3(); private readonly U = new THREE.Vector3(); private readonly R = new THREE.Vector3();
  private readonly V0 = new THREE.Vector3(); private speed = 0; private yaw = 0; private s = 0;
  // Motion states, all relative to the car
  private armErr = 0; private armPrev = 0; private slipYaw = 0; private grade = 0; private readonly sLong = new Spring(); private readonly sLat = new Spring(); private readonly sVert = new Spring();
  private readonly hx = new Spring(); private readonly hy = new Spring(); private readonly hz = new Spring(); private readonly upS = new THREE.Vector3(0, 1, 0); private apex = 0; private vSpeed = 0; private heliErr = 0; private heliPrev = 0; private lift = 0;
  // TV operator
  private readonly pan = new Tracker(true); private readonly tilt = new Tracker(true); private readonly zoomT = new Tracker(false); private weight = 0;
  // Output of the current mode
  private readonly oP = new THREE.Vector3(); private readonly oQ = new THREE.Quaternion(); private oFov = 50; private oNear = 0.2;
  // Blend from the previous mode, kept in the car's yaw frame
  private mode: CameraMode | null = null; private focus = -1; private blendT = 1; private blendLen = 0.4; private readonly bP = new THREE.Vector3(); private readonly bQ = new THREE.Quaternion(); private bFov = 50; private bYaw = 0;
  private readonly lastP = new THREE.Vector3(); private readonly lastQ = new THREE.Quaternion(); private lastFov = 50; private readonly lastCar = new THREE.Vector3(); private lastYaw = 0; private time = NaN;
  private readonly fP = new THREE.Vector3(); private fYaw = 0; private fPitch = 0; private lookYaw0 = 0; private lookPitch0 = 0; private spin = 0.7; private idle = 9; private lyPrev = 0; private lpPrev = 0; private real = 0;
  private hint = -1; private readonly pr = { s: 0, lat: 0 }; private readonly g = { x: 0, y: 0, z: 0 };
  private readonly a = new THREE.Vector3(); private readonly b = new THREE.Vector3(); private readonly m = new THREE.Matrix4(); private readonly q1 = new THREE.Quaternion(); private readonly q2 = new THREE.Quaternion(); private readonly dv = new THREE.Vector3();
  private static readonly Y = new THREE.Vector3(0, 1, 0);

  constructor(track: TrackModel) { this.track = track; this.director = new Director(track); }
  /** Real sizes of the cars; without them every car is taken as a typical GT. */
  setCars(cars: readonly CarVisual[]): void { this.size = cars.map(({ spec: s }) => ({ nose: s.boxCentre.x + s.halfExtents.x, tail: s.boxCentre.x - s.halfExtents.x, halfW: s.halfExtents.z, height: s.boxCentre.y + s.halfExtents.y, xf: s.wheelbase * (1 - s.frontWeight), zf: s.trackFront / 2, mass: s.mass })); }
  private measured: CarModel | null = null; private guess: CarSize = { ...TYPICAL };
  /** Without specs, the places on the model say how big the car is. */
  private measure(m: CarModel): CarSize {
    if (m === this.measured) return this.guess; this.measured = m; const a = m.anchors, g = this.guess; Object.assign(g, TYPICAL); if (a.bumper.x > 1) g.nose = a.bumper.x; if (a.exhausts[0] && a.exhausts[0].x < -0.8) g.tail = Math.min(a.exhausts[0].x, -1.6); g.height = Math.max(0.35, a.eye.y + 0.22); g.xf = g.nose * 0.62; return g;
  }
  /** Places the TV cameras now instead of on the first TV frame. Worth calling while a circuit loads. */
  prepare(): number { return this.director.cams.length; }
  /** Forgets all motion and cuts on the next frame. */
  reset(): void { this.time = NaN; }

  update(f: FrameInput, ctx: RenderContext, cars: readonly CarModel[]): void {
    const sn = f.snaps, focus = clamp(f.focus, 0, Math.max(0, f.carCount - 1)), zoom = f.look.zoom > 0 ? f.look.zoom : 1; let dt = f.time - this.time;
    const jump = !(dt >= 0 && dt <= 0.6); if (jump) dt = 0; this.time = f.time; const rdt = clamp(f.dt, 0, 0.1); this.real += rdt; this.cut = false;
    let target = focus, tvCut = false;
    if (f.camera === 'tv' && f.carCount > 0) { if (jump) this.director.reset(); tvCut = this.director.update(f.time, sn, f.carCount, focus, this.settings.director === 'battles'); target = this.director.subject; }
    this.subject = target; const at = target * S.SIZE;
    if (f.carCount > 0 && sn[at] === sn[at] && sn[at + S.QW] === sn[at + S.QW]) this.read(sn, at);
    const newCar = target !== this.focus, far = this.lastCar.distanceTo(this.P) > this.speed * dt * 3 + 12;
    if (jump || newCar || far) this.settle(); else this.motion(dt);
    const model = cars[target] ?? null, size = this.size[target] ?? (model ? this.measure(model) : TYPICAL), modeChange = f.camera !== this.mode;

    if (modeChange && f.camera === 'free') { this.fP.copy(this.mode ? this.lastP : this.P).y += this.mode ? 0 : 2; this.a.set(0, 0, -1).applyQuaternion(this.lastQ); this.fYaw = Math.atan2(-this.a.x, -this.a.z); this.fPitch = Math.asin(clamp(this.a.y, -1, 1)); this.lookYaw0 = f.look.yaw; this.lookPitch0 = f.look.pitch; }
    this.oNear = NEAR[f.camera];
    switch (f.camera) {
      case 'cockpit': this.cockpit(f, model, size, zoom); break;
      case 'hood': this.mounted(f, model ? model.anchors.hood : this.a.set(size.nose * 0.35, size.height + 0.12, 0), zoom, 0); break;
      case 'bumper': this.mounted(f, model ? model.anchors.bumper : this.a.set(size.nose + 0.05, 0.05, 0), zoom, 0); break;
      case 'wheel': this.wheel(f, size, zoom); break;
      case 'far': this.chase(f, size, dt, zoom, 1); break;
      case 'heli': this.heli(f, zoom); break;
      case 'tv': this.tv(f, ctx, model, size, dt, tvCut || modeChange || jump, zoom); break;
      case 'orbit': this.orbit(f, size, zoom); break;
      case 'showroom': this.showroom(f, size, rdt, zoom); break;
      case 'free': this.free(f, rdt, zoom); break;
      default: this.chase(f, size, dt, zoom, 0);
    }
    // Changes between views near each other glide, all others cut
    if (jump || this.mode === null) { this.blendT = 1; this.cut = true; }
    else if (modeChange || newCar) {
      const dist = this.lastP.distanceTo(this.oP), glide = f.camera !== 'tv' && this.mode !== 'tv' && f.camera !== 'free' && dist < 22 && !(newCar && f.camera !== 'chase' && f.camera !== 'far' && f.camera !== 'orbit' && f.camera !== 'heli');
      if (glide) { this.blendT = 0; this.blendLen = 0.28 + 0.02 * dist; this.bYaw = this.lastYaw; this.bP.copy(this.lastP).sub(newCar ? this.P : this.lastCar); if (newCar) this.bYaw = this.yaw; this.bQ.copy(this.lastQ); this.bFov = this.lastFov; } else { this.blendT = 1; this.cut = true; }
    } else if (tvCut || far) this.cut = true;
    let inside = f.camera === 'cockpit';
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + rdt / this.blendLen); const w = this.blendT * this.blendT * (3 - 2 * this.blendT); this.q1.setFromAxisAngle(CameraRig.Y, wrapAngle(this.yaw - this.bYaw));
      this.a.copy(this.bP).applyQuaternion(this.q1); this.b.copy(this.oP).sub(this.P); const hop = 4 * w * (1 - w) * (f.camera === 'cockpit' || this.fromInside ? 0.35 : 0); this.oP.copy(this.a.lerp(this.b, w)).add(this.P); this.oP.y += hop; this.q1.multiply(this.bQ); this.oQ.copy(this.q1.slerp(this.oQ, w)); this.oFov = lerp(this.bFov, this.oFov, w); this.oNear = Math.min(this.oNear, 0.08);
      inside = f.camera === 'cockpit' ? w > 0.7 : this.fromInside && w < 0.12;
    } else this.fromInside = f.camera === 'cockpit';
    this.interior = inside; this.mode = f.camera; this.focus = target;
    const cam = ctx.camera, P = this.oP;
    if (P.x === P.x && P.y === P.y && P.z === P.z && this.oQ.w === this.oQ.w) { cam.position.copy(P); cam.quaternion.copy(this.oQ); this.lastP.copy(P); this.lastQ.copy(this.oQ); this.lastFov = this.oFov; }
    this.lastCar.copy(this.P); this.lastYaw = this.yaw;
    if (cam.fov !== this.oFov || cam.near !== this.oNear) { cam.fov = this.oFov; cam.near = this.oNear; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
  }
  private fromInside = false;

  // ─── the car
  private read(sn: Float32Array, at: number): void {
    this.P.set(sn[at], sn[at + 1], sn[at + 2]); this.Q.set(sn[at + 3], sn[at + 4], sn[at + 5], sn[at + 6]).normalize(); this.V.set(sn[at + S.VX], sn[at + S.VY], sn[at + S.VZ]);
    this.F.set(1, 0, 0).applyQuaternion(this.Q); this.U.set(0, 1, 0).applyQuaternion(this.Q); this.R.set(0, 0, 1).applyQuaternion(this.Q);
    this.speed = this.V.length(); if (Math.hypot(this.F.x, this.F.z) > 0.1) this.yaw = Math.atan2(-this.F.z, this.F.x); this.s = sn[at + S.S];
  }
  private slipTarget(): number { const w = smoothstep(3, 10, this.speed) * (this.V.dot(this.F) > 0 ? 1 : 0); return w > 0 ? clamp(wrapAngle(Math.atan2(-this.V.z, this.V.x) - this.yaw), -1.3, 1.3) * w : 0; }
  private gradeNow(): number { return clamp(this.F.y / Math.max(0.2, Math.hypot(this.F.x, this.F.z)), -0.6, 0.6); }
  private settle(): void {
    for (const q of [this.sLong, this.sLat, this.sVert, this.hx, this.hy, this.hz]) q.reset(); this.armErr = this.heliErr = 0; this.armPrev = this.yaw; this.slipYaw = this.slipTarget(); this.grade = this.gradeNow(); this.V0.copy(this.V); this.upS.copy(this.U); this.vSpeed = this.speed; this.apex = 0; this.hint = -1; this.lift = 0; this.heliPrev = this.yaw + this.slipYaw;
  }
  private motion(dt: number): void {
    if (dt <= 0) return; const k = (t: number) => 1 - Math.exp(-dt / t), dv = this.dv.copy(this.V).sub(this.V0); this.V0.copy(this.V); const hit = dv.length(); if (hit > 12) dv.multiplyScalar(12 / hit);
    this.armErr = clamp(lag(this.armErr, wrapAngle(this.yaw - this.armPrev), 0.2, dt), -1.2, 1.2); this.armPrev = this.yaw; this.slipYaw += (this.slipTarget() - this.slipYaw) * k(0.22); this.grade += (this.gradeNow() - this.grade) * k(0.22);
    this.vSpeed += (this.speed - this.vSpeed) * k(0.35); this.upS.lerp(this.U, k(0.16)).normalize();
    // Springs carry the camera; the car's changes of speed push them. The push is spread over the step, as it was in the physics
    const ax = dv.dot(this.F) / dt, ay = dv.y / dt, az = dv.dot(this.R) / dt; this.sLong.step(dt, 4.6, 0.9, -ax * 0.55); this.sLong.limit(1.5); this.sLat.step(dt, 6, 0.8, -az * 0.2); this.sLat.limit(0.5); this.sVert.step(dt, 11, 0.75, -ay * 0.8); this.sVert.limit(0.35);
    const h = this.settings.headMotion; this.hx.step(dt, 13, 0.62, -ax * 0.42 * h); this.hx.limit(0.09); this.hz.step(dt, 13, 0.62, -az * 0.42 * h); this.hz.limit(0.085); this.hy.step(dt, 19, 0.45, -dv.dot(this.U) / dt * 0.55 * h); this.hy.limit(0.05);
    // Where the road goes, seen from the driver
    const L = this.track.length, ah = clamp(this.speed * 1.0, 10, 75), T = this.track.dirAt(this.s, this.g); let goal = 0;
    if (T.x * this.F.x + T.z * this.F.z > 0.3 && this.speed > 4) { const p = this.track.pointAt(mod(this.s + ah, L), 0, this.g), dx = p.x - this.P.x, dz = p.z - this.P.z; goal = clamp(wrapAngle(Math.atan2(-dz, dx) - this.yaw), -0.9, 0.9) * smoothstep(4, 14, this.speed); }
    this.apex += (goal - this.apex) * k(0.24);
    const heliYaw = this.yaw + this.slipYaw; this.heliErr = lag(this.heliErr, wrapAngle(heliYaw - this.heliPrev), 1.6, dt); this.heliPrev = heliYaw;
  }

  // ─── helpers
  /** Aims oQ along d (need not be unit) with the given up. */
  private aim(d: THREE.Vector3, up: THREE.Vector3): void { this.m.lookAt(this.dv.set(0, 0, 0), d, up); this.oQ.setFromRotationMatrix(this.m); }
  private ground(x: number, z: number): number { const t = this.track; if (this.hint >= 0) { const i = t.project(x, z, this.hint, this.pr); if (Math.abs(this.pr.lat) < 60) { this.hint = i; return t.heightAt(this.pr.s, this.pr.lat, x, z); } } this.hint = t.project(x, z, -1, this.pr); return t.heightAt(this.pr.s, this.pr.lat, x, z); }
  /** Smooth noise for hand-held and mounted cameras, a function of session time. */
  private wob(t: number, k: number): number { return noise2(t, k * 7.3, 31 + k); }

  // ─── cameras on the car
  private headAim(f: FrameInput, apex: number): void { // from oQ = body-aligned frame looking forward
    const y = f.look.back ? Math.PI + f.look.yaw : f.look.yaw + apex; this.q1.setFromAxisAngle(CameraRig.Y, y); this.oQ.multiply(this.q1); this.q2.setFromAxisAngle(this.a.set(1, 0, 0), f.look.pitch); this.oQ.multiply(this.q2);
  }
  private static readonly BODY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2); // camera looks along body X
  private cockpit(f: FrameInput, m: CarModel | null, size: CarSize, zoom: number): void {
    const e = this.b; if (m) e.copy(m.anchors.eye); else e.set(-0.2, size.height - 0.18, -0.36); const h = this.settings.headMotion;
    e.x += this.hx.x; e.y += this.hy.x; e.z += this.hz.x; if (f.look.back) { e.x += 0.12; } this.oP.copy(e).applyQuaternion(this.Q).add(this.P);
    // The neck keeps the horizon a little steadier than the car
    this.a.copy(this.U).lerp(this.upS, clamp01(0.55 * h)).normalize(); this.aim(this.F, this.a); this.headAim(f, softLimit(this.apex * this.settings.lookToApex * 0.75, 0.5));
    this.q1.setFromAxisAngle(this.a.set(0, 0, 1), clamp(-this.hz.x * 0.5, -0.05, 0.05)); this.oQ.multiply(this.q1); this.oFov = this.settings.cockpitFov / zoom;
  }
  private mounted(f: FrameInput, anchor: THREE.Vector3, zoom: number, apex: number): void {
    this.oP.copy(anchor).applyQuaternion(this.Q).add(this.P); const k = this.settings.shake * smoothstep(8, 85, this.speed) * 0.0035, t = f.time * 17; this.oP.y += this.wob(t, 1) * k; this.oP.addScaledVector(this.R, this.wob(t, 2) * k * 0.6);
    this.oQ.copy(this.Q).multiply(CameraRig.BODY); this.headAim(f, apex); this.oFov = (this.settings.fov + 6) / zoom;
  }
  private wheel(f: FrameInput, z: CarSize, zoom: number): void {
    this.a.set(z.xf - 1.55, 0.18, -(z.halfW + 0.55)).applyQuaternion(this.Q); this.b.set(z.xf + 1.0, -0.12, -(z.zf + 0.1)).applyQuaternion(this.Q); this.oP.copy(this.P).add(this.a); const k = this.settings.shake * smoothstep(8, 85, this.speed) * 0.004; this.oP.y += this.wob(f.time * 19, 3) * k;
    this.aim(this.b.sub(this.a), this.U); this.headAim(f, 0); this.oFov = 52 / zoom;
  }
  private chase(f: FrameInput, z: CarSize, dt: number, zoom: number, far: number): void {
    const v = this.vSpeed, q = smoothstep(0, 85, v), len = z.nose - z.tail, look = f.look.back ? Math.PI : 0;
    const psi = this.yaw + this.armErr * (far ? 1.15 : 0.9) + this.slipYaw * 0.42 + look + f.look.yaw, d = ((far ? 5.2 : 2.55) + len * 0.62 + (far ? 1.6 : 0.75) * q - (f.look.back ? 0 : this.sLong.x)) / zoom, h = (far ? 2.55 : 1.28) + z.height * 0.35 + 0.1 * q;
    const pitch = clamp(f.look.pitch, -0.5, 1.2), cy = Math.cos(psi), sy = -Math.sin(psi), hd = d * Math.cos(pitch), gr = this.grade * (f.look.back ? -1 : 1), P = this.oP;
    P.set(this.P.x - cy * hd, this.P.y - gr * hd + h + d * Math.sin(Math.max(0, pitch)) + this.sVert.x, this.P.z - sy * hd); P.x += sy * -this.sLat.x; P.z += cy * this.sLat.x;
    // Stay on this side of the barriers: slide along them, never through
    const t = this.track; this.ground(P.x, P.z); const s = this.pr.s, lat = this.pr.lat, wl = t.wallAt(s, 'L') - 0.45, wr = t.wallAt(s, 'R') - 0.45; t.project(this.P.x, this.P.z, this.hint, this.pr);
    if ((lat > wr || lat < -wl) && this.pr.lat <= wr + 2 && this.pr.lat >= -wl - 2) { const l2 = clamp(lat, -wl, wr), i = t.index(s), mv = l2 - lat; P.x += -t.tz[i] * mv; P.z += t.tx[i] * mv; }
    // Clear of the ground under the lens and between lens and car
    const aimY = z.height * 0.55 + (far ? 0.35 : 0.42); let need = this.ground(P.x, P.z) + 0.45 - P.y;
    for (let i = 1; i <= 2; i++) { const u = i * 0.3, x = lerp(P.x, this.P.x, u), y = lerp(P.y, this.P.y + 0.3, u), w = lerp(P.z, this.P.z, u); need = Math.max(need, (this.ground(x, w) + 0.3 - y) / (1 - u)); }
    this.lift = need > this.lift ? need : damp(this.lift, Math.max(0, need), 0.35, dt); if (this.lift > 0) P.y += this.lift;
    const k = this.settings.shake * smoothstep(25, 95, this.speed) * 0.012, n = f.time * 7; P.y += this.wob(n, 4) * k; P.x += this.wob(n, 5) * k; P.z += this.wob(n, 6) * k;
    const lead = 2.2 + 2.6 * q; this.a.set(this.P.x + cy * lead, this.P.y + aimY + gr * lead + this.sVert.x * 0.5, this.P.z + sy * lead).sub(P); this.b.copy(CameraRig.Y).lerp(this.upS, 0.22).normalize(); this.aim(this.a, this.b);
    this.oFov = Math.min(100, (this.settings.fov - (far ? 6 : 0) + 9 * q * (0.5 + this.settings.shake)) / Math.sqrt(zoom));
  }
  private heli(f: FrameInput, zoom: number): void {
    const a = this.heliPrev + this.heliErr + Math.PI + 0.62 + 0.22 * Math.sin(f.time * 0.11) + f.look.yaw, d = 46, h = 27 + 3 * Math.sin(f.time * 0.07), P = this.oP; P.set(this.P.x + Math.cos(a) * d, this.P.y + h, this.P.z - Math.sin(a) * d);
    P.x += this.wob(f.time * 0.35, 7) * 1.2; P.y += this.wob(f.time * 0.3, 8) * 0.8; P.z += this.wob(f.time * 0.35, 9) * 1.2; const g = this.ground(P.x, P.z) + 14; if (P.y < g) P.y = g;
    this.a.copy(this.P).addScaledVector(this.V, Math.min(0.09, 5 / Math.max(this.speed, 1))).sub(P); this.aim(this.a, CameraRig.Y); this.oFov = 21 / zoom;
  }
  private orbit(f: FrameInput, z: CarSize, zoom: number): void {
    const a = this.yaw + 0.62 + f.look.yaw + (f.look.back ? Math.PI : 0), p = clamp(0.24 + f.look.pitch, -0.12, 1.45), d = ((z.nose - z.tail) * 1.35 + 0.6) / zoom, P = this.oP; P.set(this.P.x + Math.cos(a) * Math.cos(p) * d, this.P.y + 0.15 + Math.sin(p) * d, this.P.z - Math.sin(a) * Math.cos(p) * d);
    const g = this.ground(P.x, P.z) + 0.22; if (P.y < g) P.y = g; this.a.copy(this.P).sub(P); this.a.y += 0.1; this.aim(this.a, CameraRig.Y); this.oFov = 40;
  }
  private showroom(f: FrameInput, z: CarSize, rdt: number, zoom: number): void {
    const moved = f.look.yaw !== this.lyPrev || f.look.pitch !== this.lpPrev; this.lyPrev = f.look.yaw; this.lpPrev = f.look.pitch; this.idle = moved ? 0 : this.idle + rdt; this.spin += rdt * 0.11 * smoothstep(1.2, 3.5, this.idle);
    const a = this.yaw + this.spin + f.look.yaw, p = clamp(0.13 + f.look.pitch + 0.03 * Math.sin(this.real * 0.13), 0.01, 1.3), d = ((z.nose - z.tail) * 1.62) / zoom, P = this.oP; P.set(this.P.x + Math.cos(a) * Math.cos(p) * d, this.P.y + Math.sin(p) * d + 0.12, this.P.z - Math.sin(a) * Math.cos(p) * d);
    const g = this.ground(P.x, P.z) + 0.25; if (P.y < g) P.y = g; this.a.copy(this.P).sub(P); this.a.y += 0.08; this.aim(this.a, CameraRig.Y); this.oFov = 30;
  }
  private free(f: FrameInput, rdt: number, zoom: number): void {
    const y = this.fYaw + f.look.yaw - this.lookYaw0, p = clamp(this.fPitch + f.look.pitch - this.lookPitch0, -1.55, 1.55), v = (this.fly.fast ? 90 : 22) * rdt, cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p);
    this.fP.x += (-sy * cp * this.fly.z + cy * this.fly.x) * v; this.fP.z += (-cy * cp * this.fly.z - sy * this.fly.x) * v; this.fP.y += (Math.sin(p) * this.fly.z + this.fly.y) * v; const g = this.ground(this.fP.x, this.fP.z) + 0.3; if (this.fP.y < g) this.fP.y = g;
    this.oP.copy(this.fP); this.oQ.setFromEuler(this.eu.set(p, y, 0, 'YXZ')); this.oFov = this.settings.fov / zoom;
  }
  private readonly eu = new THREE.Euler();

  // ─── television
  private tv(f: FrameInput, ctx: RenderContext, model: CarModel | null, z: CarSize, dt: number, cut: boolean, zoom: number): void {
    const h = this.director.shot;
    if (h.kind === 'heli') { this.heli(f, zoom); this.oNear = 1.5; if (cut) this.weight = 0; return; }
    if (h.kind === 'onboard') { this.a.set(z.tail * 0.35, z.height + 0.42, 0.02); this.b.copy(this.a); this.mounted(f, this.b, zoom, 0); this.q1.setFromAxisAngle(this.a.set(1, 0, 0), -0.13); this.oQ.multiply(this.q1); this.oNear = 0.08; return; }
    const c = h.cam!; const L = this.track.length, along = clamp01(mod(this.s - c.s0, L) / Math.max(1, c.s1 - c.s0)), P = this.oP; P.set(c.x, lerp(c.y, c.y1, along * along * (3 - 2 * along)), c.z);
    // Frame the subject, and its rival when there is one
    const sn = f.snaps, r = this.director.rival; let tx = this.P.x, ty = this.P.y + 0.25, tz = this.P.z, span = z.nose - z.tail; const has = r >= 0 && r < f.carCount ? 1 : 0; this.weight = cut ? has : damp(this.weight, has, 0.7, dt);
    if (has) { const o = r * S.SIZE, w = 0.5 * this.weight; span += w * 2 * Math.min(18, Math.hypot(sn[o] - tx, sn[o + 2] - tz)) * 0.55; tx += (sn[o] - tx) * w; ty += (sn[o + 1] - ty) * w * 0.8; tz += (sn[o + 2] - tz) * w; }
    const dx0 = tx - P.x, dz0 = tz - P.z, dist = Math.max(3, Math.hypot(dx0, ty - P.y, dz0)), aspect = Math.max(0.6, ctx.camera.aspect), width = (span / c.fill) * 1.0;
    // Leave room in front of a moving car
    const room = width * 0.11 * smoothstep(5, 30, this.speed), inv = 1 / Math.max(1, this.speed); tx += this.V.x * inv * room; ty += this.V.y * inv * room; tz += this.V.z * inv * room;
    const dx = tx - P.x, dy = ty - P.y, dz = tz - P.z, yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz)), hor = 2 * Math.atan(width / (2 * dist)), vert = clamp((2 * Math.atan(Math.tan(hor / 2) / aspect)) / DEG, 2.6, 44);
    if (cut) { const q = 1 / Math.max(9, dx * dx + dz * dz); this.pan.reset(yaw, (dx * this.V.z - dz * this.V.x) * q * -1); this.tilt.reset(pitch); this.zoomT.reset(Math.log(vert)); this.oFov = vert; }
    const fovR = this.oFov * DEG, w = 5.2 + 2.6 * Math.abs(this.pan.speed); this.oFov = Math.exp(this.zoomT.step(Math.log(vert), dt, 3.1, 1, 0.5)) / zoom;
    this.pan.step(yaw, dt, w, 0.72, fovR * aspect * 0.2); this.tilt.step(pitch, dt, w, 0.8, fovR * 0.16);
    const n = f.time * 0.9, amp = this.oFov * DEG * (c.kind === 'tower' ? 0.006 : 0.011); this.oQ.setFromEuler(this.eu.set(this.tilt.value + this.wob(n, 10) * amp, this.pan.value + this.wob(n * 0.8, 11) * amp, 0, 'YXZ')); this.oNear = clamp(dist * 0.02, 0.25, 1.5);
  }
}
