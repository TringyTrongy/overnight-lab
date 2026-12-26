// What the setup screens mean, without any page: forms in, RaceConfig out. Tested in tests/ui.test.ts.
import type { Assists, CarSetup, CarSpec, CompoundId, Environment, RaceConfig, TrackDef } from '../../core/types';
import type { PlayerProfile } from '../../app/api';
import { clamp, clamp01 } from '../../core/math';
import { fuelForLap } from '../../race/fuel';
import { makeField } from '../../race/names';
import { PAINTS } from '../kit/controls';

export type WeatherId = 'clear' | 'cloudy' | 'overcast' | 'lightRain' | 'heavyRain' | 'rainLater' | 'drying';
export interface WeatherPreset { id: WeatherId; label: string; help: string; rain: number; cloud: number; wetness: number; /** Fractions of the race. */ keys?: { at: number; rain: number; cloud: number }[] }
export const WEATHER: WeatherPreset[] = [
  { id: 'clear', label: 'Clear', help: 'Dry road, warm surface, full grip.', rain: 0, cloud: 0.08, wetness: 0 },
  { id: 'cloudy', label: 'Broken cloud', help: 'Dry. The surface cools whenever the sun goes in.', rain: 0, cloud: 0.45, wetness: 0 },
  { id: 'overcast', label: 'Overcast', help: 'Dry and cool. Tyres take longer to warm up.', rain: 0, cloud: 0.92, wetness: 0 },
  { id: 'lightRain', label: 'Light rain', help: 'Damp from the start. Slicks survive only just.', rain: 0.3, cloud: 0.9, wetness: 0.35 },
  { id: 'heavyRain', label: 'Heavy rain', help: 'Standing water and spray. Wet tyres needed.', rain: 0.85, cloud: 1, wetness: 0.8 },
  { id: 'rainLater', label: 'Rain on the way', help: 'Starts dry. Rain arrives about halfway, so somebody has to stop first.', rain: 0, cloud: 0.6, wetness: 0, keys: [{ at: 0, rain: 0, cloud: 0.6 }, { at: 0.38, rain: 0, cloud: 0.95 }, { at: 0.52, rain: 0.55, cloud: 1 }, { at: 1, rain: 0.7, cloud: 1 }] },
  { id: 'drying', label: 'Drying out', help: 'Starts wet and dries. The racing line comes back first.', rain: 0.5, cloud: 1, wetness: 0.6, keys: [{ at: 0, rain: 0.5, cloud: 1 }, { at: 0.2, rain: 0.1, cloud: 0.85 }, { at: 0.3, rain: 0, cloud: 0.6 }, { at: 1, rain: 0, cloud: 0.25 }] },
];
export const weatherById = (id: string): WeatherPreset => WEATHER.find(w => w.id === id) ?? WEATHER[0];

export interface RaceForm {
  track: string; car: string; laps: number; opponents: number; skill: number; aggression: number; rivals: 'same' | 'class'; grid: 'front' | 'middle' | 'back';
  weather: WeatherId; time: number; timeScale: number; setup: string | null;
  rules: RaceConfig['rules']; assists?: Assists;
}
export const defaultRaceForm = (track: string, car: string): RaceForm => ({ track, car, laps: 5, opponents: 11, skill: 0.55, aggression: 0.45, rivals: 'class', grid: 'back', weather: 'clear', time: 15, timeScale: 1, setup: null, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: false, flags: true } });
export const MAX_OPPONENTS = 23;
export const DIFFICULTY: [number, string][] = [[0.2, 'Newcomer'], [0.4, 'Steady'], [0.6, 'Quick'], [0.8, 'Expert'], [1.01, 'Ruthless']];
export const difficultyWord = (s: number) => DIFFICULTY.find(d => s < d[0] - 1e-9)?.[1] ?? 'Ruthless';

/** Conditions for a place, an hour and a weather preset. Warmest mid-afternoon; cloud and rain take the sun off the road. */
export function environmentFor(def: TrackDef | null, w: WeatherPreset, time: number): Partial<Environment> {
  const sun = clamp01(Math.sin(((time - 6) / 13) * Math.PI)), base = def?.defaultEnv?.airTemp ?? 23, air = base + (Math.cos(((time - 15) / 12) * Math.PI) - 0.75) * 4 - w.rain * 4 - w.cloud * 2;
  return { timeOfDay: time, airTemp: Math.round(air), trackTemp: Math.round(air + (time > 6 && time < 19 ? sun : 0) * 17 * (1 - 0.72 * w.cloud) * (1 - w.wetness * 0.8)), rain: w.rain, cloud: w.cloud, wetness: w.wetness, windX: def?.defaultEnv?.windX ?? 1.5, windZ: def?.defaultEnv?.windZ ?? 0.5, rubber: def?.defaultEnv?.rubber ?? 0.6 };
}
export const CLASS_PACE: Record<CarSpec['class'], number> = { club: 1.34, sport: 1.14, gt: 1, proto: 0.9, formula: 0.93 };

