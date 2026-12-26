// The numbers of a car on its present tyres.
import type { CarSpec, CompoundId } from '../../core/types';
import { findCar } from '../../cars/index';
import { COMPOUNDS } from '../../physics/tyre-compounds';
import { DEFAULT_INFO, infoFromSpec, type CarInfo } from './carinfo';
const extra = new Map<string, CarSpec>(), cache = new Map<string, CarInfo>();
/** For pages and tests that bring their own cars. */
export function registerCars(list: readonly CarSpec[]): void { for (const c of list) extra.set(c.id, c); cache.clear(); }
export function infoFor(id: string, compound = ''): CarInfo {
  const key = id + '/' + compound; let i = cache.get(key); if (i) return i; const s = extra.get(id) ?? findCar(id), c = COMPOUNDS[compound as CompoundId];
  i = s ? infoFromSpec(s) : { ...DEFAULT_INFO }; if (c) { i.optF += c.tempShift; i.optR += c.tempShift; i.winF *= c.window; i.winR *= c.window; } cache.set(key, i); return i;
}
