import { describe, expect, it } from 'vitest';
import { Surface } from '../src/core/types';
import { CEILING, Master } from '../src/audio/dsp/master';
import { maxStep, mean, peak, peakNear, Rig, rms, SAMPLE_CARS, spectrum, toDb } from '../src/audio/offline';
import { KERB_PERIOD } from '../src/audio/dsp/chassis';
import { F, SLOTS } from '../src/audio/protocol';

const [hatch, i6, f6, v8, proto, v10, ev] = SAMPLE_CARS, fs = 48000, tail = (x: number[], sec: number) => x.slice(-Math.round(sec * fs));
const band = (x: ArrayLike<number>, lo: number, hi: number) => { const n = 32768, S = spectrum(x, x.length - n, n), b = fs / 2 / S.length; let e = 0; for (let i = Math.ceil(lo / b); i < hi / b; i++) e += S[i] ** 2; return Math.sqrt(e); };
const cruise = (c = v8, o: Parameters<Rig['car']>[1] = {}) => { const r = new Rig([c]); r.car(0, { rpm: c.engine.limiter * .6, throttle: .6, gear: 4, speed: 45, slip: .3, slide: .2, surface: 0, ...o }); return r; };
/** Moves cars and their track position along, one frame at a time. */
const drive = (r: Rig, sec: number, each?: (t: number) => void) => r.run(sec, t => { r.cars.forEach((_, i) => { const a = r.snaps, k = i * 52; a[k] += a[k + 7] / 60; a[k + 15] += a[k + 7] / 60; }); each?.(t); });

