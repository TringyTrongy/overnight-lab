import test from 'node:test';
import assert from 'node:assert/strict';
import { street, step, dice, WIDE, HALF, KINDS } from '../src/street.js';

const danger = (s) => s.cars.some((m) => { const d = -m.x - m.l / 2, t = d / m.v; return d > -m.l && m.v > 1 && t < 1.6 && m.c - s.you.c > -m.w / 2 - 0.3 && m.c - s.you.c < m.w / 2 + 1.6; });
const big = (s) => s.cars.some((m) => m.dir === 0 && m.c < 3.2 && m.x < 1 && -m.x / Math.max(2, m.v) < (m.kind === 'bus' ? 4 : 1.6));
const looks = (s) => s.you.c > 0 || !big(s), jumpy = (s) => { if (s.freeze > s.t) return false; if (s.you.c > 0 && danger(s) && !(s.calm > s.t)) { s.freeze = s.t + 0.7; s.calm = s.t + 1.6; return false; } return true; };
const cross = (seed, busy, how) => { const s = street(seed, busy); while (!s.hit && s.you.c < WIDE + 0.3 && s.t < 60) { s.you.go = how(s); step(s, 1 / 30); } return s; };
const tally = (how, busy, n) => { let hits = 0, brakes = 0; for (let g = 1; g <= n; g++) { const s = cross(g, busy, how); hits += !!s.hit; brakes += s.brakes; } return { hits, brakes: brakes / n }; };

test('the same road comes out the same twice', () => { const a = cross(5, 50, looks), b = cross(5, 50, looks); assert.equal(a.t, b.t); assert.deepEqual(a.cars.map((m) => m.x), b.cars.map((m) => m.x)); });
test('everybody stays on their own half', () => { const s = street(3, 78); for (let i = 0; i < 900; i++) { step(s, 1 / 30); for (const m of s.cars) { assert.ok(m.c - m.w / 2 > m.dir * HALF - 0.05 && m.c + m.w / 2 < (m.dir + 1) * HALF + 0.05, `${m.kind} at ${m.c}`); } } });
test('with nobody crossing, traffic hardly ever overlaps itself', () => { const s = street(8, 78); let bad = 0, n = 0; for (let i = 0; i < 900; i++) { step(s, 1 / 30); for (const a of s.cars) for (const b of s.cars) if (a.id < b.id && a.dir === b.dir) { n++; if (Math.abs(a.x - b.x) < (a.l + b.l) / 2 - 0.15 && Math.abs(a.c - b.c) < (a.w + b.w) / 2 - 0.15) bad++; } } assert.ok(bad / n < 0.004, `${bad} of ${n}`); });
test('nobody brakes harder than their vehicle can', () => { const s = street(4, 78); s.you.go = true; for (let i = 0; i < 400; i++) { step(s, 1 / 30); for (const m of s.cars) assert.ok(m.a >= -KINDS[m.kind].stop - 1e-9); } });
test('look first, then walk without stopping: at most three bumps in 30 on the busiest road', () => { const r = tally(looks, 78, 30); assert.ok(r.hits <= 3, JSON.stringify(r)); });
test('stopping whenever something comes close gets you bumped more often than not', () => { const r = tally(jumpy, 78, 24); assert.ok(r.hits > 12, JSON.stringify(r)); });
test('standing on the kerb is safe', () => { const s = street(2, 78); for (let i = 0; i < 1200; i++) step(s, 1 / 30); assert.equal(s.hit, null); assert.equal(s.brakes, 0); });
