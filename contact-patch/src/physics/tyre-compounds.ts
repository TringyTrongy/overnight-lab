// What a compound changes relative to the TyreSpec, and how water and loose ground act on it.
import { Surface, type CompoundId, type SurfaceId } from '../core/types';

export interface CompoundProps {
  mu: number;            // peak grip multiplier, dry, in the window
  stiff: number;         // slip stiffness multiplier (tread blocks of a wet tyre are soft)
  tempShift: number;     // °C added to spec.optimalTemp
  window: number;        // multiplies spec.tempWindow
  wear: number;          // wear rate multiplier
  dryWear: number;       // extra wear rate multiplier on a fully dry road
  /** Grip left with wetness w: a + b w + c w^2 (before aquaplaning). */
  wetA: number; wetB: number; wetC: number;
  /** Aquaplaning speed relative to a bald tyre. */
  tread: number;
  loose: number;         // grip multiplier on grass, gravel, dirt, snow
}
/** Fast loss when merely damp, levelling out: lo + (1 - lo)(1 - w)^2. */
const drying = (lo: number) => ({ wetA: 1, wetB: -2 * (1 - lo), wetC: 1 - lo });
export const COMPOUNDS: Record<CompoundId, CompoundProps> = {
  road:   { mu: 1.0,   stiff: 1.0,  tempShift: 0,   window: 1.0,  wear: 1.0,  dryWear: 1, ...drying(0.64), tread: 1.6, loose: 0.9 },
  soft:   { mu: 1.04,  stiff: 0.96, tempShift: -8,  window: 0.9,  wear: 2.0,  dryWear: 1, ...drying(0.44), tread: 1.0, loose: 0.62 },
  medium: { mu: 1.0,   stiff: 1.0,  tempShift: 0,   window: 1.0,  wear: 1.0,  dryWear: 1, ...drying(0.41), tread: 1.0, loose: 0.6 },
  hard:   { mu: 0.965, stiff: 1.05, tempShift: 8,   window: 1.1,  wear: 0.6,  dryWear: 1, ...drying(0.37), tread: 1.0, loose: 0.58 },
  wet:    { mu: 1.0,   stiff: 0.8,  tempShift: -32, window: 1.3,  wear: 0.8,  dryWear: 3, wetA: 0.76, wetB: 0.3, wetC: -0.38, tread: 2.4, loose: 0.8 },
};

/** Ground where the tyre digs instead of gripping: flatter curve, peak at larger slip. */
export const LOOSE = new Uint8Array(10);
for (const s of [Surface.Grass, Surface.Gravel, Surface.Sand, Surface.Snow, Surface.Dirt]) LOOSE[s] = 1;
/** Extra grip loss at wetness 1 on top of the compound's own (smooth paint and kerbs get slippery). */
export const WET_EXTRA = new Float64Array(10);
WET_EXTRA[Surface.Paint] = 0.3; WET_EXTRA[Surface.Kerb] = 0.2; WET_EXTRA[Surface.Concrete] = 0.04;
WET_EXTRA[Surface.Grass] = 0.4; WET_EXTRA[Surface.Dirt] = 0.35; WET_EXTRA[Surface.Gravel] = 0.12; WET_EXTRA[Surface.Sand] = 0.05;
export const isLoose = (s: SurfaceId) => LOOSE[s] === 1;
