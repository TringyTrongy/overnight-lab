// node tools/track-report.mjs [file name in src/track/library, e.g. coast] [--corners]
// Prints length, height, radii, grades, vertical curvature, estimated speeds and how far the straights moved to close the loop.
import './track-hooks.mjs'; import fs from 'node:fs';
const { TrackModel } = await import('../src/track/model.ts'), { trackStats, roughSpeeds, brakingZones } = await import('../src/track/stats.ts');
const args = process.argv.slice(2), only = args.filter(a => !a.startsWith('--')), dir = new URL('../src/track/library/', import.meta.url);
for (const f of fs.readdirSync(dir)) {
  const id = f.replace('.ts', ''); if (only.length && !only.includes(id)) continue;
  try {
    const info = {}, t0 = performance.now(), def = (await import(new URL(f, dir))).build(info), t1 = performance.now(), t = new TrackModel(def, { terrain: false }), t2 = performance.now(), st = trackStats(t), v = roughSpeeds(t);
    let vc = 0, vi = 0, ci = 0, air = 0, ai = 0; for (let i = 0; i < t.n; i++) { const k = (t.grade[(i + 3) % t.n] - t.grade[(i + t.n - 3) % t.n]) / (6 * t.ds), g = (-k * v[i] * v[i]) / 9.81; if (g > air) { air = g; ai = i; } if (Math.abs(k) > vc) { vc = Math.abs(k); vi = i; } if (Math.abs(t.curvature[i]) > Math.abs(t.curvature[ci])) ci = i; }
    console.log(`\n${def.name} [${id}] ${(st.length / 1000).toFixed(2)} km, ${st.corners} corners (${st.left} L ${st.right} R), ${def.points.length} points, closing ${info.closing.toFixed(1)} m, build ${(t1 - t0).toFixed(0)} ms, model ${(t2 - t1).toFixed(0)} ms`);
    console.log(`  height ${st.elevation.toFixed(0)} m, grade max ${(st.maxGrade * 100).toFixed(1)} %, min radius ${st.minRadius.toFixed(1)} m at ${(ci * t.ds).toFixed(0)}, tightest vertical radius ${(1 / vc).toFixed(0)} m at ${(vi * t.ds).toFixed(0)}, crest lift ${air.toFixed(2)} g at ${(ai * t.ds).toFixed(0)}, straight ${st.longestStraight.toFixed(0)} m, top ${(st.topSpeed * 3.6).toFixed(0)} km/h, lap ~${st.lapTime.toFixed(0)} s`);
    let ek = 0, ei = 0, opp = 0, oi = 0; for (let i = 0; i < t.n; i++) { const q = Math.floor(((i * t.ds + info.origin) % info.length) / info.ds) % info.design.length, k = -info.design[q], e = Math.abs(k - t.curvature[i]); if (e > ek) { ek = e; ei = i; } if (Math.abs(k) < 1e-4 && e > opp) { opp = e; oi = i; } }
    console.log(`  spline error ${ek.toFixed(4)} 1/m at ${(ei * t.ds).toFixed(0)} (design ${info.design[Math.floor(((ei * t.ds + info.origin) % info.length) / info.ds) % info.design.length].toFixed(4)}), on straights ${opp.toFixed(5)} at ${(oi * t.ds).toFixed(0)}`);
    console.log('  passing: ' + brakingZones(t).slice(0, 5).map(b => `${b.corner} ${(b.from * 3.6).toFixed(0)}>${(b.to * 3.6).toFixed(0)}`).join(', '));
    if (args.includes('--corners')) { for (const c of info.corners) console.log(`  ${c.name.padEnd(18)} ${c.dir} r${c.radius} ${c.angle.toFixed(0)}° at ${c.s.toFixed(0)}, ${(v[t.index(c.s)] * 3.6).toFixed(0)} km/h; then ${info.straights.find(s => s.after === c.name)?.length.toFixed(0) ?? '-'} m (${info.straights.find(s => s.after === c.name)?.change.toFixed(1)})`); console.log('  model corners: ' + t.corners.map(c => `${c.name}(${c.radius.toFixed(0)})`).join(', ')); }
  } catch (e) { console.log(`\n${id}: ${e.message}`); if (e.constructor.name !== 'LayoutError') console.log(e.stack); }
}
