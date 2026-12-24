// The auto: one wheel in front, two behind. Three wheels tip over sooner than four, because only the
// back pair resists it, and the weight sits well behind the single front wheel.
import { HALF, locate } from './road.js';

export const G = 9.81;
export const AUTO = { mass: 520, base: 2.0, track: 1.24, high: 0.56, back: 0.68, power: 9500, push: 2300, brake: 5.2, drag: 0.72, roll: 0.018, wide: 0.66, lock: 0.72 }; // kg, m, m, height of the weight, share of the weight on the back wheels, W, N, m/s², air drag, rolling, half its width, most the front wheel turns
export const LEVER = (AUTO.track / 2) * AUTO.back; // how far the weight sits inside the line it would tip over
export const TIPS = (G * LEVER) / AUTO.high; // sideways pull at which a back wheel lifts, m/s²
const SPIN = AUTO.high ** 2 + LEVER ** 2 + 0.75; // how hard it is to roll, per kg (with the people in it)

export const start = (road, at = 4) => ({ x: road.x[at] - Math.sin(road.face[at]) * -1.2, z: road.z[at] + Math.cos(road.face[at]) * -1.2, face: road.face[at], v: 0, steer: 0, lean: 0, leaning: 0, at, side: 0, y: road.y[at], slope: 0, along: road.face[at], slip: 0, hit: 0, over: false, pull: 0 });

// A key is either up or down, so holding one can't mean full lock at speed. This is the most it asks for:
// a bit more sideways pull than the auto can take, so that you can still get it wrong.
export const most = (v, share = 1.3) => { const quick = 1 / (1 + (v / 9.5) ** 2), all = AUTO.lock * (0.24 + 0.76 * quick); return Math.min(1, Math.atan((share * TIPS * AUTO.base) / Math.max(1, v * v)) / all); };

// go and stop are 0 to 1, turn is -1 (left) to 1 (right). lean is above zero when tipping to the right.
export function step(a, road, { go = 0, stop = 0, turn = 0 }, dt, { grip = 0.8, help = 0 } = {}) {
  const A = AUTO, quick = 1 / (1 + (a.v / 9.5) ** 2), want = turn * A.lock * (0.24 + 0.76 * quick); a.steer += Math.max(-3.4 * dt, Math.min(3.4 * dt, want - a.steer));
  let drive = go * Math.min(A.push, A.power / Math.max(2, Math.abs(a.v))) / A.mass; if (a.over) drive = 0;
  const down = G * Math.sin(Math.atan(a.slope)) * Math.cos(a.face - a.along), drag = (A.drag * a.v * Math.abs(a.v)) / A.mass + (a.v > 0.05 ? A.roll * G : 0);
  let acc = drive - down - drag; const slow = stop * A.brake; if (a.v > 0.1) acc -= slow; else if (stop > 0.5) acc = Math.max(-1.6, acc - 2.2); // hold the brake at a stop to roll back
  a.v += acc * dt; if (a.v < 0 && stop < 0.5) a.v = go ? Math.max(a.v, 0) : 0; a.v = Math.max(-2.5, a.v);
  // the front wheel asks for a turn; the tyres give at most `grip`; tipping makes them give a little less
  const most = Math.sqrt(Math.max(0.2, (grip * G) ** 2 - Math.min(slow, grip * G * 0.8) ** 2)), asked = (a.v * a.v * Math.tan(a.steer)) / A.base; let pull = Math.max(-most, Math.min(most, asked)); a.slip = Math.max(0, Math.abs(asked) - most);
  if (help) { const cap = TIPS * (1.12 - help * Math.max(0, Math.abs(a.lean) - 0.1) * 2.6); if (Math.abs(pull) > cap && Math.sign(pull) !== Math.sign(a.lean) && Math.abs(a.lean) > 0.1) pull = Math.sign(pull) * Math.max(0, cap); }
  a.pull = pull; const spin = Math.abs(a.v) > 0.3 ? pull / a.v : 0; a.face += spin * dt; a.x += Math.cos(a.face) * a.v * dt; a.z += Math.sin(a.face) * a.v * dt;
  // rolling: turning right throws it over to the left, and gravity pulls it back until the weight passes the wheels
  const s = Math.sign(a.lean) || -Math.sign(pull) || 1, l = Math.abs(a.lean), out = -pull * s; let r = (out * (A.high * Math.cos(l) + LEVER * Math.sin(l)) - G * (LEVER * Math.cos(l) - A.high * Math.sin(l))) / SPIN - a.leaning * s * 1.1; if (a.over) r = 5;
  a.leaning += r * s * dt; a.lean += a.leaning * dt; if (Math.sign(a.lean) !== s || (l === 0 && r < 0)) { a.leaning *= -0.18; if (Math.abs(a.leaning) < 0.12) a.leaning = 0; a.lean = 0; }
  if (Math.abs(a.lean) > 1.0) a.over = true; if (a.over) { a.lean = s * Math.min(1.5, Math.abs(a.lean)); a.v *= 1 - dt * 2.4; }
  // the edges: a stone parapet on one side, the bank on the other
  let q = locate(road, a.x, a.z, a.at); const edge = HALF + 0.35 - A.wide; a.hit = 0;
  if (Math.abs(q.side) > edge) { const over = Math.abs(q.side) - edge, w = Math.sign(q.side), nx = -Math.sin(q.face) * w, nz = Math.cos(q.face) * w; a.x -= nx * over; a.z -= nz * over; let turnIn = Math.atan2(Math.sin(a.face - q.face), Math.cos(a.face - q.face)); const into = Math.sin(turnIn) * w; if (into > 0 && a.v > 0) { a.hit = into * a.v; a.v *= 1 - Math.min(0.75, into * 1.1); a.face = q.face + turnIn * (1 - Math.min(1, dt * 14)); } q = locate(road, a.x, a.z, q.i); }
  a.at = q.i; a.s = q.s; a.side = q.side; a.y = q.y; a.slope = q.slope; a.along = q.face; return a;
}

// a driver who knows the road, for the tests and for watching
export function driver(a, road, { brave = 0.9, grip = 0.8 } = {}) {
  const cap = Math.min(TIPS, grip * G) * brave; let safe = 30; for (let d = 0; d < 60; d += 2) { const k = Math.abs(road.bend[Math.min(road.n - 1, a.at + d)]); if (k > 0.02) safe = Math.min(safe, Math.sqrt(cap / k + 2 * 3.2 * Math.max(0, d - 3))); }
  const look = 3.2 + a.v * 0.42, i = Math.min(road.n - 1, a.at + Math.round(look)), k = road.bend[i], inside = Math.abs(k) > 0.03 ? Math.sign(k) * 0.9 : 0, tx = road.x[i] - Math.sin(road.face[i]) * inside, tz = road.z[i] + Math.cos(road.face[i]) * inside, to = Math.atan2(tz - a.z, tx - a.x), off = Math.atan2(Math.sin(to - a.face), Math.cos(to - a.face)), need = Math.atan((2 * AUTO.base * Math.sin(off)) / look), quick = 1 / (1 + (a.v / 9.5) ** 2);
  return { go: a.v < safe - 0.3 ? 1 : 0, stop: a.v > safe + 0.4 ? Math.min(1, (a.v - safe) * 0.7) : 0, turn: Math.max(-1, Math.min(1, need / (AUTO.lock * (0.24 + 0.76 * quick)))) };
}
