import type { FfbInput } from '../index';
import { clamp, clamp01, fin, lag, smoothstep } from '../util';

export interface SignalTuning { gain: number; minForce: number; damping: number; road: number; /** N m at the car's steering wheel that ask for full force at gain 1. */ refTorque: number }
/** Wheel as the hardware reports it. Degrees, positive to the right. */
export interface WheelMotion { angle: number; velocity: number; /** Rotation from lock to lock that the car has, degrees. */ range: number }

/** Second-order low-pass (Butterworth) for the 500 Hz torque, so nothing above what the wheel can follow folds back as buzz. */
class LowPass2 {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  private readonly b0: number; private readonly b1: number; private readonly a1: number; private readonly a2: number;
  constructor(cut: number, rate: number) {
    const w = Math.tan((Math.PI * cut) / rate), k = Math.SQRT2 * w, n = 1 / (1 + k + w * w);
    this.b0 = w * w * n; this.b1 = 2 * this.b0; this.a1 = 2 * (w * w - 1) * n; this.a2 = (1 - k + w * w) * n;
  }
  step(x: number): number { const y = this.b0 * (x + this.x2) + this.b1 * this.x1 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = Math.abs(y) < 1e-12 ? 0 : y; return y; }
  reset(): void { this.x1 = this.x2 = this.y1 = this.y2 = 0; }
}

const RATE = 500, RING = 256;
/**
 * Carries the steering torque from physics steps to device ticks. Physics runs in bursts, once per drawn frame, so the samples of a burst are
 * queued and played back in real time. If playback falls behind it catches up, and if it runs dry it holds the last value.
 */
export class TorqueFeed {
  private readonly ring = new Float32Array(RING); private w = 0; private r = 0; private readonly lp = new LowPass2(70, RATE); private last = 0; private ready = false; private burst = 8;
  /** Physics steps handed over in the current frame. */
  private inFrame = 0; private idle = 0;
  get fed(): boolean { return this.ready; }
  push(torque: number): void { this.ring[this.w % RING] = this.lp.step(clamp(fin(torque), -200, 200)); this.w++; this.inFrame++; this.ready = true; if (this.w - this.r > RING - 1) this.r = this.w - RING + 1; }
  /** Marks the end of a frame's burst, which tells how much delay the playback needs. */
  frame(): void {
    if (this.inFrame) { this.burst += (Math.min(this.inFrame, 40) - this.burst) * 0.1; this.idle = 0; }
    // The game has gone back to one value per frame: do not hold the last sample for ever.
    else if (this.ready && ++this.idle > 8) this.reset();
    this.inFrame = 0;
  }
  read(dt: number): number {
    const behind = this.w - this.r;
    if (behind > 0) {
      const want = this.burst * 1.5, speed = behind > want * 2 ? 2 : behind > want ? 1.1 : 1;
      this.r = Math.min(this.w, this.r + dt * RATE * speed);
      const i = Math.floor(this.r), f = this.r - i;
      if (i >= this.w) this.last = this.ring[(this.w - 1) % RING];
      else this.last = i > 0 ? this.ring[(i - 1) % RING] * (1 - f) + this.ring[i % RING] * f : this.ring[0];
    }
    return this.last;
  }
  reset(): void { this.w = this.r = 0; this.last = 0; this.ready = false; this.inFrame = this.idle = 0; this.lp.reset(); }
}

/** Straight up to the knee, then bends so it only touches 1 far beyond: strong forces lose detail gently instead of hitting a wall. */
export function softClip(x: number, knee = 0.75): number { const a = Math.abs(x); return a <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee))); }
/** Lifts small forces over the friction of the motor and belt. Smooth through zero, so the wheel does not rattle when straight. */
export function minForce(x: number, min: number): number { const m = clamp(min, 0, 0.3); return x * (1 - m) + m * Math.tanh(x / 0.03); }
/** Pushes back past the car's lock: 0 inside it, full about 12 degrees beyond. `out` > 0 means past the right-hand stop. */
export function softLock(angle: number, velocity: number, range: number): number {
  const over = Math.abs(angle) - range / 2; if (!(over > 0)) return 0;
  const s = Math.sign(angle), spring = clamp01(over / 12), damp = clamp(velocity * s * 0.0012, -0.15, 0.35) * Math.min(1, over / 3);
  return -s * clamp(spring + damp, 0, 1);
}

