import type { TrackDef } from '../core/types';
import { build as alpine } from './library/alpine';
import { build as city } from './library/city';
import { build as coast } from './library/coast';
import { build as desert } from './library/desert';
import { build as forest } from './library/forest';
import { build as proving } from './library/proving';
import { build as teahills } from './library/teahills';

/** The built-in circuits, easiest first. */
export const TRACKS: TrackDef[] = [proving(), coast(), desert(), alpine(), city(), forest(), teahills()];
export const trackById = (id: string): TrackDef | undefined => TRACKS.find(t => t.id === id);
