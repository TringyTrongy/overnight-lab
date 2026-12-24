// node test/net.test.mjs
import assert from 'assert'; import { world, loss, accuracy, planeGrad, descend, P, SPAN } from '../src/net.js';
const A = world(42), B = world(42), tmp = { w: new Float64Array(P), g: new Float64Array(P) };
assert.deepEqual(A.nets, B.nets); console.log('same seed, same mountain');
for (const [x, y] of [[.3, -.4], [-1.1, .7], [0, 0]]) { const e = 1e-5, f = (a, b) => loss(A.at(a, b), A.data), [, gx, gy] = planeGrad(A, x, y, tmp); for (const [g, n] of [[gx, (f(x + e, y) - f(x - e, y)) / (2 * e)], [gy, (f(x, y + e) - f(x, y - e)) / (2 * e)]]) assert(Math.abs(g - n) < 1e-4 * (1 + Math.abs(n)), `${g} ${n}`); } console.log('slopes match finite differences');
let n = 0; for (let s = 1; s <= 12; s++) { const W = world(s * 97); for (const [x, y] of W.minima) { assert(Math.abs(x) < SPAN && Math.abs(y) < SPAN); n += loss(W.at(x, y), W.data) < .05; } } assert(n >= 24); console.log(`${n} of 36 trained networks sit below the finish error`);
for (const k of ['sgd', 'momentum', 'adam']) { const p = descend(A, k, .9, .9, 300); assert(Math.min(...p.map(q => q[2])) < p[0][2]); } console.log('every rival goes downhill');
