// The roster, and how garage settings and career upgrades change a car. Names are invented.
import type { CarSpec, CarUpgrades } from '../core/types';
import { kite, wisp, stallard } from './club';
import { sabrine, arc, tramontane } from './sport';
import { bulwark, tramontaneGt, nightjar, linnet, oriole } from './race';

export const CARS: CarSpec[] = [kite, wisp, stallard, sabrine, arc, tramontane, linnet, bulwark, tramontaneGt, nightjar, oriole];
const byId = new Map(CARS.map(c => [c.id, c]));
export const findCar = (id: string): CarSpec | undefined => byId.get(id);
export function carById(id: string): CarSpec { const c = byId.get(id); if (!c) throw new Error(`Unknown car: ${id}`); return c; }
export const CLASS_LABELS: Record<CarSpec['class'], string> = { club: 'Club', sport: 'Sport', gt: 'GT', proto: 'Prototype', formula: 'Formula' };

export { carFeel, type CarFeelData } from './feel';
export { applySetup, defaultSetup, clampSetup, SETUP_FIELDS, SETUP_GROUPS, setupLimits, setupValue, type PhysicalSetup, type SetupField, type SetupKey } from './setup';

/** Performance parts, levels 0..3 each. Returns a new spec, the original stays untouched. */
export function applyUpgrades(spec: CarSpec, u?: Partial<CarUpgrades>): CarSpec {
  if (!u) return spec;
  const l = (k: keyof CarUpgrades) => Math.max(0, Math.min(3, u[k] ?? 0)), e = l('engine'), b = l('brakes'), w = l('weight'), a = l('aero'), t = l('tyres'), g = l('gearbox');
  if (e + b + w + a + t + g === 0) return spec;
  const m = 1 - 0.025 * w, mu = 1 + 0.02 * t, cl = 1 + 0.06 * a, k = spec.aero;
  const tyre = (s: CarSpec['tyres']['front']) => ({ ...s, pDx1: s.pDx1 * mu, pDy1: s.pDy1 * mu });
  const add = (c: number) => (c > 0 ? c * cl : c) + 0.012 * a; // road cars gain a little downforce too, by losing lift
  return {
    ...spec, mass: spec.mass * m, inertia: { x: spec.inertia.x * m, y: spec.inertia.y * m, z: spec.inertia.z * m },
    tyres: { ...spec.tyres, front: tyre(spec.tyres.front), rear: tyre(spec.tyres.rear) },
    aero: { ...k, cd: k.cd * (1 - 0.01 * a), clFront: add(k.clFront), clRear: add(k.clRear) },
    engine: { ...spec.engine, torque: spec.engine.torque.map(q => q * (1 + 0.05 * e)) },
    gearbox: { ...spec.gearbox, shiftTime: spec.gearbox.shiftTime * (1 - 0.15 * g), efficiency: Math.min(0.98, spec.gearbox.efficiency + 0.005 * g) },
    brakes: { ...spec.brakes, maxTorque: spec.brakes.maxTorque * (1 + 0.05 * b), discMass: spec.brakes.discMass * (1 + 0.08 * b) },
    rating: Math.round(spec.rating * (1 + 0.022 * e + 0.006 * b + 0.014 * w + 0.01 * a + 0.018 * t + 0.004 * g)),
  };
}
