// Drives every car on a flat pad with the real Vehicle and compares what it can do with the theory in src/ai/ggv.ts.
// Writes src/ai/ggv-calibration.ts. Run again after a change to cars, tyres or the vehicle: node tools/line-run.mjs tools/line-calibrate.ts [carId ...]
import fs from 'node:fs';
import { CARS, defaultSetup } from '../src/cars';
import { clamp, G, lookup, quat, v3 } from '../src/core/math';
import { defaultAssists, defaultEnvironment, PHYS_DT, type Assists, type CarSpec, type GroundSample } from '../src/core/types';
import { buildEnvelope, envAt, envV } from '../src/ai/ggv';
import { CALIBRATION, type GgvCalibration } from '../src/ai/ggv-calibration';
import { Vehicle } from '../src/physics/vehicle';
import type { TrackModel } from '../src/track/model';

const pad = { length: 1e9, sample(x: number, z: number, _h: number, g: GroundSample) { g.height = 0; g.nx = 0; g.ny = 1; g.nz = 0; g.surface = 0; g.grip = 1; g.drag = 0.012; g.s = x; g.lat = z; return 0; }, project(x: number, z: number, _h: number, r: { s: number; lat: number }) { r.s = x; r.lat = z; return 0; } } as unknown as TrackModel;
const env = { ...defaultEnvironment(), windX: 0, windZ: 0 }, aids: Assists = { ...defaultAssists(), abs: 'on', tc: 'on', tyreWear: 0, fuelUse: 0 };
const make = (c: CarSpec, v: number) => { const q = new Vehicle(c, defaultSetup(c), aids); q.place(pad, v3(), quat(), v); return q; };
const yawOf = (v: Vehicle) => { const q = v.state.quat; return -Math.atan2(2 * (q.x * q.z - q.w * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)); };
const slide = (v: Vehicle) => { const q = v.state.quat, V = v.state.vel; return V.x * 2 * (q.x * q.z + q.w * q.y) + V.y * 2 * (q.y * q.z - q.w * q.x) + V.z * (1 - 2 * (q.x * q.x + q.y * q.y)); };
const straight = (v: Vehicle) => { const s = v.state; v.controls.steer = clamp((yawOf(v) * 1.2 - s.vel.z * 0.02 - s.pos.z * 0.005 + s.angVel.y * 0.12) / v.spec.steerLock, -1, 1); };

/** Constant radius in neutral, towed along its path by an outside force while the speed rises slowly until the car leaves the circle. Best half-second mean of lateral acceleration, and the towing force it took. */
function corner(c: CarSpec, R: number): { v: number; ay: number; need: number } | null {
  let speed = Math.sqrt(0.35 * G * R), int = 0, n = 0, ay = 0, fx = 0, vs = 0, sl = 0, best: { v: number; ay: number; need: number } | null = null; const v = make(c, speed), s = v.state, base = c.wheelbase / R; let pull = 0, peak = 0; // feedback is turned down as speed squared, like the steering's own effect grows
  for (let i = 0; i < 130 / PHYS_DT; i++) {
    const t = i * PHYS_DT, dx = s.pos.x, dz = s.pos.z - R, d = Math.hypot(dx, dz), out = d - R, vt = Math.hypot(s.vel.x, s.vel.z), vr = (s.vel.x * dx + s.vel.z * dz) / d, yaw = -s.angVel.y, be = Math.atan2(slide(v), s.speed);
    if (t > 3) speed += (0.04 * G * R * PHYS_DT) / (2 * speed); if (speed > 115) break; const kf = Math.min(1, (18 / vt) ** 2); int = clamp(int + kf * out * 0.012 * PHYS_DT, -0.5, 0.5);
    v.controls.steer = clamp(((base + int) * Math.min(1, t / 0.6) + kf * (out * 0.012 + vr * 0.034) - 0.16 * (yaw - vt / R) * Math.min(1, t) + (be < -0.14 ? 0.9 * (be + 0.14) : 0)) / c.steerLock, -1, 1);
    pull = clamp(pull + (speed - vt) * 6 * PHYS_DT, -5, 40); const f = clamp(pull + (speed - vt) * 4, -5, 40), J = f * v.mass * PHYS_DT; v.controls.gearSelect = 0; v.applyImpulse(s.pos.x, s.pos.y, s.pos.z, (s.vel.x / vt) * J, 0, (s.vel.z / vt) * J); v.step(PHYS_DT, pad, env);
    if (t > 4 && (Math.abs(out) > 3 || vt < speed - 1.5)) break; if (t < 3) continue;
    n++; ay += vt * vt / d; vs += vt; fx += f; { const W = s.wheels; sl += Math.max(W[0].slip + W[1].slip, W[2].slip + W[3].slip) / 2; }
    if (n === 250) { peak = Math.max(peak, sl / n); if (!best || ay / n > best.ay) best = { v: vs / n, ay: ay / n, need: fx / n }; n = 0; ay = fx = vs = sl = 0; }
  }
  return peak > 0.8 ? best : null; // left the circle before the tyres were at their limit: says nothing about grip
}
/** Full throttle from rest or full braking from `v0`: acceleration by speed as [v, a] over 0.25 s windows. */
function run(c: CarSpec, brake: boolean, v0: number): [number, number][] {
  const v = make(c, v0), out: [number, number][] = [], w = 125; let last = v0;
  for (let i = 1; i < 60 / PHYS_DT; i++) { v.controls.throttle = brake ? 0 : 1; v.controls.brake = brake ? 1 : 0; straight(v); v.step(PHYS_DT, pad, env); if (i % w === 0) { const q = v.state.speed; out.push([(q + last) / 2, (q - last) / (w * PHYS_DT)]); last = q; if (brake ? q < 4 : i > 9000 && q - out[out.length - 13][0] < 0.12) break; } } // 3 s without gaining speed: longer than any gear change
  return out;
}
const near = (r: [number, number][], v: number, h: number) => { let s = 0, n = 0; for (const [x, a] of r) if (Math.abs(x - v) <= h) { s += a; n++; } return n ? s / n : NaN; };

