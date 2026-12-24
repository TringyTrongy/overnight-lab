// Works out where to hang the bars so that a falling ball plays the tune.
//
// The trick: once the ball has bounced, gravity decides where it is at every later moment.
// So wherever it is when the next note is due, that's where the next bar goes. The only choice
// left is how to tilt each bar. This tries many tilts, throws out those where something would
// be in the ball's way, and keeps the tidiest.

import { at, speed, bar, gap, kick, hop, drop, BALL, THICK, BOUNCE, FELT } from './physics.js';

export const LEAD = 0.42, LAST = 0.5, QUICK = 0.1, LONGEST = 0.62; // seconds: first fall, fall into the cup, closest two notes, longest hop
export const HALF = 0.62; // half the width we try to stay in

export const pitch = (note) => 440 * 2 ** ((note - 69) / 12);
export const length = (note) => 0.165 * Math.sqrt(pitch(84) / pitch(note)); // a bar twice as long rings two octaves lower

// notes [{t, note}] become stops: notes no closer than QUICK, long waits broken up by silent felt pads
export function stops(notes) {
  const out = []; let last = null;
  for (const n of [...notes].sort((a, b) => a.t - b.t)) {
    const t = last === null ? 0 : Math.max(last.t + QUICK, n.t - notes0(notes));
    if (last !== null) { const wait = t - last.t, cut = Math.ceil(wait / LONGEST - 1e-9); for (let i = 1; i < cut; i++) out.push({ t: last.t + (wait * i) / cut, note: null }); }
    out.push(last = { t, note: n.note });
  }
  return out;
}
const notes0 = (notes) => Math.min(...notes.map((n) => n.t));

const rnd = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function trace(arc) { // dots along a hop, and its top and bottom
  const steps = Math.max(6, Math.ceil(arc.time / 0.012)); arc.pts = []; arc.lo = Infinity; arc.hi = -Infinity;
  for (let i = 0; i <= steps; i++) { const q = at(arc.p, arc.v, (arc.time * i) / steps); arc.pts.push(q); arc.lo = Math.min(arc.lo, q.y); arc.hi = Math.max(arc.hi, q.y); }
}
function clear(node, arc) { // is this hop free of the bar it left and of every earlier one?
  for (let i = 2; i < arc.pts.length; i++) if (gap(arc.from, arc.pts[i]).d < BALL + 0.002) return false;
  for (let n = node.up; n; n = n.up) { const b = n.bar; if (b && b.y + b.long > arc.lo && b.y - b.long < arc.hi) for (const q of arc.pts) if (gap(b, q).d < BALL + 0.014) return false; }
  return true;
}
const end = (b, k) => ({ x: b.x + b.ny * b.long * 0.5 * k, y: b.y - b.nx * b.long * 0.5 * k });
const under = (p, tilt, long, more) => bar(p.x - Math.sin(tilt) * (BALL + THICK / 2), p.y - Math.cos(tilt) * (BALL + THICK / 2), tilt, long, more);

export function plan(notes, { seed = 7, keep = 36, tries = 26 } = {}) {
  const list = stops(notes); if (!list.length) return null;
  // very quick tunes leave little room between hops, so if it won't fit, try again with shorter bars
  for (const size of [1, 0.85, 0.7, 0.55]) for (let go = 0; go < 3; go++) { const r = attempt(list, rnd(seed + go * 101), keep, tries, size); const run = r && hang(list, r, size); if (run && plays(run)) return run; }
  return null;
}

// let the ball go once and see
const plays = (run) => { const f = drop(run); return f.end === 'cup' && f.hits.length === run.bars.length && f.hits.every((h, i) => h.bar === i && Math.abs(h.t - run.bars[i].due) < 1e-3); };

// Small errors grow by about a third at every bounce, and even the last digit of a computer's
// arithmetic is enough to spoil bar 60. So hang the bars one by one, each where the ball really arrives.
export function hang(list, tilts, size) {
  let p = { x: 0, y: 0 }, v = { x: 0, y: 0 }, t = 0; const bars = [];
  for (const [i, n] of list.entries()) {
    const due = n.t + LEAD, soft = n.note === null, b = under(at(p, v, due - t), tilts[i], long(n.note) * size, { note: n.note, bounce: soft ? FELT : BOUNCE, due }), m = hop(b, p, v);
    if (!m) return null;
    t += m.s; p = m.p; v = m.v; bars.push(b);
  }
  const c = at(p, v, LAST); return { start: { x: 0, y: 0 }, bars, cup: { x: c.x, y: c.y, wide: 0.15 }, tilts, size };
}
const long = (note) => (note === null ? 0.12 : length(note));

