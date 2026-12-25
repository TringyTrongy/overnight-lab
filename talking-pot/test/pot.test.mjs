// A pot saved as STL, with its triangles shuffled and its author forgotten, must still say the same thing.
import assert from 'assert'; import fs from 'fs'; import { prepare, silhouette, wall, solid, toSTL, stlPoints, trace, listen, MM, RATE } from '../src/pot.js';
const wav = f => { const b = fs.readFileSync(new URL(f, import.meta.url)); const s = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length - (b.length - 44) % 2)); return Float32Array.from(s, v => v / 32768); };
const raw = wav('../media/hello.wav'), sound = prepare(raw), body = silhouette(sound), outer = wall(sound, body, MM, new Float32Array(sound.length * 3)), pot = solid(outer, body);
const edges = new Map(), { tris, points } = pot; for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) { const a = tris[i + k], b = tris[i + (k + 1) % 3]; assert(a !== b); edges.set(a * 1e6 + b, (edges.get(a * 1e6 + b) || 0) + 1); }
for (const [e, n] of edges) { const a = Math.floor(e / 1e6), b = e % 1e6; assert(n === 1 && edges.get(b * 1e6 + a) === 1, `open edge ${a} ${b}`); }
let vol = 0; for (let i = 0; i < tris.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => points.subarray(tris[i + k] * 3, tris[i + k] * 3 + 3)); vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } assert(vol > 0);
console.log(`closed solid: ${tris.length / 3} triangles, every edge shared by two, ${(vol / 1000).toFixed(0)} ml of clay`);
const stl = toSTL(pot), n = tris.length / 3, bytes = new Uint8Array(stl), order = [...Array(n).keys()].sort((a, b) => Math.sin(a * 91.7) - Math.sin(b * 91.7)), mixed = bytes.slice(); order.forEach((o, i) => mixed.set(bytes.subarray(84 + o * 50, 134 + o * 50), 84 + i * 50));
const back = listen(trace(stlPoints(mixed.buffer))); assert.equal(back.length, sound.length);
const db = (x, y) => { let xy = 0, yy = 0, e = 0, s = 0; for (let i = 0; i < x.length; i++) { xy += x[i] * y[i]; yy += y[i] * y[i]; } const g = xy / yy; for (let i = 0; i < x.length; i++) { e += (x[i] - g * y[i]) ** 2; s += x[i] ** 2; } return 10 * Math.log10(s / e); };
const ref = listen(sound), q = db(ref, back); console.log(`${(sound.length / RATE).toFixed(1)} s of sound, ${(stl.byteLength / 1e6).toFixed(1)} MB file, shuffled and read back: signal is ${q.toFixed(0)} dB above the error; against the original recording ${db(sound, back).toFixed(1)} dB`); assert(q > 30);
assert.throws(() => trace(new Float32Array(9000).map(Math.random))); console.log('a random shape is refused');
