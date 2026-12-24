// From a lunar orbit to the ground, on one button. Metres, seconds, kilograms, newtons.
// The start, the marks and the site are Chandrayaan-3's published ones. See the README for which numbers are estimates.
export const R = 1737400, MU = 4.9028e12, MASS = 1729, FUEL = 1040, ISP = 300, G0 = 9.80665, FULL = 4 * 722, SOFT = 4 * 480, SITE = 745500;
export const g = (h) => MU / (R + h) ** 2;
export const BRAKE = 690, HOLD = 10, FINE = 175, STEEP = 1.15, SINK = [30, 18]; // seconds; the steepest the engines will point, in radians; and how hard the button leans on it, in m/s
export const PHASES = ['Rough braking', 'Fine braking', 'Straight down'];

export const lander = () => ({ h: 30000, vr: 0, vt: 1680, x: 0, m: MASS, fuel: FUEL, t: 0, up: 0, ask: 0, burn: 1, phase: 0, down: null, felt: 0 });

function push(l, force, up, dt) { // `up` is how far above level the engines are pushing
  const r = R + l.h, a = force / l.m; l.vr += ((l.vt * l.vt) / r - g(l.h) + a * Math.sin(up)) * dt; l.vt += ((-l.vr * l.vt) / r - a * Math.cos(up)) * dt; l.h += l.vr * dt; l.x += ((l.vt * R) / r) * dt; const used = Math.min(l.fuel, (force / (ISP * G0)) * dt); l.fuel -= used; l.m -= used; l.t += dt; l.felt = a / G0;
}
// While it's braking, all four engines burn the whole time, and the only question is where they point.
// Level, and they take off sideways speed. Swung up, they hold you off the ground. They can't do both at once.
// Once the sideways speed has gone, it stands up straight, and the button is simply the engines.
export function step(l, hold, dt) {
  if (l.down) return l; const dry = l.fuel <= 0;
  if (l.phase < 2) {
    // The computer keeps it steady, as the real one does: it knows how fast it should be sinking by now, and the button asks for a bit more or a bit less.
    l.ask += ((hold ? 1 : -1) - l.ask) * (1 - Math.exp(-dt / (l.phase ? 2 : 5))); const want = sinking(l.vt) + l.ask * SINK[l.phase], lift = (want - l.vr) / 9 + g(l.h) - (l.vt * l.vt) / (R + l.h), all = FULL / l.m;
    const aim = Math.max(-0.12, Math.min(STEEP, Math.asin(Math.max(-1, Math.min(1, lift / all))))); l.up += (aim - l.up) * (1 - Math.exp(-dt / 2.5));
    // Near the end there's hardly any sideways speed left to lose, so the engines ease off and it stands up.
    const side = Math.min(all * Math.cos(l.up), l.vt / 14 + 0.25), rise = side < all * Math.cos(l.up) ? Math.max(0.2, Math.min(Math.sqrt(all * all - side * side), lift)) : all * Math.sin(l.up); l.burn = dry ? 0 : Math.hypot(side, rise) / all; if (rise > 0 && side < 1) l.up = Math.atan2(rise, side); push(l, FULL * l.burn, dry ? l.up : Math.atan2(rise, side), dt);
    if (l.phase === 0 && (l.vt < 358 || l.h < 7420)) l.phase = 1; if (l.vt < 3) l.phase = 2;
  } else {
    l.burn += ((hold && !dry ? 1 : 0) - l.burn) * (1 - Math.exp(-dt / 0.15)); if (l.burn < 0.004) l.burn = 0; l.up += (Math.PI / 2 - l.up) * (1 - Math.exp(-dt / 0.8)); l.vt *= Math.exp(-dt / 3); push(l, SOFT * l.burn, Math.PI / 2, dt);
  }
  if (l.h <= 0) { l.h = 0; const sink = Math.max(0, -l.vr), slide = Math.abs(l.vt); l.down = { sink, slide, off: l.x - SITE, how: slide > 1.5 || sink > 3 ? 'crash' : sink > 2 ? 'firm' : 'soft' }; l.burn = 0; }
  return l;
}

// The way down that Vikram's published times and speeds imply: a smooth curve between the marks, flown with the same physics.
const curve = (T, h0, v0, h1, v1) => { const H = h1 - h0 - v0 * T, V = v1 - v0, b = (V - (2 * H) / T) / (T * T), a = H / (T * T) - b * T; return (t) => [h0 + v0 * t + a * t * t + b * t ** 3, v0 + 2 * a * t + 3 * b * t * t, 2 * a + 6 * b * t]; };
export const PATH = (() => {
  const l = lander(), out = [[l.vt, l.h, 0, 0, 0]], dt = 0.25, legs = [[BRAKE, curve(BRAKE, 30000, 0, 7420, -61), 0], [HOLD, curve(HOLD, 7420, -61, 6800, -59), 0], [FINE, curve(FINE, 6800, -59, 800, 0), 1]]; let marks = [];
  for (const [T, f, fine] of legs) { const v0 = l.vt; for (let t = 0; t < T - 1e-6; t += dt) { const [h, v, a] = f(t), lift = a + (v - l.vr) * 0.06 + (h - l.h) * 0.002 - ((l.vt * l.vt) / (R + l.h) - g(l.h)), all = FULL / l.m, side = fine ? Math.max(0.05, l.vt / Math.max(2, T - t)) : Math.sqrt(Math.max(0, all * all - lift * lift)), force = fine ? Math.min(FULL, l.m * Math.hypot(side, lift)) : FULL; push(l, force, Math.atan2(lift, side), dt); out.push([l.vt, l.h, l.vr, l.x, l.t]); } marks.push({ t: l.t, vt: l.vt, vr: l.vr, h: l.h, x: l.x, fuel: l.fuel }); }
  out.marks = marks; return out;
})();
// How high Vikram was when it had this much sideways speed left.
const along = (vt, n) => { let a = 0, b = PATH.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (PATH[m][0] > vt) a = m; else b = m; } const p = PATH[a], q = PATH[b], k = p[0] === q[0] ? 0 : Math.max(0, Math.min(1, (p[0] - vt) / (p[0] - q[0]))); return p[n] + (q[n] - p[n]) * k; };
export const plan = (vt) => along(vt, 1), sinking = (vt) => along(vt, 2); // and how fast it was sinking then
// A sinking speed that you can still stop from, with a bit in hand.
export const safe = (h) => Math.min(60, Math.sqrt(Math.max(0, 2 * 0.42 * (h - 3))) + 1.4);
// Someone sensible at the button.
export const pilot = (l) => (l.phase < 2 ? l.h + (l.vr - sinking(l.vt)) * (l.phase ? 7 : 16) < plan(l.vt) : -l.vr > safe(l.h));
// How much faster than real time the clock runs. The braking alone took eleven and a half minutes.
export const hurry = (l) => (l.phase === 0 ? 20 : l.phase === 1 ? 8 : l.h > 1200 ? 6 : l.h > 260 ? 2 : 1);
