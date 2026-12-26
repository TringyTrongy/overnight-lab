// Measures every car: node --import ./tools/drive-ts.mjs tools/drive-table.mjs [id-part] 
const { CARS } = await import('../src/cars/index.ts'); const B = await import('../tests/vehicle-bench.ts');
const pick = process.argv[2] ?? '', f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-').padStart(7);
console.log('car'.padEnd(24), '  0-100  0-200   1/4m    top  gear    rpm 100-0 200-0  g@50m g@150m   US°/g  limF limR   Nm max');
for (const c of CARS) if (c.id.includes(pick)) {
  const s = B.sprint(c), a = B.radiusRun(c, 50), b = B.radiusRun(c, 150), e = a.states.reduce((p, q) => (q.ay > p.ay ? q : p)); console.log(c.id.padEnd(24), f(s.t100, 2), f(s.t200, 2), f(s.quarter, 2), f(s.top, 0), String(s.topGear).padStart(3), f(s.topRpm, 0), f(B.braking(c, 100)), f(B.braking(c, 200)), f(a.max, 2), f(b.max, 2), f(B.understeer(a.states), 2), f(e.slipF * -57.3), f(e.slipR * -57.3), f(a.states.reduce((p, q) => Math.max(p, -q.torque), 0)));
}
