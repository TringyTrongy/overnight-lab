// Fighter kites and the strings that hold them. Metres, seconds, newtons.
// x is across the wind, y is up, z is the way the wind blows. Each kite hangs on a straight string from a roof.
export const WIND = 7, SHORT = 26, LONG = 140, PULL = 8, RUN = 6.5, FLY = 12.5, SPIN = 3.5, BIN = 0.3, STRENGTH = 2, CLOSE = 16, LEAN = 1.3, HOOK = 0.4;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], size = (a) => Math.hypot(...a), unit = (a) => { const l = size(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function kite(roof, { across = 0, high = 0.85, line = 62, nose = 0, spin = 1, ...rest } = {}) {
  const at = [roof[0] + Math.sin(across) * Math.cos(high) * line, roof[1] + Math.sin(high) * line, roof[2] + Math.cos(across) * Math.cos(high) * line];
  return { roof, at, v: [0, 0, 0], nose, turning: 0, spin, line, mode: 'loose', worn: new Float32Array(Math.ceil((LONG + 12) / BIN)), cut: null, low: 0, ...rest };
}
// The two directions a kite can move in without its string getting longer, as seen from in front of it: up, and to the right.
export function facing(k) { const d = unit(sub(k.at, k.roof)), up = unit([-d[1] * d[0], 1 - d[1] * d[1], -d[1] * d[2]]), right = cross(d, up); return { d, up, right: right.map((x) => -x) }; }
export const nose = (k, f = facing(k)) => f.up.map((u, i) => u * Math.cos(k.nose) + f.right[i] * Math.sin(k.nose));

// Three things you can do with a fighter kite. Pull: it bends into a bow and flies the way its nose points.
// Let the string run: it goes flat, spins, and drifts off with the wind. Or hold the string still, and it creeps.
export function fly(k, mode, dt) {
  k.mode = mode; const f = facing(k), n = nose(k, f), wind = Math.max(0, f.d[2]), power = 0.3 + 0.7 * Math.min(1, wind * 1.35), full = k.line >= LONG && mode === 'loose', stuck = k.line <= SHORT && mode === 'pull';
  const want = mode === 'pull' ? FLY * power * (stuck ? 0.8 : 1) : mode === 'hold' ? 4.2 * power : 0, caught = k.caught ? HOOK : 1; let go = n.map((x) => x * want * caught);
  if (mode === 'loose') go = full ? [0, -0.6, 0] : [0, -1.1, WIND * 1.05]; else go[1] -= 1.1 * (1 - wind);
  const quick = 1 - Math.exp(-dt * (mode === 'pull' ? 5.5 : 3.2)); for (let i = 0; i < 3; i++) k.v[i] += (go[i] - k.v[i]) * quick;
  const spin = mode === 'loose' ? SPIN * k.spin * (full ? 0.75 : 1) : 0; k.turning += (spin - k.turning) * (1 - Math.exp(-dt * (mode === 'loose' ? 9 : 16))); k.nose += k.turning * dt;
  for (let i = 0; i < 3; i++) k.at[i] += k.v[i] * dt;
  // String has to stop before it can run the other way, and that moment is when it's easiest to cut.
  const r = sub(k.at, k.roof), far = size(r), was = k.line, ask = mode === 'pull' ? -PULL : mode === 'hold' ? 0 : RUN; k.rate = (k.rate || 0) + (ask - (k.rate || 0)) * (1 - Math.exp(-dt * 7)); k.line = Math.max(SHORT, Math.min(LONG, was + k.rate * dt)); { const f1 = k.line / far; for (let i = 0; i < 3; i++) k.at[i] = k.roof[i] + r[i] * f1; }
  if (k.at[2] < k.roof[2] + 6) { k.at[2] = k.roof[2] + 6; k.v[2] = Math.max(0, k.v[2]); } if (k.at[1] < k.roof[1] + 5) { k.at[1] = k.roof[1] + 5; k.v[1] = Math.max(0, k.v[1]); k.low += dt; if (Math.cos(k.nose) < 0.3) k.nose += Math.sign(Math.sin(-k.nose) || 1) * 4 * dt; } else k.low = 0;
  k.run = (k.line - was) / dt; // how fast string is leaving the hand
  k.tight = mode === 'pull' ? 15 * power + 2 : mode === 'hold' ? 8 * power + 1 : full ? 7 : 6;
}

// Where two strings pass each other: how far apart they are (with a sign, for which side), and how far along each one that is.
export function gap(a, b) { const p = sub(a.at, a.roof), q = sub(b.at, b.roof), w = sub(b.roof, a.roof), c = cross(p, q), cc = dot(c, c) || 1e-9; return { apart: dot(w, c) / Math.sqrt(cc), s: dot(cross(w, q), c) / cc, t: dot(cross(w, p), c) / cc, way: c.map((x) => x / Math.sqrt(cc)) }; }
const inside = (g, m = 0.015) => g.s > m && g.s < 1 - m && g.t > m && g.t < 1 - m;

// Strings can't pass through each other. When they try, they touch, bend, and saw.
export function touch(pair, dt) {
  const { a, b } = pair; if (a.cut || b.cut) { pair.on = false; return null; }
  a.caught = b.caught = false; const g = gap(a, b), old = pair.g; pair.g = g; if (!inside(g)) { pair.on = false; return null; }
  // Depth is the one thing you can't judge from here, so when two strings cross in front of you, the kites ease together by themselves.
  const to = pair.on ? -pair.side * LEAN : -Math.sign(g.apart) * LEAN; if (Math.abs(g.apart) < CLOSE) { const move = Math.max(-7 * dt, Math.min(7 * dt, (g.apart - to) * dt * 4)); for (let i = 0; i < 3; i++) { a.at[i] += (g.way[i] * move) / 2 / Math.max(0.3, g.s); b.at[i] -= (g.way[i] * move) / 2 / Math.max(0.3, g.t); } }
  if (!pair.on) { if (!old || !inside(old, 0) || Math.sign(old.apart) === Math.sign(g.apart) || Math.abs(old.apart - g.apart) > 3) return null; pair.on = true; pair.side = Math.sign(old.apart); pair.time = 0; pair.ma = (1 - g.s) * a.line; pair.mb = (1 - g.t) * b.line; }
  if (Math.sign(g.apart) === pair.side) { pair.on = false; return null; }
  a.caught = b.caught = true; const deep = Math.abs(g.apart), stiff = (k, u) => k.tight / (u * (1 - u) * k.line), ka = stiff(a, g.s), kb = stiff(b, g.t), press = Math.min(40, (deep * ka * kb) / (ka + kb)) + 0.4; // both bend until they push equally hard
  // The strings are coated with grit, so the crossing grips. It stays put on a string that's being held, and runs along one that's being pulled in or let out.
  const va = a.run, vb = b.run, ma = (pair.ma += va * dt), mb = (pair.mb += vb * dt); pair.time += dt; if (ma < 0.6 || mb < 0.6) { pair.on = false; return null; } // pulled right up to the crossing, a kite slips over it
  const da = unit(sub(a.at, a.roof)), db = unit(sub(b.at, b.roof)), slide = Math.min(25, Math.hypot(...da.map((x, i) => x * va - db[i] * vb))) + 0.2, wear = (press * slide * dt) / STRENGTH;
  // The same rubbing wears both strings. But a string that's running shares it out along its length, and one that's still takes it all in one spot.
  const rub = (k, m) => { const i = Math.max(1, Math.min(k.worn.length - 2, Math.round(m / BIN))); k.worn[i] += wear * 0.6; k.worn[i - 1] += wear * 0.2; k.worn[i + 1] += wear * 0.2; return k.worn[i]; }, wa = rub(a, ma), wb = rub(b, mb);
  Object.assign(pair, { press, slide, va, vb, wa, wb, bend: (deep * kb) / (ka + kb), bent: (deep * ka) / (ka + kb) });
  if (wa >= 1 || wb >= 1) { const lost = wa >= wb ? a : b; lost.cut = { m: lost === a ? ma : mb, by: lost === a ? b : a, t: 0 }; pair.on = false; return lost; }
  return null;
}
export const weakest = (k) => { let m = 0; for (const w of k.worn) if (w > m) m = w; return m; };

// A cut kite has nothing to pull against. It rocks from side to side and goes where the wind goes.
export function drift(k, dt) { const c = k.cut; c.t += dt; const e = 1 - Math.exp(-dt * 1.5), go = [Math.sin(c.t * 1.9 + k.roof[0]) * 2.6, -2.3 - Math.sin(c.t * 3.8) * 0.8, WIND * 0.55]; for (let i = 0; i < 3; i++) { k.v[i] += (go[i] - k.v[i]) * e; k.at[i] += k.v[i] * dt; } k.nose += Math.sin(c.t * 1.9) * dt * 1.6; }

// Someone on another roof. `skill` runs from 0, who freezes when the strings touch, to 1, who never lets the string rest.
export function rival(k, you, dt, rnd = Math.random) {
  const m = (k.mind ||= { t: 0, goal: null, mode: 'pull', brood: 2 + rnd() * 4 }); m.t -= dt; m.brood -= dt; const f = facing(k), hot = k.pair?.on;
  if (hot) { if (m.hot !== 1) { m.hot = 1; m.freeze = rnd() > k.skill; m.style = k.line > 58 && (k.pair.a === k ? k.pair.ma : k.pair.mb) > 20 ? 'pull' : 'loose'; } if (m.freeze) return 'hold'; if (m.style === 'pull' && k.line < SHORT + 2) return rnd() < k.skill ? (m.style = 'loose') : 'pull'; if (m.style === 'loose' && k.line > LONG - 2) m.style = 'pull'; return m.style; }
  m.hot = 0; const hunt = you && !you.cut && m.brood < 0 && k.brave; if (m.t <= 0 || !m.goal) { m.t = 1.2 + rnd() * 2.2; if (hunt) { const side = k.at[0] > you.at[0] ? -1 : 1; m.goal = [you.at[0] + side * (6 + rnd() * 9), you.at[1] + (rnd() - 0.4) * 12, 0]; if (rnd() < 0.25) m.brood = 3 + rnd() * 6; } else m.goal = [k.home + (rnd() - 0.5) * 34, k.roof[1] + 30 + rnd() * 26, 0]; }
  const d = sub(m.goal, k.at), aim = Math.atan2(dot(d, f.right), dot(d, f.up)), off = Math.abs(Math.atan2(Math.sin(aim - k.nose), Math.cos(aim - k.nose))), near = Math.hypot(d[0], d[1]) < 4;
  if (k.line < 44) m.rest = true; else if (k.line > 78) m.rest = false; if (m.rest) return 'loose'; if (near) { m.t = Math.min(m.t, 0.3); return k.line < 60 ? 'loose' : 'hold'; } if (m.mode === 'pull') { if (off > 0.75) m.mode = 'loose'; } else if (off < 0.28) m.mode = 'pull'; if (k.at[1] < k.roof[1] + 14 && Math.cos(k.nose) < 0.2) return 'loose'; return m.mode;
}
