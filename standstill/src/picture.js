// A Picture is a grid of "slots". A slot is a colour described as a function of
// the hour, the weather and the clock, e.g. "wet rock facing west, half in haze"
// or "crest 5 of 12 of the waterfall". Scenes paint with as many slots as they
// like. compile() then squeezes them into 256.
import { bayer, clamp } from './noise.js';
import { makeEnv } from './light.js';

export class Picture {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.px = new Uint16Array(w * h);
    this.z = new Float32Array(w * h).fill(1e9);
    this.slots = [{ key: 'void', fn: (e, o) => { o[0] = o[1] = o[2] = 0; }, group: 'void', boost: 1 }];
    this.byKey = new Map([['void', 0]]);
  }
  // Look up or create a slot. make() returns fn(env, out).
  slot(key, make, opt = {}) {
    let id = this.byKey.get(key);
    if (id === undefined) {
      id = this.slots.length;
      this.slots.push({ key, fn: make(), group: opt.group || key.split(':')[0], boost: opt.boost || 1, pin: !!opt.pin, under: opt.under });
      this.byKey.set(key, id);
    }
    return id;
  }
  set(x, y, id, z) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x;
    if (z !== undefined) { z = Math.fround(z); if (z > this.z[i]) return; this.z[i] = z; }
    this.px[i] = id;
  }
  get(x, y) { return this.px[y * this.w + x]; }
}

// Quantise v (0..1) into n levels with ordered dither. o picks a different part
// of the matrix so stacked dithers don't line up.
// soft < 1 narrows the dithered zone between levels, for cleaner clusters.
export function dq(v, n, x, y, o = 0, soft = 1) {
  return clamp(Math.floor(clamp(v) * (n - 1) + 0.5 + (bayer((x + o * 3) | 0, (y + o * 5) | 0) - 0.5) * soft), 0, n - 1);
}

const enc = (v) => Math.pow(clamp(v), 1 / 2.2);

// Moments used to compare slots with each other.
function samples(seedTimes = 5) {
  const out = [];
  const hours = [0.5, 5.4, 6.4, 8.5, 12.5, 16.8, 18.2, 19.2, 21.5];
  let k = 0;
  for (const hour of hours) for (let i = 0; i < seedTimes; i++) out.push(makeEnv({ hour, rain: 0, time: 3.1 + (k++) * 1.37 }));
  for (const hour of [1, 7, 13, 18.6]) for (let i = 0; i < 4; i++) out.push(makeEnv({ hour, rain: 1, time: 5.3 + (k++) * 0.73 }));
  return out;
}

// Reduce every slot used by the picture to at most `max` palette entries.
// Each slot becomes a vector: its colour at many hours, weathers and moments.
// Slots that behave alike over the whole day end up sharing an entry.
//
// Moving things (rain, ripples, falls) would crowd out everything else because
// they come in so many phases, so each kind has a quota. Pinned slots (the suns)
// always keep an entry to themselves.
const QUOTA = { ripple: 30, falls: 22, glow: 10, smoke: 7, star: 10, fly: 12 };

