// Disc temperature and fade of one wheel's brake.
import { clamp } from '../core/math';

const CP = 520; // J/(kg K), between iron and carbon

/** Pad friction against disc temperature, 1 at the best temperature. Carbon (high optimum) is weak when cold. */
export function brakeFade(t: number, opt: number): number {
  if (t <= opt) { const cold = opt > 450 ? 0.74 : opt > 340 ? 0.86 : 0.94, x = clamp((t - 20) / (opt * 0.75 - 20), 0, 1); return cold + (1 - cold) * x * (2 - x); }
  const x = (t - opt) / (0.55 * opt + 120); return Math.max(0.45, 1 / (1 + 0.55 * x * x));
}
/** New disc temperature after dt with `power` W going in at road speed v. Air ducts work with speed, radiation takes over when hot. */
export function brakeHeat(t: number, power: number, mass: number, v: number, air: number, dt: number): number {
  const area = 0.022 * mass, a = t + 273.15, b = air + 273.15; // m^2 of disc face per kg
  const cool = area * (12 + 7.5 * Math.abs(v)) * (t - air) + area * 0.8 * 5.67e-8 * (a * a * a * a - b * b * b * b);
  return Math.max(air, t + ((0.92 * power - cool) * dt) / (mass * CP));
}
