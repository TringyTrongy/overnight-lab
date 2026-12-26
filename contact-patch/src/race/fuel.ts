// What a car burns in a lap, worked out from its data alone. For showing before anything is measured; tools/fuel-guess.ts compares it with driven laps.
import type { CarSpec } from '../core/types';
/** Mean power the engine delivers and wastes over a lap at racing speed, kW. Within a fifth of what laps on the built-in circuits use. */
export function meanBurn(spec: CarSpec): number {
  const E = spec.engine, k = Math.PI / 30000; if (!E?.rpm) return 0; let peak = 0; for (let i = 0; i < E.rpm.length; i++) if (E.rpm[i] <= E.limiter) peak = Math.max(peak, E.rpm[i] * E.torque[i] * k);
  return E.kind === 'electric' ? 0.42 * peak : 0.55 * peak + 0.143 * E.friction * E.limiter * k + 9.5;
}
/** kg (or kWh) for a lap of `seconds`. */
export const fuelForLap = (spec: CarSpec, seconds: number): number => (spec.engine.fuelRate * meanBurn(spec) * seconds) / 3600;
