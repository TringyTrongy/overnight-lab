// Tyre families. Coefficients start from typical published Magic Formula fits of each kind of tyre and are rounded to taste.
import type { TyreSpec } from '../core/types';
import { coldPressure } from '../physics/tyre';

export interface TyreSize { radius: number; width: number; /** Nominal load, N: about the static load plus half the downforce of one wheel. */ fz0: number }
type Family = Omit<TyreSpec, 'radius' | 'width' | 'fz0' | 'mass' | 'inertia' | 'verticalRate' | 'relaxLong' | 'relaxLat' | 'trail'> & { density: number; rim: number; ratePerWidth: number; trailK: number; relaxK: number };

function build(f: Family, z: TyreSize, over: Partial<TyreSpec>): TyreSpec {
  const { density, rim, ratePerWidth, trailK, relaxK, ...mf } = f;
  // Wheel, tyre and hub: mass follows the size; most of it sits between the rim and the tread
  const mass = density * z.width * z.radius * z.radius, inertia = mass * (rim * z.radius) ** 2;
  return { ...mf, radius: z.radius, width: z.width, fz0: z.fz0, mass, inertia, verticalRate: ratePerWidth * z.width * (z.radius / 0.32), trail: trailK * z.radius, relaxLong: 0.42 * relaxK * z.radius, relaxLat: relaxK * z.radius, ...over };
}

const CLUB: Family = {
  pDx1: 1.08, pDx2: -0.09, pDy1: 1.05, pDy2: -0.12, pDy3: 3, pCx: 1.5, pCy: 1.32, pEx: 0.1, pEy: -0.6,
  pKx1: 22, pKx2: -1, pKy1: 18.7, pKy2: 1.9, pKy3: 3, pVy: 0.95, verticalDamping: 350,
  optimalTemp: 72, tempWindow: 26, optimalPressure: 235, wearRate: 0.55, heatGain: 1.0,
  density: 900, rim: 0.74, ratePerWidth: 1.05e6, trailK: 0.125, relaxK: 1.35,
};
const SPORT: Family = {
  ...CLUB, pDx1: 1.2, pDy1: 1.17, pDx2: -0.09, pDy2: -0.125, pDy3: 4, pKx1: 27, pKy1: 24.4, pKy2: 2.0, pCy: 1.34, verticalDamping: 380,
  optimalTemp: 80, tempWindow: 23, optimalPressure: 225, wearRate: 0.75, heatGain: 0.95, ratePerWidth: 1.02e6, trailK: 0.115, relaxK: 1.2,
};
const GT: Family = {
  ...CLUB, pDx1: 1.55, pDy1: 1.5, pDx2: -0.11, pDy2: -0.15, pDy3: 6, pCx: 1.5, pCy: 1.38, pEx: 0.05, pEy: -0.7, pKx1: 40, pKx2: -2, pKy1: 44, pKy2: 2.4, pKy3: 5, pVy: 0.75, verticalDamping: 450,
  optimalTemp: 88, tempWindow: 17, optimalPressure: 185, wearRate: 1, heatGain: 1, density: 640, ratePerWidth: 0.95e6, trailK: 0.095, relaxK: 1.0,
};
const PROTO: Family = {
  ...GT, pDx1: 1.7, pDy1: 1.65, pDx2: -0.11, pDy2: -0.14, pCy: 1.4, pKx1: 46, pKy1: 51, pKy2: 2.6, optimalTemp: 92, tempWindow: 16, optimalPressure: 178, wearRate: 0.92, density: 560, ratePerWidth: 0.92e6, trailK: 0.085, relaxK: 0.9,
};
const FORMULA: Family = {
  ...GT, pDx1: 1.9, pDy1: 1.82, pDx2: -0.12, pDy2: -0.14, pDy3: 7, pCy: 1.42, pKx1: 53, pKy1: 59, pKy2: 2.7, optimalTemp: 96, tempWindow: 15, optimalPressure: 160, wearRate: 0.9, density: 400, ratePerWidth: 0.8e6, trailK: 0.08, relaxK: 0.85,
};

/** Everyday tyre with a bit of bite: 185 to 205 wide, peak grip about 1.05. */
export const clubRoad = (z: TyreSize, over: Partial<TyreSpec> = {}): TyreSpec => build(CLUB, z, over);
/** Road-legal performance tyre, peak grip about 1.17. */
export const sportRoad = (z: TyreSize, over: Partial<TyreSpec> = {}): TyreSpec => build(SPORT, z, over);
/** GT racing slick, peak grip about 1.5. */
export const gtSlick = (z: TyreSize, over: Partial<TyreSpec> = {}): TyreSpec => build(GT, z, over);
/** Closed-wheel prototype slick, peak grip about 1.65. */
export const protoSlick = (z: TyreSize, over: Partial<TyreSpec> = {}): TyreSpec => build(PROTO, z, over);
/** Light single-seater slick, peak grip about 1.82. */
export const formulaSlick = (z: TyreSize, over: Partial<TyreSpec> = {}): TyreSpec => build(FORMULA, z, over);

/** Front and rear sizes that suit each family. fz0 fits a car of the class; change it for heavier or lighter ones. */
export const TYRE_PRESETS = {
  club:    { front: clubRoad({ radius: 0.302, width: 0.195, fz0: 3000 }),     rear: clubRoad({ radius: 0.302, width: 0.195, fz0: 3000 }) },
  sport:   { front: sportRoad({ radius: 0.325, width: 0.235, fz0: 3700 }),    rear: sportRoad({ radius: 0.34, width: 0.275, fz0: 4300 }) },
  gt:      { front: gtSlick({ radius: 0.34, width: 0.3, fz0: 4200 }),         rear: gtSlick({ radius: 0.352, width: 0.315, fz0: 4800 }) },
  proto:   { front: protoSlick({ radius: 0.34, width: 0.31, fz0: 4500 }),     rear: protoSlick({ radius: 0.355, width: 0.34, fz0: 5200 }) },
  formula: { front: formulaSlick({ radius: 0.33, width: 0.305, fz0: 3800 }),  rear: formulaSlick({ radius: 0.335, width: 0.39, fz0: 4700 }) },
} satisfies Record<string, { front: TyreSpec; rear: TyreSpec }>;

/** Cold (20 °C) pressure that ends up at the spec's best hot pressure once the carcass is at working temperature. */
export const coldPressureFor = (s: TyreSpec, coreTemp = s.optimalTemp - 4): number => coldPressure(s.optimalPressure, coreTemp);
