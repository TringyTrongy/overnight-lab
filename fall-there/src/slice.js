// Geometry of the slice through two places and the centre of the Earth, and of
// looking at it. Slice directions: across (from the first place to the second),
// up (through the middle of the trip) and out (towards whoever is looking).
import { R } from './earth.js';

const D = Math.PI / 180;
export const point = ([la, lo]) => [Math.cos(la * D) * Math.cos(lo * D), Math.cos(la * D) * Math.sin(lo * D), Math.sin(la * D)];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

export function slice(from, to) {
  const a = point(from), b = point(to), spread = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  let up = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  if (Math.hypot(...up) < 1e-4) up = cross(a, Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]); // the far side: any way round will do
  up = unit(up);
  let across = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  if (Math.hypot(...across) < 1e-9) across = cross(up, [0, 0, 1]);
  const lean = dot(across, up);
  across = unit(across.map((v, i) => v - lean * up[i]));
  const out = cross(across, up);
  return { across, up, out, spread, axis: [across[2], up[2], out[2]] };
}

/** A camera looking at the slice, turned by yaw and raised by tilt. */
export function look({ yaw, tilt, x, y, scale }) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
  return { x, y, scale, right: [cy, 0, -sy], top: [-sy * st, ct, -cy * st], eye: [sy * ct, st, cy * ct] };
}

/** Where a point of the slice lands on the screen. z is out of the slice. */
export const project = (cam, w, h, x, y, z = 0) => [
  w / 2 + (x * cam.right[0] + y * cam.right[1] + z * cam.right[2] - cam.x) * cam.scale,
  h / 2 - (x * cam.top[0] + y * cam.top[1] + z * cam.top[2] - cam.y) * cam.scale,
];
export { R };
