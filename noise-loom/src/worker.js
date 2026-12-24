// The same file runs twice: one copy trains, the other weaves noise with the latest weights.
let w, role, peer, n = 0, rounds = 0, since = 0, running = false, loss = 0, last = 0, seed = 1, data; const S = 32, D = 5;
const f32 = (p, k) => new Float32Array(w.memory.buffer, p, k);
const ready = fetch(new URL('flow.wasm', import.meta.url)).then(r => r.arrayBuffer()).then(b => WebAssembly.instantiate(b, {})).then(r => { w = r.instance.exports; });
function learn() {
  if (!running) return; const t0 = performance.now();
  while (performance.now() - t0 < 30) { rounds++; since++; const lr = 3e-3 * Math.min(1, rounds / 100) * Math.max(.06, 1 - since / 7000); const l = w.train(256, lr); loss = loss ? loss * .98 + l * .02 : l; }
  if (performance.now() - last > (rounds < 500 ? 200 : 380)) { last = performance.now(); const p = f32(w.emaPtr(), w.netSize()).slice(); peer.postMessage({ type: 'weights', p, rounds, loss }, [p.buffer]); }
  if (since > 12000) { running = false; return; }  // nothing more to gain, so let the device rest
  setTimeout(learn);
}
let queued = null, busy = false;
function weave() {
  if (busy || !queued) return; busy = true; const { p, rounds, loss } = queued; queued = null; f32(w.emaPtr(), w.netSize()).set(p); let k = 0; const N = weave.n;
  (function part() { w.sample(k, Math.min(N, k += 200), seed); if (k < N) return setTimeout(part); const out = f32(w.pathPtr(), N * (S + 1) * D).slice(); let off = 0, m = 0;
    if (data) { const step = Math.max(1, Math.floor(data.length / D / 1500)); for (let i = 0; i < N; i += 4) { const o = (i * (S + 1) + S) * D, x = out[o], y = out[o + 1]; let b = 99; for (let j = 0; j < data.length; j += D * step) { const q = (data[j] - x) ** 2 + (data[j + 1] - y) ** 2; if (q < b) b = q; } off += Math.sqrt(b); m++; } off /= m * 3.3; }
    postMessage({ type: 'paths', out, rounds, loss, off }, [out.buffer]); busy = false; setTimeout(weave); })();
}
onmessage = async ({ data: q }) => {
  await ready;
  if (q.type === 'role') { role = q.role; peer = q.port; seed = q.seed; weave.n = q.n; w.init(q.seed); peer.onmessage = e => { queued = e.data; weave(); }; }
  else if (q.type === 'data') { data = q.data; if (role === 'learn') { n = q.data.length / D; f32(w.dataPtr(), n * D).set(q.data); w.setData(n); since = 0; if (n > 40 && !running && !q.hold) { running = true; learn(); } if (n <= 40) running = false; } }
  else if (q.type === 'forget') { w.init(q.seed); rounds = since = loss = 0; last = 0; if (n > 40 && !running) { running = true; learn(); } }
  else if (q.type === 'run') { running = false; for (let i = 0; i < q.n && n > 40; i++) { rounds++; since++; loss = w.train(256, 3e-3 * Math.min(1, rounds / 100) * Math.max(.06, 1 - since / 7000)); } const p = f32(w.emaPtr(), w.netSize()).slice(); peer.postMessage({ type: 'weights', p, rounds, loss }, [p.buffer]); }  // fixed amounts, for the clip recorder
  else if (q.type === 'pause') { if (q.value) running = false; else if (n > 40 && !running) { running = true; learn(); } }
};