describe('mix', () => {
  it('never passes -1 dBFS, whatever happens at once', () => {
    const r = new Rig([v8, hatch, i6, f6, proto, v10, ev, v10]); r.camera = 'bumper'; r.env.rain = 1; r.env.wetness = 1; r.scene.setSettings({ master: 1, engine: 1, tyres: 1, effects: 1, opponents: 1, ui: 1, muted: false });
    r.cars.forEach((c, i) => r.car(i, { rpm: c.engine.limiter, throttle: 1, gear: 3, speed: 70, x: i * 3, slip: 2, slide: 12, surface: i ? 0 : 2, boost: 1, limiter: i % 2 === 0, load: 2 }));
    drive(r, 3, t => { r.events.push({ type: 'scrape', car: 0, strength: 1, x: 0, y: 0, z: 0 }); if (Math.round(t * 60) % 8 === 0) r.events.push({ type: 'hit', car: 0, other: null, impulse: 30000, x: 0, y: 0, z: 0, nx: 0, nz: 1, wall: 'armco' }, { type: 'bottom', car: 0, strength: 1, x: 0, y: 0, z: 0 }); });
    expect(peak(r.L)).toBeLessThanOrEqual(CEILING + 1e-6); expect(peak(r.R)).toBeLessThanOrEqual(CEILING + 1e-6); expect(peak(r.L)).toBeGreaterThan(.5); expect(r.L.every(Number.isFinite)).toBe(true); expect(Math.abs(mean(r.L)) / rms(r.L)).toBeLessThan(.01);
  });
  it('the limiter works by gain, not by cutting tops off', () => {
    const m = new Master(fs), n = fs, x = Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 220 * i / fs) * (i < n / 2 ? .1 : 2)), a = new Float32Array(n), b = new Float32Array(n); for (let i = 0; i + 128 <= n; i += 128) m.process(x.subarray(i, i + 128), x.subarray(i, i + 128), a.subarray(i, i + 128), b.subarray(i, i + 128), 128);
    expect(peak(a)).toBeLessThanOrEqual(CEILING); expect(maxStep(a)).toBeLessThan(2 * Math.PI * 220 / fs * 1.6); const S = spectrum(a, n - 16384 - 200, 16384); expect(toDb(peakNear(S, fs, 660, 8) / peakNear(S, fs, 220, 8))).toBeLessThan(-40);
  });
  it('normal driving sits at a sensible level and the limiter rests', () => {
    for (const c of SAMPLE_CARS) for (const cam of ['cockpit', 'chase'] as const) { const r = cruise(c, { throttle: 1, rpm: c.engine.limiter * .8 }); r.camera = cam; drive(r, 1.5); const l = toDb(rms(tail(r.L, 1))); expect(l, c.id + cam).toBeGreaterThan(-28); expect(l, c.id + cam).toBeLessThan(-12); expect(r.master.limDb, c.id + cam).toBeGreaterThan(-1.5); }
  });
  const steps = (r: Rig, a: () => void, sec = .6) => { const s0 = maxStep(tail(r.L, .5)); r.clear(); a(); drive(r, sec); return { s0, change: maxStep(r.L.slice(0, Math.round(.25 * fs))), s1: maxStep(tail(r.L, .3)) }; };
  it.each([
    ['pause', (r: Rig) => { r.paused = true; }], ['camera cut to television', (r: Rig) => { r.camera = 'tv'; r.follow = false; r.listener.pos.z = 40; r.listener.vel.x = 0; }], ['camera cut to cockpit', (r: Rig) => { r.camera = 'cockpit'; }],
    ['another car followed', (r: Rig) => { r.focus = 3; }], ['seek', (r: Rig) => { r.car(0, { rpm: 2500, speed: 12, x: 4000, s: 1500, gear: 2, throttle: 0 }); }], ['cars appear', (r: Rig) => { for (let i = 1; i < 7; i++) r.car(i, { x: r.snaps[0] - 4 - i * 2, z: 3 }); }],
    ['new grid', (r: Rig) => { r.send({ t: 'cars', voices: r.scene.setCars(r.cars) }); }],
  ])('no click: %s', (_, act) => {
    const r = new Rig([v8, hatch, i6, f6, proto, v10, ev]); r.cars.forEach((c, i) => r.car(i, { rpm: c.engine.limiter * .7, throttle: .8, gear: 4, speed: 50, x: i ? 5000 + i * 40 : 0, slip: .3, slide: .2, surface: 0 })); drive(r, .8);
    const { s0, change, s1 } = steps(r, () => act(r)); expect(change).toBeLessThan(Math.max(s0, s1) * 1.35);
  });
  it('pausing silences the race within a fifth of a second and leaves the menus audible; resuming comes back', () => {
    const r = cruise(); drive(r, .5); r.paused = true; r.clear(); drive(r, .5); expect(toDb(rms(tail(r.L, .3)))).toBeLessThan(-90);
    r.clear(); r.send({ t: 'shot', shot: { kind: 'select', gain: .5, pan: 0, pitch: 1, ui: true } }); drive(r, .2); expect(peak(r.L)).toBeGreaterThan(.02);
    r.paused = false; r.clear(); drive(r, .5); expect(toDb(rms(tail(r.L, .2)))).toBeGreaterThan(-35);
  });
  it('fades out by itself when the page stops sending frames', () => { const r = cruise(); drive(r, .5); r.clear(); for (let i = 0; i < 60; i++) r.frame(1 / 60, false); expect(toDb(rms(tail(r.L, .3)))).toBeLessThan(-90); });
  it('mute and volume sliders', () => {
    const at = (p: object) => { const r = cruise(); r.scene.setSettings({ master: .8, engine: .8, tyres: .8, effects: .8, opponents: .8, ui: .8, muted: false, ...p }); drive(r, .8); return toDb(rms(tail(r.pre, .3))); };
    expect(at({ muted: true })).toBeLessThan(-90); expect(at({ master: .4 })).toBeLessThan(at({}) - 8); expect(at({ engine: 0 })).toBeLessThan(at({}) - 3);
  });
  it('a stuttering frame rate does not wobble the pitch', () => {
    // Steady 6000 rpm rise, frames of 8 to 33 ms: the largest line of a short window must stay where the average puts it.
    const r = cruise(v10, { throttle: 1 }); let rpm = 9000, k = 0; const dts = [1 / 120, 1 / 30, 1 / 60, 1 / 45, 1 / 90]; r.clear(); while (r.pre.length < fs * 1.5) { const dt = dts[k++ % 5]; rpm += 2000 * dt; r.car(0, { rpm }); r.frame(dt); }
    const n = 8192, f = (at: number) => { const S = spectrum(r.pre, at, n), lo = Math.floor(600 / (fs / n)), hi = Math.floor(1100 / (fs / n)); let b = lo; for (let i = lo; i < hi; i++) if (S[i] > S[b]) b = i; return b * fs / n; }; for (let s = .3; s < 1.3; s += .1) { const at = Math.round(s * fs), want = (9000 + 2000 * (s + n / 2 / fs)) / 60 * 5; expect(Math.abs(f(at) - want)).toBeLessThan(want * .02); }
  });
});

