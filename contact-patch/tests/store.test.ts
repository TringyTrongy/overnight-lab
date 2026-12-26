import { describe, expect, it } from 'vitest';
import type { LapRecord } from '../src/core/types';
import { DEFAULT_CAPS, DataStore, MemoryBackend, planPrune, validLap, validTrackShape, type Backend, type StoreName, type WriteOp } from '../src/race/store';
import { CHANNELS, LapRecorder, makeLapTelemetry } from '../src/race/telemetry';
import { quantiseGhost } from '../src/race/ghost';
import { TrackModel } from '../src/track/model';
import { FakeDriver, longTrack } from './data-fixtures';
import { testOval } from './fixtures';

const lap = (id: string, o: Partial<LapRecord> = {}): LapRecord => ({ id, trackId: 'a', carId: 'c1', driver: 'Me', time: 90, sectors: [30, 30, 30], valid: true, date: 1000, ...o });
const track = new TrackModel(longTrack(), { terrain: false });
const tel = (r: LapRecord) => { const n = Math.ceil(track.length / 5); return { record: r, n, ds: 5, channels: Object.fromEntries(CHANNELS.map(c => [c, new Float32Array(n).map((_, i) => i * 0.1)])) as never }; };
const ghost = () => { const d = new FakeDriver(track), f = new Float32Array(61 * 52); for (let i = 0; i < 61; i++) { d.snap(f, i * 52); d.step(1 / 30); } return quantiseGhost(f, 61, track, { trackId: 'a', carId: 'c1', driver: 'Me', time: 2, sectors: [], valid: true, date: 5 }); };
/** Memory that survives a reopen and can be told to fail. */
class Disk extends MemoryBackend implements Backend { override readonly persistent = true as never; failWrites = 0; failRead = false; limit = Infinity; ops: WriteOp[] = []; override async write(o: WriteOp[]) { if (this.failWrites > 0) { this.failWrites--; throw new DOMException('full', 'QuotaExceededError'); } this.ops.push(...o); return super.write(o); } override async all(s: StoreName) { if (this.failRead) throw new Error('corrupt'); return super.all(s); } }

