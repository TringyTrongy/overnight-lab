// Cost of RaceWorld.step without the vehicles, 12 cars, CPU time, bundled as in the real build:
// node_modules/.bin/rolldown tests/world-bench.ts -p node -f esm -o /tmp/world-bench.mjs && node /tmp/world-bench.mjs
import { defaultEnvironment } from '../src/core/types';
import { RaceWorld } from '../src/physics/world';
import { TrackModel } from '../src/track/model';
import { flatOval, MockCar } from './world-mock';
const flat = new TrackModel(flatOval(), { terrain: false });
const cpu = () => process.cpuUsage().user / 1000;
for (const [name, gap, lat] of [['spread', 40, 2], ['pack', 7, 1.6], ['rubbing', 2.4, 0.9], ['two abreast', 5.5, 0.93], ['wall', 9, 19.06]] as const) {
  const w = new RaceWorld<MockCar>(flat, defaultEnvironment()); for (let i = 0; i < 12; i++) { w.add(new MockCar()); w.teleport(i, 1000 - (name === 'two abreast' ? (i >> 1) : i) * gap, i % 2 ? lat : lat > 5 ? lat : -lat, 50); }
  const V = w.vehicles; V.forEach((v, i) => { const { x, y, z } = v.state.pos, a = v.state.vel.x, b = v.state.vel.z, s = v.state.s, l = v.state.lat; v.step = () => { const S = v.state; S.pos.x = x; S.pos.y = y; S.pos.z = z; S.vel.x = a; S.vel.y = 0; S.vel.z = b; S.angVel.x = S.angVel.y = S.angVel.z = 0; S.s = s; S.lat = l; }; });
  let best = 1e9; for (let r = 0; r < 15; r++) { const t = cpu(); for (let i = 0; i < 4000; i++) w.step(); best = Math.min(best, (cpu() - t) / 4); w.events.length = 0; } console.log(name.padEnd(12), best.toFixed(1), 'us', w.collisions.contacts, 'contacts, iterations', w.collisions.iterations);
}
