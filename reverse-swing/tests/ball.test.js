import test from 'node:test';
import assert from 'node:assert/strict';
import { BALLS, bowl, flipped, reynolds, side } from '../src/ball.js';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, wanted ${b}`);
const cm = (k, seam, ball) => bowl(k, seam, ball).swing * 100;

test('a new ball follows the seam at 135 and goes against it at 160', () => {
  assert.ok(cm(135, 20, 'new') > 40); assert.ok(cm(160, 20, 'new') < -10);
});

test('an old ball reverses at a lower speed, and by more', () => {
  const turns = (ball) => { for (let k = 90; k < 170; k++) if (cm(k, 20, ball) < 0) return k; };
  assert.ok(turns('old') < 122 && turns('old') > 108, `old ${turns('old')}`); assert.ok(turns('new') > 142 && turns('new') < 155, `new ${turns('new')}`);
  assert.ok(cm(160, 20, 'old') < 2 * cm(160, 20, 'new'));
});

test('the switch happens inside the range measured for new balls, Reynolds 180,000 to 215,000', () => {
  const v = BALLS.new.turn; assert.ok(v >= 1.8e5 && v <= 2.15e5); near(reynolds(38), 1.81e5, 0.02e5, '85 mph'); // the review gives 180,000 for 85 mph
  near(flipped((BALLS.new.turn * 1.5e-5) / 0.0716, 'new'), 0.5, 1e-6, 'half way');
});

test('the sideways push is within what wind tunnels measured', () => {
  for (let v = 22; v < 46; v += 1) for (const seam of [10, 20, 30]) {
    const n = side(v, seam, 'new'), o = side(v, seam, 'old');
    assert.ok(n > -0.12 && n < 0.35, `new ${n}`); assert.ok(o > -0.3 && o < 0.45, `old ${o}`);
  }
});

test('a steady push of 0.3 at 85 mph moves the ball about half a metre in 15 metres, as published', () => {
  // the review's own example: 0.52 m. The ball flies on in a straight line here, without drag.
  const v = 38, t = 15 / v, a = (0.5 * 1.225 * ((Math.PI * 0.0716 ** 2) / 4) * v * v * 0.3) / 0.156;
  near(0.5 * a * t * t, 0.52, 0.03, 'metres');
  near(bowl(125, 20, 'new').swing, 0.68, 0.08, 'over the whole pitch');
});

test('turn the seam round and the ball does the exact opposite', () => {
  for (const k of [110, 150]) for (const b of ['new', 'old']) near(cm(k, 20, b), -cm(k, -20, b), 0.01, `${b} ${k}`);
  near(cm(130, 0, 'new'), 0, 0.01, 'seam straight');
});

test('every ball lands on the same length and gets to the batter at the stated time', () => {
  for (const k of [90, 125, 160]) { const b = bowl(k, 20, 'new'); near(b.landed.s, 13.2, 0.06, 'length'); assert.ok(b.line.t > 0.38 && b.line.t < 0.9, `${b.line.t}`); assert.ok(b.line.v < k / 3.6); }
});
