// The Earth's insides, from the Preliminary Reference Earth Model (Dziewonski
// and Anderson, 1981): density against depth, worked out from earthquakes.
// Kilometres and seconds throughout.

export const R = 6371;
const G = 6.6743e-20; // km^3 / (kg s^2)

// [outer radius, a, b, c, d]: density in g/cm^3 is a + b x + c x^2 + d x^3, x = r / R
const SHELLS = [
  [1221.5, 13.0885, 0, -8.8381, 0],
  [3480, 12.5815, -1.2638, -3.6426, -5.5281],
  [5701, 7.9565, -6.4761, 5.5283, -3.0807],
  [5771, 5.3197, -1.4836, 0, 0],
  [5971, 11.2494, -8.0298, 0, 0],
  [6151, 7.1089, -3.8045, 0, 0],
  [6346.6, 2.691, 0.6924, 0, 0],
  [6356, 2.9, 0, 0, 0],
  [6368, 2.6, 0, 0, 0],
  [R, 1.02, 0, 0, 0], // the model's average ocean
];
export const LAYERS = [
  { name: 'Crust', from: 6346.6, to: R },
  { name: 'Upper mantle', from: 5701, to: 6346.6 },
  { name: 'Lower mantle', from: 3480, to: 5701 },
  { name: 'Outer core', from: 1221.5, to: 3480 },
  { name: 'Inner core', from: 0, to: 1221.5 },
];
export const layerAt = (r) => LAYERS.find((l) => r >= l.from) ?? LAYERS.at(-1);

export function density(r) {
  const x = r / R, s = SHELLS.find((q) => r <= q[0]) ?? SHELLS.at(-1);
  return s[1] + x * (s[2] + x * (s[3] + x * s[4]));
}

// gravity at every kilometre and the energy of falling to it, tabulated once
const N = 6371, grav = new Float64Array(N + 1), drop = new Float64Array(N + 1);
{
  let mass = 0;
  const f = (r) => 4 * Math.PI * r * r * density(r) * 1e12; // kg per km of radius
  for (let i = 1; i <= N; i++) {
    // Simpson, stepping just inside each side so that jumps in density stay sharp
    const a = i - 1 + 1e-6, b = i - 1e-6;
    mass += (f(a) + 4 * f(i - 0.5) + f(b)) / 6;
    grav[i] = (G * mass) / (i * i);
  }
  for (let i = N - 1; i >= 0; i--) drop[i] = drop[i + 1] + (grav[i] + grav[i + 1]) / 2;
}
const look = (t, r) => { const c = Math.min(N, Math.max(0, r)), i = Math.min(N - 1, Math.floor(c)); return t[i] + (t[i + 1] - t[i]) * (c - i); };

/** Pull towards the centre, km/s^2. */
export const gravity = (r) => look(grav, r);
/** Speed after falling from rest at the surface to radius r, without friction. */
export function speed(r) {
  if (r >= R) return 0;
  // right under the surface a straight line in the table is too coarse
  const e = R - r < 1 ? grav[N] * (R - r) : look(drop, r);
  return Math.sqrt(2 * e);
}

/** Rough temperature at a depth, in Celsius. Known well near the surface, to a few hundred degrees below. */
const HEAT = [[0, 15], [35, 600], [100, 1300], [410, 1500], [660, 1650], [2000, 2250], [2700, 2700], [2891, 3700], [4000, 4500], [5150, 5300], [6371, 5500]];
export function heat(depth) {
  const i = Math.max(1, HEAT.findIndex((h) => h[0] >= depth));
  const [a, b] = [HEAT[i - 1], HEAT[i]];
  return a[1] + ((b[1] - a[1]) * (depth - a[0])) / (b[0] - a[0]);
}
