// Two tunnels between the same two places: a straight one, and the quickest one
// there can be. Both are drawn in the slice through the two places and the
// centre of the Earth, as [angle from the middle of the trip, radius].
import { R, speed, gravity } from './earth.js';

const STEPS = 480;

/** Pack a half path (from the lowest point up to the surface) into a whole trip. */
function whole(half) {
  // half: [{ t, a, r }], t and a counted from the lowest point
  const T = half.at(-1).t, path = [];
  for (let i = half.length - 1; i > 0; i--) path.push({ t: T - half[i].t, a: -half[i].a, r: half[i].r });
  for (const p of half) path.push({ t: T + p.t, a: p.a, r: p.r });
  let length = 0;
  path.forEach((p, i) => {
    p.x = p.r * Math.sin(p.a); p.y = p.r * Math.cos(p.a);
    if (i) length += Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y);
    p.s = length; p.v = speed(p.r);
  });
  return { path, time: 2 * T, length, deepest: R - half[0].r, top: speed(half[0].r) };
}

/** Straight there. spread is the angle between the places, seen from the centre. */
export function straight(spread) {
  const h = spread / 2, low = R * Math.cos(h), side = R * Math.sin(h);
  const half = [{ t: 0, a: 0, r: low }];
  let t = 0;
  // x = side * sin(q): even steps in q crowd together at the surface, where it's slowest
  const n = STEPS * 4;
  for (let i = 1; i <= n; i++) {
    const q = ((i - 0.5) / n) * (Math.PI / 2), x = side * Math.sin(q);
    t += (side * Math.cos(q) * (Math.PI / 2 / n)) / speed(Math.hypot(x, low));
    if (i % 4 === 0) { const e = side * Math.sin((i / n) * (Math.PI / 2)); half.push({ t, a: Math.atan2(e, low), r: i === n ? R : Math.hypot(e, low) }); }
  }
  return whole(half);
}

/**
 * The quickest path obeys Snell's law, like light through glass that gets
 * faster with depth: r sin(tilt) / v stays the same all the way down.
 * That number is fixed by the lowest point, where the path runs level.
 */
function dive(low, keep) {
  const p = low / speed(low), half = keep ? [{ t: 0, a: 0, r: low }] : null;
  let t = 0, a = 0;
  const n = keep ? STEPS * 4 : 700;
  for (let i = 1; i <= n; i++) {
    // r = low + (R - low) sin^2(q) takes the sting out of both ends
    const q = ((i - 0.5) / n) * (Math.PI / 2), r = low + (R - low) * Math.sin(q) ** 2;
    const dr = (R - low) * 2 * Math.sin(q) * Math.cos(q) * (Math.PI / 2 / n), v = speed(r);
    const root = Math.sqrt(Math.max(1e-18, r * r - p * p * v * v));
    t += (r / (v * root)) * dr;
    a += ((p * v) / (r * root)) * dr;
    if (keep && i % 4 === 0) half.push({ t, a, r: i === n ? R : low + (R - low) * Math.sin(((i / n) * Math.PI) / 2) ** 2 });
  }
  return { t, a, half };
}

export function quickest(spread) {
  const h = spread / 2;
  if (Math.PI / 2 - h < 0.004) return straight(Math.PI); // the far side: straight through the middle
  let shallow = R - 0.001, deep = 0.5;
  for (let i = 0; i < 60; i++) {
    const mid = (shallow + deep) / 2;
    if (dive(mid).a < h) shallow = mid; else deep = mid;
  }
  const { half } = dive((shallow + deep) / 2, true), k = h / half.at(-1).a;
  for (const q of half) q.a *= k; // take up the last rounding
  return whole(half);
}

/** Where a car is after some seconds. */
export function at(trip, time) {
  const { path } = trip, t = Math.min(trip.time, Math.max(0, time));
  let lo = 0, hi = path.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path[m].t <= t) lo = m; else hi = m; }
  const a = path[lo], b = path[hi], f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
  const mix = (k) => a[k] + (b[k] - a[k]) * f;
  const x = mix('x'), y = mix('y'), r = Math.min(R, Math.hypot(x, y));
  return { x, y, r, s: mix('s'), v: speed(r), depth: R - r, dx: b.x - a.x, dy: b.y - a.y, i: lo, f };
}

const SPIN = 7.2921e-5; // turns of the Earth, radians per second

/**
 * What you'd weigh inside, against normal: the push of the seat, which has to
 * bend your path and hold you up. axis is the Earth's axis in the slice's own
 * directions [across, up, out of the slice].
 */
export function weight(trip, time, axis = [0, 0, 0]) {
  const p = at(trip, time), d = 4;
  const a = at(trip, time - d), b = at(trip, time + d);
  const l = Math.hypot(p.dx, p.dy) || 1, tx = p.dx / l, ty = p.dy / l; // which way it's going
  // the bend of the path from three points on it
  const x1 = p.x - a.x, y1 = p.y - a.y, x2 = b.x - p.x, y2 = b.y - p.y, n1 = Math.hypot(x1, y1), n2 = Math.hypot(x2, y2);
  let bend = 0;
  if (n1 > 1e-6 && n2 > 1e-6) bend = Math.asin(Math.max(-1, Math.min(1, (x1 * y2 - y1 * x2) / (n1 * n2)))) / ((n1 + n2) / 2);
  const g = gravity(p.r), pull = [(-p.x / (p.r || 1)) * g, (-p.y / (p.r || 1)) * g];
  const nx = -ty, ny = tx; // left of travel, in the slice
  // seat push across the track = v^2 bend - gravity's share + what the turning Earth adds
  const [ax, ay, az] = axis, v = p.v, cx = 2 * SPIN * (0 - az * ty) * v, cy = 2 * SPIN * (az * tx - 0) * v, cz = 2 * SPIN * (ax * ty - ay * tx) * v;
  const inSlice = v * v * bend - (pull[0] * nx + pull[1] * ny) + (cx * nx + cy * ny);
  return { total: Math.hypot(inSlice, cz) / gravity(R), sideways: Math.abs(cz) / gravity(R) };
}