function attempt(list, rand, keep, tries, size) {
  const start = { x: 0, y: 0 }, p1 = at(start, { x: 0, y: 0 }, LEAD);
  // a node: the ball arrives at p with speed v, and the bar there has not been tilted yet
  const first = { p: start, v: { x: 0, y: 0 }, time: LEAD }; trace(first);
  let beam = [{ up: { up: null, bar: null, arc: first }, p: p1, v: speed({ x: 0, y: 0 }, LEAD), cost: 0 }];
  const past = []; let stuck = 0;
  for (let i = 0; i < list.length; i++) {
    past[i] = beam; const s = list[i], soft = s.note === null, wide = long(s.note) * size, more = { note: s.note, bounce: soft ? FELT : BOUNCE, due: s.t + LEAD }, last = i === list.length - 1, time = last ? LAST : list[i + 1].t - s.t;
    const out = [];
    for (const n of beam) for (let k = 0; k < tries; k++) {
      const tilt = ((k + rand()) / tries * 2 - 1) * 1.3, b = under(n.p, tilt, wide, more), into = -(n.v.x * b.nx + n.v.y * b.ny); if (into < 0.45) continue;
      const v = kick(n.v, b.nx, b.ny, b.bounce), arc = { p: n.p, v, time, from: b }, q = at(n.p, v, time), w = speed(v, time);
      if (w.y > -0.35) continue; // the next bar has to be hit from above
      const fell = n.p.y - q.y, side = Math.abs(q.x), rate = fell / time;
      const cost = n.cost + Math.max(0, side - HALF * 0.75) ** 2 * 60 + Math.max(0, rate - 1.1) ** 2 * 1.2 + Math.max(0, -0.1 - fell) * 6 + Math.abs(tilt) ** 3 * 0.5 + Math.max(0, 0.9 - into) * 0.6 + Math.max(0, 0.14 - Math.abs(q.x - n.p.x)) * 5 + rand() * 0.12 + Math.max(0, Math.abs(q.x + w.x * 0.3) - HALF) ** 2 * 25 + Math.max(0, q.y + 0.25) * 8 + Math.max(0, Math.hypot(w.x, w.y) - 3.4) ** 2 * 1.5;
      out.push({ n, b, arc, q, w, cost });
    }
    out.sort((a, b) => a.cost - b.cost); const next = [], kids = new Map();
    for (const o of out) {
      if (next.length >= keep) break; const c = kids.get(o.n) || 0; if (c >= 4) continue;
      trace(o.arc); if (!clear(o.n, o.arc) || !fits(o.n, o.b) || (last && !roomForCup(o.n, o.q))) continue;
      next.push({ up: { up: o.n.up, bar: o.b, arc: o.arc }, p: o.q, v: o.w, cost: o.cost }); kids.set(o.n, c + 1);
    }
    beam = next;
    if (!beam.length) { if (++stuck > 9) return null; const back = Math.min(i, 2 + (stuck % 9) * 3); i -= back; beam = past[i]; i--; tries += 4; } // painted into a corner: go back a few bars and try other tilts
  }
  const tilts = []; for (let n = beam[0].up; n; n = n.up) if (n.bar) tilts.unshift(n.bar.tilt); return tilts;
}

function roomForCup(node, q) { // nothing earlier may pass through the cup
  for (let n = node; n; n = n.up) { if (n.bar && Math.abs(n.bar.x - q.x) < 0.2 && Math.abs(n.bar.y - q.y) < 0.2) return false; if (n.arc) for (const p of n.arc.pts) if (Math.abs(p.x - q.x) < 0.12 && Math.abs(p.y - q.y) < 0.14) return false; }
  return true;
}

function fits(node, b) { // the new bar against earlier hops and bars, and against the hop that arrives on it
  for (let n = node.up; n; n = n.up) {
    const o = n.bar;
    if (o && Math.hypot(b.x - o.x, b.y - o.y) < (b.long + o.long) / 2 + 0.03) for (const k of [-1, -0.5, 0, 0.5, 1]) if (gap(o, end(b, k)).d < THICK / 2 + 0.026 || gap(b, end(o, k)).d < THICK / 2 + 0.026) return false;
    if (n.arc && b.y + b.long > n.arc.lo && b.y - b.long < n.arc.hi) { const pts = n.arc.pts, close = n === node.up; for (let i = 0; i < pts.length - (close ? 2 : 0); i++) if (gap(b, pts[i]).d < BALL + (close ? 0.002 : 0.014)) return false; }
  }
  return true;
}