const only = process.argv.slice(3), result: Record<string, GgvCalibration> = { ...CALIBRATION }; for (const k of Object.keys(result)) if (!CARS.some(c => c.id === k)) delete result[k];
for (const c of CARS) {
  if (only.length && !only.includes(c.id)) continue;
  const E = buildEnvelope(c, defaultSetup(c), { calibration: null }), acc = run(c, false, 0), dec = run(c, true, Math.min(E.vMax * 0.95, 85)), at = (t: Float64Array, v: number) => envAt(E, t, v, G);
  // Cornering
  const cs = [12, 25, 50, 90, 160, 280].map(R => corner(c, R)).filter(q => q !== null && q.ay > 3) as { v: number; ay: number; need: number }[]; let sc = 0;
  const pts = cs.map(q => [q.v, q.ay / at(E.lat, q.v)] as [number, number]); for (const q of cs) sc += clamp((q.need - envV(E, E.drag, q.v) - E.roll * G) / q.ay, 0, 0.4) / cs.length;
  // Straight line
  const speeds = [5, 12, 20, 30, 42, 56, 72].filter(v => v < E.vMax * 0.9), F = { v: speeds, lat: [] as number[], brake: [] as number[], drive: [] as number[], engine: [] as number[] };
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  for (const v of speeds) {
    const res = envV(E, E.drag, v) + E.roll * G, a = near(acc, v, v < 15 ? 3 : 5) + res, d = -near(dec, v, 3) - res, tr = at(E.drive, v), en = envV(E, E.engine, v);
    F.lat.push(r3(lookup(pts.map(p => p[0]), pts.map(p => p[1]), v))); F.brake.push(r3(d > 0 ? d / at(E.brake, v) : NaN)); F.drive.push(r3(tr < en * 1.05 ? a / tr : NaN)); F.engine.push(r3(en < tr * 0.95 ? a / en : NaN));
  }
  const fill = (x: number[], first: number) => { let l = x.find(q => Number.isFinite(q)) ?? first; return x.map(q => (Number.isFinite(q) ? (l = q) : l)); };
  const cal: GgvCalibration = { v: speeds, lat: F.lat, brake: fill(F.brake, 1), drive: fill(F.drive, 1), engine: fill(F.engine, 1), drag: 1, scrub: r3(sc) }; result[c.id] = cal;
  console.log(c.id.padEnd(16), 'corner', cs.map(q => `${q.v.toFixed(0)}m/s ${(q.ay / G).toFixed(2)}g/${((q.need - envV(E, E.drag, q.v) - E.roll * G) / q.ay).toFixed(2)}`).join(' '), '| scrub', cal.scrub, '| top', acc[acc.length - 1][0].toFixed(1), 'of', E.vMax.toFixed(1)); console.log('   v     ', speeds.join('\t')); for (const k of ['lat', 'brake', 'drive', 'engine'] as const) console.log('   ' + k.padEnd(6), cal[k].map((q, i) => (Number.isFinite(F[k][i]) ? q.toFixed(2) : '-')).join('\t'));
}
const file = 'src/ai/ggv-calibration.ts', head = fs.readFileSync(file, 'utf8').split('export const CALIBRATION')[0];
fs.writeFileSync(file, head + 'export const CALIBRATION: Record<string, GgvCalibration> = {\n' + Object.entries(result).map(([k, v]) => `  '${k}': ${JSON.stringify(v).replace(/"(\w+)":/g, '$1: ')},\n`).join('') + '};\n');
