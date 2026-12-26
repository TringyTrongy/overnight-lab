import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { CARS, defaultSetup } from '../src/cars/index';
import { defaultAssists } from '../src/core/types';
import { pickNext, type Box } from '../src/ui/kit/focus';
import { clock, gap, gearSpeed, lapTime, ordinal, peakPower, topSpeed } from '../src/ui/kit/format';
import { MAX_OPPONENTS, buildRace, buildTrial, defaultRaceForm, environmentFor, raceWarnings, readForm, weatherById, type RaceForm } from '../src/ui/screens/forms';
import { setupFromCode, setupToCode } from '../src/ui/screens/garage';
import { settingsFromCode, settingsToCode } from '../src/ui/screens/settings';
import { resultGap } from '../src/ui/screens/results';
import { mockResult, mockRaceConfig, mockSettings, mockTracks } from '../dev/mock-app';

const box = (left: number, top: number, w = 100, h = 30): Box => ({ left, top, right: left + w, bottom: top + h });
describe('focus geometry', () => {
  const list = [box(0, 0), box(0, 40), box(0, 80), box(200, 40), box(200, 300)];
  it('moves to the neighbour in each direction', () => { expect(pickNext(list[1], list.map((b, i) => (i === 1 ? box(-9e3, -9e3) : b)), 'down')).toBe(2); expect(pickNext(list[1], list, 'up')).toBe(0); expect(pickNext(list[1], list, 'right')).toBe(3); expect(pickNext(list[3], list, 'left')).toBe(1); });
  it('says when there is nothing that way', () => { expect(pickNext(list[0], list, 'up')).toBe(-1); expect(pickNext(list[0], list, 'left')).toBe(-1); });
  it('prefers the row below over a nearer thing to the side', () => { expect(pickNext(box(0, 0), [box(0, 60), box(130, 34)], 'down')).toBe(0); });
});
describe('numbers as text', () => {
  it('formats laps and gaps', () => { expect(lapTime(91.482)).toBe('1:31.482'); expect(lapTime(59.9996)).toBe('1:00.000'); expect(lapTime(null)).toBe('-:--.---'); expect(lapTime(3725.5)).toBe('1:02:05.500'); expect(gap(-0.0834)).toBe('\u22120.083'); expect(gap(64.2)).toBe('+1:04.200'); });
  it('formats places and hours', () => { expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']); expect(clock(18.25)).toBe('18:15'); expect(clock(24)).toBe('00:00'); });
  it('gets power, gearing and top speed from the car itself', () => { for (const c of CARS) { expect(peakPower(c)).toBeGreaterThan(50); const n = c.gearbox.ratios.length; for (let i = 1; i < n; i++) expect(gearSpeed(c, i, c.engine.limiter)).toBeGreaterThan(gearSpeed(c, i - 1, c.engine.limiter)); const v = topSpeed(c) * 3.6; expect(v).toBeGreaterThan(150); expect(v).toBeLessThan(420); expect(topSpeed(c)).toBeLessThanOrEqual(gearSpeed(c, n - 1, c.engine.limiter) + 1e-9); } });
});

const player = { name: 'Mira Okonkwo', number: 27, paint: '#a9afb2' }, def = mockTracks[0], car = CARS.find(c => c.class === 'gt')!;
const build = (p: Partial<RaceForm> = {}, userTrack = false) => buildRace({ form: { ...defaultRaceForm(def.id, car.id), ...p }, def, userTrack, car, cars: CARS, player, assists: defaultAssists(), seed: 5, lapEstimate: 90 });
describe('race form to RaceConfig', () => {
  it('carries every choice', () => {
    const s = { ...defaultSetup(car), wingRear: 0.4 }, c = buildRace({ form: { ...defaultRaceForm(def.id, car.id), laps: 9, opponents: 7, skill: 0.7, aggression: 0.2, weather: 'lightRain', time: 18.5, timeScale: 10, rules: { trackLimits: false, penalties: true, jumpStart: false, mandatoryPit: true, flags: false } }, def, userTrack: false, car, cars: CARS, player, assists: { ...defaultAssists(), abs: 'off' }, setup: s, seed: 5, lapEstimate: 90 });
    expect(c).toMatchObject({ kind: 'race', track: def.id, laps: 9, timeScale: 10, seed: 5, rules: { trackLimits: false, penalties: true, jumpStart: false, mandatoryPit: true, flags: false }, env: { timeOfDay: 18.5, rain: 0.3, wetness: 0.35 } }); expect(c.assists.abs).toBe('off'); expect(c.entries).toHaveLength(8);
    const me = c.entries.filter(e => !e.ai); expect(me).toHaveLength(1); expect(me[0]).toMatchObject({ name: player.name, number: 27, paint: player.paint, carId: car.id, setup: s }); expect(c.weather).toBeUndefined();
  });
  it('puts the player where asked and never repeats a name or number', () => { expect(build({ grid: 'front' }).entries.findIndex(e => !e.ai)).toBe(0); expect(build({ grid: 'back' }).entries.findIndex(e => !e.ai)).toBe(11); expect(build({ grid: 'middle', opponents: 10 }).entries.findIndex(e => !e.ai)).toBe(5); const e = build({ opponents: MAX_OPPONENTS }).entries; expect(new Set(e.map(x => x.name)).size).toBe(e.length); expect(new Set(e.map(x => x.number)).size).toBe(e.length); });
  it('keeps rivals in the class, or in the same car', () => { const cls = new Set(build().entries.map(e => CARS.find(c => c.id === e.carId)!.class)); expect([...cls]).toEqual(['gt']); expect(new Set(build({ rivals: 'same' }).entries.map(e => e.carId)).size).toBe(1); });
  it('sends own circuits whole and built-in ones by id', () => { expect(build().track).toBe(def.id); expect(build({}, true).track).toBe(def); });
  it('scales changing weather to the length of the race', () => { const w = build({ weather: 'rainLater', laps: 10 }).weather!; expect(w[0].t).toBe(0); expect(w[w.length - 1].t).toBe(900); expect(w[0].rain).toBe(0); expect(w[w.length - 1].rain).toBeGreaterThan(0.5); });
  it('survives silly numbers', () => { const c = build({ laps: 0, opponents: 999, skill: 7 }); expect(c.laps).toBe(1); expect(c.entries).toHaveLength(MAX_OPPONENTS + 1); for (const e of c.entries) if (e.ai) expect(e.ai.skill).toBeLessThanOrEqual(1); });
  it('makes warm afternoons and cool nights', () => { const w = weatherById('clear'), d = environmentFor(def, w, 14), n = environmentFor(def, w, 2); expect(d.trackTemp!).toBeGreaterThan(d.airTemp! + 5); expect(n.trackTemp!).toBe(n.airTemp!); expect(d.airTemp!).toBeGreaterThan(n.airTemp!); });
  it('chooses the ghost in a time trial', () => { const f = (ghost: string) => buildTrial({ form: { track: def.id, car: car.id, ghost, setup: null, time: 14, weather: 'clear' }, def, userTrack: false, car, player, assists: defaultAssists(), seed: 1 }); expect(f('best')).toMatchObject({ kind: 'timetrial', timeScale: 0 }); expect('ghost' in f('best')).toBe(false); expect(f('none').ghost).toBe(null); expect(f('l4').ghost).toBe('l4'); expect(f('best').entries).toHaveLength(1); });
  it('warns about the wrong tyres and too little fuel', () => { const f = defaultRaceForm(def.id, car.id), s = defaultSetup(car); expect(raceWarnings({ ...f, weather: 'heavyRain' }, car, s, 10, 0.1).join()).toMatch(/Standing water/); expect(raceWarnings(f, car, { ...s, compound: 'wet' }, 10, 0.1).join()).toMatch(/Dry road/); expect(raceWarnings(f, car, { ...s, fuel: 5 }, 100, 0.5).join()).toMatch(/Add fuel/); expect(raceWarnings(f, car, s, 10, 0.1)).toEqual([]); });
  it('reads remembered forms field by field', () => { const b = defaultRaceForm('a', 'b'); expect(readForm('{"laps":"many","opponents":4,"rules":{"flags":false,"x":1}}', b)).toEqual({ ...b, opponents: 4, rules: { ...b.rules, flags: false } }); for (const j of ['', 'null', '[', '7', null]) expect(readForm(j, b)).toEqual(b); expect(readForm('{"laps":null,"setup":"Quali"}', b)).toMatchObject({ laps: b.laps, setup: 'Quali' }); });
});
describe('imports', () => {
  it('reads its own setup codes and clamps them', () => { const s = { ...defaultSetup(car), springFront: 0.5 }; expect(setupFromCode(setupToCode(car.id, s))).toEqual({ carId: car.id, setup: s }); expect(setupFromCode(setupToCode(car.id, { ...s, springFront: 99, toeRear: NaN })).setup).toMatchObject({ springFront: 1, toeRear: 0 }); });
  it('explains bad setup codes', () => { expect(() => setupFromCode('hello')).toThrow(/not a setup code/); expect(() => setupFromCode('CPS1.%%%')).toThrow(/damaged/); expect(() => setupFromCode(setupToCode('no-such-car', defaultSetup(car)))).toThrow(/does not have/); expect(() => setupFromCode('CPS1.' + btoa('null'))).toThrow(/does not have/); });
  it('reads settings back and refuses anything else', () => {
    const now = mockSettings(), other = { ...mockSettings(), player: { ...now.player, name: 'Tess' }, setups: { 'a/b': [{ name: 'x', setup: defaultSetup(car) }] } }; expect(settingsFromCode(settingsToCode(other), now)).toEqual(other);
    expect(() => settingsFromCode('nope', now)).toThrow(/not a settings file/); expect(() => settingsFromCode('{"a":1}', now)).toThrow(/not a Contact Patch/); expect(() => settingsFromCode(settingsToCode({ ...now, version: 2 as 1 }), now)).toThrow(/newer version/);
    const bad = JSON.parse(settingsToCode(now)); bad.settings.audio.master = 'loud'; bad.settings.display.hud = 3; bad.settings.setups = { '../x': [], 'c/d': [{ name: 4 }] }; const r = settingsFromCode(JSON.stringify(bad), now); expect(r.audio.master).toBe(now.audio.master); expect(r.display.hud).toEqual(now.display.hud); expect(r.setups).toEqual({ 'c/d': [] });
  });
});
describe('results', () => { it('shows the winner\u2019s time, gaps, laps down and retirements', () => { const r = mockResult(mockRaceConfig()), t = r.rows.map((_, i) => resultGap(r, i)); expect(t[0]).toBe('10:12.400'); expect(t[1]).toMatch(/^\+\d/); expect(t[9]).toBe('+1 lap'); expect(t[11]).toBe('Out'); }); });
describe('safety', () => { it('never builds HTML from strings', () => { for (const d of ['src/ui/kit', 'src/ui/screens', 'src/ui']) for (const f of readdirSync(d)) if (f.endsWith('.ts')) expect(readFileSync(`${d}/${f}`, 'utf8'), `${d}/${f}`).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment/); }); });
