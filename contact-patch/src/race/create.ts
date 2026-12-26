// Joins the session to the real cars, physics and drivers. Tests with stand-ins use SessionDeps directly.
import { applyUpgrades, carById, defaultSetup } from '../cars';
import type { RaceConfig, RacingLine } from '../core/types';
import { Vehicle } from '../physics/vehicle';
import { RaceWorld } from '../physics/world';
import type { TrackModel } from '../track/model';
import { RaceSession, type AiLike, type AiRequest, type SessionDeps, type SessionOptions } from './session';

export interface CreateOptions extends SessionOptions {
  /** Makes one computer driver. Solve the racing line once per car and compound and keep it: this runs again on every restart. */
  ai(o: AiRequest): AiLike;
  /** The racing line of an entry, for the rolling start of a time trial. */
  line?(index: number): RacingLine | null;
}
export function realDeps(track: TrackModel, o: Pick<CreateOptions, 'ai' | 'line'>): SessionDeps {
  return {
    track, car: e => applyUpgrades(carById(e.carId), e.upgrades), setup: spec => defaultSetup(spec),
    createWorld: (t, env, c: RaceConfig) => new RaceWorld<Vehicle>(t, env, { weather: c.weather, timeScale: c.timeScale, seed: c.seed }),
    createVehicle: (spec, setup, assists) => new Vehicle(spec, setup, assists), createAi: o.ai, line: o.line,
  };
}
export const createRaceSession = (config: RaceConfig, track: TrackModel, o: CreateOptions): RaceSession => new RaceSession(config, realDeps(track, o), o);
