// What a result means, in sentences. Pure: tested in tests/ui.test.ts.
import type { LapTelemetry, RaceResult, RaceResultRow } from '../../core/types';
import type { TrackModel } from '../../track/model';
import { bestLap, cornerTable } from '../../race/telemetry';
import { findings, sameRoad, type Finding } from '../telemetry/math';
import { gap, lapTime, ordinal, plural } from '../kit/format';

const secs = (t: number) => `${t.toFixed(t < 1 ? 2 : 1)} s`;
/** Two or three sentences: the road to this place, how close it was, and how fast the best lap was. */
export function raceStory(r: RaceResult): string[] {
  const i = r.rows.findIndex(x => x.human), me = r.rows[i]; if (!me) return []; const out: string[] = [], n = r.rows.length, up = me.grid - me.position, ran = r.rows.filter(x => x.status !== 'retired');
  if (me.status === 'retired') out.push(`Out after ${plural(me.laps, 'lap')} of ${r.laps}, from ${ordinal(me.grid)} on the grid.`);
  else {
    out.push(n < 2 ? `${plural(me.laps, 'lap')} on your own.` : up > 0 ? `You gained ${plural(up, 'place')}, from ${ordinal(me.grid)} on the grid.` : up < 0 ? `You lost ${plural(-up, 'place')}, from ${ordinal(me.grid)} on the grid.` : `You finished where you started, ${ordinal(me.grid)}.`);
    const ahead = r.rows[i - 1], behind = r.rows[i + 1], level = (x?: RaceResultRow) => !!x && x.status !== 'retired' && x.laps === me.laps;
    if (me.position === 1) { if (level(behind)) out.push(`Won by ${secs(Math.max(0, behind.time - me.time))}, ahead of ${behind.name}.`); }
    else if (level(ahead)) out.push(`${secs(Math.max(0, me.time - ahead.time))} behind ${ahead.name}${me.penalty && me.time - me.penalty < ahead.time ? ', and ahead on the road: the penalty cost you the place' : ''}.`); else if (ahead) out.push(`${plural(Math.max(1, ahead.laps - me.laps), 'lap')} behind ${ahead.name}.`);
  }
  const timed = ran.concat(r.rows.filter(x => x.status === 'retired')).filter(x => x.bestLap > 0), f = timed.reduce<RaceResultRow | null>((a, x) => (!a || x.bestLap < a.bestLap ? x : a), null);
  if (me.bestLap > 0 && f && n > 1) out.push(f === me ? `Your best lap, ${lapTime(me.bestLap)}, was the fastest of the race.` : `Your best lap was ${lapTime(me.bestLap)}, ${secs(me.bestLap - f.bestLap)} off the fastest, by ${f.name}.`);
  return out;
}
export interface LossReport { /** What the lap is measured against. */ against: string; /** Seconds in total, positive = slower. */ total: number; items: Finding[] }
/** Where the driver's best lap lost time to another. Null when the laps are not of the same road. */
export function lossReport(mine: LapTelemetry | null, ref: LapTelemetry | null, against: string, road: Pick<TrackModel, 'corners' | 'length'>, mph = false): LossReport | null {
  if (!mine || !ref || mine === ref || !sameRoad(mine, road.length) || !sameRoad(ref, road.length)) return null;
  const items = findings(cornerTable(mine, road, ref), road.length, { mph, max: 3 }).filter(f => f.loss > 0.02); return items.length ? { against, total: mine.record.time - ref.record.time, items } : null;
}
/** The best comparison at hand: the fastest lap of the race, else the car just ahead, else your own typical lap. */
export function pickReference(r: RaceResult, laps: (entry: number) => LapTelemetry[]): { mine: LapTelemetry | null; ref: LapTelemetry | null; against: string } {
  const i = r.rows.findIndex(x => x.human), me = r.rows[i], L = me ? laps(me.entry) : [], mine = bestLap(L) ?? null; if (!me || !mine) return { mine, ref: null, against: '' };
  const f = r.fastestLap && r.fastestLap.entry !== me.entry ? r.rows.find(x => x.entry === r.fastestLap!.entry) : undefined;
  for (const x of [f, r.rows[i - 1]]) if (x) { const b = bestLap(laps(x.entry)); if (b && b.record.time < mine.record.time) return { mine, ref: b, against: `${x.name}\u2019s best lap, ${gap(mine.record.time - b.record.time)}` }; }
  // Nobody faster on record: a lap in the middle of the driver's own range shows what the best one did better
  const own = L.filter(l => l !== mine && l.record.valid).sort((a, b) => a.record.time - b.record.time), mid = own[Math.floor(own.length / 2)]; return mid ? { mine: mid, ref: mine, against: `your own best lap, ${gap(mid.record.time - mine.record.time)}` } : { mine, ref: null, against: '' };
}
