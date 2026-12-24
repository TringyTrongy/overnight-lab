// A wheel of any shape, and the one road that keeps its axle level.
// A wheel is a list of N distances from the axle to the rim, evenly spaced round the full turn. Their mean is 1.

export const N = 360;
const TURN = 2 * Math.PI, wrap = (i) => ((i % N) + N) % N;

/** Read the wheel at any angle, in radians. */
export function reach(r, angle) { const u = (angle / TURN) * N, i = Math.floor(u), f = u - i; return r[wrap(i)] * (1 - f) + r[wrap(i + 1)] * f; }

/** Middle of a closed outline, by area. */
export function middle(points) {
  let a = 0, x = 0, y = 0;
  points.forEach(([x0, y0], i) => { const [x1, y1] = points[(i + 1) % points.length], c = x0 * y1 - x1 * y0; a += c; x += (x0 + x1) * c; y += (y0 + y1) * c; });
  if (Math.abs(a) < 1e-9) return points.reduce((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length], [0, 0]);
  return [x / (3 * a), y / (3 * a)];
}

/** Turn an outline into a wheel: from the axle, how far out is the rim in every direction? */
export function wheel(points, axle = middle(points)) {
  const r = new Array(N).fill(0);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TURN, dx = Math.cos(a), dy = Math.sin(a);
    points.forEach(([ax, ay], k) => {
      const [bx, by] = points[(k + 1) % points.length], ex = bx - ax, ey = by - ay, d = dx * ey - dy * ex; if (Math.abs(d) < 1e-12) return;
      const px = ax - axle[0], py = ay - axle[1], t = (px * ey - py * ex) / d, u = (px * dy - py * dx) / d;
      if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9) r[i] = Math.max(r[i], t);
    });
  }
  return level(r);
}

/** Fill gaps, keep the rim off the axle, and scale it so that the mean reach is 1. */
export function level(r) {
  const most = Math.max(...r); if (!(most > 0)) return new Array(N).fill(1);
  const s = r.map((v) => Math.max(v, most * 0.12)), mean = s.reduce((a, b) => a + b) / N;
  return s.map((v) => v / mean);
}

/** The road for one full turn. As the wheel turns by a little, it moves on by that much times its reach, and the road lies exactly its reach below the axle. */
export function road(r) {
  const x = [0], y = [-r[0]];
  for (let i = 1; i <= N; i++) { x.push(x[i - 1] + ((r[i - 1] + r[wrap(i)]) / 2) * (TURN / N)); y.push(-r[wrap(i)]); }
  return { x, y, long: x[N] };
}

/** How far the wheel has turned when the axle is at x, and the height of the road there. */
export function where(track, x) {
  const laps = Math.floor(x / track.long), rest = x - laps * track.long; let lo = 0, hi = N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track.x[m] <= rest) lo = m; else hi = m; }
  const f = (rest - track.x[lo]) / (track.x[hi] - track.x[lo]);
  return { turn: ((lo + f) / N + laps) * TURN, y: track.y[lo] + (track.y[hi] - track.y[lo]) * f };
}

/** Rim points with the wheel turned by `turn`, axle at 0,0. The point at that angle hangs straight down. */
export function rim(r, turn) { return r.map((v, i) => { const a = (i / N) * TURN - turn - Math.PI / 2; return [Math.cos(a) * v, Math.sin(a) * v]; }); }

/** Where, if anywhere, the wheel cuts into its own road: [how deep, how much of the lap]. */
export function bites(r, track = road(r)) {
  let deep = 0, count = 0; const steps = 60;
  for (let k = 0; k < steps; k++) {
    const x = (k / steps) * track.long, pts = rim(r, where(track, x).turn); let worst = 0;
    for (let i = 0; i < N; i += 3) { const d = where(track, x + pts[i][0]).y - pts[i][1]; if (d > worst) worst = d; }
    if (worst > 0.045) count++; deep = Math.max(deep, worst);
  }
  return { deep, share: count / steps };
}

/** On a flat road only the outermost points ever touch. Height of the axle, and how far along the touching point is. */
export function flat(r, turn) { let low = 0, at = 0; for (const [x, y] of rim(r, turn)) if (y < low) { low = y; at = x; } return { height: -low, at }; }

// ---------- ready-made wheels ----------
const polar = (f, n = 240) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TURN, v = f(a); return [Math.cos(a) * v, Math.sin(a) * v]; });
const many = (n, start = 0) => Array.from({ length: n }, (_, i) => [Math.cos(start + (i / n) * TURN), Math.sin(start + (i / n) * TURN)]);
export const SHAPES = {
  square: { name: 'Square', points: many(4, Math.PI / 4) },
  heart: { name: 'Heart', points: Array.from({ length: 200 }, (_, i) => { const t = (i / 200) * TURN; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; }), axle: [0, 0.5] },
  flower: { name: 'Flower', points: polar((a) => 1 + 0.2 * Math.cos(6 * a)) },
  egg: { name: 'Egg', points: polar((a) => 1 / (1 - 0.42 * Math.cos(a))), axle: [0, 0] },
  star: { name: 'Star', points: polar((a) => { const k = 5, w = TURN / k, d = Math.abs((((a + w / 4) % w) + w) % w - w / 2) / (w / 2); return 0.62 + 0.38 * d; }) },
  triangle: { name: 'Triangle', points: many(3, Math.PI / 2) },
};

// ---------- a wheel in a link ----------
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', PARTS = 120;
export function pack(r) { return Array.from({ length: PARTS }, (_, i) => { const v = Math.round(Math.max(0, Math.min(1, reach(r, (i / PARTS) * TURN) / 4)) * 4095); return DIGITS[v >> 6] + DIGITS[v & 63]; }).join(''); }
export function unpack(s) {
  if (!new RegExp(`^[\\w-]{${PARTS * 2}}$`).test(s)) return null;
  const v = Array.from({ length: PARTS }, (_, i) => ((DIGITS.indexOf(s[i * 2]) << 6) | DIGITS.indexOf(s[i * 2 + 1])) / 4095 * 4);
  return level(Array.from({ length: N }, (_, i) => { const u = (i / N) * PARTS, k = Math.floor(u), f = u - k; return v[k] * (1 - f) + v[(k + 1) % PARTS] * f; }));
}
