// Background thread for racing lines. The page side is solveInWorker() and loadLines() in lines.ts.
import { TrackModel } from '../track/model';
import { solveLines, type LineReply, type LineRequest } from './lines';

const post = (m: LineReply, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = (m: MessageEvent<LineRequest>) => {
  try {
    const r = m.data, lines = solveLines(new TrackModel(r.def, { terrain: false }), r, (done, lapTime) => post({ type: 'progress', done, lapTime }));
    post({ type: 'done', lines }); // copied, not transferred: two lines may share one buffer
  } catch (e) { post({ type: 'error', message: e instanceof Error ? e.message : String(e) }); }
};
