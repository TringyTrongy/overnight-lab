import { describe, expect, it } from 'vitest';
import { DEG, mod } from '../src/core/math';
import { Rng } from '../src/core/rng';
import { PHYS_DT, type SimEvent, type WallType } from '../src/core/types';
import { CAR_RADIUS, CollisionWorld, PIT_WALL_HALF, WALL_PROPS, pitWallAt, pitWallSpan, restitution } from '../src/physics/collision';
import { repairDamage, repairSeconds, severity, worstDamage } from '../src/physics/damage';
import { TrackModel } from '../src/track/model';
import { MockCar, mockSpec, flatOval, totals } from './world-mock';

const TYPES: WallType[] = ['armco', 'tyres', 'concrete', 'fence'];
const track = new TrackModel(flatOval({ pit: undefined }), { terrain: false }), pitTrack = new TrackModel(flatOval(), { terrain: false });
const ACTIVE = new Uint8Array(64).fill(1), env = {} as never;
/** Puts a car at track coordinates turned by `yaw` (positive left) from the direction of travel. */
function put(t: TrackModel, c: MockCar, s: number, lat: number, yaw = 0, speed = 0): MockCar {
  const o = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 } }; t.poseAt(s, lat, o); const d = { x: 0, y: 0, z: 0 }; t.dirAt(s, d); const a = Math.atan2(-d.z, d.x) + yaw; o.quat = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }; c.place(t, o.pos, o.quat, speed); return c;
}
const run = (w: CollisionWorld, cars: MockCar[], t: TrackModel) => { for (const c of cars) c.step(PHYS_DT, t, env); w.locate(cars, ACTIVE); w.step(cars, PHYS_DT); };
/** How far the outline of a car is past the wall on its worst point, m. */
function past(t: TrackModel, c: MockCar): number {
  let m = -9; const q = { s: 0, lat: 0 }, h = c.spec.halfExtents, b = c.spec.boxCentre, y = c.state.quat, a = 2 * Math.atan2(y.y, y.w), cs = Math.cos(a), sn = Math.sin(a), r = CAR_RADIUS;
  for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const X = b.x + i * (h.x - r), Z = b.z + j * (h.z - r); t.project(c.state.pos.x + X * cs + Z * sn, c.state.pos.z - X * sn + Z * cs, -1, q); m = Math.max(m, q.lat + r - t.wallAt(q.s, 'R'), -q.lat + r - t.wallAt(q.s, 'L')); }
  return m;
}
const hits = (e: SimEvent[]) => e.filter(x => x.type === 'hit');

