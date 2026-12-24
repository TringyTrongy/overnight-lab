// A cart whose wheels are geared to its propeller, in a steady wind from behind.
// Forward is the way the wind blows. Metres, seconds, kilograms.

export const CART = {
  mass: 295,        // 650 lb, with the pilot
  drag: 0.557,      // 0.3 x 20 sq ft, body only
  roll: 0.006,      // rolling resistance
  radius: 2.667,    // a 17.5 ft propeller
  hub: 0.35,
  blades: 2,
  chord: 0.36,
  spin: 1.2,        // turns of the propeller, in radians, for each metre of road
  loss: 0.155,      // of the power lost between wheels and propeller
  air: 1.1,         // El Mirage is 860 m up
};

/** Lift and drag of a thin blade at any angle to the air, in radians. */
export function blade(angle) {
  const s = Math.sin(angle), c = Math.cos(angle), a = Math.atan2(s, Math.abs(c)), near = Math.abs(a);
  // like a wing up to about 14 degrees, like a plate held across the wind beyond that
  const k = 1 / (1 + Math.exp((near - 0.25) * 28));
  const plate = 1.9 * s * c, wing = 5.7 * a * Math.sign(c || 1);
  return { lift: k * wing + (1 - k) * plate, drag: k * (0.011 + 0.9 * a * a * a * a + 0.012 * Math.abs(a)) + (1 - k) * 1.9 * s * s };
}

/** Thrust of a ring of air sped up by v, over half its density times its area. Glauert and Buhl where simple theory fails. */
function ring(u, v) {
  if (u > 0 || (u === 0 && v < 0)) return -ring(-u, -v);
  const w = -u;
  if (v <= 0) return 4 * v * (w - v);
  if (v < 0.4 * w) return 4 * v * (w - v);
  return Math.max((8 / 9) * w * w - (4 / 9) * w * v + (14 / 9) * v * v, 4 * v * (v - w));
}

const RINGS = 9;
/**
 * What the propeller does at road speed V in wind W with the lever at G.
 * G is how far the propeller would screw itself through still air for each metre of road.
 */
export function prop(V, W, G, cart = CART) {
  const { radius: R, hub, blades, chord, spin, air } = cart, dr = (R - hub) / RINGS, u = V - W, turn = spin * V;
  let thrust = 0, torque = 0, wake = 0;
  for (let i = 0; i < RINGS; i++) {
    const r = hub + (i + 0.5) * dr, pitch = Math.atan(G / (spin * r)), t = turn * r, solid = (blades * chord) / (2 * Math.PI * r);
    const f = (v) => {
      const a = u + v, speed = Math.hypot(a, t), way = Math.atan2(a, t), b = blade(pitch - way);
      return { speed, push: b.lift * Math.cos(way) - b.drag * Math.sin(way), hold: b.lift * Math.sin(way) + b.drag * Math.cos(way) };
    };
    let lo = -2 * (Math.abs(u) + Math.abs(t)) - 1, hi = -lo;
    for (let k = 0; k < 34; k++) {
      const v = (lo + hi) / 2, b = f(v);
      if (solid * b.speed * b.speed * b.push > ring(u, v)) lo = v; else hi = v;
    }
    const v = (lo + hi) / 2, b = f(v), q = 0.5 * air * b.speed * b.speed * blades * chord * dr;
    thrust += q * b.push; torque += q * b.hold * r; wake += v * r;
  }
  return { thrust, torque, wake: (2 * wake * dr) / (R * R) };
}

/** Every push on the cart, in newtons, forward positive. */
export function forces(V, W, G, cart = CART) {
  const p = prop(V, W, G, cart), u = V - W, back = p.torque * cart.spin, keep = 1 - cart.loss;
  // the chain loses a little whichever way the power goes
  const wheels = -(back * V > 0 ? back / keep : back * keep);
  const body = -0.5 * cart.air * cart.drag * u * Math.abs(u), roll = cart.roll * cart.mass * 9.81;
  return { ...p, wheels, body, roll, net: p.thrust + wheels + body };
}

/** One step of time. Rolling resistance can hold a cart still but never push it. */
export function step(V, W, G, dt, cart = CART) {
  const f = forces(V, W, G, cart), grip = f.roll;
  if (V === 0 && Math.abs(f.net) <= grip) return 0;
  const way = V === 0 ? Math.sign(f.net) : Math.sign(V), next = V + ((f.net - way * grip) / cart.mass) * dt;
  return next * way < 0 ? 0 : next;
}

/** The speed it settles at from a standstill. */
export function settle(W, G, cart = CART) {
  let V = 0;
  for (let i = 0; i < 4000; i++) { const n = step(V, W, G, 0.25, cart); if (i > 40 && Math.abs(n - V) < 1e-5) break; V = n; }
  return V;
}