export function compile(pic, max = 256, tint, quota = QUOTA) {
  const fall = pic.weather; // rain or snow, painted last, see fallOver()
  if (fall) max -= fall.bases * fall.phases;
  const n = pic.slots.length;
  const count = new Float64Array(n);
  for (let i = 0; i < pic.px.length; i++) count[pic.px[i]]++;
  const used = [];
  for (let i = 0; i < n; i++) if (count[i]) used.push(i);
  const envs = samples();
  if (tint) envs.forEach((e) => Object.assign(e, makeEnv({ hour: e.hour, rain: e.rain, time: e.time, tint })));
  const D = envs.length * 3, m = used.length;
  const V = new Float32Array(m * D), o = [0, 0, 0];
  used.forEach((id, u) => {
    const f = pic.slots[id].fn;
    for (let e = 0; e < envs.length; e++) {
      f(envs[e], o);
      V[u * D + e * 3] = enc(o[0]) * 0.55; V[u * D + e * 3 + 1] = enc(o[1]) * 0.77; V[u * D + e * 3 + 2] = enc(o[2]) * 0.4;
    }
  });
  const w = used.map((id) => Math.pow(count[id], 0.6) * pic.slots[id].boost);
  const dist = (a, b, lim) => { let s = 0; for (let i = 0, p = a * D, q = b * D; i < D; i++) { const d = V[p + i] - V[q + i]; s += d * d; if (s > lim) return s; } return s; };

  // Split the slots into classes and share out the palette.
  const cls = {};
  used.forEach((id, u) => { const s = pic.slots[id]; const k = s.pin ? 'pin' : s.group in quota ? s.group : 'base'; (cls[k] ||= []).push(u); });
  let left = max;
  const plan = [];
  for (const k in cls) if (k !== 'base') { const q = k === 'pin' ? cls[k].length : Math.min(quota[k], cls[k].length); plan.push([k, q]); left -= q; }
  if (cls.base) plan.push(['base', Math.min(left, cls.base.length)]);

  const centres = [], open = [];
  for (const [k, q] of plan) {
    const c = k === 'pin' ? cls[k] : cluster(cls[k], q);
    centres.push(...c); if (k !== 'pin') open.push(...c);
  }
  const at = new Map(centres.map((u, i) => [u, i]));
  const assign = new Int32Array(m);
  for (let u = 0; u < m; u++) {
    if (pic.slots[used[u]].pin) { assign[u] = at.get(u); continue; }
    let b = Infinity, bi = 0;
    for (const c of open) { const d = dist(u, c, b); if (d < b) { b = d; bi = c; } }
    assign[u] = at.get(bi);
  }

  function cluster(items, k) {
    if (items.length <= k) return items.slice();
    const M = items.length, as = new Int32Array(M), cs = [];
    // Greedy start: keep adding the slot that is currently served worst.
    const best = new Float64Array(M).fill(Infinity);
    let next = 0;
    for (let i = 1; i < M; i++) if (w[items[i]] > w[items[next]]) next = i;
    while (cs.length < k) {
      const c = cs.length; cs.push(items[next]);
      let worst = -1, wi = 0;
      for (let i = 0; i < M; i++) {
        const d = dist(items[i], items[next], best[i]);
        if (d < best[i]) { best[i] = d; as[i] = c; }
        const s = best[i] * w[items[i]];
        if (s > worst) { worst = s; wi = i; }
      }
      next = wi;
    }
    // Then a few rounds of k-medoids.
    for (let it = 0; it < 4; it++) {
      const mean = new Float64Array(k * D), tot = new Float64Array(k), bd = new Float64Array(k).fill(Infinity);
      for (let i = 0; i < M; i++) { const c = as[i], u = items[i]; tot[c] += w[u]; for (let d = 0; d < D; d++) mean[c * D + d] += V[u * D + d] * w[u]; }
      for (let i = 0; i < M; i++) {
        const c = as[i], u = items[i]; let s = 0;
        for (let d = 0; d < D; d++) { const q = V[u * D + d] - mean[c * D + d] / tot[c]; s += q * q; }
        if (s < bd[c]) { bd[c] = s; cs[c] = u; }
      }
      for (let i = 0; i < M; i++) {
        let b = Infinity, bi = 0;
        for (let c = 0; c < k; c++) { const d = dist(items[i], cs[c], b); if (d < b) { b = d; bi = c; } }
        as[i] = bi;
      }
    }
    return cs;
  }

  // Order the palette so neighbours look related: by material, then brightness.
  const order = centres.map((u, c) => {
    const s = pic.slots[used[u]]; let l = 0;
    for (let d = 0; d < D; d++) l += V[u * D + d];
    return { c, g: s.group, l };
  });
  const groups = {}; order.forEach((q) => { (groups[q.g] ||= []).push(q.l); });
  const gm = Object.fromEntries(Object.entries(groups).map(([g, l]) => [g, l.reduce((a, b) => a + b, 0) / l.length]));
  order.sort((a, b) => (a.g === b.g ? a.l - b.l : gm[a.g] - gm[b.g] || (a.g < b.g ? -1 : 1)));
  const rank = new Int32Array(centres.length); order.forEach((q, i) => { rank[q.c] = i; });

  const remap = new Uint8Array(n);
  used.forEach((id, u) => { remap[id] = rank[assign[u]]; });
  const index = new Uint8Array(pic.px.length);
  for (let i = 0; i < index.length; i++) index[i] = remap[pic.px[i]];
  const entries = order.map((q) => ({ ...pic.slots[used[centres[q.c]]], count: 0 }));
  for (let i = 0; i < index.length; i++) entries[index[i]].count++;
  // A sun that isn't lit takes the entry of the sky around it.
  for (const e of entries) if (e.under !== undefined && used.includes(e.under)) { const f = e.fn, off = entries[remap[e.under]].fn; e.fn = (env, o) => f(env, o, off); }
  if (fall) fallOver(pic, index, entries, fall, tint);
  return { w: pic.w, h: pic.h, index, entries, painted: m + (fall ? fall.bases * fall.phases : 0) };
}

