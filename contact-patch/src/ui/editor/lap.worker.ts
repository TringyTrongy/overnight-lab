// Solves the racing line and lap time away from the page. One job per worker: a newer edit replaces the worker.
import type { CarSpec, RacingLine, TrackDef } from '../../core/types';
import { defaultSetup } from '../../cars/setup';
import { TrackModel } from '../../track/model';
import { solveRacingLine } from '../../ai/raceline';
export interface LapJob { id: number; def: TrackDef; spec: CarSpec }
export type LapReply = { id: number; stage: 'quick' | 'final'; line: RacingLine } | { id: number; error: string };
const post = (r: LapReply) => (self as unknown as { postMessage(m: unknown): void }).postMessage(r);
self.onmessage = (e: MessageEvent<LapJob>) => {
  const { id, def, spec } = e.data;
  try {
    const t = new TrackModel(def, { terrain: false, ds: 2 }), setup = defaultSetup(spec), quick = solveRacingLine(t, spec, setup, { goal: 'curvature', ds: 5 }); post({ id, stage: 'quick', line: quick });
    post({ id, stage: 'final', line: solveRacingLine(t, spec, setup, { ds: 5, maxIterations: 90 }) });
  } catch (x) { post({ id, error: x instanceof Error ? x.message : String(x) }); }
};
