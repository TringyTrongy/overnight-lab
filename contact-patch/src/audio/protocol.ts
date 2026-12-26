// What crosses from the page to the audio thread: one Float32Array per frame plus a list of one-shot sounds.
import type { VoiceSpec } from './voice.ts';

/** Opponents that sound at once. */
export const SLOTS = 6;
export const BLOCK = 128;
/** Mixer outputs: 0 near mix (stereo), 1 followed car as a point in space (mono), 2.. opponents (mono), last UI (stereo). */
export const OUT_NEAR = 0, OUT_FOCUS = 1, OUT_OPP = 2, OUT_UI = 2 + SLOTS, OUTPUTS = 3 + SLOTS;

export const F = {
  DT: 0, PLAY: 1, CAR: 2, SPATIAL: 3,
  RPM: 4, THR: 5, BRK: 6, BOOST: 7, LIM: 8, GEAR: 9, SPEED: 10, AIR: 11, S: 12, DAMAGE: 13, PIT: 14,
  DIST: 15, RVEL: 16, REAR: 17,
  WET: 18, RAIN: 19, CROWD: 20, CROWD_PAN: 21, SCRAPE: 22, FGAIN: 23,
  /** Camera mix, see CameraMix. */
  MIX: 24,
  /** Speed of the followed car itself away from the listener, m/s; RVEL is the rate the distance grows. */
  SVEL: 38,
  WHEELS: 40, WSTRIDE: 5,            // slip, slide, load / static, surface, |wheel speed| / road speed
  SLOTS: 60, SSTRIDE: 14,            // see SL
  VOL: 60 + 14 * SLOTS,              // master, engine, tyres, effects, opponents, ui
  SIZE: 60 + 14 * SLOTS + 6,
} as const;
export const SL = { CAR: 0, RPM: 1, THR: 2, BOOST: 3, LIM: 4, SPEED: 5, SKID: 6, SURF: 7, DIST: 8, RVEL: 9, REAR: 10, GAIN: 11, WET: 12, SVEL: 13 } as const;

/** How each camera hears the followed car. Order = order in the frame. */
export interface CameraMix {
  exhaust: number; exhaustLp: number; intake: number; gear: number;
  /** Structure-borne low end of a closed cabin. */
  cabin: number;
  wind: number; windLp: number; tyre: number; tyreLp: number; width: number; space: number;
  /** Outside sounds (impacts, opponents) through glass: gain and corner frequency. */
  outside: number; outsideLp: number; roof: number;
}
export const MIX_KEYS = ['exhaust', 'exhaustLp', 'intake', 'gear', 'cabin', 'wind', 'windLp', 'tyre', 'tyreLp', 'width', 'space', 'outside', 'outsideLp', 'roof'] as const satisfies readonly (keyof CameraMix)[];

export type ShotKind =
  | 'armco' | 'tyrewall' | 'concrete' | 'fence' | 'car' | 'bottom' | 'shiftH' | 'shiftSeq' | 'shiftDirect' | 'light' | 'go'
  | 'move' | 'select' | 'back' | 'error' | 'confirm' | 'buy';
export interface Shot { kind: ShotKind; gain: number; pan: number; /** 1 = original pitch */ pitch: number; ui: boolean }
export type ToMixer =
  | { t: 'cars'; voices: VoiceSpec[] }
  | { t: 'frame'; f: Float32Array; shots: Shot[] | null }
  | { t: 'shot'; shot: Shot }
  | { t: 'vol'; v: Float32Array }
  | { t: 'stop' };