describe('opponents', () => {
  const grid = (n: number) => { const r = new Rig([hatch, ...Array.from({ length: n }, () => v10)]); r.follow = false; r.listener.pos = { x: 0, y: 1, z: 0 }; r.car(0, { rpm: 900, throttle: 0 }); for (let i = 1; i <= n; i++) r.car(i, { rpm: 12000, throttle: 1, speed: 0, x: 0, z: i * 12, surface: 0 }); return r; };
  it('the six nearest sound, the rest are silent, and slots do not shuffle', () => {
    const r = grid(12); r.run(.3); const first = [...r.scene.slotCar]; expect([...first].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]); expect(r.mixer.active).toBe(1 + SLOTS);
    r.snaps[7 * 52 + 2] = 70; r.run(.2); expect([...r.scene.slotCar]).toEqual(first); r.snaps[7 * 52 + 2] = 6; r.run(.2); const now = [...r.scene.slotCar]; expect(now).toContain(7); expect(now).not.toContain(6); expect(now.filter((c, i) => c === first[i]).length).toBe(5);
  });
  it('get quieter and duller with distance', () => {
    const at = (d: number) => { const r = grid(1); r.snaps[52 + 2] = d; r.run(1.4); const x = tail(r.opp, .9); return { l: toDb(rms(x)), dull: band(x, 200, 1500) / band(x, 4000, 12000) }; }; const a = at(6), b = at(60), c = at(200), z = at(400);
    expect(a.l - b.l).toBeGreaterThan(14); expect(a.l - b.l).toBeLessThan(26); expect(b.l - c.l).toBeGreaterThan(6); expect(c.dull).toBeGreaterThan(a.dull * 2); expect(z.l).toBeLessThan(-120);
  });
  it('pass with the right Doppler shift', () => {
    const r = grid(1), v = 70; r.car(1, { rpm: 9000, throttle: 1, speed: v, x: -150, z: 10, surface: 0 }); const f0 = 9000 / 120 * 10; r.run(.9, () => { r.snaps[52] += v / 60; }); const S = spectrum(r.opp, r.opp.length - 16384, 16384);
    r.run(2.6, () => { r.snaps[52] += v / 60; }); const T = spectrum(r.opp, r.opp.length - 16384, 16384), top = (Q: Float64Array) => { let b = 0; for (let i = 0; i < Q.length; i++) { const f = i * fs / 32768 * 2; if (f > 500 && f < 1050 && Q[i] > Q[b]) b = i; } return b * fs / 16384; };
    expect(top(S) / f0).toBeCloseTo(343 / (343 - v), 1.7); expect(top(T) / f0).toBeCloseTo(343 / (343 + v), 1.7);
  });
});

