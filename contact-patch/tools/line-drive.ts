// Drives the real Vehicle round a circuit on its solved line and compares the lap with the prediction.
// node tools/line-run.mjs tools/line-drive.ts [trackId ...] [carId ...] [pace=0.96]
import { CARS, defaultSetup } from '../src/cars';
import { clamp, G, mod, quat, v3 } from '../src/core/math';
import { defaultAssists, defaultEnvironment, PHYS_DT, type Assists, type CarSpec } from '../src/core/types';
import { buildEnvelope, envAt, envV } from '../src/ai/ggv';
import { PathEvaluator, solveRacingLine } from '../src/ai/raceline';
import { Vehicle } from '../src/physics/vehicle';
import { TrackModel } from '../src/track/model';
import { TRACKS } from '../src/track/library';

const args = process.argv.slice(3), pace = Number(args.find(a => a.startsWith('pace='))?.slice(5) ?? 0.96), tracks = TRACKS.filter(t => args.includes(t.id)), cars = CARS.filter(c => args.includes(c.id));
const num = (k: string, d: number) => Number(args.find(a => a.startsWith(k + '='))?.split('=')[1] ?? d), kerbs = num('kerbs', 0.2), margin = num('margin', 0.35);
const aids: Assists = { ...defaultAssists(), abs: 'on', tc: 'on', tyreWear: 0, fuelUse: 0 }, env = { ...defaultEnvironment(), windX: 0, windZ: 0 };
/** Follows the line: path curvature as feed-forward, offset and heading as feedback, speeds from the profile. */
function lap(tr: TrackModel, c: CarSpec): string {
  const st = defaultSetup(c), E = buildEnvelope(c, st), line = solveRacingLine(tr, c, st, { envelope: E, kerbs, margin }), P = new PathEvaluator(tr, buildEnvelope(c, st, { grip: pace }), line.n); P.lapTime(line.lat); const plan = P.sim.time, sp = P.sim.v, k = P.path.k, n = line.n, ds = line.ds;
  const at = (a: ArrayLike<number>, s: number) => { const q = mod(s, tr.length) / ds, i = Math.floor(q) % n; return a[i] + (a[(i + 1) % n] - a[i]) * (q - Math.floor(q)); };
  const v = new Vehicle(c, st, aids), s = v.state, o = { pos: v3(), quat: quat() }; let s0 = 0, t = 0, dist = 0, laps = 0, start = 0, worst = 0, over = 0, steps = 0, err = 0; tr.poseAt(0, line.lat[0], o); v.place(tr, o.pos, o.quat, sp[0] * 0.9); s0 = s.s; let best = '';
  const p = v3(), q = v3(); let slow = 0, ease = 1;
  for (let i = 0; i < 400 / PHYS_DT; i++) {
    const vt = Math.max(3, Math.hypot(s.vel.x, s.vel.z)), here = s.s, off = s.lat - at(line.lat, here); worst = Math.max(worst, Math.abs(off)); err += Math.abs(off); steps++; if (vt > at(sp, here) + 1) over++;
    // Heading error between the car's motion and the line a little ahead
    const la = 0.05 * vt; tr.pointAt(here + la - 1, at(line.lat, here + la - 1), p); tr.pointAt(here + la + 1, at(line.lat, here + la + 1), q); const hx = q.x - p.x, hz = q.z - p.z, hl = Math.hypot(hx, hz), cross = (s.vel.x * hz - s.vel.z * hx) / (vt * hl); // > 0: line turns right of the motion
    const kap = -at(k, here + la), yaw = -s.angVel.y, w = 2.6; // right positive
    const ks = kap + (2 * w * cross) / vt - (w * w * off) / (vt * vt), a = vt * vt * ks, us = c.class === 'club' || c.class === 'sport' ? 0.0022 : 0.0004, front = 0.5 * (s.wheels[0].slip + s.wheels[1].slip); ease = clamp(ease + (1.05 - front) * 12 * PHYS_DT, 0.25, 1); // eases the wheel when the front tyres are past their best
    const qv = s.quat, side = s.vel.x * 2 * (qv.x * qv.z + qv.w * qv.y) + s.vel.y * 2 * (qv.y * qv.z - qv.w * qv.x) + s.vel.z * (1 - 2 * (qv.x * qv.x + qv.y * qv.y)), be = Math.atan2(side, Math.max(3, s.speed));
    v.controls.steer = clamp((Math.atan(c.wheelbase * ks) + us * a + 0.1 * (vt * ks - yaw) + (Math.abs(be) > 0.04 ? 1.8 * (be - 0.04 * Math.sign(be)) : 0)) / c.steerLock, -1, 1) * ease;
    const look = 0.08 * vt + 1, v0 = at(sp, here), v1 = at(sp, here + look), want = (v1 * v1 - v0 * v0) / (2 * look) + (v0 < vt ? 5 : 2.5) * (v0 - vt), res = envV(E, E.drag, vt) + 0.2, need = want + res;
    v.controls.throttle = need > 0 ? clamp((need / Math.max(0.5, Math.min(envV(E, E.engine, vt), 60))) * 1.02, 0, 1) : 0; v.controls.brake = need < -0.8 ? clamp((-need * v.mass * 0.33) / v.phys.brakeTorque, 0, 1) : 0; if (sp[Math.floor(mod(here + look, tr.length) / ds) % n] >= v0 - 0.02 && vt < v0 + 0.3 && need > 0.8 * envV(E, E.engine, vt)) v.controls.throttle = 1;
    { const W = s.wheels, r = Math.max(0.5 * (W[2].slip + W[3].slip), 0.5 * (W[0].slip + W[1].slip) - 0.1), f = clamp(1 - (r - 1) * 2.2, 0, 1); v.controls.throttle *= f; v.controls.brake *= Math.max(0.3, f); } // lift when either end slides
    v.step(PHYS_DT, tr, env); t += PHYS_DT; const d = s.s - s0; dist += d < -tr.length / 2 ? d + tr.length : d > tr.length / 2 ? d - tr.length : d; s0 = s.s;
    if (dist >= (laps + 1) * tr.length) { laps++; if (laps === 1) { start = t; worst = 0; err = 0; steps = 0; over = 0; } else { best = `drove ${(t - start).toFixed(2)}`; break; } }
    if (vt < 5) { if ((slow += PHYS_DT) > 3) { best = `stopped at ${here.toFixed(0)} m`; break; } } else slow = 0; if (Math.abs(off) > 12) { best = `off at ${here.toFixed(0)} m, ${vt.toFixed(0)} m/s, plan ${at(sp, here).toFixed(0)}`; break; }
  }
  return `${tr.def.id.padEnd(12)} ${c.id.padEnd(22)} ideal ${line.lapTime.toFixed(2)} plan@${pace} ${plan.toFixed(2)} ${best} | off line: worst ${worst.toFixed(2)} m, mean ${(err / Math.max(1, steps)).toFixed(2)} m, too fast ${((100 * over) / Math.max(1, steps)).toFixed(0)} %`;
}
for (const d of tracks) { const tr = new TrackModel(d, { terrain: false }); for (const c of cars) console.log(lap(tr, c)); }
