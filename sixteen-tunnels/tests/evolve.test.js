import test from 'node:test';
import assert from 'node:assert/strict';
import { Breeder, eigen, random } from '../src/sim/evolve.js';
import { START, LOW, HIGH } from '../src/sim/car.js';

test('eigen takes a symmetric matrix apart and puts it back together', () => {
  const rand = random(2), n = 10;
  const M = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) M[i][j] = M[j][i] = rand() - 0.5;
  const { values, vectors: V } = eigen(M);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += V[i][k] * values[k] * V[j][k];
    assert.ok(Math.abs(s - M[i][j]) < 1e-9);
  }
});

test('the breeder finds a known best design from rankings alone', () => {
  const target = LOW.map((l, i) => l + (HIGH[i] - l) * (0.2 + 0.05 * i));
  const cost = (d) => d.reduce((s, v, i) => s + (1 + i) * (v - target[i]) ** 2, 0);
  const b = new Breeder(START.brick, { seed: 11 });
  const first = cost(b.mean);
  for (let g = 0; g < 90; g++) { const L = b.litter(); b.learn(L, L.map(cost)); }
  assert.ok(cost(b.mean) < first * 1e-3, `${first} to ${cost(b.mean)}`);
});

test('the first design of a programme is the start itself, and seeds repeat', () => {
  const a = new Breeder(START.saloon, { seed: 5 }).litter(), b = new Breeder(START.saloon, { seed: 5 }).litter();
  assert.deepEqual(a[0], START.saloon);
  assert.deepEqual(a, b);
});
