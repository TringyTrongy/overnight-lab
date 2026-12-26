import { describe, expect, it } from 'vitest';
import { calibrate, LiteCore, makeCore, makeEngineInput, type FullCore } from '../src/audio/dsp/engine';
import { maxStep, mean, peakNear, rms, sampleCar, SAMPLE_CARS, spectrum, toDb } from '../src/audio/offline';
import { layoutOf, voiceFor, type VoiceSpec } from '../src/audio/voice';

const fs = 48000, B = 128, N = 32768;
const voices = SAMPLE_CARS.map(c => ({ c, v: calibrate(voiceFor(c)) })), ice = voices.filter(x => x.v.kind === 'ice');
type In = Partial<ReturnType<typeof makeEngineInput>>;
function full(v: VoiceSpec, sec: number, i: In, variation = 1, core: FullCore = makeCore(v, fs, B), jump = true) {
  if ('variation' in core) core.variation = variation; core.set({ ...makeEngineInput(), ...i }, 7, jump); const n = Math.ceil(sec * fs / B), o = new Float64Array(n * B);
  for (let k = 0; k < n; k++) { core.render(B); for (let s = 0; s < B; s++) o[k * B + s] = (core.exL[s] + core.exR[s]) * .5 * v.level; } return o;
}
function lite(v: VoiceSpec, sec: number, rpm: number, thr: number, variation = 1) { const c = new LiteCore(fs, B, 3); c.configure(v); c.variation = variation; c.set(rpm, thr, 0, 0, 1, true); const n = Math.ceil(sec * fs / B), o = new Float64Array(n * B); for (let k = 0; k < n; k++) { c.render(B); for (let s = 0; s < B; s++) o[k * B + s] = c.out[s] * v.liteLevel; } return o; }