// Rain and snow have to disappear completely in dry weather. So pick the few
// palette entries that cover the most ground, give each one a set of wet twins,
// and only put a drop on pixels where a twin matches what is already there.
function fallOver(pic, index, entries, fall, tint) {
  const { w, h } = pic, n = entries.length, K = fall.bases, N = fall.phases;
  const envs = [0, 5.6, 6.6, 9, 13, 17, 18.3, 19.4].map((hour) => makeEnv({ hour, time: 4, tint }));
  envs.push(makeEnv({ hour: 13, rain: 1, time: 4, tint }), makeEnv({ hour: 22, rain: 1, time: 4, tint }));
  const D = envs.length * 3, V = new Float32Array(n * D), o = [0, 0, 0];
  for (let i = 0; i < n; i++) envs.forEach((e, k) => { entries[i].fn(e, o); for (let c = 0; c < 3; c++) V[i * D + k * 3 + c] = enc(o[c]); });
  const near = (a, b) => { let m = 0; for (let d = 0; d < D; d++) m = Math.max(m, Math.abs(V[a * D + d] - V[b * D + d])); return m; };
  const TOL = fall.tol || 0.075, can = (i) => !entries[i].pin && !['star', 'window', 'fly', 'moon'].includes(entries[i].group);
  const covered = new Uint8Array(n), twins = [];
  for (let k = 0; k < K; k++) {
    let best = -1, bs = -1;
    for (let i = 0; i < n; i++) {
      if (!can(i)) continue;
      let s = 0; for (let j = 0; j < n; j++) if (!covered[j] && can(j) && near(i, j) < TOL) s += entries[j].count;
      if (s > bs) { bs = s; best = i; }
    }
    if (bs <= 0) break;
    twins.push(best);
    for (let j = 0; j < n; j++) if (can(j) && near(best, j) < TOL) covered[j] = 1;
  }
  const twinOf = new Int16Array(n).fill(-1);
  for (let j = 0; j < n; j++) if (covered[j]) { let b = 9; twins.forEach((t, k) => { const d = near(t, j); if (d < b) { b = d; twinOf[j] = k; } }); }
  twins.forEach((t, k) => { for (let p = 0; p < N; p++) entries.push({ key: `${fall.kind}:${k}:${p}`, group: fall.kind, count: 0, fn: fall.make(entries[t].fn, p, N) }); });
  const before = index.slice();
  fall.scatter(w, h, (x, y, p) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x, was = before[i], k = twinOf[was];
    if (k < 0 || index[i] !== was) return;
    index[i] = n + k * N + (((p % N) + N) % N);
    entries[was].count--; entries[index[i]].count++;
  });
}

// Fill an RGBA palette for one moment.
export function shade(entries, env, out) {
  const o = [0, 0, 0];
  for (let i = 0; i < entries.length; i++) {
    entries[i].fn(env, o);
    out[i * 4] = enc(o[0]) * 255 + 0.5; out[i * 4 + 1] = enc(o[1]) * 255 + 0.5; out[i * 4 + 2] = enc(o[2]) * 255 + 0.5; out[i * 4 + 3] = 255;
  }
  return out;
}
