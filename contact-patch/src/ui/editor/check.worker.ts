// Inspects a circuit away from the page, so that finishing an edit never makes it stutter.
import type { TrackDef } from '../../core/types';
import { validateTrack } from '../../track/validate';
self.onmessage = (e: MessageEvent<{ id: number; def: TrackDef }>) => (self as unknown as { postMessage(m: unknown): void }).postMessage({ id: e.data.id, issues: validateTrack(e.data.def) });
