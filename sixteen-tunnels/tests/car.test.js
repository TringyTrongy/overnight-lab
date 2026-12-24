import test from 'node:test';
import assert from 'node:assert/strict';
import { shape, cover, CARGO, HIGH, LOW, LENGTH, START } from '../src/sim/car.js';
import { random } from '../src/sim/evolve.js';

test('every possible body covers the motor, the people and the luggage', () => {
  const rand = random(4);
  for (let k = 0; k < 400; k++) {
    const body = shape(LOW.map((l, i) => l - 0.2 + rand() * (HIGH[i] - l + 0.4))); // also asks for more than allowed
    for (const [a, b, h, name] of CARGO) for (let x = a; x <= b; x += 0.05) {
      assert.ok(body.roof(x) >= h, `${name} sticks out at ${x.toFixed(2)}`);
      assert.ok(body.floor(x) <= 0.5, `${name} hangs out at ${x.toFixed(2)}`);
    }
    for (let x = 0; x <= LENGTH; x += 0.05) assert.ok(body.roof(x) >= body.floor(x) + 0.099 && body.roof(x) >= cover(x) - 1e-9);
  }
});

test('the brick has a flat roof', () => {
  const body = shape(START.brick);
  for (let x = 0; x <= LENGTH; x += 0.02) assert.ok(Math.abs(body.roof(x) - 1.5) < 1e-6);
});
