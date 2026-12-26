// The few numbers of a car the HUD needs to judge what it sees: where the limiter is, what a good tyre temperature is.
import type { CarSpec, TyreSpec } from '../../core/types';
export interface CarInfo { limiter: number; idle: number; fz0F: number; fz0R: number; widthF: number; widthR: number; radius: number; optF: number; optR: number; winF: number; winR: number; optP: number; optBrake: number; compounds: string[]; fuelCapacity: number; length: number; width: number; /** Carries kWh instead of kilos. */ electric?: boolean }
export const DEFAULT_INFO: CarInfo = { limiter: 8000, idle: 900, fz0F: 3400, fz0R: 3600, widthF: 0.28, widthR: 0.3, radius: 0.33, optF: 88, optR: 88, winF: 16, winR: 16, optP: 180, optBrake: 420, compounds: ['soft', 'medium', 'hard', 'wet'], fuelCapacity: 100, length: 4.6, width: 1.95 };
export function infoFromSpec(s: CarSpec): CarInfo {
  const f: TyreSpec = s.tyres.front, r = s.tyres.rear, L = s.wheelbase || 1, w = (s.mass * 9.81) / 2, wf = w * s.frontWeight, wr = w * (1 - s.frontWeight); void L;
  return { limiter: s.engine.limiter, idle: s.engine.idle, fz0F: wf, fz0R: wr, widthF: f.width, widthR: r.width, radius: r.radius, optF: f.optimalTemp, optR: r.optimalTemp, winF: f.tempWindow, winR: r.tempWindow, optP: (f.optimalPressure + r.optimalPressure) / 2, optBrake: s.brakes.optimalTemp, compounds: s.tyres.compounds.slice(), fuelCapacity: s.fuelCapacity, length: s.body.length, width: s.body.width, electric: s.engine.kind === 'electric' };
}
