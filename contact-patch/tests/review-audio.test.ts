// Review: the sound survives bad numbers, odd sample rates and empty grids.
import { describe, expect, it } from 'vitest';
import { Master, CEILING } from '../src/audio/dsp/master';
import { peak, Rig, rms, SAMPLE_CARS } from '../src/audio/offline';
const [hatch, , , v8, , , ev] = SAMPLE_CARS;
describe('sound under odd conditions', () => {
  it('one broken snapshot does not silence the game for good', () => {
    const r = new Rig([v8, hatch]); r.car(0, { rpm: 5000, throttle: 1, gear: 3, speed: 40 }); r.run(0.6); const before = rms(r.L.slice(-9600)), keep = r.snaps.slice();
    for (const bad of [NaN, Infinity, -Infinity]) { r.snaps.fill(bad); r.run(0.1); r.snaps.set(keep); r.clear(); r.run(0.8); expect(r.L.every(Number.isFinite), String(bad)).toBe(true); expect(rms(r.L.slice(-9600)), String(bad)).toBeGreaterThan(before * 0.5); expect(peak(r.L)).toBeLessThanOrEqual(CEILING + 1e-6); }
  });
  it('the last stage recovers from a bad block', () => { const m = new Master(48000), x = new Float32Array(128).fill(NaN), y = Float32Array.from({ length: 128 }, (_, i) => Math.sin(i / 5) * 0.2), a = new Float32Array(128), b = new Float32Array(128); m.process(x, x, a, b, 128); expect([...a].every(Number.isFinite)).toBe(true); for (let i = 0; i < 40; i++) m.process(y, y, a, b, 128); expect(peak(a)).toBeGreaterThan(0.05); });
  it('is as loud at 44.1 and 96 kHz as at 48', () => { const at = (fs: number, c: typeof v8) => { const r = new Rig([c, hatch], fs); r.car(0, { rpm: c.engine.limiter * 0.7, throttle: 1, gear: 3, speed: 40, slip: 0.3 }); r.run(1.2); expect(r.L.every(Number.isFinite)).toBe(true); return rms(r.L.slice(-Math.round(fs * 0.5))); }; for (const c of [v8, ev]) for (const fs of [44100, 96000]) { const k = at(fs, c) / at(48000, c); expect(k, `${c.id} ${fs}`).toBeGreaterThan(0.7); expect(k, `${c.id} ${fs}`).toBeLessThan(1.45); } });
  it('no car at all: only the weather', () => { const r = new Rig([]); r.focus = -1; r.env.rain = 1; r.run(0.5); expect(r.L.every(Number.isFinite)).toBe(true); });
});
