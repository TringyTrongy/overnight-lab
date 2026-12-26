import { expect, it } from 'vitest';
import { CARS } from '../src/cars/index';
import { calibrate } from '../src/audio/dsp/engine';
import { Rig, rms, toDb, peak } from '../src/audio/offline';
import { voiceFor } from '../src/audio/voice';

it('every car in the garage gets a voice of its own at a normal level', () => {
  const seen = new Set<string>();
  for (const c of CARS) {
    const v = calibrate(voiceFor(c)); seen.add([v.layout, v.headerRT.toFixed(6), v.pipeRT.toFixed(6), v.drive, v.ev?.gearOrder].join()); expect(v.level, c.id).toBeGreaterThan(.05); expect(v.level, c.id).toBeLessThan(6);
    const r = new Rig([c]); r.car(0, { rpm: c.engine.limiter * .8, throttle: 1, speed: 40, gear: 3, slip: .3, slide: .2, surface: 0 }); r.run(.8); const x = r.L.slice(-24000), l = toDb(rms(x)); expect(l, c.id).toBeGreaterThan(-28); expect(l, c.id).toBeLessThan(-11); expect(peak(x)).toBeLessThan(.9);
    if (process.env.SHOW) console.log(c.id.padEnd(16), v.layout, c.class, v.limiter, v.turbo ? 'turbo' : '', l.toFixed(1));
  }
  expect(seen.size).toBe(CARS.length);
});
