// One train door, some people who want out, and some who want in. Metres and seconds.
// Everyone is a circle that wants to walk somewhere, keeps a little space, and gets stuck when it's squeezed: the social force model, with rubbing.
export const DOOR = 1.3, WALL = 0.16, DEEP = 2.9, LONG = 9, PACE = 0.95;
export const dice = (n) => () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
// Every browser rounds exp and hypot a little differently, and a crowd amplifies that. These two come out the same everywhere.
const exp = (x) => { let y = 1 + x / 256; if (y < 0) return 0; for (let i = 0; i < 8; i++) y *= y; return y; }, hyp = (x, y) => Math.sqrt(x * x + y * y);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// y goes from the platform (below 0) into the train (above 0). push says how many of those getting on won't wait.
// you: 'push' or 'wait' makes one of the people getting on you, and push then counts everyone else who won't wait.
export function crowd({ off = 26, on = 34, push = 0, seed = 1, you = null } = {}) {
  const rnd = dice(seed * 7919 + 13); for (let i = 0; i < 5; i++) rnd(); const all = [], free = (x, y, r) => all.every((p) => hyp(p.x - x, p.y - y) > p.r + r + 0.03), add = (kind, spot, o = {}) => { const r = 0.2 + rnd() * 0.035; for (let k = 0; k < 400; k++) { const [x, y] = spot(k / 400); if (free(x, y, r)) { const p = { id: all.length, kind, x, y, vx: 0, vy: 0, r, pace: PACE * (0.85 + rnd() * 0.3), look: rnd(), slim: 1, stuck: 0, go: 0, got: null, in: kind === 'off', ...o }; all.push(p); return p; } } return null; };
  for (let i = 0; i < off; i++) add('off', (k) => { const a = (rnd() * 2 - 1) * (0.9 + k * 2.6 + i * 0.05), b = 0.45 + rnd() * (DEEP - 0.9); return [a, b]; });
  // Those who can wait leave the doorway clear and stand to the sides. Those who can't stand right in front.
  for (let i = 0; i < push; i++) add('on', (k) => [(rnd() * 2 - 1) * (0.5 + k * 1.4 + i * 0.03), -0.5 - rnd() * (0.3 + i * 0.05 + k * 1.5)], { push: true });
  const me = you ? add('on', you === 'push' ? (k) => [(rnd() * 2 - 1) * (0.1 + k * 1.7), -0.52 - k * 3 * rnd()] : (k) => [-0.98 - k * 3 * rnd(), -1.55 - k * 2], { push: you === 'push', you: true }) : null;
  for (let i = 0; i < on - push - (you ? 1 : 0); i++) { const side = i % 2 ? 1 : -1; add('on', (k) => [side * (1.05 + rnd() * (0.5 + i * 0.06 + k * 2)), -0.42 - rnd() * (0.4 + i * 0.045 + k)], { push: false }); }
  const seats = []; for (let i = 0; i < 80; i++) seats.push([(rnd() * 2 - 1) * (LONG / 2 - 0.5), 0.5 + rnd() * (DEEP - 1)]); return { t: 0, me, all, rnd, seats, off, on, push, open: false, offAt: null, end: null, flow: [], jam: 0 };
}
const left = (s) => s.all.reduce((n, p) => n + (p.kind === 'off' && p.y > -0.35 ? 1 : 0), 0);
export function step(s, dt = 1 / 60) {
  s.t += dt; const L = s.all, waiting = left(s), near = L.filter((p) => p.kind === 'off' && p.y > -1.1 && p.y < 1.6 && Math.abs(p.x) < 1.6).length; s.clear = waiting === 0 || (waiting <= 2 && near === 0);
  for (const p of L) {
    if (p.gone) continue; let tx = p.x, ty = p.y, v = p.pace; const half = DOOR / 2 - p.r - 0.04;
    if (!s.open) { v = 0; } else if (p.kind === 'off') { if (p.y > 0.12) { tx = clamp(p.x * 0.6, -half, half); ty = Math.abs(p.x) > half + 0.05 && p.y < 0.9 ? 0.42 : -0.3; } else { p.way ??= (p.x > 0 ? 1 : -1) * (p.look < 0.5 ? 0.35 : 0.9); tx = p.x + p.way; ty = p.y - 1; } }
    else if (p.y > 0.35) { p.seat ??= s.seats[p.id % s.seats.length]; tx = p.seat[0]; ty = p.seat[1]; const d = hyp(tx - p.x, ty - p.y); v = Math.min(v, d * 1.6); p.in = true; } else if (p.push || s.clear) { tx = clamp(p.x, -half, half); ty = Math.abs(p.x) < half + 0.12 || p.y < -0.9 ? 0.7 : -0.42; } else v = 0;
    if (Math.abs(p.y) < 0.3) v *= 0.7; const d = hyp(tx - p.x, ty - p.y) || 1; let ax = ((v * (tx - p.x)) / d - p.vx) / 0.35, ay = ((v * (ty - p.y)) / d - p.vy) / 0.35, squeeze = 0;
    for (const o of L) { if (o === p || o.gone) continue; const dx = p.x - o.x, dy = p.y - o.y; if (Math.abs(dx) > 1 || Math.abs(dy) > 1) continue; const r = hyp(dx, dy) || 1e-3, nx = dx / r, ny = dy / r, over = p.r * p.slim + o.r * o.slim - r; let f = 2.6 * exp(over / 0.09); if (over > 0) { f += over * 900; const slip = (o.vx - p.vx) * -ny + (o.vy - p.vy) * nx, rub = clamp(over * 2400, 0, 14) * slip; ax += -ny * rub; ay += nx * rub; squeeze += over; } ax += nx * Math.min(f, 60); ay += ny * Math.min(f, 60); }
    // The side of the train, with a hole in it, and the far wall.
    const wall = (dx, dy, r) => { const over = p.r * p.slim - r; if (over > -0.12) { const f = 1.6 * exp(over / 0.06) + Math.max(0, over) * 1100; ax += (dx / (r || 1e-3)) * Math.min(f, 70); ay += (dy / (r || 1e-3)) * Math.min(f, 70); if (over > 0) { const tx2 = -dy / (r || 1e-3), ty2 = dx / (r || 1e-3), slip = p.vx * tx2 + p.vy * ty2; ax -= tx2 * slip * Math.min(12, over * 1800); ay -= ty2 * slip * Math.min(12, over * 1800); squeeze += over; } } };
    for (const side of s.open ? [-1, 1] : [0]) { const wx = side ? (side < 0 ? Math.min(p.x, -DOOR / 2) : Math.max(p.x, DOOR / 2)) : p.x, wy = clamp(p.y, -WALL / 2, WALL / 2), dx = p.x - wx, dy = p.y - wy; wall(dx, dy, hyp(dx, dy)); } if (p.in || p.y > 0.2) { wall(0, -1, DEEP - p.y); }
    if (p.y > 0.2) { wall(1, 0, p.x + LONG / 2); wall(-1, 0, LONG / 2 - p.x); }
    if (p.stuck > 1.5) { ax += (s.rnd() - 0.5) * 16; ay += (s.rnd() - 0.5) * 16; } p.want = p.got === null ? v : 0; p.go += ((p.vx * (tx - p.x) + p.vy * (ty - p.y)) / d - p.go) * dt * 1.5; p.ax = ax; p.ay = ay; p.tight = squeeze;
  }
  for (const p of L) { if (p.gone) continue; p.vx += p.ax * dt; p.vy += p.ay * dt; const v = hyp(p.vx, p.vy), top = p.pace * 1.35; if (v > top) { p.vx *= top / v; p.vy *= top / v; } const was = p.y; p.x += p.vx * dt; p.y += p.vy * dt; if ((was > 0) !== (p.y > 0)) s.flow.push([s.t, p.kind]); if (p.got === null && (p.kind === 'off' ? p.y < -0.35 : p.y > 0.35)) p.got = s.t;
    // Wedged for a while, people turn sideways and squeeze by.
    p.stuck = s.open && p.want > 0 && p.go < 0.07 && Math.abs(p.y) < 2 ? p.stuck + dt : Math.max(0, p.stuck - dt * 2); p.slim += (clamp(1 - (p.stuck - 2) * 0.12, 0.72, 1) - p.slim) * dt * 2; if (p.kind === 'off' && p.y < -5.5) p.gone = true; }
  if (s.open && s.offAt === null && left(s) === 0) s.offAt = s.t; if (s.open && s.end === null && s.offAt !== null && L.every((p) => p.got !== null)) s.end = s.t; return s;
}
export function run(o, max = 240) { const s = crowd(o); s.open = true; while (s.end === null && s.t < max) step(s); return s; }
// Average seconds to get in, over thirty different trains for each number of people pushing. The tests work some of these out again.
export const WAITS = [[0, 0, 19.8, 19.8], [1, 15.3, 23.3, 23], [2, 16.8, 26.2, 25.7], [4, 19.5, 32, 30.5], [6, 22.6, 36.8, 34.3], [8, 26, 41.9, 38.2], [10, 29, 47.2, 41.9], [12, 34, 54.9, 47.5], [16, 41, 65, 53.7], [20, 47.7, 72.8, 58], [24, 57.2, 86, 65.7], [31, 55, 94.9, 58.5], [34, 50.2, 0, 50.2]].map(([n, push, wait, all]) => ({ n, push, wait, all }));
