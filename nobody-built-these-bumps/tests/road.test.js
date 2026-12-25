import test from 'node:test';
import assert from 'node:assert/strict';
import { road, drive, height, gap, LONG } from '../src/road.js';

const pass = (s, kmh, n) => { const t = s.passes; while (s.passes < t + n) drive(s, kmh / 3.6, 0.05); return s; };
const grown = (kmh, tall = 0.04, most = 900) => { const s = road(7); while (height(s) < tall && s.passes < most) pass(s, kmh, 10); return s; };
const ride = (from, kmh) => { const s = road(7); s.h.set(from.h); for (let i = 0; i < 60; i++) drive(s, kmh / 3.6, 0.05, 0); s.air = s.seen = s.shake = 0; for (let i = 0; i < 160; i++) drive(s, kmh / 3.6, 0.05, 0); return { air: s.air / s.seen, shake: Math.sqrt(s.shake / s.seen) }; };
const washed = grown(40);

test('a bus on a flat road rides level', () => { const s = road(1, 0); for (let i = 0; i < 200; i++) drive(s, 11, 0.05, 0); assert.ok(Math.abs(s.y) < 1e-3 && Math.abs(s.b) < 1e-3); assert.equal(s.air, 0); });
test('up to 15 km/h the road stays flat', () => { for (const v of [8, 12, 15]) for (const seed of [7, 3]) { const s = road(seed); pass(s, v, 260); assert.ok(height(s) < 0.0035, `${v} km/h grew ${height(s) * 1000} mm`); } });
test('from 20 km/h up, bumps grow by themselves', () => { for (const [v, tall] of [[20, 0.007], [30, 0.03], [40, 0.03], [60, 0.025], [80, 0.025]]) assert.ok(height(pass(road(7), v, 450)) > tall, `${v} km/h stayed flat`); });
test('they grow to a few centimetres and then stop', () => { const s = pass(road(7), 40, 700), a = height(s); pass(s, 40, 300); assert.ok(a > 0.03 && height(s) < 0.09, `${a} then ${height(s)}`); });
test('faster traffic puts them further apart, by about what the page says', () => { for (const [v, m] of [[20, 0.7], [30, 1.1], [40, 1.5], [60, 2], [80, 3]]) { const g = gap(pass(road(7), v, 420)); assert.ok(Math.abs(g - m) < m * 0.22, `${v} km/h: ${g} m`); } });
test('the ride is worst at 40 to 50, and gets smoother faster than that', () => { const at = Object.fromEntries([20, 45, 80, 100].map((v) => [v, ride(washed, v)])); assert.ok(at[45].shake > 1.5 * at[80].shake && at[80].shake > at[100].shake && at[45].shake > 2 * at[20].shake); });
test('but at speed the wheels keep leaving the ground', () => { for (const v of [70, 85, 100]) assert.ok(ride(washed, v).air > 0.1); assert.equal(ride(washed, 20).air, 0); });
test('slow traffic hardly mends it', () => { const s = road(7); s.h.set(washed.h); pass(s, 12, 150); assert.ok(height(s) < height(washed) && height(s) > height(washed) * 0.6); });
test('no dirt is lost', () => { let m = 0; for (const a of washed.h) m += a; assert.ok(Math.abs(m) < 1e-9); assert.ok(LONG === 24); });