export interface BuildInput { form: RaceForm; def: TrackDef; userTrack: boolean; car: CarSpec; cars: readonly CarSpec[]; player: PlayerProfile; assists: Assists; setup?: CarSetup; seed: number; /** Rough lap time of this car here, s. */ lapEstimate: number }
export function buildRace(i: BuildInput): RaceConfig {
  const f = i.form, w = weatherById(f.weather), laps = clamp(Math.round(f.laps), 1, 99), n = clamp(Math.round(f.opponents), 0, MAX_OPPONENTS), same = f.rivals === 'same' ? [i.car.id] : i.cars.filter(c => c.class === i.car.class).map(c => c.id);
  const entries: RaceConfig['entries'] = makeField({ count: n, seed: i.seed, carIds: same.length ? same : [i.car.id], skill: clamp01(f.skill), aggression: clamp01(f.aggression), paints: PAINTS.map(p => p[1]).filter(p => p !== i.player.paint), avoidNames: [i.player.name], avoidNumbers: [i.player.number] });
  // Fastest first, as if they had qualified; the player joins where asked
  entries.sort((a, b) => (b.ai?.skill ?? 0) - (a.ai?.skill ?? 0)); const at = f.grid === 'front' ? 0 : f.grid === 'middle' ? Math.floor(n / 2) : n;
  entries.splice(at, 0, { name: i.player.name, carId: i.car.id, number: i.player.number, paint: i.player.paint, ai: null, ...(i.setup ? { setup: i.setup } : {}) });
  const dur = laps * i.lapEstimate;
  return { kind: 'race', track: i.userTrack ? i.def : i.def.id, laps, entries, env: environmentFor(i.def, w, f.time), ...(w.keys ? { weather: w.keys.map(k => ({ t: Math.round(k.at * dur), rain: k.rain, cloud: k.cloud })) } : {}), rules: { ...f.rules }, assists: { ...i.assists }, timeScale: f.timeScale, seed: i.seed };
}
export interface TrialForm { track: string; car: string; ghost: 'best' | 'none' | string; setup: string | null; time: number; weather: WeatherId }
export function buildTrial(i: Omit<BuildInput, 'form' | 'cars' | 'lapEstimate'> & { form: TrialForm }): RaceConfig {
  const w = weatherById(i.form.weather);
  return { kind: 'timetrial', track: i.userTrack ? i.def : i.def.id, laps: 0, entries: [{ name: i.player.name, carId: i.car.id, number: i.player.number, paint: i.player.paint, ai: null, ...(i.setup ? { setup: i.setup } : {}) }], env: environmentFor(i.def, w, i.form.time), rules: { trackLimits: true, penalties: false, jumpStart: false, mandatoryPit: false, flags: false }, assists: { ...i.assists }, timeScale: 0, seed: i.seed, ...(i.form.ghost === 'best' ? {} : { ghost: i.form.ghost === 'none' ? null : i.form.ghost }) };
}
export const COMPOUNDS: Record<CompoundId, string> = { road: 'Road', soft: 'Soft', medium: 'Medium', hard: 'Hard', wet: 'Wet' };
export const setupKey = (car: string, track: string) => `${car}/${track}`;

/** Reads a remembered form back, field by field, so an old or damaged one cannot break the screen. */
export function readForm<T extends object>(json: string | null, base: T): T {
  if (!json) return base; try { const v = JSON.parse(json); if (!v || typeof v !== 'object') return base; const o = { ...base } as Record<string, unknown>; for (const k in base) { const a = (base as Record<string, unknown>)[k], b = v[k]; if (a === null ? b === null || typeof b === 'string' : typeof a === typeof b && (typeof b !== 'number' || Number.isFinite(b))) o[k] = a && typeof a === 'object' ? readForm(JSON.stringify(b), a as object) : b; } return o as T; } catch { return base; }
}
const mem = new Map<string, string>();
/** Whether the player has ever changed that form. */
export function known(key: string): boolean { if (mem.has(key)) return true; try { return localStorage.getItem('cp.ui.' + key) !== null; } catch { return false; } }
export function recall<T extends object>(key: string, base: T): T { let s: string | null = mem.get(key) ?? null; if (!s) try { s = localStorage.getItem('cp.ui.' + key); } catch { /* private window */ } return readForm(s, base); }
export function keep(key: string, v: object): void { const s = JSON.stringify(v); mem.set(key, s); try { localStorage.setItem('cp.ui.' + key, s); } catch { /* private window: remembered until the tab closes */ } }

/** One plain-language check before the start. */
export function raceWarnings(f: RaceForm, car: CarSpec, setup: CarSetup, km: number, fuelPerKm: number): string[] {
  const out: string[] = [], w = weatherById(f.weather), need = km * fuelPerKm, c = setup.compound;
  if (w.wetness > 0.5 && c !== 'wet' && !w.keys) out.push(`Standing water, and this setup starts on ${COMPOUNDS[c].toLowerCase()} tyres. Change to wets in the garage.`);
  if (w.wetness === 0 && c === 'wet' && !w.keys) out.push('Dry road, and this setup starts on wet tyres. They will overheat within a lap.');
  if (fuelPerKm > 0 && need > setup.fuel) {
    const e = car.engine.kind === 'electric', q = (v: number) => `${Math.round(v)} ${e ? 'kWh' : 'kg'}`, what = e ? 'charge' : 'fuel';
    out.push(need > car.fuelCapacity ? `About ${q(need)} of ${what} needed and the ${e ? 'battery' : 'tank'} holds ${q(car.fuelCapacity)}, so plan a stop.` : `About ${q(need)} of ${what} needed, and the setup starts with ${q(setup.fuel)}. Add ${what} in the garage or plan a stop.`);
  }
  if (f.rules.mandatoryPit && f.laps < 3) out.push('A compulsory stop needs a race of at least three laps.');
  return out;
}
/** Rough fuel use at racing speed. */
export const fuelPerKm = (car: CarSpec, lapKm: number, lapS: number): number => fuelForLap(car, lapS) / Math.max(0.1, lapKm);
