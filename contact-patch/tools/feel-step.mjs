// How fast a car follows the wheel: turn in to a share of its grip, hold 0.5 s, straighten the wheel. Times to 90 % of the turn, back to 20 % of it, and the swing past straight. node --import ./tools/drive-ts.mjs tools/feel-step.mjs [car] [--speeds=100,150,200] [--share=0.6] [--throttle=0.4]
import { args, CARS } from './feel-lib.mjs';
const B = await import('../tests/vehicle-bench.ts'), { carFeel } = await import('../src/cars/feel.ts'), a = args(), tr = B.pad(), env = B.calm(), share = +(a.share ?? 0.6);
for (const c of CARS) {
  if (a._[0] && !c.id.includes(a._[0])) continue; const f = carFeel(c), out = [];
  for (const kmh of String(a.speeds ?? '100,150,200').split(',').map(Number)) {
    const v0 = kmh / 3.6, top = (f.grip + f.aero * v0 * v0) * share, us = f.under * Math.sqrt(f.grip * share / top), v = B.car(c, tr, v0, { assists: { stability: false, steerHelp: 0 } }), s = v.state, amp = (top * (c.wheelbase + us * v0 * v0)) / (v0 * v0) / c.steerLock, g = [];
    for (let i = 0; i < 1500; i++) { const t = i * 0.002; v.controls.steer = t > 0.1 ? amp * Math.max(0, Math.min(1, (t - 0.1) / 0.15, (0.9 - t) / 0.15)) : 0; v.controls.throttle = +(a.throttle ?? 0.4); v.step(0.002, tr, env); g.push(-s.angVel.y * s.speed); }
    let at = 0; const most = Math.max(...g); while (g[at] < 0.9 * most) at++; let back = 375; while (back < 1499 && g[back] > 0.2 * most) back++; out.push(`${kmh}: ${(most / 9.81).toFixed(2)} g  in ${(at * 0.002 - 0.1).toFixed(2)} s  out ${(back * 0.002 - 0.75).toFixed(2)} s  swing ${((-100 * Math.min(...g.slice(back))) / most).toFixed(0).padStart(3)} %`);
  }
  console.log(c.id.padEnd(22), out.join('   '));
}
