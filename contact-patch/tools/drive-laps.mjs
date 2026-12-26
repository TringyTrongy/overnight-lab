// Drives every car round the test oval with the plain path driver, and times the stepping: node --import ./tools/drive-ts.mjs tools/drive-laps.mjs [id-part] [pace]
const { CARS } = await import('../src/cars/index.ts'); const B = await import('../tests/vehicle-bench.ts'); const { TrackModel } = await import('../src/track/model.ts'); const { testOval } = await import('../tests/fixtures.ts');
const { Vehicle } = await import('../src/physics/vehicle.ts'); const { defaultSetup } = await import('../src/cars/index.ts');
const tr = new TrackModel(testOval()), env = B.calm(), pick = process.argv[2] ?? '', pace = +(process.argv[3] ?? 0.8);
console.log(`oval ${tr.length.toFixed(0)} m, pace ${pace}\ncar`.padEnd(40), 'laps  best   worst-off  vmax  gLat  absT  us/step');
for (const c of CARS) if (c.id.includes(pick)) {
  const v = new Vehicle(c, defaultSetup(c), B.aids()), slot = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, s: 0, lat: 0 }; tr.gridSlot(0, slot); v.place(tr, slot.pos, slot.quat);
  const d = new B.PathDriver(v, pace), n = 90 * 500; let vm = 0, gl = 0, tq = 0, spent = 0;
  for (let i = 0; i < n; i++) { if (i % 5 === 0) d.drive(v, tr, 0.01); if (i === 3000) d.worst = 0; const t = performance.now(); v.step(0.002, tr, env); spent += performance.now() - t; const s = v.state; vm = Math.max(vm, s.speed); gl = Math.max(gl, Math.abs(s.gLat)); tq = Math.max(tq, Math.abs(s.steerTorque)); }
  console.log(c.id.padEnd(24), String(d.laps).padStart(4), d.bestLap.toFixed(2).padStart(7), d.worst.toFixed(2).padStart(8), (vm * 3.6).toFixed(0).padStart(8), gl.toFixed(2).padStart(6), tq.toFixed(1).padStart(5), ((spent * 1000) / n).toFixed(2).padStart(7), v.faults || '');
}
