// Understeer in steady turns: K = (steer - L/R) / a in 1e-4 rad s^2/m at 35 and 75 % of the grip, against understeerGradient(). node --import ./tools/drive-ts.mjs tools/feel-turn.mjs
import { CARS } from './feel-lib.mjs';
const B = await import('../tests/vehicle-bench.ts'), { carFeel } = await import('../src/cars/feel.ts'), tr = B.pad(), env = B.calm();
for (const c of CARS) {
  const f = carFeel(c), out = [];
  for (const kmh of [80, 130, 180, 240]) {
    const v0 = kmh / 3.6, top = f.grip + f.aero * v0 * v0, ks = [0.35, 0.75].map(share => {
      const kap = (top * share) / (v0 * v0), v = B.car(c, tr, v0, { assists: { stability: false, steerHelp: 0 } }), s = v.state; let I = 0, steer = 0, yaw = 0, sp = 0;
      for (let i = 0; i < 2000; i++) { const e = kap * v0 + s.angVel.y; I += e * 0.002; v.controls.steer = (c.wheelbase * kap * 1.2 + I * 0.3 + e * 0.05) / c.steerLock; v.controls.throttle = Math.max(0, Math.min(1, 0.3 + (v0 - s.speed) * 0.5)); v.step(0.002, tr, env); if (i > 1400) { steer += s.steer * c.steerLock; yaw -= s.angVel.y; sp += s.speed; } }
      sp /= 599; return ((((sp * steer) / yaw - c.wheelbase) / (sp * sp)) * 1e4).toFixed(1).padStart(5);
    });
    out.push(`${kmh}: ${ks.join('/')} (${(f.under * Math.sqrt(f.grip / top) * 1e4).toFixed(1)})`);
  }
  console.log(c.id.padEnd(22), out.join('  '));
}
