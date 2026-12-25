import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strike, rack, step, mark, aim, speed, LAY, KIND, COIN, N, MC, MS, SLOW, SIDE, COLS, ROWS, uOf, vOf } from '../src/carrom.js';

const map = readFileSync(new URL('../map.bin', import.meta.url));
test('nineteen coins, nine of each and a queen, none touching', () => { assert.equal(N, 19); for (const [k, n] of [[0, 9], [1, 9], [2, 1]]) assert.equal(KIND.filter((x) => x === k).length, n); for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(LAY[i][0] - LAY[j][0], LAY[i][1] - LAY[j][1]) >= COIN * 2); });
test('a coin sliding alone stops where it should', () => { const S = rack(0, 0); S.on.fill(0, 1, N + 1); S.a[N] = S.b[N] = 0; S.x[0] = -0.3; S.a[0] = 0.6; while (S.live) step(S); assert.ok(Math.abs(S.x[0] + 0.3 - (0.36 / (2 * SLOW))) < 0.002, `${S.x[0]}`); });
test('knocks keep the momentum and lose some energy', () => { const S = rack(0, 0.5); let hit = null; const P = () => [...S.a].reduce((q, v, i) => [q[0] + v * (i === N ? MS : MC), q[1] + S.b[i] * (i === N ? MS : MC), q[2] + (v * v + S.b[i] ** 2) * (i === N ? MS : MC)], [0, 0, 0]); let was = P(); for (let i = 0; i < 400 && !hit; i++) { let k = 0; step(S, (w) => { if (w === 'knock') k++; }); const now = P(); if (k) hit = [was, now]; was = now; } assert.ok(hit); assert.ok(Math.abs(hit[0][1] - hit[1][1]) / hit[0][1] < 0.01); assert.ok(hit[1][2] < hit[0][2]); });
test('nothing leaves the board', () => { for (let k = 0; k < 40; k++) { const S = strike((k * 7 % 40) / 20 - 1, (k * 3 % 40) / 40); assert.equal(S.live, 0); for (let i = 0; i <= N; i++) assert.ok(Math.abs(S.x[i]) < SIDE / 2 && Math.abs(S.y[i]) < SIDE / 2); assert.equal(S.coins + [...S.on].slice(0, N).reduce((a, b) => a + b, 0), N); } });
test('the map is whole, and matches the strikes it came from', () => { assert.equal(map.length, COLS * ROWS); assert.ok(!map.includes(255)); for (let k = 0; k < 400; k++) { const i = (k * 35951 + 17) % map.length; assert.equal(mark(strike(uOf(i % COLS), vOf(Math.floor(i / COLS)))), map[i], `${i}`); } });
test('aiming covers about 40 degrees either way', () => { for (const u of [-1, 0, 0.3, 1]) { const [x, y] = aim(u); assert.ok(Math.abs(x * x + y * y - 1) < 1e-12); } assert.ok(Math.abs((Math.atan2(...aim(1)) * 180) / Math.PI - 39.6) < 0.2); assert.ok(speed(1) === 8); });