describe('car against car', () => {
  it('conserves linear and angular momentum and never gains energy, in 400 random hits', () => {
    const r = new Rng(7); let contacts = 0, worstE = 0, cuts = 0;
    for (let k = 0; k < 400; k++) {
      const w = new CollisionWorld(track), a = put(track, new MockCar(mockSpec(r.range(600, 1700)), 'free'), 300, 0, r.range(-3, 3)), b = put(track, new MockCar(mockSpec(r.range(600, 1700)), 'free'), 300 + r.range(-3, 3), r.range(-3, 3), r.range(-3, 3));
      a.state.pos.y += 20; b.state.pos.y += 20 + r.range(-0.3, 0.3); // clear of the ground
      for (const c of [a, b]) { c.state.vel.x = r.range(-40, 40); c.state.vel.z = r.range(-40, 40); c.state.vel.y = r.range(-1, 1); c.state.angVel.x = r.range(-1, 1); c.state.angVel.y = r.range(-4, 4); c.state.angVel.z = r.range(-1, 1); }
      const cars = [a, b]; w.locate(cars, ACTIVE);
      for (let n = 0; n < 12; n++) {
        const t0 = totals(cars), p0 = cars.map(c => ({ ...c.state.pos })); w.step(cars, PHYS_DT); w.locate(cars, ACTIVE); if (!w.contacts) break; contacts++;
        const back = cars.map(c => ({ ...c.state.pos })); cars.forEach((c, i) => Object.assign(c.state.pos, p0[i])); const t1 = totals(cars); cars.forEach((c, i) => Object.assign(c.state.pos, back[i])); // angular momentum of the impulses, without the separation
        const ref = 3000 * 40; for (const x of ['x', 'y', 'z'] as const) { expect(Math.abs(t1.P[x] - t0.P[x]) / ref).toBeLessThan(1e-9); expect(Math.abs(t1.H[x] - t0.H[x]) / (ref * 300)).toBeLessThan(1e-9); }
        worstE = Math.max(worstE, (t1.E - t0.E) / t0.E);
      }
      cuts += w.energyCuts;
    }
    console.log(`contact steps ${contacts}, worst relative energy change ${worstE.toExponential(1)}, energy cuts ${cuts}`);
    expect(contacts).toBeGreaterThan(300); expect(worstE).toBeLessThan(1e-8);
  });
  it('the energy check catches a solver that would add energy', () => {
    for (const how of ['bounce', 'solver'] as const) {
      const w = new CollisionWorld(track), a = put(track, new MockCar(mockSpec(), 'free'), 200, 0, 0, 30), b = put(track, new MockCar(mockSpec(900), 'free'), 204.4, 0.6, 0.1, 0), cars = [a, b], x = w as unknown as { iterate(c: MockCar[], n: number): void; C: Float64Array; setup(c: MockCar[], k: number): void };
      if (how === 'bounce') { const f = x.setup; x.setup = function (c, k) { f.call(w, c, k); const j = k * 26 + 25; x.C[j] *= 40; }; } else { const f = x.iterate; x.iterate = function (c, n) { f.call(w, c, n); for (const m of cars) { m.state.vel.x *= 1.4; m.state.vel.z *= 1.4; } }; }
      w.locate(cars, ACTIVE); const t0 = totals(cars); w.step(cars, PHYS_DT); const t1 = totals(cars); expect(w.contacts).toBeGreaterThan(0); expect(w.energyCuts).toBeGreaterThan(0); expect(t1.E).toBeLessThanOrEqual(t0.E * (1 + 1e-9)); if (how === 'bounce') expect(t1.E).toBeLessThan(t0.E); }
  });
  it('a square rear-end hit gives the textbook speeds', () => {
    const w = new CollisionWorld(track), a = put(track, new MockCar(mockSpec(1300), 'free'), 300, 0, 0, 30), b = put(track, new MockCar(mockSpec(1300), 'free'), 304.52, 0, 0, 20); for (const c of [a, b]) { c.state.pos.y = 20; }
    b.state.quat = { ...a.state.quat }; const d = { x: 0, y: 0, z: 0 }; track.dirAt(300, d); b.state.vel = { x: d.x * 20, y: 0, z: d.z * 20 }; b.state.pos.x = a.state.pos.x + d.x * 4.52; b.state.pos.z = a.state.pos.z + d.z * 4.52;
    for (let i = 0; i < 100; i++) run(w, [a, b], track); const e = restitution(0.38, 10), va = Math.hypot(a.state.vel.x, a.state.vel.z), vb = Math.hypot(b.state.vel.x, b.state.vel.z);
    expect(vb - va).toBeCloseTo(e * 10, 1); expect(va + vb).toBeCloseTo(50, 6); expect(a.state.angVel.y).toBeCloseTo(0, 3); const h = hits(w.events); expect(h.length).toBe(1); expect((h[0] as { impulse: number }).impulse).toBeCloseTo(650 * 10 * (1 + e), -2);
  });
  it('a tap behind the rear wheel spins the car the right way (nose turns toward the side it was hit on)', () => {
    const w = new CollisionWorld(track), b = put(track, new MockCar(mockSpec(), 'hover'), 300, 0, 0, 30), a = put(track, new MockCar(mockSpec(), 'hover'), 297.6, 2.4, 0, 30); const right = { x: 0, y: 0, z: 0 }; track.dirAt(300, right); // a is on the right, moving left into b's tail
    a.state.vel.x += right.z * 4; a.state.vel.z -= right.x * 4; for (let i = 0; i < 80; i++) run(w, [a, b], track);
    expect(w.events.some(e => e.type === 'hit')).toBe(true); expect(b.state.angVel.y).toBeLessThan(-0.3); // tail pushed left = clockwise from above = yaw to the right
  });
  it('rubbing side by side for 10 s stays calm', () => {
    const w = new CollisionWorld(track), a = put(track, new MockCar(mockSpec(), 'hover'), 300, -0.95, 0, 0), b = put(track, new MockCar(mockSpec(), 'hover'), 300.1, 0.95, 0, 0), d = { x: 0, y: 0, z: 0 }; track.dirAt(300, d);
    for (const [c, sg] of [[a, 1], [b, -1]] as const) { c.force = { x: -d.z * 6000 * sg, y: 0, z: d.x * 6000 * sg }; c.yawDamp = 2; c.brake = 1.5; } let vmax = 0; const gap = () => Math.hypot(a.state.pos.x - b.state.pos.x, a.state.pos.z - b.state.pos.z); let lo = 9, hi = 0;
    for (let i = 0; i < 5000; i++) { run(w, [a, b], track); if (i > 1500) { vmax = Math.max(vmax, Math.hypot(a.state.vel.x, a.state.vel.z)); lo = Math.min(lo, gap()); hi = Math.max(hi, gap()); } }
    console.log('rubbing: peak speed', vmax.toExponential(2), 'gap range mm', ((hi - lo) * 1000).toFixed(2)); expect(vmax).toBeLessThan(0.03); expect(hi - lo).toBeLessThan(0.02); expect(hits(w.events).length).toBeLessThan(3); expect(a.state.damage.right).toBeLessThan(0.01);
  });
  it('a 12-car pile-up settles, without overlap, NaN or runaway speed', () => {
    const w = new CollisionWorld(track), r = new Rng(3), cars: MockCar[] = []; for (let i = 0; i < 12; i++) { const c = put(track, new MockCar(mockSpec(r.range(700, 1600)), 'hover'), 420 - i * 9, r.range(-2, 2), r.range(-0.15, 0.15), 45); c.brake = 9; cars.push(c); } cars[0].brake = 60;
    let E = totals(cars).E, gain = 0; for (let i = 0; i < 6000; i++) { run(w, cars, track); const e = totals(cars).E; gain = Math.max(gain, e - E); E = e; } console.log('pile-up: final energy J', E.toExponential(2), 'largest step gain J', gain.toExponential(1), 'hits', hits(w.events).length);
    expect(gain).toBeLessThan(1e-3); expect(E).toBeLessThan(1); for (const c of cars) { expect(Number.isFinite(c.state.pos.x + c.state.quat.y)).toBe(true); expect(past(track, c)).toBeLessThan(0.02); } expect(hits(w.events).length).toBeGreaterThan(5);
  });
  it('ghosts never collide', () => { const w = new CollisionWorld(track), a = put(track, new MockCar(), 300, 0, 0, 40), b = put(track, new MockCar(), 310, 0, 0, 0); w.ghost[0] = 1; for (let i = 0; i < 300; i++) run(w, [a, b], track); expect(w.events.length).toBe(0); expect(Math.hypot(b.state.vel.x, b.state.vel.z)).toBe(0); expect(a.state.damage.front).toBe(0); expect(w.overlaps([a, b], 0, 1)).toBe(false); });
});

