// Fills the HUD's LiveView from a running session. Everything is reused: call fillLiveView once a frame, it allocates nothing.
import type { LiveView, StandingRow } from '../app/api';
import { mod } from '../core/math';
import type { SimEvent } from '../core/types';
import type { RaceSession } from './session';

const orNull = (v: number): number | null => (Number.isNaN(v) ? null : v);
const memory = new WeakMap<LiveView, { rows: StandingRow[]; delta: number; at: number; player: number }>();
const NONE: readonly SimEvent[] = [];

/** One view per session. `player` is the car the HUD follows: the human by default, the first car when there is none. */
export function makeLiveView(ses: RaceSession, player = Math.max(0, ses.player)): LiveView {
  const rows: StandingRow[] = ses.entries.map(e => ({ car: e.index, name: e.grid.name, short: e.short, number: e.grid.number, paint: e.grid.paint ?? e.spec.body.defaultPaint, carId: e.grid.carId, position: e.position, lap: 1, gapLeader: null, gapAhead: null, lapsDown: 0, lastLap: null, bestLap: null, inPit: false, pits: 0, penalty: 0, status: 'running', human: e.human, s: 0, compound: e.compound }));
  const me = ses.entries[player], v: LiveView = {
    config: ses.config, track: ses.track, phase: ses.phase, time: 0, lights: 0, player, car: me.vehicle.state, standings: rows.slice(), lap: 1, lapsTotal: ses.config.kind === 'race' ? ses.config.laps : null, lapTime: 0, lapValid: true, lastLap: null, bestLap: null, sessionBest: null,
    sectors: { current: 0, times: [null, null, null], best: [null, null, null] }, delta: null, deltaTrend: 0, wrongWay: false, flag: 'green', env: ses.world.env,
    pit: { state: 'none', limiter: false, requested: false, serviceLeft: 0, plan: me.pit.plan }, fuelLaps: null, speedLimit: null, assistsActive: { abs: false, tc: false, sc: false }, events: NONE,
  };
  memory.set(v, { rows, delta: NaN, at: 0, player }); return fillLiveView(ses, v);
}

/** `events` is what drainEvents() returned for this frame. */
export function fillLiveView(ses: RaceSession, v: LiveView, events: readonly SimEvent[] = NONE): LiveView {
  const m = memory.get(v)!, e = ses.entries[v.player], c = ses.timing.cars[v.player], now = ses.clock, st = e.vehicle.state, race = ses.config.kind === 'race', t = ses.track;
  v.phase = ses.phase; v.time = ses.time; v.lights = ses.lights; v.car = st; v.env = ses.world.env; v.events = events;
  for (let i = 0; i < ses.order.length; i++) {
    const o = ses.entries[ses.order[i]], k = ses.timing.cars[o.index], r = m.rows[o.index]; v.standings[i] = r;
    r.position = o.position; r.lap = race ? Math.min(ses.config.laps, k.laps + 1) : k.laps + 1; r.gapLeader = orNull(o.gapLeader); r.gapAhead = orNull(o.gapAhead); r.lapsDown = o.lapsDown; r.lastLap = orNull(k.lastLap); r.bestLap = orNull(k.bestLap);
    r.inPit = o.pit.state !== 'none'; r.pits = o.pits; r.penalty = o.penalty; r.status = o.status; r.s = o.vehicle.state.s; r.lat = o.vehicle.state.lat; r.compound = o.compound;
  }
  const done = e.status !== 'running'; v.lap = race ? Math.min(ses.config.laps, c.laps + 1) : Math.max(1, c.lineNo); v.lapTime = done ? orNull(c.lastLap) ?? 0 : c.running ? now - c.lapStart : 0; v.lapValid = c.valid; v.lastLap = orNull(c.lastLap); v.bestLap = orNull(c.bestLap); v.sessionBest = orNull(ses.timing.sessionBest);
  v.sectors.current = c.sector; for (let i = 0; i < 3; i++) { v.sectors.times[i] = orNull(c.sectorTimes[i]); v.sectors.best[i] = orNull(c.bestSectors[i]); }
  // Trend: how fast the delta moves, seconds per second, smoothed over about half a second
  const d = done ? NaN : ses.timing.delta(v.player, now), dt = now - m.at; if (Number.isNaN(d) || Number.isNaN(m.delta) || dt < 0 || dt > 1 || Math.abs(d - m.delta) > 0.5) v.deltaTrend = 0; else if (dt > 0) v.deltaTrend += ((d - m.delta) / dt - v.deltaTrend) * (1 - Math.exp(-dt / 0.5));
  m.delta = d; m.at = now; v.delta = orNull(d);
  v.wrongWay = e.rules.wrongWay;
  const Y = ses.rules.yellow; v.flag = ses.flagOut && (done || race) ? 'chequered' : Y[ses.sectorOf(st.s)] >= 0 || Y[ses.sectorOf(mod(st.s + 250, t.length))] >= 0 ? 'yellow' : e.rules.blue ? 'blue' : race && ses.phase === 'green' && c.laps === ses.config.laps - 1 ? 'white' : 'green';
  const p = e.pit, pl = t.pit; v.pit.state = p.state; v.pit.limiter = p.limiter; v.pit.requested = p.requested; v.pit.serviceLeft = p.serviceLeft; v.pit.plan = p.plan;
  const known = ses.fuelPerLap(e), per = known > 1e-6 ? known : ses.fuelGuess(e); v.fuelGuessed = known <= 1e-6; v.fuelLaps = per > 1e-6 ? st.fuel / per : null;
  v.speedLimit = pl && (p.state !== 'none' ? mod(st.s - pl.sLaneEnd, t.length) > t.length / 2 : p.requested && mod(pl.sLaneStart - st.s, t.length) < 300) ? pl.speedLimit : null;
  v.assistsActive.abs = st.absActive; v.assistsActive.tc = st.tcActive; v.assistsActive.sc = st.scActive;
  return v;
}
