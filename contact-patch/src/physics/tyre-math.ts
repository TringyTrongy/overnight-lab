// Polynomial trig for the tyre curves. Faster than Math.*, and gives the same bits in every browser, which ghosts and replays rely on.
const HALF_PI = Math.PI / 2;
/** atan for x >= 0. Error below 2e-8. */
export function atanPos(x: number): number {
  const inv = x > 1, t = inv ? 1 / x : x, z = t * t;
  const p = t * (0.999999984242636 + z * (-0.333330667806922 + z * (0.19992483578492745 + z * (-0.14202570511564175 + z * (0.10636754097504904 + z * (-0.0749544544196657 + z * (0.0425876074494987 + z * (-0.01600503049401203 + z * 0.0028340642966948404))))))));
  return inv ? HALF_PI - p : p;
}
/** sin for x in [-0.04, pi + 0.04]. Error below 1e-9. */
export function sinHump(x: number): number {
  const z = (x - HALF_PI) * (x - HALF_PI);
  return 0.9999999996994037 + z * (-0.49999999166498793 + z * (0.041666629197799336 + z * (-0.0013888272333043303 + z * (0.000024755645114090066 - z * 2.5972307808897726e-7))));
}
