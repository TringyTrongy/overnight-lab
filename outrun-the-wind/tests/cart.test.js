import test from 'node:test';
import assert from 'node:assert/strict';
import { CART, blade, forces, prop, step } from '../src/cart.js';

const W = 4.475; // 10 miles an hour
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, wanted ${b}`);

/** Drive with the best lever setting at every moment. */
function race(wind = W, cart = CART) {
  let V = 0, x = 0, t = 0, top = 0, G = 0;
  const passed = { speed: null, balloon: null };
  while (x < 2000 && t < 1200) {
    if (Math.round(t * 10) % 10 === 0) { let most = -1e9; for (let g = 0; g <= 1.3; g += 0.02) { const n = forces(V, wind, g, cart).net; if (n > most) { most = n; G = g; } } }
    V = step(V, wind, G, 0.1, cart); x += V * 0.1; t += 0.1; top = Math.max(top, V);
    if (passed.speed === null && V > wind) passed.speed = t;
    if (passed.balloon === null && t > 1 && x > wind * t) passed.balloon = t;
  }
  return { t, x, top, passed, lead: x - wind * t };
}

test('a perfect run starts from rest, passes the wind, then the balloon, and tops out at the record', () => {
  const r = race();
  assert.ok(r.passed.speed && r.passed.balloon > r.passed.speed);
  near(r.top / W, 2.77, 0.06, 'times the wind'); // Blackbird: 27.665 mph in 10.01 mph
  assert.ok(r.lead > 450 && r.lead < 600, `lead ${r.lead}`);
});

test('above the speed of the wind, the wheels turn the propeller and not the other way round', () => {
  for (const k of [1.2, 1.8, 2.5]) { const f = forces(k * W, W, 1); assert.ok(f.torque > 0 && f.wheels < 0 && f.thrust > -f.wheels, `at ${k}`); }
});

test('no wind, no ride: in still air it always slows down', () => {
  for (let v = 0.5; v < 15; v += 0.5) for (let g = 0; g <= 1.3; g += 0.1) { const f = forces(v, 0, g); assert.ok(f.net - f.roll < 0, `${v} m/s at ${g}`); }
});

test('the energy adds up: the wind gives exactly what the losses take', () => {
  // At a steady speed, seen from the ground, the wind's push times the wind's speed is all the power there is.
  const G = 1; let V = 2 * W; for (let i = 0; i < 6000; i++) V = step(V, W, G, 0.1);
  const f = forces(V, W, G), u = V - W, torquePower = f.torque * CART.spin * V;
  const wind = (f.thrust + f.body) * W;
  const lost = { road: f.roll * V, chain: -f.wheels * V - torquePower, blades: torquePower - f.thrust * u, body: -f.body * u };
  for (const [k, v] of Object.entries(lost)) assert.ok(v > 0, `${k} should lose power, not make it: ${v}`);
  near(Object.values(lost).reduce((a, b) => a + b), wind, wind * 0.002, 'power');
});

test('the air behind the propeller is slower than the wind, seen from the ground', () => {
  const p = prop(2.5 * W, W, 1.05); assert.ok(p.wake > 0 && p.wake < W, `wake ${p.wake}`);
});

test('a hovering propeller matches the textbook: thrust = 2 x density x area x speed squared', () => {
  // At exactly the speed of the wind there is no air to fly through, so the propeller works as a fan.
  const p = prop(W, W, 0.5), area = Math.PI * (CART.radius ** 2 - CART.hub ** 2);
  near(p.thrust / (2 * CART.air * area * p.wake ** 2), 1.05, 0.1, 'ratio'); // a little over 1, as the flow isn't even
});

test('blades lift like wings when shallow and like plates when broadside', () => {
  near(blade(0.1).lift, 0.57, 0.03, 'lift'); assert.ok(blade(0.1).lift / blade(0.1).drag > 35);
  near(blade(Math.PI / 2).drag, 1.9, 0.01, 'broadside drag'); near(blade(Math.PI / 2).lift, 0, 0.01, 'broadside lift');
});

test('rolling resistance can stop the cart but never push it', () => {
  assert.equal(step(0, 0.5, 0.5, 0.1), 0); assert.equal(step(0.0001, 0, 0.5, 0.1), 0);
});
