// Air forces in body axes. Coefficients are per car; ride height, yaw, slipstream and damage change them each step.
import { clamp, clamp01, DEG, smoothstep } from '../core/math';
import type { CarSpec } from '../core/types';

export const airDensity = (tempC: number) => 101325 / (287.05 * (tempC + 273.15));
const YAW_REF = 20 * DEG;

/** Downforce multiplier of an axle at ride height `h` (m): grows as the floor nears the road, then collapses when the flow chokes. */
export function groundEffect(h: number, ref: number, gain: number): number {
  if (gain <= 0) return 1;
  const x = gain * (ref - h), g = x > 0 ? 1 + x / (1 + 0.6 * x) : 1 / (1 - x);
  return g * (0.55 + 0.45 * smoothstep(0.12 * ref, 0.42 * ref, h));
}

export class Aero {
  /** Results of the last call: drag and side force on the CG, downforce at each axle, N. x along the car, z to the right. */
  fx = 0; fz = 0; front = 0; rear = 0; drag = 0;
  cd = 0; clF = 0; clR = 0;
  private readonly area: number; private readonly gain: number; private readonly ref: number; private readonly yawLoss: number; private readonly side: number;
  constructor(spec: CarSpec) {
    const a = spec.aero; this.area = a.area; this.gain = a.groundEffect; this.ref = a.refRideHeight; this.yawLoss = a.yawLoss;
    this.side = 0.5 * 2 * spec.halfExtents.x * 2 * spec.halfExtents.y * 0.9; // half the side view, as an area
  }
  /** Inputs: air speed of the car in body axes, air density, ride heights, slipstream multipliers, damage 0..1. Set them, then call step(). */
  vx = 0; vz = 0; rho = 1.2; hF = 0; hR = 0; dDrag = 1; dFront = 1; dRear = 1; dmgFront = 0; dmgRear = 0; dmg = 0;
  step(): void {
    const { vx, vz, rho, hF, hR, dDrag, dFront, dRear, dmgFront, dmgRear, dmg } = this;
    const v2 = vx * vx + vz * vz; if (v2 < 0.01) { this.fx = this.fz = this.front = this.rear = this.drag = 0; return; }
    const v = Math.sqrt(v2), q = 0.5 * rho * v2, sin = vz / v, cos = vx / v;
    const yaw = Math.asin(clamp(Math.abs(sin), 0, 1)) / YAW_REF, k = cos > 0 ? Math.max(0.1, 1 - this.yawLoss * yaw * yaw) : 0.15; // sideways or backwards the wings do little
    const D = q * this.area * this.cd * (1 + 0.35 * dmg) * dDrag * (1 + 0.5 * Math.min(1, yaw * yaw));
    this.drag = D; this.fx = -D * cos; this.fz = -D * sin - q * this.side * sin * Math.abs(cos) - q * this.side * 1.2 * sin * Math.abs(sin);
    const f = q * this.area * this.clF, r = q * this.area * this.clR, gF = f > 0 ? groundEffect(hF, this.ref, this.gain) * dFront * (1 - 0.45 * clamp01(0.6 * dmg + 0.7 * dmgFront)) : 1, gR = r > 0 ? groundEffect(hR, this.ref, this.gain) * dRear * (1 - 0.4 * clamp01(0.6 * dmg + 0.7 * dmgRear)) : 1;
    this.front = f * k * gF; this.rear = r * k * gR;
  }
}
