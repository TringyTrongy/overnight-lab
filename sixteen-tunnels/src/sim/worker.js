// Runs a few of the sixteen tunnels as fast as it can until every design in them
// has been measured. Whenever the page asks for a look, it sends pictures of the
// smoke along with any finished drag readings.
import wasmUrl from './flow.wasm?url';
import { Tunnel, TUNNEL } from './tunnel.js';
import { LENGTH } from './car.js';
import { Smoke, paintField, VIEW } from './smoke.js';

const CHUNK = 20; // steps
let module;
const tunnels = new Map();
let epoch = 0, wanted = false, held = false, looping = false;

onmessage = async ({ data }) => {
  if (data.type === 'open') {
    module ??= await compile();
    for (const i of data.ids) {
      const tunnel = new Tunnel(module);
      tunnels.set(i, { tunnel, smoke: new Smoke(tunnel.flow, i), job: null });
    }
    postMessage({ type: 'open' });
  } else if (data.type === 'load') {
    epoch = data.epoch;
    for (const t of tunnels.values()) t.on = false;
    for (const { i, genes, settle, average } of data.jobs) {
      const t = tunnels.get(i);
      const first = !t.job;
      t.on = true;
      t.tunnel.load(genes);
      const { body } = t.tunnel, { nose, scale } = TUNNEL, end = nose + LENGTH * scale;
      t.smoke.tail = [[end, body.roof(LENGTH) * scale], [end, body.floor(LENGTH) * scale]];
      if (first) t.tunnel.flow.reset();
      t.job = { settle, average, done: 0, drag: 0, lift: 0, sent: false };
    }
  } else if (data.type === 'work') {
    // cranked by hand, for tests and recordings: a fixed number of steps
    for (let k = 0; k < data.steps; k += CHUNK) all(CHUNK);
    send();
  } else if (data.type === 'look') {
    held = false;
    wanted = true;
    if (!looping) { looping = true; loop(); }
  } else if (data.type === 'hold') {
    held = true;
  }
};

// a way to come straight back after letting messages in, without a timer's delay
const again = new MessageChannel();
again.port1.onmessage = loop;

function loop() {
  const busy = !held && [...tunnels.values()].some((t) => t.on && t.job.done < t.job.settle + t.job.average);
  if (!busy && !wanted) { looping = false; return; }
  const t0 = performance.now();
  if (!held) do all(CHUNK); while (busy && performance.now() - t0 < 8);
  if (wanted) { wanted = false; send(); }
  again.port2.postMessage(0);
}

function all(steps) {
  for (const t of tunnels.values()) if (t.on) advance(t, steps);
}

async function compile() {
  const res = await fetch(wasmUrl);
  return WebAssembly.compile(await res.arrayBuffer());
}

function send() {
  const results = [], frames = [], transfer = [];
  for (const [i, t] of tunnels) {
    const { job } = t;
    if (!t.on) continue;
    if (job.done >= job.settle + job.average && !job.sent) {
      job.sent = true;
      results.push({ i, drag: job.drag / job.average, lift: job.lift / job.average });
    }
    const smoke = new Uint8ClampedArray(VIEW.w * VIEW.h * 4 * VIEW.fine * VIEW.fine);
    const field = new Uint8ClampedArray(VIEW.w * VIEW.h * 4);
    t.smoke.paint(smoke);
    paintField(t.tunnel.flow, field);
    const progress = Math.min(1, job.done / (job.settle + job.average));
    const running = job.done > job.settle ? job.drag / (Math.min(job.done, job.settle + job.average) - job.settle) : null;
    frames.push({ i, smoke, field, progress, running });
    transfer.push(smoke.buffer, field.buffer);
  }
  postMessage({ type: 'worked', epoch, results, frames }, transfer);
}

function advance(t, steps) {
  const { job, tunnel } = t;
  const r = tunnel.run(steps);
  if (!(Math.abs(r.drag) < 40)) { // the air broke down: call it a bad design and start the tunnel afresh
    tunnel.flow.reset();
    if (job.done < job.settle + job.average) { job.drag = 99 * job.average; job.done = job.settle + job.average; }
    return;
  }
  if (job.done >= job.settle && job.done < job.settle + job.average) {
    job.drag += r.drag * steps;
    job.lift += r.lift * steps;
  }
  job.done += steps;
  t.smoke.move(steps);
}
