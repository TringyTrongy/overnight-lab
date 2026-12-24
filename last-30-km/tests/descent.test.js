import test from 'node:test';
import assert from 'node:assert/strict';
import { lander, step, plan, safe, pilot, hurry, PATH, g, MASS, FUEL } from '../src/descent.js';
import { height, anchor, size, LAYERS } from '../src/ground.js';

const fly = (f, max = 3000) => { const l = lander(); let off = 0, real = 0; while (!l.down && l.t < max) { const h = f(l); for (let k = hurry(l); k-- && !l.down;) step(l, h, 1 / 60); real += 1 / 60; if (l.phase < 2 && l.vt < 1660) off = Math.max(off, Math.abs(l.h - plan(l.vt))); } return { l, off, real }; };
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} should be within ${by} of ${b}`);

test('gravity on the ground is the Moon’s', () => near(g(0), 1.62, 0.01));
test('coasting at 30 km and 1,680 m/s, it hardly comes down at all', () => { const l = lander(); let v = 1680, h = 30000, vr = 0; for (let t = 0; t < 60; t += 0.1) { vr += (v * v / (1737400 + h) - g(h)) * 0.1; h += vr * 0.1; } near(h, 30000, 120); assert.equal(l.vt, 1680); });
test('the path passes the published marks: 690 s, 7.42 km and 358 m/s at the end of rough braking', () => { const [a, b, c] = PATH.marks; near(a.t, 690, 0.5); near(a.h, 7420, 15); near(a.vt, 358, 12); near(a.vr, -61, 1); near(a.x, 713500, 9000); near(b.h, 6800, 15); near(b.vt, 336, 12); near(c.t, 875, 0.5); near(c.h, 800, 15); assert.ok(c.vt < 5); });
test('the computer lands it softly, close to that path, in under two minutes at the keyboard', () => { const { l, off, real } = fly(pilot); assert.equal(l.down.how, 'soft'); assert.ok(l.down.sink < 2 && off < 900 && l.fuel > 40, `${l.down.sink} ${off} ${l.fuel}`); assert.ok(real > 70 && real < 120, String(real)); });
test('never pressing hits the Moon, and never letting go runs the tanks dry', () => { const a = fly(() => false).l, b = fly(() => true).l; assert.equal(a.down.how, 'crash'); assert.equal(b.down.how, 'crash'); assert.equal(b.fuel, 0); assert.ok(a.fuel > 100); });
test('the fuel it burns is exactly the weight it loses', () => { const { l } = fly(pilot); near(MASS - l.m, FUEL - l.fuel, 1e-6); });
test('from any safe speed there’s still room to stop', () => { for (const h of [20, 60, 200, 700]) { const v = safe(h); assert.ok(v * v / (2 * h) < 4 * 480 / 850 - 1.62 + 0.3, `${h}`); } });
test('someone half a second late still gets down in one piece', () => { let q = []; const { l } = fly((l) => { q.push(l.phase < 2 ? l.h < plan(l.vt) : -l.vr > safe(l.h)); return q.length > 20 ? q.shift() : q[0]; }); assert.notEqual(l.down.how, 'crash'); });
test('the ground is the same every time, and has no steps in it', () => { assert.equal(height(748000, 3, 4), height(748000, 3, 4)); for (let x = 747000; x < 747400; x += 7.3) assert.ok(Math.abs(height(x + 0.01, 0, 0, 14) - height(x, 0, 0, 14)) < 0.05); near(height(748000, 25, 0, 14), height(748025, 0, 0, 14), 0.01); });
test('positions keep their detail 700 km from the start', () => { for (let k = 0; k < LAYERS; k++) { const [u, v, i, j] = anchor(750000.25, k), [u2, v2, i2, j2] = anchor(750000, k); near(Math.hypot(u - u2 + (i - i2), v - v2 + (j - j2)) * size(k), 0.25, 1e-6); assert.ok(u >= 0 && u < 1 && v >= 0 && v < 1); } });