describe('tyres, body and events', () => {
  const quiet = (o: Parameters<Rig['car']>[1], cam: Rig['camera'] = 'wheel', c = hatch, env: Partial<Rig['env']> = {}) => { const r = cruise(c, { throttle: 0, rpm: 0, ...o }); Object.assign(r.env, env); r.camera = cam; r.scene.setSettings({ master: .8, engine: 0, tyres: .8, effects: 0, opponents: 0, ui: 0, muted: false }); drive(r, 1.6); return tail(r.pre, 1); };
  it('squeal comes at the limit, on hard dry ground only', () => {
    // Tonality: how far the strongest line between 550 and 1300 Hz stands above the median of that range.
    const tone = (x: number[]) => { const S = spectrum(x, x.length - 32768, 32768).slice(375, 888); return toDb(Math.max(...S) / [...S].sort((a, b) => a - b)[256]); }, calm = quiet({ slip: .5, slide: .5 }), sliding = quiet({ slip: 1.6, slide: 7 }), grass = quiet({ slip: 1.6, slide: 7, surface: Surface.Grass }), wet = quiet({ slip: 1.6, slide: 7 }, 'wheel', hatch, { wetness: 1 });
    expect(toDb(rms(sliding) / rms(calm))).toBeGreaterThan(4); expect(tone(sliding)).toBeGreaterThan(tone(calm) + 4); expect(tone(sliding)).toBeGreaterThan(tone(grass) + 6); expect(band(wet, 550, 1300)).toBeLessThan(band(sliding, 550, 1300) * .75);
    const S = spectrum(sliding, sliding.length - 32768, 32768); let b = 0; for (let i = 0; i < S.length; i++) if (S[i] > S[b]) b = i; expect(b * fs / 65536 * 2).toBeGreaterThan(550); expect(b * fs / 65536 * 2).toBeLessThan(1400);
  });
  it('rolling noise grows with speed', () => { const a = rms(quiet({ speed: 15 })), b = rms(quiet({ speed: 60 })); expect(toDb(b / a)).toBeGreaterThan(9); expect(toDb(b / a)).toBeLessThan(24); expect(rms(quiet({ speed: 0 }))).toBeLessThan(1e-4); });
  it('kerbs drum at the rate of their ribs', () => { for (const v of [30, 50]) { const x = quiet({ speed: v, surface: Surface.Kerb }), S = spectrum(x, x.length - 32768, 32768); let b = 20; for (let i = 20; i < 400; i++) if (S[i] > S[b]) b = i; const f = b * fs / 32768, r = f / (v / KERB_PERIOD); expect(Math.abs(r - Math.round(r))).toBeLessThan(.04); expect(Math.round(r)).toBeGreaterThanOrEqual(1); expect(Math.round(r)).toBeLessThanOrEqual(2); } });
  it('gravel rattles, grass swishes', () => { const kurt = (x: number[]) => { const m = mean(x), v = mean(x.map(q => (q - m) ** 2)); return mean(x.map(q => (q - m) ** 4)) / v / v; }, hp = (x: number[]) => x.map((v, i) => (i > 1 ? v - 2 * x[i - 1] + x[i - 2] : 0)); const g = quiet({ surface: Surface.Gravel }), s = quiet({ surface: Surface.Grass }); expect(kurt(hp(g))).toBeGreaterThan(kurt(hp(s)) + 1.5); });
  it('a wet road hisses', () => { const d = quiet({}), w = quiet({}, 'wheel', hatch, { wetness: 1 }); expect(toDb(band(w, 3000, 9000) / band(d, 3000, 9000))).toBeGreaterThan(5); });
  it('a closed cockpit is duller than the outside', () => { const at = (cam: Rig['camera'], c = v8) => { const r = cruise(c, { throttle: 1 }); r.camera = cam; drive(r, 1.6); const x = tail(r.pre, 1); return toDb(band(x, 2000, 9000) / band(x, 40, 500)); }; expect(at('cockpit')).toBeLessThan(at('chase') - 5); });
  it('wind rises with speed', () => { const at = (v: number) => { const r = cruise(ev, { throttle: 0, rpm: 0, speed: v, surface: -1 }); r.camera = 'bumper'; drive(r, 1.5); return rms(tail(r.pre, 1)); }; expect(toDb(at(80) / at(30))).toBeGreaterThan(10); });
  it('impacts: harder is louder, and materials differ', () => {
    const hit = (wall: 'armco' | 'tyres' | 'concrete' | 'fence' | undefined, impulse: number) => { const r = cruise(hatch, { rpm: 0, throttle: 0, speed: 0 }); drive(r, .3); r.clear(); r.events.push({ type: 'hit', car: 0, other: wall ? null : 1, impulse, x: 0, y: 0, z: 0, nx: 0, nz: 1, wall }); drive(r, .8); return r.pre; }, c = (x: number[]) => { const S = spectrum(x, 0, 32768); let a = 0, b = 0; for (let i = 10; i < S.length; i++) { a += S[i] ** 2 * i; b += S[i] ** 2; } return a / b * fs / 32768; };
    expect(rms(hit('armco', 12000))).toBeGreaterThan(rms(hit('armco', 1000)) * 2.5); const k = { armco: c(hit('armco', 9000)), tyres: c(hit('tyres', 9000)), concrete: c(hit('concrete', 9000)), fence: c(hit('fence', 9000)) }; expect(k.tyres).toBeLessThan(250); expect(k.fence).toBeGreaterThan(k.armco); expect(k.armco).toBeGreaterThan(k.tyres * 1.5); expect(k.concrete).toBeGreaterThan(k.tyres * 1.5);
    const ring = (x: number[]) => rms(x, fs * .15, fs * .3) / rms(x, 0, fs * .05); expect(ring(hit('armco', 9000))).toBeGreaterThan(ring(hit('concrete', 9000)) * 2);
  });
  it('start lights beep, and go is higher', () => { const f = (e: 'lights' | 'go') => { const r = cruise(hatch, { rpm: 0, throttle: 0, speed: 0 }); drive(r, .3); r.clear(); r.events.push(e === 'go' ? { type: 'go' } : { type: 'lights', count: 1 }); drive(r, .5); const S = spectrum(r.pre, 0, 8192); let b = 5; for (let i = 5; i < S.length; i++) if (S[i] > S[b]) b = i; return b * fs / 8192; }; expect(Math.abs(f('lights') - 660)).toBeLessThan(15); expect(Math.abs(f('go') - 1320)).toBeLessThan(15); });
  it('the pit limiter stutters between pit entry and exit', () => {
    const r = cruise(v8, { speed: 16, throttle: .8, rpm: 3500 }); r.events.push({ type: 'pit', car: 0, phase: 'enter' }); r.frame(); expect(r.scene.frame[F.PIT]).toBe(1); r.events.push({ type: 'pit', car: 0, phase: 'exit' }); r.frame(); expect(r.scene.frame[F.PIT]).toBe(0);
  });
  it('interface sounds are short, dry and clean', () => {
    for (const kind of ['move', 'select', 'back', 'error', 'confirm', 'buy'] as const) { const r = cruise(); r.paused = true; drive(r, .3); r.clear(); r.send({ t: 'shot', shot: { kind, gain: .5, pan: 0, pitch: 1, ui: true } }); drive(r, .5); const p = peak(r.pre); expect(p, kind).toBeGreaterThan(.01); expect(p, kind).toBeLessThan(.6); let last = 0; r.pre.forEach((v, i) => { if (Math.abs(v) > p * .03) last = i; }); expect(last / fs, kind).toBeLessThan(.2); expect(Math.abs(r.pre[0])).toBeLessThan(1e-3); }
  });
  it('a crowd is heard from its side', () => { const r = cruise(ev, { rpm: 0, throttle: 0, speed: 0 }); r.scene.setCrowd([{ x: 0, y: 5, z: 30, size: 1 }]); drive(r, 3); expect(toDb(rms(tail(r.R, 1)) / rms(tail(r.L, 1)))).toBeGreaterThan(3); });
});
