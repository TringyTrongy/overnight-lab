// Many short races with things going wrong at random: every one must end, with one flag, whole positions and rows in order.
import { it, expect } from 'vitest';
import { Rng } from '../src/core/rng';
import { ai, car, config, human, run, session, put } from './race-mocks';
it('random races with retirements, resets, stops and rain always end with a sane result', () => {
  const bad: string[] = [];
  for (let k = 0; k < 16; k++) {
    const r = new Rng(k + 1), n = r.int(1, 8), laps = r.int(1, 4), me = r.int(0, n - 1), withMe = r.next() < 0.7;
    const s = session(config({ entries: Array.from({ length: n }, (_, i) => withMe && i === me ? human() : ai(i)), laps, seed: k, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: r.next() < 0.3 && laps > 1, flags: true }, weather: r.next() < .3 ? [{ t: 0, rain: 0, cloud: 0 }, { t: 40, rain: 1, cloud: 1 }] : undefined }), { speeds: i => 24 + ((i * 7 + k) % 9) * 2 });
    s.autoPit = r.next() < 0.5;
    {
      const say = (m: string) => { if (bad.length < 40) bad.push(`#${k} t${s.clock.toFixed(1)} ${m}`); };
      const lapsSeen = s.entries.map(() => 0); const fins = new Set<number>(), lapEv = s.entries.map(() => 0); let flags = 0;
      for (let t = 0; t < 900 && !s.complete; t += 0.5) {
        if (withMe) { s.playerInput.throttle = s.phase === 'lights' ? 0 : 0.6; s.playerInput.brake = s.phase === 'lights' ? 1 : 0; if (s.phase === 'green' && s.steps % 7 === 0) { const st = car(s, me).state; car(s, me).rail = 30; if (Math.abs(st.lat) > 5) put(s, me, st.s, 0, 30); } }
        const ev = run(s, 0.5);
        for (const e of ev) { if (e.type === 'finish') { if (fins.has(e.car)) say('two finishes ' + e.car); fins.add(e.car); } if (e.type === 'lap') { if (e.lap !== ++lapEv[e.car]) say('lap number'); if (!(e.time > 5)) say('lap time ' + e.time); } if (e.type === 'flag' && e.flag === 'chequered') flags++; }
        const pos = s.entries.map(e => e.position).sort((a, b) => a - b); if (pos.some((p, i) => p !== i + 1)) say('positions ' + pos);
        if (s.phase === 'green' && r.next() < 0.02) { const i = r.int(0, n - 1), w = r.next(); if (w < 0.3) s.retire(i); else if (w < 0.7) { car(s, i).rail = null; s.resetToTrack(i); } else s.requestPit({ fuel: 5, compound: 'soft', changeTyres: true, repair: false }, i); }
        for (const e of s.entries) { const c = s.timing.cars[e.index]; if (c.laps < lapsSeen[e.index]) say('laps went down'); lapsSeen[e.index] = c.laps; if (!Number.isFinite(e.penalty) || !Number.isFinite(c.progress)) say('nan'); }
      }
      if (!s.complete) say(`never complete: ${s.entries.map(e => e.status + ':' + s.timing.cars[e.index].laps + ':' + e.pit.state + ':' + e.speed.toFixed(1)).join(' ')}`);
      if (flags > 1) say('flags ' + flags);
      const res = s.result(); for (let i = 1; i < res.rows.length; i++) { const a = res.rows[i - 1], b = res.rows[i]; if (a.status === 'retired' && b.status !== 'retired') say('order ret'); if (a.status !== 'retired' && b.status !== 'retired' && (b.laps > a.laps || b.laps === a.laps && b.time < a.time - 1e-6)) say(`order ${a.laps}/${a.time} ${b.laps}/${b.time} ${a.status} ${b.status}`); }
      if (res.rows.some(x => !Number.isFinite(x.time))) say('time');
    }
  }
  expect(bad).toEqual([]);
}, 90000);
it('restart after a messy race equals a new session: nothing of the first run is left', () => {
  const make = () => { const s = session(config({ entries: [human(), ai(1), ai(2), ai(3)], laps: 3, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: true, flags: true }, weather: [{ t: 0, rain: 0, cloud: 0.2 }, { t: 60, rain: 0.8, cloud: 1 }] }), { speeds: i => 28 + i * 2, vehicle: v => { v.wearRate = 1e-4; v.fuelRate = 1e-3; } }); s.autoPit = true; return s; };
  const play = (s: ReturnType<typeof make>, stop = 1e9) => { // the same script by session time, whichever object it is played on
    const log: unknown[] = [], done = new Set<string>(), at = (t: number, f: () => void) => { if (s.clock >= t && !done.has('' + t)) { done.add('' + t); f(); } }; s.playerInput.throttle = 1;
    while (!s.complete && s.clock < Math.min(500, stop)) { s.step(); at(21, () => s.resetToTrack()); at(40, () => s.penalise(1, 5, 'x')); at(45, () => s.requestPit({ fuel: 9, compound: 'soft', changeTyres: true, repair: true })); at(50, () => s.retire(3)); at(55, () => s.resetToTrack(2)); if (s.steps % 10 === 0) log.push(...s.drainEvents().map(e => ({ ...e }))); if (Math.abs(car(s, 0).state.lat) > 6) s.playerInput.throttle = 0; }
    return { log, result: s.result(), pits: s.entries.map(e => ({ ...e.pit, plan: { ...e.pit.plan } })), timing: s.timing.cars.map(c => [c.progress, c.laps, c.bestLap, c.valid]) };
  };
  const fresh = play(make()); expect(fresh.log.length).toBeGreaterThan(50); for (const stop of [3, 47, 52, 70, 1e9]) { const s = make(); play(s, stop); s.restart(); const again = play(s); expect(again.log).toEqual(fresh.log); expect(again.result).toEqual(fresh.result); expect(again.timing).toEqual(fresh.timing); expect(again.pits.map(p => p.state)).toEqual(fresh.pits.map(p => p.state)); }
}, 60000);
