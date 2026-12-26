// What results, career and first run tell the player. No page needed.
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/cars/index';
import { TRACKS } from '../src/track/library';
import { defaultSetup } from '../src/cars/index';
import type { LapRecord, LapTelemetry, RaceResult } from '../src/core/types';
import { TrackModel } from '../src/track/model';
import { Career } from '../src/race/career';
import { lossReport, pickReference, raceStory } from '../src/ui/screens/story';
import { conditionNote, nextStep, repairLabel } from '../src/ui/screens/career';
import { deviceDefaults, homeUnits } from '../src/ui/screens/firstrun';
import { distance, shortLength } from '../src/ui/kit/format';
import { TYRE_WORDS } from '../src/ui/screens/help';
import { defaultRaceForm, raceWarnings } from '../src/ui/screens/forms';
import { settingsFromCode, settingsToCode } from '../src/ui/screens/settings';
import { mockRaceConfig, mockResult, mockSettings, mockTelemetry } from '../dev/mock-app';

const result = (pos: number) => mockResult(mockRaceConfig(), pos), human = (r: RaceResult) => r.rows.find(x => x.human)!;
describe('the story of a race', () => {
  it('says how many places were won or lost', () => { expect(raceStory(result(1))[0]).toBe('You gained 3 places, from 4th on the grid.'); expect(raceStory(result(3))[0]).toBe('You gained 1 place, from 4th on the grid.'); expect(raceStory(result(4))[0]).toBe('You finished where you started, 4th.'); expect(raceStory(result(6))[0]).toBe('You lost 2 places, from 4th on the grid.'); });
  it('names who was ahead or behind and by how much', () => { const a = result(1), b = result(3); expect(raceStory(a)[1]).toMatch(new RegExp(`^Won by [\\d.]+ s, ahead of ${a.rows[1].name}\\.$`)); expect(raceStory(b)[1]).toMatch(new RegExp(`^[\\d.]+ s behind ${b.rows[1].name}\\.$`)); });
  it('says when a penalty cost the place', () => { const r = result(3), me = human(r); me.time = r.rows[1].time + 2; me.penalty = 5; expect(raceStory(r)[1]).toMatch(/the penalty cost you the place/); me.penalty = 1; expect(raceStory(r)[1]).not.toMatch(/penalty/); });
  it('tells laps down and retirements without inventing a gap', () => { const down = result(11); expect(raceStory(down)[1]).toMatch(/^1 lap behind |s behind /); const out = result(12), me = human(out); expect(me.status).toBe('retired'); const s = raceStory(out); expect(s[0]).toBe('Out after 5 laps of 8, from 4th on the grid.'); expect(s.join(' ')).not.toMatch(/behind|Won/); });
  it('compares the best lap with the fastest', () => { const r = result(3), me = human(r); me.bestLap = 60; expect(raceStory(r)[2]).toBe('Your best lap, 1:00.000, was the fastest of the race.'); me.bestLap = 90; expect(raceStory(r)[2]).toMatch(/^Your best lap was 1:30\.000, [\d.]+ s off the fastest, by .+\.$/); me.bestLap = 0; expect(raceStory(r)).toHaveLength(2); });
  it('copes with a race alone and with no player at all', () => { const r = result(1); r.rows = [human(r)]; expect(raceStory(r)).toEqual(['8 laps on your own.']); r.rows = []; expect(raceStory(r)).toEqual([]); });
});
describe('where the time was lost', () => {
  const def = TRACKS[0], road = new TrackModel(def, { terrain: false }), lap = (time: number, seed: number, valid = true): LapTelemetry => mockTelemetry({ id: 'x' + seed, trackId: def.id, carId: CARS[0].id, driver: 'A', time, sectors: [1, 1, 1], valid, date: 0 } as LapRecord, road, seed);
  it('adds up corners of a slower lap and stays silent about a faster one', () => { const a = lap(64, 1), b = lap(60, 1), r = lossReport(a, b, 'x', road)!; expect(r.total).toBeCloseTo(4); expect(r.items.length).toBeGreaterThan(0); expect(r.items.length).toBeLessThanOrEqual(3); for (const f of r.items) expect(f.loss).toBeGreaterThan(0.02); expect(lossReport(b, a, 'x', road)).toBe(null); });
  it('refuses laps of another road, and nothing at all', () => { const a = lap(64, 1); expect(lossReport(a, { ...lap(60, 1), n: 40 }, 'x', road)).toBe(null); expect(lossReport(null, a, 'x', road)).toBe(null); expect(lossReport(a, a, 'x', road)).toBe(null); });
  it('prefers the fastest rival, then the car ahead, then your own best', () => {
    const r = result(3), me = human(r), fast = r.rows.find(x => !x.human && x.position > 3)!; r.fastestLap = { entry: fast.entry, time: 60 }; const T: Record<number, LapTelemetry[]> = { [me.entry]: [lap(66, 1), lap(64, 2), lap(65, 3)], [fast.entry]: [lap(60, 4)], [r.rows[1].entry]: [lap(62, 5)] }, get = (e: number) => T[e] ?? [];
    expect(pickReference(r, get)).toMatchObject({ mine: T[me.entry][1], ref: T[fast.entry][0], against: `${fast.name}\u2019s best lap, +4.000` }); delete T[fast.entry]; expect(pickReference(r, get).ref).toBe(T[r.rows[1].entry][0]); delete T[r.rows[1].entry]; expect(pickReference(r, get)).toMatchObject({ mine: T[me.entry][0], ref: T[me.entry][1], against: 'your own best lap, +2.000' }); T[me.entry] = [lap(64, 2)]; expect(pickReference(r, get).ref).toBe(null); T[me.entry] = [lap(64, 2, false)]; expect(pickReference(r, get).mine).toBe(null);
  });
});
describe('career always has a next step', () => {
  const make = () => { const c = new Career({ cars: CARS, tracks: TRACKS, seed: () => 7, now: () => 0 }); c.begin('Mira'); return c; };
  it('opens the first championship to a new driver and explains the next', () => { const n = nextStep(make()); expect(n.open.map(s => s.name)).toEqual(['Club Cup']); expect(n.locked!.season.name).toBe('Sport Series'); expect(n.locked!.reason).toMatch(/Club Cup/); });
  it('points to the dealer once only the car is missing', () => { const c = make(); while (c.state.season || !Object.keys(c.state.completedSeasons).length || c.state.reputation < 14) { if (!c.state.season) c.enter(c.seasons()[0].id); const q = c.nextRace()!; c.finishRace(mockResult(q, 1), { damage: 0 }); } const n = nextStep(c); expect(n.locked!.needsCar).toBe(true); expect(n.open.map(s => s.name)).toContain('Club Cup'); });
  it('says about wear exactly what the rules do', () => { const u = { engine: 0, brakes: 0, weight: 0, aero: 0, tyres: 0, gearbox: 0 }, n = (condition: number, engine = 0) => conditionNote({ condition, upgrades: { ...u, engine } }); expect(n(1)).toMatch(/new/); expect(n(0.6, 1)).toMatch(/no slower yet/); expect(n(0.59, 1)).toMatch(/level lower/); expect(n(0.59)).toMatch(/no slower only because/); });
  it('never offers a repair that cannot be paid', () => { expect(repairLabel(500, 900)).toBe('Repair for 500 cr'); expect(repairLabel(900, 500)).toBe('Part repair for 500 cr'); expect(repairLabel(900, 0)).toBe('Repair costs 900 cr'); });
});
describe('first run', () => {
  it('sets a sensible start for each way of driving', () => { expect(deviceDefaults('wheel', 'some')).toEqual({ camera: 'cockpit', steerHelp: 0 }); expect(deviceDefaults('keyboard', 'some')).toEqual({ camera: 'chase', steerHelp: 0.25 }); expect(deviceDefaults('keyboard', 'full').steerHelp).toBe(0.4); expect(deviceDefaults('keyboard', 'none').steerHelp).toBe(0); expect(deviceDefaults('gamepad', 'some').camera).toBe('chase'); });
  it('uses miles where the road signs do', () => { expect(['en-GB', 'en-US', 'en', 'en-IN', 'de', ''].map(l => homeUnits(l))).toEqual(['mph', 'mph', 'kmh', 'kmh', 'kmh', 'kmh']); });
  it('does not take a browser that was merely delivered in American English for an American one', () => { expect(['Asia/Kolkata', 'Europe/Berlin', 'America/Toronto', 'UTC', '', 'America/Chicago', 'America/Indiana/Knox', 'Pacific/Honolulu'].map(z => homeUnits('en-US', z))).toEqual(['kmh', 'kmh', 'kmh', 'kmh', 'kmh', 'mph', 'mph', 'mph']); expect(homeUnits('en-GB', 'Asia/Dubai')).toBe('mph'); expect(homeUnits('zh-Hans-CN')).toBe('kmh'); });
  it('writes every length in the chosen units', () => { expect(distance(9234, 'kmh', 1)).toBe('9.2 km'); expect(distance(9234, 'mph', 1)).toBe('5.7 mi'); expect(shortLength(678, 'kmh')).toEqual(['678', 'm']); expect(shortLength(678, 'mph')).toEqual(['2,220', 'ft']); expect(shortLength(22, 'mph')).toEqual(['72', 'ft']); });
  it('names colours that are really on screen, also on the colour-safe scale', () => { expect(TYRE_WORDS[0].text(false)).toMatch(/Green/); expect(TYRE_WORDS[0].text(true)).not.toMatch(/[Gg]reen|\bred\b/); });
});
describe('details that differ by car and by save', () => {
  it('speaks of charge for the electric car', () => { const e = CARS.find(c => c.engine.kind === 'electric')!, f = defaultRaceForm(TRACKS[0].id, e.id), s = { ...defaultSetup(e), fuel: 10 }; const w = raceWarnings(f, e, s, 40, 0.5).join(); expect(w).toMatch(/20 kWh of charge/); expect(w).not.toMatch(/kg|tank/); expect(raceWarnings(f, e, s, 4000, 0.5).join()).toMatch(/battery holds/); });
  it('keeps the optional switches of an imported settings file, and only those of the right kind', () => { const now = mockSettings(), v = JSON.parse(settingsToCode(now)); Object.assign(v.settings.display.hud, { weather: false, alerts: 'no', evil: true }); v.settings.audio.quality = 'low'; const r = settingsFromCode(JSON.stringify(v), now); expect(r.display.hud).toMatchObject({ weather: false }); expect(r.display.hud).not.toHaveProperty('alerts'); expect(r.display.hud).not.toHaveProperty('evil'); expect(r.audio).toMatchObject({ quality: 'low' }); v.settings.audio.quality = 'loud'; expect(settingsFromCode(JSON.stringify(v), now).audio).not.toHaveProperty('quality'); });
});
