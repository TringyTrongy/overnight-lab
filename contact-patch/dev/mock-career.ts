// The real career rules (src/race/career.ts), with a few rounds already driven so that every screen has something to show.
import { Career } from '../src/race/career';
import type { CarSpec, RaceConfig, RaceResult, TrackDef } from '../src/core/types';
import { Rng } from '../src/core/rng';
/** A believable result for any config, with the player where asked. */
export function mockResult(cfg: RaceConfig, playerPos = 3): RaceResult {
  const r = new Rng(5), me = Math.max(0, cfg.entries.findIndex(e => !e.ai)), order = cfg.entries.map((_, i) => i).filter(i => i !== me).sort((a, b) => (cfg.entries[b].ai?.skill ?? 0) + r.range(-0.1, 0.1) - (cfg.entries[a].ai?.skill ?? 0)); order.splice(playerPos - 1, 0, me); let t = 612.4;
  const rows: RaceResult['rows'] = order.map((e, i) => { t += i ? r.range(0.3, 6) : 0; const out = i === order.length - 1; return { entry: e, name: cfg.entries[e].name, carId: cfg.entries[e].carId, position: i + 1, grid: e + 1, laps: out ? Math.max(0, cfg.laps - 3) : i > 8 ? cfg.laps - 1 : cfg.laps, time: t, bestLap: 74.1 + r.range(0, 1.4), penalty: i === 5 ? 5 : 0, status: out ? 'retired' : 'finished', pits: i % 4 === 1 ? 1 : 0, human: !cfg.entries[e].ai }; }), f = rows.reduce((a, b) => (b.bestLap < a.bestLap ? b : a));
  return { trackId: typeof cfg.track === 'string' ? cfg.track : cfg.track.id, kind: cfg.kind, laps: cfg.laps, rows, fastestLap: { entry: f.entry, time: f.bestLap } };
}
export function createMockCareer(cars: CarSpec[], tracks: TrackDef[], started = true): Career {
  let day = Date.UTC(2026, 10, 2); const c = new Career({ cars, tracks, seed: () => 7, now: () => (day += 7 * 864e5), player: () => ({ number: 27, paint: '#c9cdd0' }) }); if (!started) return c;
  c.begin('Mira Okonkwo'); const s = c.seasons().find(x => c.available(x.id).ok); if (s) { c.enter(s.id); for (const [p, damage] of [[4, 0.05], [2, 0.3]]) { const n = c.nextRace(); if (n) c.finishRace(mockResult(n, p), { damage }); } try { c.upgrade(c.state.activeCar, 'brakes'); } catch { /* not enough money */ } } return c;
}
