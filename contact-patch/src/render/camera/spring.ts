import { clamp, wrapAngle } from '../../core/math';

/**
 * Damped spring around zero, advanced with the exact solution, so the result does not depend on the frame rate.
 * `a` is a constant acceleration during the step (metres per second squared).
 */
export class Spring {
  x = 0; v = 0;
  step(dt: number, w: number, zeta: number, a = 0): number {
    if (dt <= 0) return this.x; const rest = a / (w * w), x = this.x - rest, v = this.v;
    if (zeta < 0.999) { const wd = w * Math.sqrt(1 - zeta * zeta), e = Math.exp(-zeta * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt); this.x = rest + e * (x * c + ((v + zeta * w * x) / wd) * s); this.v = e * (v * c - ((zeta * w * v + w * w * x) / wd) * s); }
    else { const e = Math.exp(-w * dt), q = v + w * x; this.x = rest + (x + q * dt) * e; this.v = (v - w * q * dt) * e; }
    return this.x;
  }
  limit(m: number): void { if (this.x > m) { this.x = m; if (this.v > 0) this.v = 0; } else if (this.x < -m) { this.x = -m; if (this.v < 0) this.v = 0; } }
  reset(): void { this.x = this.v = 0; }
}
/** First-order lag behind a target that moved by `d` during the step, exact for steady motion. `e` = follower minus target. */
export function lag(e: number, d: number, tau: number, dt: number): number { if (dt <= 0) return e - d; const k = Math.exp(-dt / tau); return e * k - (d / dt) * tau * (1 - k); }

/** Follows an angle or value with a second-order spring whose damping acts on the relative speed: no lag at a steady rate, a small one when the rate changes. */
export class Tracker {
  private readonly e = new Spring(); private prev = 0; private rate = 0; private ready = false; value = 0;
  readonly angle: boolean; constructor(angle: boolean) { this.angle = angle; }
  /** `rate` lets a cut start already panning with the subject. */
  reset(v: number, rate = 0): void { this.prev = this.value = v; this.rate = rate; this.e.reset(); this.ready = true; }
  step(target: number, dt: number, w: number, zeta: number, maxErr = Infinity): number {
    if (!this.ready) this.reset(target); let d = target - this.prev; if (this.angle) d = wrapAngle(d); this.prev = target;
    if (dt > 0) { const r = d / dt; this.e.v -= r - this.rate; this.rate = r; this.e.step(dt, w, zeta); if (maxErr < Infinity) this.e.limit(maxErr); }
    return (this.value = target + this.e.x);
  }
  get speed(): number { return this.rate; } get error(): number { return this.e.x; }
}
export const softLimit = (x: number, m: number) => m * Math.tanh(x / m);
export { clamp };