describe('car against barrier', () => {
  for (const type of TYPES) it(`${type}: no tunnelling at 100 m/s from any angle`, () => {
    const t = new TrackModel(flatOval({ pit: undefined, defaultWall: { offset: 9, type } }), { terrain: false }), P = WALL_PROPS[type]; let deep = -9, wmax = 0, crashes = 0;
    for (let k = 0; k < 60; k++) for (const sg of [1, -1]) {
      const ang = [90, 60, 35, 15, 5][k % 5] * DEG, w = new CollisionWorld(t), c = put(t, new MockCar(mockSpec(), 'hover'), (k * 47.3) % t.length, sg * (ang < 0.3 ? 10 : 3), -sg * ang, 100); let E = totals([c]).E, reach = -9;
      for (let i = 0; i < 800; i++) { run(w, [c], t); const e = totals([c]).E; expect(e).toBeLessThanOrEqual(E * (1 + 1e-9) + 1e-6); E = e; reach = Math.max(reach, past(t, c)); } deep = Math.max(deep, reach); if (reach > -0.3) crashes++; wmax = Math.max(wmax, Math.abs(c.state.angVel.y)); if (reach > 0) expect(hits(w.events).length).toBeGreaterThan(0);
    }
    console.log(type, 'deepest', deep.toFixed(3), 'm (gives', P.crush, 'm)', 'spin', wmax.toFixed(1)); expect(deep).toBeLessThan(P.crush + 0.12); expect(crashes).toBeGreaterThan(110);
  });
  it('leaning on a wall for 10 s: no sinking, no jitter, no creep', () => {
    for (const type of TYPES) for (const yaw of [0, 8 * DEG]) {
      const t = new TrackModel(flatOval({ pit: undefined, defaultWall: { offset: 9, type } }), { terrain: false }), w = new CollisionWorld(t), c = put(t, new MockCar(), 300, t.wallAt(300, 'R') - (yaw ? 1.3 : 1), yaw), d = { x: 0, y: 0, z: 0 }; t.dirAt(300, d); c.force = { x: -d.z * 12000, y: 0, z: d.x * 12000 }; c.yawDamp = 3;
      let hurt = 0, p0 = 0, lo = 9, hi = -9, v = 0; for (let i = 0; i < 5000; i++) { run(w, [c], t); if (i > 2000) { const p = past(t, c); lo = Math.min(lo, p); hi = Math.max(hi, p); v = Math.max(v, Math.hypot(c.state.vel.x, c.state.vel.z)); } if (i === 2000) { p0 = past(t, c); hurt = c.state.damage.right; } }
      console.log('lean', type, yaw.toFixed(2), 'depth mm', (p0 * 1000).toFixed(1), 'range mm', ((hi - lo) * 1000).toFixed(2), 'speed', v.toExponential(1)); expect(hi).toBeLessThan(0.02); expect(hi - lo).toBeLessThan(0.004); expect(v).toBeLessThan(0.05); expect(c.state.damage.right).toBeCloseTo(hurt, 4);
    }
  });
  it('a shallow slide keeps most of its speed on armco, less on tyres', () => {
    const left = TYPES.map(type => { const t = new TrackModel(flatOval({ pit: undefined, defaultWall: { offset: 9, type } }), { terrain: false }), w = new CollisionWorld(t), c = put(t, new MockCar(), 300, 12, -6 * DEG, 50); c.yawDamp = 3; for (let i = 0; i < 300; i++) run(w, [c], t); return Math.hypot(c.state.vel.x, c.state.vel.z); });
    console.log('50 m/s at 6 deg, after 0.6 s:', TYPES.map((n, i) => `${n} ${left[i].toFixed(1)}`).join(', ')); expect(left[0]).toBeGreaterThan(44); expect(left[0]).toBeGreaterThan(left[1]);
  });
  it('tyre walls do less damage than concrete, and assists.damage switches it off', () => {
    const crash = (type: WallType, v: number, on = true) => { const t = new TrackModel(flatOval({ pit: undefined, defaultWall: { offset: 9, type } }), { terrain: false }), w = new CollisionWorld(t), c = put(t, new MockCar(), 300, 11, -90 * DEG, v); c.assists.damage = on; for (let i = 0; i < 400; i++) run(w, [c], t); return c.state.damage; };
    console.log('head-on front damage 5/10/20 m/s:', TYPES.map(n => `${n} ${[5, 10, 20].map(v => crash(n, v).front.toFixed(2)).join('/')}`).join(', '));
    const c = crash('concrete', 15), s = crash('tyres', 15); expect(s.front).toBeLessThan(c.front * 0.6); expect(c.front).toBeGreaterThan(0.4); expect(c.rear).toBe(0); expect(worstDamage(crash('concrete', 15, false))).toBe(0);
    expect(repairSeconds(c)).toBeGreaterThan(5); repairDamage(c, 1, true); expect(worstDamage(c)).toBe(0); expect(repairSeconds(c)).toBe(0); expect(severity(1)).toBe(0);
  });
});

