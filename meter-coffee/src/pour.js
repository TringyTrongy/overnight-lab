// Filter coffee, poured from one steel cup into another to cool it. Metres, seconds, degrees C.
// The coffee in the air is a string of small parcels. Each falls on its own, and loses heat the whole way down.
export const G = 9.81, CUP = 150, START = 85, DRINK = 60, AIR = 28, LOW = 0.12, TOP = 1.3, RATE = 52, LIP = 0.0045, V0 = (RATE * 1e-6) / (Math.PI * LIP * LIP), THROW = 0.26, DT = 1 / 240, BREAK = 0.85, LIFT = 1.05;
export const WIDTH = [0.036, 0.056]; // the tumbler, then the wide davara
export const fall = (h) => (Math.sqrt(V0 * V0 * 0.16 + 2 * G * h) - V0 * 0.4) / G; // it leaves the lip mostly sideways, but a little downwards
// How much of its heat above the air's a parcel loses on the way down. The stream gets thinner as it speeds up, and past BREAK it's drops, which lose heat faster.
export function lose(h) { let k = 0; const T = fall(h), n = 24, dt = T / n; for (let i = 0; i < n; i++) { const t = (i + 0.5) * dt, v = V0 * 0.4 + G * t, s = V0 * 0.4 * t + (G * t * t) / 2, sp = Math.hypot(v, THROW), r = LIP * Math.sqrt(V0 / Math.max(V0, sp)), hot = 260 + 270 * Math.sqrt(sp), more = 1 + 1.1 * Math.max(0, Math.min(1, (s - BREAK) / 0.3)); k += ((hot * 2 * more) / (4.1e6 * r)) * dt; } return 1 - Math.exp(-k); }
// The same coffee left alone in its cup: steam off the top, a little through the sides.
export const alone = (from = START, to = DRINK) => Math.log((from - AIR) / (to - AIR)) / 6.8e-4;
const nudge = (t, k) => Math.sin(t * 5.1 + k) * 0.55 + Math.sin(t * 8.7 + k * 2.3) * 0.3 + Math.sin(t * 13.9 + k * 0.7) * 0.15;
export function start(seed = 1) { return { seed, t: 0, h: LOW, v: 0, from: 0, cup: [CUP, 0], temp: START, spilled: 0, air: [], at: fall(LOW) * THROW, aim: fall(LOW) * THROW, pours: 0, phase: 'pour', wait: 0.35, best: 0, high: 0, froth: 0, drops: [], done: false, owed: 0, k: 7 + seed * 13 }; }
const rnd = (s) => { s.k = (s.k * 16807) % 2147483647; return s.k / 2147483647 - 0.5; };
export function step(s, up) {
  const dt = DT; s.t += dt; if (s.done) return s;
  const want = s.phase === 'pour' && up ? LIFT : -LIFT * (s.phase === 'swap' ? 1.5 : 1); s.v += (want - s.v) * (1 - Math.exp(-dt * 9)); s.h += s.v * dt; if (s.h < LOW) { s.h = LOW; s.v = Math.max(0, s.v); } if (s.h > TOP) { s.h = TOP; s.v = Math.min(0, s.v); } s.high = Math.max(s.high, s.h);
  // The other hand goes where the stream should land, a moment late.
  const to = 1 - s.from, right = THROW * fall(s.h); s.aim += (right - s.aim) * (1 - Math.exp(-dt * 4.6)); s.at += (s.aim - s.at) * (1 - Math.exp(-dt * 16));
  if (s.phase === 'pour') { if (s.wait > 0) s.wait -= dt; else if (s.cup[s.from] > 0) { const ml = Math.min(s.cup[s.from], RATE * dt); s.cup[s.from] -= ml; const w = nudge(s.t, s.seed) * 0.09; s.air.push({ ml, x: 0, y: s.h, vx: THROW + w, vy: -V0 * 0.4, h: s.h, T: s.temp, z: 0, vz: 0, broke: false, age: 0 }); } else if (!s.air.length) { s.pours += 1; s.phase = 'swap'; } }
  for (const p of s.air) { p.age += dt; p.vy -= G * dt; p.y += p.vy * dt + (s.v * dt) * 0.4; p.x += p.vx * dt; p.z += p.vz * dt; if (!p.broke && p.h - p.y > BREAK) { p.broke = true; p.vx += rnd(s) * 0.55; p.vz += rnd(s) * 0.55; } }
  // Both hands move, so the lower cup's rim is the zero of height here.
  let keep = 0; for (const p of s.air) { if (p.y > 0) { s.air[keep++] = p; continue; } const off = Math.hypot(p.x - s.at, p.z), w = WIDTH[to]; if (off < w) { const T = AIR + (p.T - AIR) * (1 - lose(p.h)), m = s.cup[to]; s.mix = ((s.mix ?? T) * m + T * p.ml) / (m + p.ml); s.cup[to] += p.ml; s.froth = Math.min(1, s.froth + p.ml * p.h * 0.0011); } else { s.spilled += p.ml; s.drops.push({ x: p.x, z: p.z, ml: p.ml, side: s.from }); } } s.air.length = keep;
  s.temp = AIR + (s.temp - AIR) * Math.exp(-6.8e-4 * dt);
  if (s.phase === 'swap' && s.h < LOW + 0.02) { s.temp = s.mix ?? s.temp; s.mix = undefined; s.from = to; s.phase = 'pour'; s.wait = 0.3; s.aim = s.at = THROW * fall(s.h); if (s.temp <= DRINK || s.cup[s.from] < 15) s.done = true; }
  return s;
}
export const now = (s) => (s.mix === undefined ? s.temp : (s.temp * (s.cup[s.from] + s.air.reduce((a, p) => a + p.ml, 0)) + s.mix * s.cup[1 - s.from]) / Math.max(1e-6, s.cup[0] + s.cup[1] + s.air.reduce((a, p) => a + p.ml, 0)));
export function play(plan, seed = 1) { const s = start(seed); while (!s.done && s.t < 400) step(s, plan(s)); return s; }
export const hold = (h) => (s) => s.h < h - Math.max(0, s.v) * 0.11;
