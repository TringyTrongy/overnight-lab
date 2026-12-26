// Makes the computer drivers. src/ai/driver.ts is the real one; the plain follower only steps in when that cannot be made.
import { AiDriver } from '../ai/driver';
import type { RacingLines } from '../ai/lines';
import type { AiLike, AiRequest } from '../race/session';
import { Follower } from './follower';

/** Adds up the time drivers take, when somebody is looking. */
export const clockAi = { on: false, ms: 0 };
export function makeDriver(r: AiRequest, l: RacingLines): AiLike {
  let d: AiLike;
  try { d = new AiDriver({ skill: r.skill, aggression: r.aggression, seed: r.seed, line: l.ideal, defend: l.defend, attack: l.attack } as ConstructorParameters<typeof AiDriver>[0]) as unknown as AiLike; }
  catch (e) { console.warn('Computer driver replaced by a plain one:', e); d = new Follower({ track: r.track, line: l.ideal, pace: 0.8 + 0.15 * r.skill }); }
  return { drive(self, i, w, dt) { if (!clockAi.on) { d.drive(self, i, w, dt); return; } const t = performance.now(); d.drive(self, i, w, dt); clockAi.ms += performance.now() - t; } };
}
