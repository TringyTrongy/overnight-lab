// Stepping cost of one car on the oval, in CPU time: a driven lap is recorded, then its controls are replayed without the driver.
// node --import ./tools/drive-ts.mjs tools/drive-speed.mjs [car-id | all] [repeats]
const { CARS, defaultSetup } = await import('../src/cars/index.ts'); const B = await import('../tests/vehicle-bench.ts'); const { TrackModel } = await import('../src/track/model.ts'); const { testOval } = await import('../tests/fixtures.ts'); const { Vehicle } = await import('../src/physics/vehicle.ts');
const tr = new TrackModel(testOval()), env = B.calm(), arg = process.argv[2] ?? 'all', reps = +(process.argv[3] ?? 4), N = 20000, cpu = () => { const u = process.cpuUsage(); return u.user + u.system; }, g = { height: 0, nx: 0, ny: 1, nz: 0, surface: 0, grip: 1, drag: 0, s: 0, lat: 0 };
const slot = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, s: 0, lat: 0 }; tr.gridSlot(0, slot); let sum = 0, cnt = 0;
for (const c of CARS) if (arg === 'all' || c.id === arg) {
  const v = new Vehicle(c, defaultSetup(c), B.aids()), d = new B.PathDriver(v, 0.7), tape = new Float64Array((N / 5) * 3); v.place(tr, slot.pos, slot.quat);
  for (let i = 0; i < N; i++) { if (i % 5 === 0) { d.drive(v, tr, 0.01); const k = (i / 5) * 3; tape[k] = v.controls.steer; tape[k + 1] = v.controls.throttle; tape[k + 2] = v.controls.brake; } v.step(0.002, tr, env); }
  let best = Infinity; for (let r = 0; r < reps; r++) { v.reset(); v.place(tr, slot.pos, slot.quat); const t = cpu(); for (let i = 0; i < N; i++) { if (i % 5 === 0) { const k = (i / 5) * 3; v.controls.steer = tape[k]; v.controls.throttle = tape[k + 1]; v.controls.brake = tape[k + 2]; } v.step(0.002, tr, env); } const e = (cpu() - t) / N; if (e < best) best = e; }
  sum += best; cnt++; console.log(c.id.padEnd(24), best.toFixed(2), 'us/step');
}
let h = 0, x = 0; const t = cpu(); for (let i = 0; i < 400000; i++) { h = tr.sample(slot.pos.x + (i % 50) * 0.2, slot.pos.z, h, g); x += g.height; } console.log('mean'.padEnd(24), (sum / cnt).toFixed(2), 'us/step, of which 4 ground queries', (((cpu() - t) / 400000) * 4).toFixed(2), 'us', x === 0 ? '' : '');
