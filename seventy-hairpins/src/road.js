// The road: seventy hairpins stacked up a hillside. Metres. x runs along the hill, z runs up it, y is height.
// It's made up, not a map of a real one, but bends, width and slope are the kind you'd find on a ghat road.

export const BENDS = 70, STEP = 1, HALF = 3.4, EASE = 5; // a point every metre; half the width of the road; metres to ease into a bend
const rnd = (n) => { const s = Math.sin(n * 91.7 + 3.1) * 43758.5453; return s - Math.floor(s); };

export function build() {
  const x = [], y = [], z = [], face = [], bend = [], which = []; let px = 0, py = 0, pz = 0, a = 0; const bends = [];
  const put = (k, slope, id) => { x.push(px); y.push(py); z.push(pz); face.push(a); bend.push(k); which.push(id); a += k * STEP; px += Math.cos(a) * STEP; pz += Math.sin(a) * STEP; py += slope * STEP; };
  for (let i = 0; i <= BENDS; i++) {
    const way = i % 2 ? -1 : 1, first = i === 0, last = i === BENDS;
    // a straight that isn't: two gentle curves that cancel out, and drift back to the middle of the hill
    const want = (first || last ? 90 : 58 + rnd(i) * 52) + (way > 0 ? -px : px) * 0.35, long = Math.round(Math.max(46, Math.min(125, want))), sway = (0.0013 + rnd(i + 200) * 0.0017) * (rnd(i + 300) < 0.5 ? 1 : -1), off = (way > 0 ? 0 : Math.PI) - a;
    for (let s = 0; s < long; s++) { const u = (s + 0.5) / long; put(sway * Math.cos(u * 2 * Math.PI) * 2.6 + off / long, 0.055 + 0.05 * Math.sin(u * Math.PI) ** 2, i); }
    if (last) break;
    const r = 9.5 + rnd(i + 500) * 3.2, k = way / r, turn = Math.PI, flat = Math.round(turn * r - EASE), from = x.length; // eased in, held, eased out
    let sum = 0; const list = []; for (let s = 0; s < flat + 2 * EASE; s++) { const e = Math.min(1, (s + 0.5) / EASE, (flat + 2 * EASE - s - 0.5) / EASE); list.push(e); sum += e; } const each = (turn - way * (a - (way > 0 ? 0 : Math.PI))) / sum;
    for (const e of list) put(way * each * e, 0.035, i); bends.push({ id: i + 1, from, to: x.length, mid: (from + x.length) >> 1, r: 1 / each, way });
  }
  const n = x.length; return { n, x: Float64Array.from(x), y: Float64Array.from(y), z: Float64Array.from(z), face: Float64Array.from(face), bend: Float64Array.from(bend), which, bends, top: py, far: pz };
}

// where a point is on the road: how far along, how far to the right of the middle. `near` is the last answer.
export function locate(road, px, pz, near) {
  let best = near, bd = Infinity; for (let i = Math.max(0, near - 14); i <= Math.min(road.n - 1, near + 14); i++) { const d = (road.x[i] - px) ** 2 + (road.z[i] - pz) ** 2; if (d < bd) { bd = d; best = i; } }
  const f = road.face[best], dx = px - road.x[best], dz = pz - road.z[best], along = dx * Math.cos(f) + dz * Math.sin(f), side = -dx * Math.sin(f) + dz * Math.cos(f), i = Math.max(0, Math.min(road.n - 2, best)), slope = road.y[i + 1] - road.y[i];
  return { i: best, s: best * STEP + along, side, face: f, y: road.y[best] + along * slope, slope, bend: road.bend[best] };
}
