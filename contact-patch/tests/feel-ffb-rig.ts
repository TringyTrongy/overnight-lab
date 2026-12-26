// A made-up USB wheel on the real force feedback engine. Used by tests/feel.test.ts and tools/feel-ffb.mjs.
import type { CarState } from '../src/core/types';
import { makeFfbInput, readFeel } from '../src/app/feel';
import { InputManager } from '../src/input/index';
import type { Vehicle } from '../src/physics/vehicle';
import { MockHid, pidCollections, t248, wakeWheel, World } from './input-mocks';

const s16 = (d: number[], i: number) => ((d[i] | (d[i + 1] << 8)) << 16) >> 16;
/** Passes the direction test, then lets `ms` go by. `step` is called every 2 ms and gives the car, `deg` is the angle of the wheel in the player's hands. `seen` gets the car and the force the device was told, -1..1, every 4 ms. */
export async function ffbRig(ms: number, step: (t: number) => Vehicle, deg: () => number, seen: (s: CarState, force: number, clip: number) => void, gain?: number): Promise<void> {
  const w = new World(), pad = t248(), hid = new MockHid(0x44f, 0xb696, pidCollections()); hid.clock = () => w.t; w.pads = [pad]; wakeWheel(pad); w.picked = [hid]; const m = new InputManager(w.env()); m.poll(0.016, 0); m.setOptions({ ffbEnabled: true, ...(gain ? { ffbGain: gain } : {}) });
  const force = () => { for (let i = hid.sent.length - 1; i >= 0; i--) { const s = hid.sent[i]; if (s.id === 5 && !s.feature) return s16(s.data, 1) / 10000; } return 0; };
  await m.ffb.connectWheel(); m.ffb.test(); let angle = 0, vel = 0, k = 0; const f = makeFfbInput(); f.paused = false; f.speed = 0;
  await w.run(5000, () => { vel += (force() * 9000 - vel * 6) * 0.001; angle += vel * 0.001; pad.axes[0] = angle / 450 || 1e-4; if (k++ % 16 === 0) { m.poll(0.016, 0); m.ffb.update(f, 0.016); } }); if (!m.ffb.tested) throw new Error('direction test: ' + m.ffb.message);
  k = 0; let car: Vehicle | null = null;
  await w.run(ms, () => { if (k % 2 === 0) { car = step(k / 1000); m.ffb.sample(car.state.steerTorque); } const c = car!; pad.axes[0] = deg() / 450 || 1e-4; if (k % 16 === 0) { m.poll(0.016, c.state.speed); m.ffb.update(readFeel(c.state, [], 0, c.mass, false, f), 0.016); } if (k % 4 === 0) { seen(c.state, force(), m.ffb.clip); if (hid.sent.length > 4000) hid.sent.splice(0, 3000); } k++; });
  m.dispose();
}
