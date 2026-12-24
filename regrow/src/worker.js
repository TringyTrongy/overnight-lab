// Owns the living cells. The page only ever receives pictures of the state and sends back wounds.
const C = 16;
let wasm, dims, N, seedCell, target, targetCount, base, net, timer = 0, paused = false, rate = 24, view = 0;
let steps = 0, alive = 0, epoch = 0, kills = [], spare = [], scramble = 0, noise, lastMs = 0;

const ready = fetch(new URL('nca.wasm', import.meta.url)).then(r => r.arrayBuffer()).then(b => WebAssembly.instantiate(b, {})).then(r => { wasm = r.instance.exports; });
const state = () => new Float32Array(wasm.memory.buffer, wasm.statePtr(), N * C);
const heat = () => new Uint8Array(wasm.memory.buffer, wasm.heatPtr(), N);

function applyNet() {
  if (!net) return;
  const w = new Float32Array(wasm.memory.buffer, wasm.netPtr(), net.length);
  if (!scramble) { w.set(net); return; }
  if (!noise) { noise = new Float32Array(net.length); for (let i = 0; i < noise.length; i++) noise[i] = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.283185 * Math.random()); }
  let e = 0; for (const x of net) e += x * x;
  const k = scramble * Math.sqrt(e / net.length);
  for (let i = 0; i < net.length; i++) w[i] = net[i] + noise[i] * k;
}
function restart() { wasm.init(...dims, (Math.random() * 2 ** 32) >>> 0); wasm.seed(seedCell); steps = 0; }

const sig = x => 255 / (1 + Math.exp(-x * 1.6));
function frame() {
  const s = state(), h = heat(), buf = spare.pop() || new ArrayBuffer(N * 5);
  if (buf.byteLength !== N * 5) return frame();
  const out = new Uint8Array(buf); let ok = 0, body = 0, extra = 0;
  for (let i = 0; i < N; i++) {
    const o = i * C, a = s[o + 3], q = i * 5, t = i * 4, want = target[t + 3] > 127;
    if (a < .22 && !want) { out[q + 3] = 0; continue; }
    const k = a > .3 ? 255 / Math.min(1.2, a) : 255;
    const r = Math.max(0, Math.min(255, s[o] * k)), g = Math.max(0, Math.min(255, s[o + 1] * k)), b = Math.max(0, Math.min(255, s[o + 2] * k));
    const there = a > .5; body += there;
    if (want && there) { const e = Math.abs(r - target[t]) + Math.abs(g - target[t + 1]) + Math.abs(b - target[t + 2]); if (e < 150) ok++; }
    else if (there) extra++;
    if (view === 1) { out[q] = sig(s[o + 4] + s[o + 7] - s[o + 10]); out[q + 1] = sig(s[o + 5] + s[o + 8] - s[o + 11]); out[q + 2] = sig(s[o + 6] + s[o + 9] - s[o + 12]); }
    else { out[q] = r; out[q + 1] = g; out[q + 2] = b; }
    out[q + 3] = Math.max(0, Math.min(255, (a - .22) / .5 * 255)); out[q + 4] = h[i];
  }
  postMessage({ type: 'frame', buf, steps, alive, body, match: ok / (targetCount + extra), epoch, ms: lastMs }, [buf]);
}
function tick() {
  timer = setTimeout(tick, 1000 / rate);
  if (paused || !dims) return;
  if (kills.length) { for (const k of kills) for (const i of k) wasm.kill(i); kills = []; }
  const t = performance.now(); alive = wasm.step(); steps++; lastMs = lastMs * .9 + (performance.now() - t) * .1; frame();
}
onmessage = async ({ data: m }) => {
  await ready;
  if (m.type === 'load') {
    dims = m.dims; N = dims[0] * dims[1] * dims[2]; seedCell = m.seed; target = m.target; net = m.net; epoch = m.epoch; noise = null; spare = []; kills = [];
    targetCount = 0; for (let i = 0; i < N; i++) targetCount += target[i * 4 + 3] > 127;
    applyNet(); restart(); frame(); clearTimeout(timer); tick();
  } else if (m.type === 'net') { net = m.net; applyNet(); if (m.restart) restart(); }
  else if (m.type === 'scramble') { if (m.reroll) noise = null; scramble = m.value; applyNet(); if (m.restart) restart(); }
  else if (m.type === 'kill') { kills.push(m.cells); epoch = m.epoch; if (paused) { for (const i of m.cells) wasm.kill(i); kills = []; frame(); } }
  else if (m.type === 'restart') { restart(); epoch = m.epoch; frame(); }
  else if (m.type === 'pause') paused = m.value;
  else if (m.type === 'rate') rate = m.value;
  else if (m.type === 'view') { view = m.value; if (paused) frame(); }
  else if (m.type === 'step') { for (let k = 0; k < m.n; k++) { alive = wasm.step(); steps++; } frame(); }  // used by the clip recorder
  else if (m.type === 'recycle') spare.push(m.buf);
};