describe('engine voices', () => {
  it('choose a layout from the data sheet', () => {
    expect(voices.map(x => x.v.layout)).toEqual(['I4', 'I6', 'F6', 'V8X', 'V6', 'V10', 'EV']);
    expect(layoutOf(sampleCar({ id: 'x', class: 'gt', cyl: 8, idle: 1000, limiter: 8600 }))).toBe('V8F');
  });
  it.each(ice)('$c.id: the firing frequency leads the spectrum', ({ c, v }) => {
    let first = 0, count = 0;
    for (const q of [.3, .45, .6, .75, .9]) {
      const rpm = v.limiter * q, f = rpm / 60 * c.engine.cylinders / 2;
      for (const x of [full(v, .9, { rpm, throttle: 1 }), lite(v, .9, rpm, 1)]) {
        const S = spectrum(x, 9600, N), h = [1, 2, 3, 4, 5, 6].map(k => toDb(peakNear(S, fs, f * k, 5))), top = toDb(S.reduce((a, b) => Math.max(a, b), 0)), half = toDb(Math.max(peakNear(S, fs, f / 2, 5), peakNear(S, fs, f * 1.5, 5)));
        count++; if (h[0] >= top - .5) first++;
        expect(h[0], `rpm ${rpm}`).toBeGreaterThan(top - 9);                 // never buried under a harmonic
        expect(h.filter(v => v > top - 35).length, `harmonics at ${rpm}`).toBeGreaterThanOrEqual(4); // and it is not a bare tone
        expect(half).toBeLessThan(top + .01);
      }
    }
    expect(first / count).toBeGreaterThanOrEqual(.5);
  });
  it('a cross-plane V8 burbles (half orders), an even-firing ten does not', () => {
    const half = (id: string) => { const { c, v } = voices.find(x => x.c.id === id)!, rpm = v.limiter * .6, f = rpm / 60 * c.engine.cylinders / 2, S = spectrum(full(v, .9, { rpm, throttle: 1 }), 9600, N); return toDb(peakNear(S, fs, f / 2, 5) / peakNear(S, fs, f, 5)); };
    expect(half('gt-v8')).toBeGreaterThan(-16); expect(half('formula-v10')).toBeLessThan(-30);
  });
  it.each(ice)('$c.id: louder with revs and with load', ({ v }) => {
    const L = [.25, .5, .75, .97].map(q => toDb(rms(full(v, .5, { rpm: Math.max(v.idle, v.limiter * q), throttle: 1 }), 9600))), O = [.25, .5, .75, .97].map(q => toDb(rms(full(v, .5, { rpm: Math.max(v.idle, v.limiter * q), throttle: 0 }), 9600)));
    expect(L[3] - L[0]).toBeGreaterThan(4); expect(L[3] - L[0]).toBeLessThan(18); for (let i = 1; i < 4; i++) expect(L[i]).toBeGreaterThan(L[i - 1] - 3);
    for (let i = 0; i < 4; i++) { expect(L[i] - O[i]).toBeGreaterThan(6); expect(L[i] - O[i]).toBeLessThan(20); }
    const half = toDb(rms(full(v, .5, { rpm: v.limiter * .75, throttle: .5 }), 9600)); expect(half).toBeLessThan(L[2]); expect(half).toBeGreaterThan(O[2]);
  });
  it.each(ice)('$c.id: load opens the sound up', ({ v }) => {
    const centroid = (x: Float64Array) => { const S = spectrum(x, 9600, N); let a = 0, b = 0; for (let i = 20; i < S.length; i++) { a += S[i] ** 2 * i; b += S[i] ** 2; } return a / b; }; const rpm = v.limiter * .5;
    expect(centroid(full(v, .9, { rpm, throttle: 1 })) / centroid(full(v, .9, { rpm, throttle: 0 }))).toBeGreaterThan(1.1);
  });
  // Everything off the half-order grid of a steady engine without random variation is aliasing.
  it.each(ice)('$c.id: aliasing stays 60 dB under the strongest harmonic at the top of the rev range', ({ v }) => {
    for (const q of [.9713, .7331]) for (const x of [full(v, 1.8, { rpm: v.limiter * q, throttle: 1 }, 0), lite(v, 1.8, v.limiter * q, 1, 0)]) {
      const n = 65536, S = spectrum(x, 19200, n), g = v.limiter * q / 120 / (fs / n); let on = 0, off = 0; for (let i = 8; i < S.length; i++) { if (Math.abs(i / g - Math.round(i / g)) * g < 6) on = Math.max(on, S[i]); else off = Math.max(off, S[i]); }
      expect(toDb(off / on)).toBeLessThan(-60);
    }
  });
  it.each(voices)('$c.id: no DC', ({ v }) => { const x = full(v, 1, { rpm: v.limiter * .7, throttle: 1 }); expect(Math.abs(mean(x, 9600)) / rms(x, 9600)).toBeLessThan(.005); });
  it('electric: the motor orders are where they should be and follow the revs', () => {
    const v = voices[6].v; for (const rpm of [3000, 9000]) { const S = spectrum(full(v, .9, { rpm, throttle: 1 }), 9600, N), top = S.reduce((a, b) => Math.max(a, b), 0); expect(peakNear(S, fs, rpm / 60 * 2 * v.ev!.pairs, 4)).toBeGreaterThan(top * .99); expect(toDb(peakNear(S, fs, rpm / 60 * v.ev!.gearOrder, 4) / top)).toBeGreaterThan(-12); }
  });
  it.each(ice)('$c.id: the limiter chops at its own rate', ({ v }) => {
    const x = full(v, 2.2, { rpm: v.limiter, throttle: 1, limiter: 1 }), step = 96, m = Math.floor((x.length - 9600) / step), e: number[] = []; for (let i = 0; i < m; i++) e.push(rms(x, 9600 + i * step, 9600 + (i + 1) * step));
    const avg = mean(e), y = e.map(q => q / avg - 1), at = (f: number) => { let a = 0, b = 0; for (let i = 0; i < y.length; i++) { a += y[i] * Math.cos(2 * Math.PI * f * i * step / fs); b += y[i] * Math.sin(2 * Math.PI * f * i * step / fs); } return Math.hypot(a, b) * 2 / y.length; };
    let best = 0, bf = 0; for (let f = 4; f < 45; f += .25) { const a = at(f); if (a > best) { best = a; bf = f; } } expect(Math.abs(bf - v.limiterHz)).toBeLessThan(1); expect(best).toBeGreaterThan(.35);
    const s = [...e].sort((a, b) => a - b); expect(toDb(s[Math.floor(s.length * .95)] / s[Math.floor(s.length * .1)])).toBeGreaterThan(8);
  });
  it.each(voices)('$c.id: jumps in revs and throttle do not click', ({ v }) => {
    const core = makeCore(v, fs, B), lo = v.limiter * .35, hi = v.limiter * .95, a = full(v, .5, { rpm: lo, throttle: 0 }, 1, core), b = full(v, .2, { rpm: hi, throttle: 1 }, 1, core, false), c = full(v, .5, { rpm: hi, throttle: 1 }, 1, core, false), d = full(v, .2, { rpm: lo, throttle: 0 }, 1, core, false);
    const steady = Math.max(maxStep(a, 4800), maxStep(c)); expect(maxStep(b)).toBeLessThan(steady * 1.35); expect(maxStep(d)).toBeLessThan(steady * 1.35);
  });
  it('overrun crackles after a lift, not on a steady throttle', () => {
    // Pops are sudden: count 2 ms windows far above the running level.
    const pops = (v: VoiceSpec, thr: number) => { const core = makeCore(v, fs, B); full(v, .4, { rpm: v.limiter * .85, throttle: 1 }, 1, core); const x = full(v, 1.2, { rpm: v.limiter * .8, throttle: thr }, 1, core, false), e: number[] = []; for (let i = 4800; i + 96 < x.length; i += 96) e.push(rms(x, i, i + 96)); const med = [...e].sort((p, q) => p - q)[e.length >> 1]; return e.filter(q => q > med * 2).length; };
    const v = voices[3].v; expect(pops(v, 0)).toBeGreaterThan(5); expect(pops(v, 1)).toBeLessThan(3);
  });
  it('is repeatable: same input, same samples', () => { const v = voices[3].v, a = full(v, .2, { rpm: 5000, throttle: .7 }), b = full(v, .2, { rpm: 5000, throttle: .7 }); expect(a).toEqual(b); });
});
