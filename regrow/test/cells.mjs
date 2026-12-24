// Grows, wounds and long-runs the trained networks without a browser, using the shipped WebAssembly.
// node test/cells.mjs [name...]   prints % intact, the same score the page shows
import fs from 'fs'; const web = new URL('../', import.meta.url), C = 16;
const mod = await WebAssembly.compile(fs.readFileSync(new URL('nca.wasm', web)));
const names = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(new URL('nets/', web)).filter(f => f.split('.').length === 2).map(f => f.slice(0, -4));
for (const n of names) {
  const w = (await WebAssembly.instantiate(mod, {})).exports, t = fs.readFileSync(new URL(`targets/${n}.bin`, web)), [X, Y, Z, seed] = new Int32Array(t.buffer.slice(t.byteOffset, t.byteOffset + 16)), T = t.subarray(16), N = X * Y * Z;
  const net = new Float32Array(fs.readFileSync(new URL(`nets/${n}.bin`, web)).buffer.slice(0)); new Float32Array(w.memory.buffer, w.netPtr(), 9312).set(net.subarray(0, 9312));
  const S = () => new Float32Array(w.memory.buffer, w.statePtr(), N * C), run = k => { let a; while (k--) a = w.step(); return a; };
  const score = () => { const s = S(); let ok = 0, want = 0, extra = 0; for (let i = 0; i < N; i++) { const a = s[i * C + 3], W = T[i * 4 + 3] > 127; want += W; if (a > .5) { if (!W) extra++; else { const k = 255 / Math.min(1.2, a); let e = 0; for (let c = 0; c < 3; c++) e += Math.abs(Math.max(0, Math.min(255, s[i * C + c] * k)) - T[i * 4 + c]); if (e < 150) ok++; } } } return (100 * ok / (want + extra)).toFixed(1); };
  const pos = i => [i % X - X / 2, (i / X | 0) % Y - Y / 2, (i / (X * Y) | 0) - Z / 2], cut = f => { const s = S(); let k = 0; for (let i = 0; i < N; i++) if (f(...pos(i))) { if (s[i * C + 3] > .5) k++; w.kill(i); } return k; };
  const out = [], fresh = (sd = 7) => { w.init(X, Y, Z, sd); w.seed(seed); };
  fresh(); const t0 = performance.now(); for (const k of [40, 40, 40, 80]) { run(k); out.push(score()); } const ms = ((performance.now() - t0) / 200).toFixed(1); run(2800); out.push('3000 steps: ' + score());
  const heal = []; for (const [nm, f] of [['left half', x => x < 0], ['front half', (x, y, z) => z > 0], ['back half', (x, y, z) => z < 0], ['top half', (x, y) => y > 0], ['bottom third', (x, y) => y < -Y / 6], ['bites', (x, y, z) => Math.sin(x * .5) + Math.sin(y * .5 + 1) + Math.sin(z * .5) > .9]]) {
    fresh(11); run(150); cut(f); const a = score(); run(60); const b = score(); run(240); heal.push(`${nm} ${a} > ${b} > ${score()}`); }
  console.log(`${n}: grow 40/80/120/200 steps ${out.join('  ')}  (${ms} ms/step)\n   heal, after 60 and 300 steps: ${heal.join('; ')}`);
}
