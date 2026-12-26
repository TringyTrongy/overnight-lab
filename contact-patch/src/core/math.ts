// Small allocation-free maths used by physics, track and AI. Rendering uses three.js instead.
// World axes: X east, Y up, Z south (right-handed, same as three.js). Metres, seconds, radians, newtons.
export interface V3 { x: number; y: number; z: number }
/** Unit quaternion rotating BODY axes (X forward, Y up, Z right) into WORLD axes. */
export interface Quat { x: number; y: number; z: number; w: number }

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const G = 9.80665;

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const quat = (x = 0, y = 0, z = 0, w = 1): Quat => ({ x, y, z, w });
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Frame-rate independent approach: moves `a` toward `b` with time constant `tau` seconds. */
export const damp = (a: number, b: number, tau: number, dt: number) => (tau <= 0 ? b : b + (a - b) * Math.exp(-dt / tau));
/** Positive modulo. */
export const mod = (a: number, n: number) => ((a % n) + n) % n;
/** Wraps an angle to (-pi, pi]. */
export const wrapAngle = (a: number) => { a = mod(a + Math.PI, TAU) - Math.PI; return a === -Math.PI ? Math.PI : a; };
/** Signed shortest distance from a to b on a loop of length L, in (-L/2, L/2]. */
export const loopDelta = (a: number, b: number, L: number) => { let d = mod(b - a, L); if (d > L / 2) d -= L; return d; };

export const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
export function cross(a: V3, b: V3, o: V3): V3 {
  const x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x;
  o.x = x; o.y = y; o.z = z; return o;
}
export const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
export const set3 = (o: V3, x: number, y: number, z: number): V3 => { o.x = x; o.y = y; o.z = z; return o; };
export const copy3 = (o: V3, a: V3): V3 => { o.x = a.x; o.y = a.y; o.z = a.z; return o; };
export const addScaled = (o: V3, a: V3, s: number): V3 => { o.x += a.x * s; o.y += a.y * s; o.z += a.z * s; return o; };
export function normalize(o: V3): V3 { const l = len(o) || 1; o.x /= l; o.y /= l; o.z /= l; return o; }

/** o = q * v (body to world). o may alias v. */
export function rotate(q: Quat, v: V3, o: V3): V3 {
  const { x, y, z, w } = q, vx = v.x, vy = v.y, vz = v.z;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  o.x = vx + w * tx + y * tz - z * ty; o.y = vy + w * ty + z * tx - x * tz; o.z = vz + w * tz + x * ty - y * tx;
  return o;
}
/** o = q^-1 * v (world to body). o may alias v. */
export function unrotate(q: Quat, v: V3, o: V3): V3 {
  const x = -q.x, y = -q.y, z = -q.z, w = q.w, vx = v.x, vy = v.y, vz = v.z;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  o.x = vx + w * tx + y * tz - z * ty; o.y = vy + w * ty + z * tx - x * tz; o.z = vz + w * tz + x * ty - y * tx;
  return o;
}
/** Integrates q by world-frame angular velocity w over dt and renormalises. */
export function integrateQuat(q: Quat, w: V3, dt: number): Quat {
  const hx = w.x * dt * 0.5, hy = w.y * dt * 0.5, hz = w.z * dt * 0.5;
  const { x, y, z, w: qw } = q;
  q.x += hx * qw + hy * z - hz * y; q.y += hy * qw + hz * x - hx * z; q.z += hz * qw + hx * y - hy * x; q.w += -hx * x - hy * y - hz * z;
  const l = Math.hypot(q.x, q.y, q.z, q.w); q.x /= l; q.y /= l; q.z /= l; q.w /= l;
  return q;
}
/** Builds the body-to-world quaternion from a forward and an up vector (both roughly orthogonal). */
export function quatFromForwardUp(fx: number, fy: number, fz: number, ux: number, uy: number, uz: number, o: Quat): Quat {
  let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
  const d = fx * ux + fy * uy + fz * uz; ux -= d * fx; uy -= d * fy; uz -= d * fz; l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
  const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux; // right = forward x up
  const m00 = fx, m10 = fy, m20 = fz, m01 = ux, m11 = uy, m21 = uz, m02 = rx, m12 = ry, m22 = rz, t = m00 + m11 + m22;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); o.w = 0.25 / s; o.x = (m21 - m12) * s; o.y = (m02 - m20) * s; o.z = (m10 - m01) * s; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); o.w = (m21 - m12) / s; o.x = 0.25 * s; o.y = (m01 + m10) / s; o.z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); o.w = (m02 - m20) / s; o.x = (m01 + m10) / s; o.y = 0.25 * s; o.z = (m12 + m21) / s; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); o.w = (m10 - m01) / s; o.x = (m02 + m20) / s; o.y = (m12 + m21) / s; o.z = 0.25 * s; }
  return o;
}
export function slerp(a: Quat, b: Quat, t: number, o: Quat): Quat {
  let d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w; const sg = d < 0 ? -1 : 1; d *= sg;
  let s0 = 1 - t, s1 = t;
  if (d < 0.9995) { const th = Math.acos(d), sn = Math.sin(th); s0 = Math.sin((1 - t) * th) / sn; s1 = Math.sin(t * th) / sn; }
  s1 *= sg;
  const x = a.x * s0 + b.x * s1, y = a.y * s0 + b.y * s1, z = a.z * s0 + b.z * s1, w = a.w * s0 + b.w * s1, l = Math.hypot(x, y, z, w);
  o.x = x / l; o.y = y / l; o.z = z / l; o.w = w / l; return o;
}

/** Piecewise-linear table lookup. xs ascending. Clamps at the ends. */
export function lookup(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  const n = xs.length; if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  return ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / (xs[hi] - xs[lo]);
}
