// Where the road throws a car up: vertical g of the surface along the racing line and along both edges at line speed, without roughness.
// node --import ./tools/drive-ts.mjs tools/feel-bumps.mjs [car] [--min=-0.75]
import { args, carById, lineFor, track, TRACKS } from './feel-lib.mjs';
const a = args(), c = carById(a._[0] ?? 'brannock-bulwark-gt'), min = +(a.min ?? -0.7), p = { x: 0, y: 0, z: 0 };
for (const d of TRACKS) if (!a.track || d.id === a.track) {
  const t = track(d.id), L = lineFor(t, c), n = t.n, out = []; let corner = s => t.corners.reduce((b, q) => { const e = Math.min((s - q.apex + t.length) % t.length, (q.apex - s + t.length) % t.length); return e < b[0] ? [e, q.name] : b; }, [1e9, ''])[1];
  for (const [name, lat] of [['line', i => { const q = (i * t.ds) / L.ds, k = Math.floor(q) % L.n; return L.lat[k] + (L.lat[(k + 1) % L.n] - L.lat[k]) * (q - Math.floor(q)); }], ['left', i => -t.wl[i] + 1], ['right', i => t.wr[i] - 1]]) {
    const h = Float64Array.from({ length: n }, (_, i) => t.pointAt(i * t.ds, lat(i), p).y), w = 4; let best = null;
    for (let i = 0; i < n; i++) { const g = (h[(i + w) % n] - 2 * h[i] + h[(i - w + n) % n]) / (w * w * t.ds * t.ds), v = L.speed[Math.min(L.n - 1, Math.floor(i * t.ds / L.ds))], q = (g * v * v) / 9.81; if (Math.abs(q) > Math.abs(min)) { if (best && i - best.i1 < 60 && Math.sign(q) === Math.sign(best.q)) { best.i1 = i; if (Math.abs(q) > Math.abs(best.q)) { best.q = q; best.s = i * t.ds; best.v = v; } } else { if (best) out.push(best); best = { i1: i, q, s: i * t.ds, v, name }; } } }
    if (best) out.push(best);
  }
  console.log(d.id.padEnd(12), out.filter(o => o.q < 0 || o.q > 1.2).map(o => `${o.name} ${o.s.toFixed(0)} (${corner(o.s)}) ${o.q.toFixed(2)}`).join('; ') || 'calm');
}
