// What a simulated person saw and did around one place on the road: speed against plan, place against line, hands, feet, tyre slips.
// node --import ./tools/drive-ts.mjs tools/feel-trace.mjs wrenfield-wisp arvenna --dev=wheel --skill=expert [--aids=some] --from=380 --to=520 [--lap=1] [--every=0.1] [--seed=1] [--mind]
import { args, carById, lineFor, track } from './feel-lib.mjs';
const { AIDS, driveLaps, PEOPLE } = await import('../tests/feel-humans.ts'), a = args(), c = carById(a._[0]), tr = track(a._[1]), sk = a.skill ?? 'beginner', ideal = lineFor(tr, c), plan = lineFor(tr, c, a.pace ? +a.pace : PEOPLE[sk].pace), from = +(a.from ?? 0), to = +(a.to ?? 200), every = +(a.every ?? 0.1), lap = +(a.lap ?? 1);
let next = 0, laps = 0, last = 0; const f = (x, n = 6, d = 2) => x.toFixed(d).padStart(n);
console.log('    t      s   km/h  plan   lat  line  room-L room-R steer slide°  slipF slipR   yaw  gLat gLong  thr  brk gear aids  load F/R');
driveLaps(tr, c, ideal, plan.speed, a.dev ?? 'keyboard', sk, { assists: AIDS[a.aids ?? (sk === 'beginner' ? 'full' : 'some')], laps: 1, seed: +(a.seed ?? 1), maxSeconds: ideal.lapTime * 3 + 40, onStep(v, t, h) {
  const s = v.state; if (last > tr.length * .75 && s.s < tr.length * .25) laps++; last = s.s; if (laps < lap || s.s < from || s.s > to || t < next) return; next = t + every;
  if (a.mind) { console.log(f(t, 6), f(s.s, 6, 0), f(s.speed * 3.6, 5, 0), f(plan.speed[Math.floor(s.s / ideal.ds) % ideal.n] * 3.6, 5, 0), f(s.lat), f(s.steer * c.steerLock * 57.3, 6, 1) + '°', f(s.gLat) + ' g ', Object.entries(h.mind).map(([k, x]) => k + f(x)).join('  ')); return; }
  const i = tr.index(s.s), k = Math.floor(s.s / ideal.ds) % ideal.n, q = s.quat, side = s.vel.x * 2 * (q.x * q.z + q.w * q.y) + s.vel.z * (1 - 2 * (q.x * q.x + q.y * q.y)), W = s.wheels;
  console.log(f(t, 6), f(s.s, 6, 0), f(s.speed * 3.6, 5, 0), f(plan.speed[k] * 3.6, 5, 0), f(s.lat), f(ideal.lat[k]), f(tr.wl[i] + s.lat), f(tr.wr[i] - s.lat), f(s.steer), f(Math.atan2(side, s.speed) * 57.3, 6, 1), f((W[0].slip + W[1].slip) / 2), f((W[2].slip + W[3].slip) / 2), f(-s.angVel.y), f(s.gLat, 5), f(s.gLong, 5), f(s.throttle, 4, 1), f(s.brake, 4, 1), s.gear, (s.absActive ? 'A' : '-') + (s.tcActive ? 'T' : '-') + (s.scActive ? 'S' : '-'), W.map(w => (w.load / 1000).toFixed(1)).join(' '), W.map(w => w.tempMid.toFixed(0)).join(' '));
} });