/** Everything the driver feels, mixed into one number: -1 full left .. 1 full right, before the safety limits. */
export class ForceSignal {
  /** 0..1, how much detail is being lost to clipping. Rises at once, falls over half a second. */
  clip = 0;
  private torque = 0; private centre = 0; private bump = 0; private bumpT = 0; private bumpSign = 1; private lastImpact = 0; private phaseRoad = 0; private phaseKerb = 0; private phaseSlip = 0;
  private road = 0; private kerb = 0; private slip = 0;
  reset(): void { this.torque = this.centre = this.bump = this.lastImpact = this.road = this.kerb = this.slip = this.clip = 0; }
  pulse(strength: number): void { const k = clamp01(fin(strength)); if (k > this.bump) { this.bump = k; this.bumpT = 0; this.bumpSign = -this.bumpSign; } }

  /**
   * `trusted` is true once it is known which way positive force turns this wheel. Until then nothing that reacts to the wheel's own
   * position or speed is allowed: with the sign wrong, a spring turns into a runaway.
   */
  step(f: FfbInput, torqueNow: number | null, m: WheelMotion | null, t: SignalTuning, dt: number, trusted: boolean): number {
    const d = clamp(fin(dt), 0, 0.05), speed = Math.abs(fin(f.speed));
    const raw = clamp(torqueNow ?? fin(f.steerTorque), -200, 200);
    // Frame-rate samples come as stairs: smooth them a little more than the 500 Hz feed, which is already clean.
    this.torque += (raw - this.torque) * lag(d, torqueNow === null ? 0.012 : 0.002);
    const rolling = smoothstep(0.6, 4, speed);
    let x = (this.torque / Math.max(t.refTorque, 1)) * (0.25 + 0.75 * rolling);

    // Surface and slip. Their frequency follows the road speed, as if the bumps had a real spacing.
    const ease = lag(d, 0.02);
    this.road += (clamp(fin(f.roadShake), 0, 1.5) - this.road) * ease; this.kerb += (clamp01(fin(f.kerb)) - this.kerb) * ease;
    this.slip += (clamp01((fin(f.slipFront) - 0.95) / 0.8) - this.slip) * lag(d, 0.03);
    const TAU = 2 * Math.PI;
    this.phaseRoad = (this.phaseRoad + d * clamp(speed * 1.1, 8, 38)) % 64; this.phaseKerb = (this.phaseKerb + d * clamp(speed / 0.9, 9, 32)) % 64; this.phaseSlip = (this.phaseSlip + d * 24) % 64;
    const tex = Math.sin(TAU * this.phaseRoad) * 0.6 + Math.sin(TAU * this.phaseRoad * 0.6180339) * 0.4;
    x += (tex * this.road * 0.09 + Math.sin(TAU * this.phaseKerb) * this.kerb * 0.2) * t.road * rolling + Math.sin(TAU * this.phaseSlip) * this.slip * 0.05 * t.road * rolling;

    // A knock starts on the way up only, then rings out in about a tenth of a second.
    const hit = clamp01(fin(f.impact)); if (hit > this.lastImpact + 0.08) this.pulse(hit); this.lastImpact = hit;
    if (this.bump > 0.001) { this.bumpT += d; x += this.bumpSign * this.bump * 0.6 * Math.cos(TAU * 16 * this.bumpT); this.bump *= Math.exp(-d / 0.07); } else this.bump = 0;

    x *= clamp(fin(t.gain), 0, 2);
    let y = minForce(softClip(x), t.minForce);
    if (m && trusted) {
      const v = clamp(fin(m.velocity), -2000, 2000), a = fin(m.angle);
      // Tyres standing still resist being turned, then a light pull back to straight.
      const park = 1 - rolling, spring = -clamp(a / 180, -1, 1) * 0.12 * park;
      this.centre += (spring - this.centre) * lag(d, 0.1);
      y += this.centre * Math.min(1, t.gain * 2);
      y -= clamp(v * (0.00035 * clamp(fin(t.damping), 0, 1) + 0.0004 * park), -0.35, 0.35);
      const lock = softLock(a, v, Math.max(40, fin(m.range, 900)));
      if (lock !== 0) y = clamp(y, -1, 1) * (1 - Math.abs(lock) * 0.7) + lock;
    } else this.centre = 0;

    const over = clamp01((Math.abs(x) - 0.75) / 0.6);
    this.clip = Math.max(over, this.clip * Math.exp(-d / 0.5));
    return Number.isFinite(y) ? clamp(y, -1, 1) : 0;
  }
}