describe('data store', () => {
  it('works from memory when there is no database, and says so', async () => { const s = await DataStore.open({ factory: null }); expect(s.persistent).toBe(false); expect(s.problem).toMatch(/until you close/); await s.addLap(lap('x')); expect(s.best('a')!.id).toBe('x'); });
  it('falls back when the database fails, throws or never answers', async () => {
    const f = (open: () => unknown) => ({ open }) as unknown as IDBFactory; for (const g of [f(() => { throw new Error('denied'); }), f(() => { const r: any = {}; setTimeout(() => r.onerror?.()); return r; }), f(() => ({}))]) { const s = await DataStore.open({ factory: g, timeoutMs: 30 }); expect(s.persistent).toBe(false); await s.addLap(lap('x')); expect(s.list().length).toBe(1); }
    const d = new Disk(); d.failRead = true; const s = await DataStore.open({ backend: d }); expect(s.persistent).toBe(false); expect(s.problem).toMatch(/could not be read/);
  });
  it('keeps laps, telemetry, ghosts, circuits and documents across visits', async () => {
    const d = new Disk(), s = await DataStore.open({ backend: d }), r = lap('l1', { env: { rain: 0.2 }, date: 7 }), t = tel(r), g = ghost(); await s.addLap(r, { telemetry: t, ghost: g }); await s.saveTrack(testOval({ id: 'mine' })); await s.saveDoc('career', { a: 1 });
    const q = await DataStore.open({ backend: d }); expect(q.lap('l1')).toEqual(r); expect(await q.telemetry('l1')).toEqual(t); const h = await q.ghost('l1'); expect(h!.data).toEqual(g.data); expect(q.tracks()[0]).toEqual(testOval({ id: 'mine' })); expect(await q.doc('career')).toEqual({ a: 1 }); await q.removeTrack('mine'); await q.removeLap('l1'); expect(await q.telemetry('l1')).toBeNull(); expect((await d.keys('telemetry')).length + (await d.keys('ghosts')).length + (await d.keys('tracks')).length).toBe(0);
  });
  it('ignores and clears broken entries, keeps broken circuits on disk', async () => {
    const d = new Disk(); await d.write([{ store: 'laps', key: 'bad', value: { id: 'bad', time: 'fast' } }, { store: 'laps', key: 'ok', value: lap('ok') }, { store: 'laps', key: 'n', value: null }, { store: 'telemetry', key: 'orphan', value: 3 }, { store: 'telemetry', key: 'ok', value: { n: 4 } }, { store: 'ghosts', key: 'ok', value: new Uint8Array(9) }, { store: 'tracks', key: 't', value: { id: 't', points: 'none' } }]);
    const s = await DataStore.open({ backend: d }); expect(s.list().map(r => r.id)).toEqual(['ok']); expect(await s.telemetry('ok')).toBeNull(); expect(await s.ghost('ok')).toBeNull(); expect(s.tracks()).toEqual([]); expect(await d.keys('laps')).toEqual(['ok']); expect(await d.keys('telemetry')).toEqual(['ok']); expect(await d.keys('tracks')).toEqual(['t']);
  });
  it('makes room when space runs out, and reports when that is not enough', async () => {
    const d = new Disk(), s = await DataStore.open({ backend: d }); for (let i = 0; i < 6; i++) await s.addLap(lap('l' + i, { time: 90 + i, date: i, trackId: 't' + i }), { telemetry: tel(lap('l' + i)) }); d.failWrites = 1; await s.addLap(lap('new', { time: 80, date: 99 }), { telemetry: tel(lap('new')) }); expect(s.problem).toBeNull(); expect(await s.telemetry('new')).not.toBeNull(); expect((await d.keys('telemetry')).length).toBeLessThan(7); expect(s.list().length).toBe(7);
    d.failWrites = 9; await s.addLap(lap('late', { date: 100 })); expect(s.problem).toMatch(/no room/); expect(s.lap('late')).not.toBeNull(); d.failWrites = 0; await s.addLap(lap('fine', { date: 101 })); expect(s.problem).toBeNull();
  });
  it('best lap: valid, own, by car', async () => { const s = await DataStore.open({ factory: null }); await s.addLap(lap('1', { time: 80, valid: false })); await s.addLap(lap('imp-2', { time: 70 })); await s.addLap(lap('3', { time: 85, carId: 'c2' })); await s.addLap(lap('4', { time: 88 })); expect(s.best('a')!.id).toBe('3'); expect(s.best('a', 'c1')!.id).toBe('4'); expect(s.best('b')).toBeNull(); expect(s.list('a').map(r => r.time)).toEqual([70, 80, 85, 88]); await expect(s.addLap({ ...lap('z'), time: NaN })).rejects.toThrow(); });
  it('saves the career once per burst of changes', async () => { const d = new Disk(), s = await DataStore.open({ backend: d }); let f = () => {}, v = 1, got: unknown = null; await s.saveDoc('career', { v: 9 }); await s.bindCareer({ load: x => { got = x; return true; }, serialize: () => ({ v }), subscribe: g => { f = g; return () => {}; } }); expect(got).toEqual({ v: 9 }); d.ops = []; v = 2; f(); f(); v = 3; f(); await Promise.resolve(); await s.flush(); expect(d.ops.length).toBe(1); expect(await s.doc('career')).toEqual({ v: 3 }); });
});
describe('caps', () => {
  const many = Array.from({ length: 900 }, (_, i) => lap('l' + i, { trackId: 't' + (i % 3), carId: 'c' + (i % 2), time: 80 + ((i * 37) % 100), date: i, valid: i % 5 !== 0 })), ids = new Set(many.map(r => r.id)), p = planPrune(many, ids, ids, DEFAULT_CAPS), left = many.filter(r => !p.laps.includes(r.id));
  it('keeps best and recent laps of every car on every circuit', () => { expect(left.length).toBeLessThanOrEqual(6 * 35); for (let t = 0; t < 3; t++) for (let c = 0; c < 2; c++) { const a = many.filter(r => r.trackId === 't' + t && r.carId === 'c' + c), v = a.filter(r => r.valid).sort((x, y) => x.time - y.time); expect(left.some(r => r.trackId === 't' + t && r.carId === 'c' + c && r.valid && r.time === v[0].time)).toBe(true); expect(left).toContain(a.at(-1)); } });
  it('limits telemetry and ghosts, and never touches a small collection', () => { expect(ids.size - p.telemetry.length).toBeLessThanOrEqual(80); expect(ids.size - p.ghosts.length).toBe(18); const few = many.slice(0, 5), f = new Set(few.map(r => r.id)); expect(planPrune(few, new Set(), f, DEFAULT_CAPS).laps).toEqual([]); });
  it('holds hard limits even with hundreds of combinations', () => { const w = Array.from({ length: 4000 }, (_, i) => lap('w' + i, { trackId: 't' + (i % 2000), date: i, time: 60 + i * 0.01 })), a = new Set(w.map(r => r.id)), q = planPrune(w, a, a, DEFAULT_CAPS); expect(4000 - q.laps.length).toBe(1500); expect(4000 - q.telemetry.length).toBe(80); expect(4000 - q.ghosts.length).toBe(150); expect(planPrune(w.map(r => ({ ...r, id: 'imp-' + r.id })), a, a, DEFAULT_CAPS).laps.length).toBe(3940); });
});
it('validators take anything', () => { for (const v of [null, 1, 'x', [], {}, { id: 1 }, { ...lap('a'), sectors: [NaN] }, { ...lap('a'), time: -1 }]) expect(validLap(v)).toBeNull(); expect(validLap({ ...lap('a'), evil: 1, setup: { compound: 'soft', fuel: 1e9 } })).toEqual(lap('a')); for (const v of [null, {}, { ...testOval(), points: [] }, { ...testOval(), points: [{ x: 1e99 }] }]) expect(validTrackShape(v)).toBe(false); expect(validTrackShape(testOval())).toBe(true); });
