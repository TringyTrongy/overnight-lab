// Synthetic traffic for the effects and camera pages and tests: cars that lap a circuit with believable speeds, slides and lock-ups.
import { TrackModel } from '../src/track/model';
import { Snap, Surface, type CarSpec, type SimEvent } from '../src/core/types';
import { clamp, clamp01, lerp, mod, quatFromForwardUp, smoothstep } from '../src/core/math';
import { Rng, noise2 } from '../src/core/rng';
const S = Snap;
export type Act = 'race' | 'lockup' | 'drift' | 'offroad' | 'burnout' | 'parked';
export interface SimOpts { gap?: number; start?: number; grip?: number; vmax?: number; act?: Act; seed?: number; fixedSpeed?: number; off?: number }
export class SimDrive {
  readonly snaps: Float32Array; readonly events: SimEvent[] = []; time = 0; readonly speed: Float32Array;
  private readonly s: Float64Array; private readonly spin: Float32Array; private readonly psi: Float32Array; private readonly prevThr: Float32Array; private readonly rng: Rng; private readonly latF: Float32Array;
  readonly track: TrackModel; readonly n: number; readonly specs: CarSpec[]; readonly o: Required<SimOpts>;
  constructor(track: TrackModel, specs: CarSpec[], opts: SimOpts = {}) {
    this.track = track; this.specs = specs; this.n = specs.length; const o = (this.o = { gap: 14, start: 0, grip: 1.7, vmax: 86, act: 'race', seed: 4, fixedSpeed: 0, off: 2.6, ...opts }); this.rng = new Rng(o.seed);
    this.snaps = new Float32Array(this.n * S.SIZE); this.s = new Float64Array(this.n); this.spin = new Float32Array(this.n * 4); this.psi = new Float32Array(this.n); this.prevThr = new Float32Array(this.n); this.latF = new Float32Array(this.n);
    for (let c = 0; c < this.n; c++) this.s[c] = o.start - c * o.gap;
    // Speed from corner radius, then braking backwards and power forwards
    const t = track, v = (this.speed = new Float32Array(t.n)); for (let i = 0; i < t.n; i++) { let k = 0; for (let j = -8; j <= 8; j += 4) k += Math.abs(t.curvature[mod(i + j, t.n)]) / 5; v[i] = Math.min(o.vmax, Math.sqrt((o.grip * 9.81) / Math.max(k * 0.8, 1e-5))); if (o.fixedSpeed) v[i] = o.fixedSpeed; }
    for (let r = 0; r < 2; r++) { for (let i = t.n - 1; i >= 0; i--) { const q = v[(i + 1) % t.n]; v[i] = Math.min(v[i], Math.sqrt(q * q + 2 * o.grip * 9.81 * t.ds)); } for (let i = 0; i < t.n; i++) { const q = v[mod(i - 1, t.n)]; v[i] = Math.min(v[i], Math.sqrt(q * q + 2 * lerp(8, 1.2, clamp01(q / 85)) * t.ds)); } }
    this.write(0);
  }
  private line(s: number, c: number): number { // slow weave plus a pull to the inside of bends
    const t = this.track; let k = 0; for (let j = -30; j <= 30; j += 10) k += t.interp(t.curvature, s + j) / 7; const w = Math.min(t.interp(t.wl, s), t.interp(t.wr, s)) - 1.4; let lat = clamp(-k * 260, -1, 1) * w * 0.8 + 0.9 * noise2(s / 160, c * 9.1, 3) + (c % 2 ? 1.1 : -1.1) * (1 - Math.min(1, Math.abs(k) * 100));
    lat = clamp(lat, -w, w); if (this.o.act === 'offroad' && c === 0) { const e = t.interp(t.wr, s); lat = lerp(lat, e + this.o.off, smoothstep(0.6, 1.4, this.time)); } return lat;
  }
  step(dt: number): void {
    this.events.length = 0; this.time += dt; const t = this.track, sub = Math.max(1, Math.ceil(dt * 240)), h = dt / sub;
    if (this.o.act !== 'burnout' && this.o.act !== 'parked') for (let c = 0; c < this.n; c++) for (let k = 0; k < sub; k++) this.s[c] += t.interp(this.speed, this.s[c]) * h * (1 + 0.012 * Math.sin(this.time * 0.7 + c * 2));
    this.write(dt);
  }
  seek(time: number): void { const d = time - this.time; for (let c = 0; c < this.n; c++) this.s[c] += this.speed[t0(this.track, this.s[c])] * d; this.time = time; this.write(0); this.events.length = 0; }
  private write(dt: number): void {
    const t = this.track, sn = this.snaps, act = this.o.act, P = { x: 0, y: 0, z: 0 }, A = { x: 0, y: 0, z: 0 }, q = { x: 0, y: 0, z: 0, w: 1 };
    for (let c = 0; c < this.n; c++) {
      const at = c * S.SIZE, spec = this.specs[c], s = this.s[c], i = t.index(s), moving = act !== 'burnout' && act !== 'parked', v = moving ? t.interp(this.speed, s) : 0, e = Math.max(0.5, v * 0.05), lat = this.line(s, c);
      const acc = moving ? ((t.interp(this.speed, s + e) - t.interp(this.speed, s - e)) / (2 * e)) * v : 0, k = t.interp(t.curvature, s);
      t.pointAt(s, lat, P); const lat2 = this.line(s + 0.6, c); t.pointAt(s + 0.6, lat2, A); let fx = A.x - P.x, fy = A.y - P.y, fz = A.z - P.z; const l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
      const hard = clamp01(-acc / (this.o.grip * 9.81)), power = clamp01(acc / 7), corner = clamp01((v * v * Math.abs(k)) / (this.o.grip * 9.81));
      // Slip angle of the body: a little oversteer everywhere, a lot when drifting
      const want = -Math.sign(k) * corner * (act === 'drift' && c === 0 ? 0.55 : 0.035) * -1; this.psi[c] += (want - this.psi[c]) * (dt > 0 ? 1 - Math.exp(-dt / 0.25) : 1); const y = this.psi[c], cy = Math.cos(y), sy = Math.sin(y), hx = fx * cy + fz * sy, hz = fz * cy - fx * sy;
      const bump = v > 1 ? 0.006 * noise2(s / 2.1, c, 8) + 0.004 * noise2(s / 0.7, c, 9) : 0, roll = clamp((v * v * k) / 9.81, -3, 3) * 0.012, pitch = clamp(acc / 9.81, -2, 2) * 0.010, bk = -t.interp(t.bank, s);
      const ux = bk * t.tz[i] * -1 * -1 - roll * t.tz[i] * -1, uz = -bk * t.tx[i] - roll * t.tx[i];
      quatFromForwardUp(hx, fy + pitch, hz, ux, 1, uz, q); const cg = spec.cgHeight + bump;
      sn[at] = P.x; sn[at + 1] = P.y + cg; sn[at + 2] = P.z; sn[at + 3] = q.x; sn[at + 4] = q.y; sn[at + 5] = q.z; sn[at + 6] = q.w; sn[at + 7] = fx * v; sn[at + 8] = fy * v; sn[at + 9] = fz * v;
      const thr = act === 'burnout' ? 1 : acc > -0.6 ? clamp01(0.45 + acc / 5) : 0, lim = spec.engine.limiter, frac = act === 'burnout' ? 0.97 : 0.55 + 0.42 * ((v % 17) / 17); const gear = Math.max(1, Math.floor(v / 17) + 1);
      if (dt > 0 && gear !== sn[at + S.GEAR]) this.events.push({ type: 'shift', car: c, gear });
      sn[at + S.RPM] = lim * frac; sn[at + S.GEAR] = gear; sn[at + S.THROTTLE] = thr; sn[at + S.BRAKE] = acc < -2 ? hard : 0; sn[at + S.STEER] = clamp(-k * 18 - y * 1.6, -1, 1); sn[at + S.S] = mod(s, t.length); sn[at + S.LAT] = lat; sn[at + S.BOOST] = thr; sn[at + S.LIMITER] = act === 'burnout' ? 1 : 0;
      for (let w = 0; w < 4; w++) {
        const o = at + S.WHEELS + w * S.WHEEL_STRIDE, front = w < 2, r = front ? spec.tyres.front.radius : spec.tyres.rear.radius, bx = front ? spec.wheelbase * (1 - spec.frontWeight) : -spec.wheelbase * spec.frontWeight, bz = (w & 1 ? 1 : -1) * (front ? spec.trackFront : spec.trackRear) / 2;
        let slip = 0.25 + 0.6 * corner + 0.2 * hard, slide = 0.1 * v * slip * 0.1, om = v / r;
        if (act === 'lockup' && c === 0 && front && hard > 0.55) { slip = 5; slide = v; om = 0; } if (act === 'drift' && c === 0 && corner > 0.35) { slip = front ? 1.1 : 3.2; slide = v * Math.abs(Math.sin(y)) + (front ? 0 : 5); om = front ? om : (v + 7) / r; } if (act === 'burnout' && !front) { slip = 6; slide = 18; om = 18 / r; }
        if (corner > 0.93 && (w === 2 || w === 3) && act === 'race') { slip = 1.25; slide = 1.6; }
        const wl = lat + bz, surf = t.surfaceAt(s + bx, wl); this.spin[c * 4 + w] += om * dt; if (surf === Surface.Grass || surf === Surface.Gravel || surf === Surface.Sand) slide += 1.5;
        sn[o] = bump * 0.5; sn[o + 1] = this.spin[c * 4 + w]; sn[o + 2] = front ? clamp(k * -3 - y, -0.5, 0.5) : 0; sn[o + 3] = slip; sn[o + 4] = slide; sn[o + 5] = (spec.mass * 9.81) / 4 + v * v * 0.35; sn[o + 6] = surf; sn[o + 7] = om;
      }
      if (dt > 0 && v > 55 && act === 'race') { const g = Math.abs(t.interp(t.grade, s + 6) - t.interp(t.grade, s - 6)); if (this.rng.next() < dt * (0.4 + g * 90)) this.events.push({ type: 'bottom', car: c, strength: this.rng.range(0.3, 1), x: P.x - fx * 1, y: P.y + 0.02, z: P.z - fz * 1 }); }
    }
  }
}
const t0 = (t: TrackModel, s: number) => t.index(s);