describe('pit wall', () => {
  const sp = pitWallSpan(pitTrack)!, p = pitTrack.pit!;
  it('stands between the road and the lane', () => { for (let a = 0; a < sp.length; a += 5) { const s = mod(sp.s0 + a, pitTrack.length), w = pitWallAt(pitTrack, s)!, lane = pitTrack.pitOffset(s)!; expect(w * p.sign).toBeGreaterThan((p.sign > 0 ? pitTrack.wr : pitTrack.wl)[pitTrack.index(s)] + 0.8); expect(w * p.sign).toBeLessThan(lane * p.sign - p.halfWidth - 0.5); } expect(pitWallAt(pitTrack, mod(sp.s1 + 40, pitTrack.length))).toBeNull(); expect(pitWallAt(track, 0)).toBeNull(); });
  it('cannot be crossed from either side at 100 m/s', () => {
    for (let k = 0; k < 40; k++) for (const from of [-1, 1]) { const s = mod(sp.s0 + 25 + (k * (sp.length - 50)) / 40, pitTrack.length), wl = pitWallAt(pitTrack, s)!, ang = [90, 50, 20][k % 3] * DEG, w = new CollisionWorld(pitTrack), c = put(pitTrack, new MockCar(), s, wl + from * 3.2, from * ang, 100), q = { s: 0, lat: 0 }; // from +1: on the right, heading left
      for (let i = 0; i < 200; i++) { run(w, [c], pitTrack); pitTrack.project(c.state.pos.x, c.state.pos.z, -1, q); const at = pitWallAt(pitTrack, q.s); if (at === null) break; expect((q.lat - at) * from).toBeGreaterThan(PIT_WALL_HALF + 0.5); } expect(hits(w.events).length).toBeGreaterThan(0); }
  });
  it('its end stops a car head-on', () => { for (const off of [0, 0.4, -0.7]) { const w = new CollisionWorld(pitTrack), s = mod(sp.s0 - 12, pitTrack.length), c = put(pitTrack, new MockCar(), s, pitWallAt(pitTrack, sp.s0)! + off, 0, 60); let deepest = -9; for (let i = 0; i < 400; i++) { run(w, [c], pitTrack); const a = mod(c.state.s - sp.s0 + 50, pitTrack.length) - 50; if (Math.abs(c.state.lat - pitWallAt(pitTrack, sp.s0)!) < 0.6) deepest = Math.max(deepest, a); } console.log('post', off, deepest.toFixed(2), c.state.speed.toFixed(1), c.state.angVel.y.toFixed(2), JSON.stringify(c.state.damage), JSON.stringify(w.events[0])); expect(hits(w.events).length).toBeGreaterThan(0); expect(deepest).toBeLessThan(-0.9); expect(c.state.damage.front).toBeGreaterThan(0.2); } });
});
