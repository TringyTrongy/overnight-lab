import test from 'node:test';
import assert from 'node:assert/strict';
import { play, hold, lose, fall, alone, start, step, now, CUP, START, DRINK, G, V0, TOP } from '../src/pour.js';

test('it falls the way things fall', () => { for (const h of [0.2, 0.6, 1.2]) { const t = fall(h), v = V0 * 0.4; assert.ok(Math.abs(v * t + (G * t * t) / 2 - h) < 1e-9); } });
test('higher means longer in the air, and cooler', () => { let was = 0; for (let h = 0.1; h <= TOP; h += 0.1) { assert.ok(lose(h) > was); was = lose(h); } assert.ok(lose(1) > 0.03 && lose(1) < 0.09); });
test('every drop ends up in a cup or on the floor', () => { for (const h of [0.3, 0.9, 1.3]) { const s = start(2), f = hold(h); while (!s.done) { step(s, f(s)); const all = s.cup[0] + s.cup[1] + s.spilled + s.air.reduce((a, p) => a + p.ml, 0); assert.ok(Math.abs(all - CUP) < 1e-6, `${all}`); } } });
test('low is safe but slow, high is quick but messy', () => { const a = play(hold(0.4), 3), b = play(hold(0.85), 3), c = play(hold(1.3), 3); assert.ok(a.t > b.t * 1.4 && b.t > c.t * 1.3); assert.ok(a.spilled < 1 && b.spilled < 8 && c.spilled > 50, [a, b, c].map((x) => x.spilled).join()); for (const s of [a, b, c]) assert.ok(s.temp <= DRINK); });
test('any of them beats leaving it alone', () => { assert.ok(alone() > 600 && alone() < 1200); assert.ok(play(() => false).t < alone() / 3); });
test('it never gets warmer', () => { const s = start(1), f = hold(1); let was = START; while (!s.done) { step(s, f(s)); const T = now(s); assert.ok(T <= was + 1e-6); was = T; } });
test('odd play always ends', () => { for (let k = 1; k < 25; k++) { let z = k * 97; const s = play(() => ((z = (z * 16807) % 2147483647) >> 9) % 7 < k % 7, k); assert.ok(s.done, `${k}`); assert.ok(s.cup[0] + s.cup[1] >= 0); } });
