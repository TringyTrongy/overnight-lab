// The race world with the real car model.
import { describe, expect, it } from 'vitest';
import { CARS, carById, defaultSetup } from '../src/cars/index';
import { DEG, mod } from '../src/core/math';
import { defaultAssists, defaultEnvironment, type SimEvent } from '../src/core/types';
import { worstDamage } from '../src/physics/damage';
import { Vehicle } from '../src/physics/vehicle';
import { RaceWorld } from '../src/physics/world';
import { TrackModel } from '../src/track/model';
import { testOval } from './fixtures';
import { flatOval } from './world-mock';

const hills = new TrackModel(testOval()), flat = new TrackModel(flatOval());
const car = (id = 'stallard') => { const s = carById(CARS.some(c => c.id === id) ? id : CARS[0].id); return new Vehicle(s, defaultSetup(s), defaultAssists()); };
const speed = (v: Vehicle) => Math.hypot(v.state.vel.x, v.state.vel.y, v.state.vel.z), ok = (v: Vehicle) => Number.isFinite(v.state.pos.x + v.state.quat.x + v.state.angVel.y) && v.faults === 0;
const count = (e: SimEvent[], t: string) => e.filter(x => x.type === t).length;
/** Turns a placed car by yaw (left) and roll (right side down) about its own axes. */
function turn(v: Vehicle, yaw: number, roll = 0) { const q = v.state.quat, mul = (x: number, y: number, z: number, w: number) => { const a = { ...q }; q.w = a.w * w - a.x * x - a.y * y - a.z * z; q.x = a.w * x + a.x * w + a.y * z - a.z * y; q.y = a.w * y - a.x * z + a.y * w + a.z * x; q.z = a.w * z + a.x * y - a.y * x + a.z * w; }; mul(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)); mul(Math.sin(roll / 2), 0, 0, Math.cos(roll / 2)); }
const upY = (v: Vehicle) => 1 - 2 * (v.state.quat.x ** 2 + v.state.quat.z ** 2);

describe('race world with real cars', () => {
  it('a rolling field on a hilly track makes no contact by itself', () => { const w = new RaceWorld(hills, defaultEnvironment()); for (let i = 0; i < 6; i++) { w.add(car(CARS[i % CARS.length].id)); w.teleport(i, 100 - i * 14, 0, 30); } for (let i = 0; i < 500; i++) w.step(); expect(count(w.events, 'hit')).toBe(0); expect(count(w.events, 'scrape')).toBe(0); w.vehicles.forEach(v => expect(ok(v)).toBe(true)); });
  it('hitting concrete at 50 m/s from 40 degrees: hurt, slower, still inside, still finite', () => {
    const t = new TrackModel(testOval({ pit: undefined, defaultWall: { offset: 9, type: 'concrete' } })); for (const spec of CARS) { const w = new RaceWorld(t, defaultEnvironment()), v = car(spec.id); w.add(v); w.teleport(0, 200, 4, 50); turn(v, -40 * DEG); const c = Math.cos(-40 * DEG), s = Math.sin(-40 * DEG), { x, z } = v.state.vel; v.state.vel.x = x * c + z * s; v.state.vel.z = -x * s + z * c; v.controls.brake = 1; let g = 0, flip = 1;
      for (let i = 0; i < 6000; i++) { w.step(); g = Math.max(g, Math.hypot(v.state.gLong, v.state.gLat)); flip = Math.min(flip, upY(v)); expect(Math.abs(v.state.lat)).toBeLessThan(15); } console.log(spec.id.padEnd(14), 'end speed', speed(v).toFixed(2), 'worst damage', worstDamage(v.state.damage).toFixed(2), 'peak g reading', g.toFixed(0), 'least up.y', flip.toFixed(2)); expect(ok(v)).toBe(true); expect(worstDamage(v.state.damage)).toBeGreaterThan(0.4); expect(speed(v)).toBeLessThan(1); expect(count(w.events, 'hit')).toBeGreaterThan(0); }
  });
  it('12 real cars pile up and come to rest', () => {
    const w = new RaceWorld(flat, defaultEnvironment()); for (let i = 0; i < 12; i++) { const v = car(CARS[(i * 5) % CARS.length].id); w.add(v); w.teleport(i, 420 - i * 10, i % 3 - 1, 45); v.controls.brake = i === 0 ? 1 : i < 4 ? 0.3 : 0.6; v.controls.steer = i === 0 ? 1 : 0; }
    let top = 0; for (let i = 0; i < 6000; i++) { w.step(); if (i % 50 === 0) for (const v of w.vehicles) top = Math.max(top, speed(v)); } const rest = w.vehicles.map(speed); console.log('pile-up: hits', count(w.events, 'hit'), 'fastest ever', top.toFixed(1), 'at rest', Math.max(...rest).toExponential(1), 'rolled', w.vehicles.filter(v => upY(v) < 0.5).length, 'energy cuts', w.collisions.energyCuts);
    expect(count(w.events, 'hit')).toBeGreaterThan(3); expect(top).toBeLessThan(52); expect(Math.max(...rest)).toBeLessThan(0.3); w.vehicles.forEach(v => expect(ok(v)).toBe(true));
  });
  it('repeats exactly', () => { const go = () => { const w = new RaceWorld(hills, defaultEnvironment(), { seed: 3, timeScale: 10, weather: [{ t: 0, rain: 0, cloud: 0 }, { t: 3, rain: 1, cloud: 1 }] }); for (let i = 0; i < 6; i++) { const v = car(CARS[i].id); w.add(v); w.teleport(i, 200 - i * 9, 0, 40 + i * 3); v.controls.throttle = i / 6; v.controls.brake = i ? 0 : 1; } for (let i = 0; i < 1500; i++) w.step(); return JSON.stringify([w.vehicles.map(v => v.state), w.events, w.env]); }, a = go(); expect(a).toBe(go()); expect(a).toContain('"hit"'); });
  it('a car on its roof slides, sparks and stops; the world notices', () => { const w = new RaceWorld(flat, defaultEnvironment()), v = car(); w.add(v); w.teleport(0, 100, 0, 25); turn(v, 0, Math.PI); v.state.pos.y += 0.9; for (let i = 0; i < 5000; i++) w.step(); console.log('roof: end speed', speed(v).toExponential(1), 'up.y', upY(v).toFixed(2), 'bottom events', count(w.events, 'bottom'), 'rolledFor', w.rolledFor[0].toFixed(1)); expect(ok(v)).toBe(true); expect(speed(v)).toBeLessThan(0.3); expect(count(w.events, 'bottom')).toBeGreaterThan(5); expect(w.rolledFor[0]).toBeGreaterThan(3); w.resetToTrack(0); expect(upY(v)).toBeGreaterThan(0.95); for (let i = 0; i < 100; i++) w.step(); expect(w.rolledFor[0]).toBe(0); });
  it('a car dropped on another one does not explode', () => { const w = new RaceWorld(flat, defaultEnvironment()), a = car(), b = car(); w.add(a); w.add(b); w.teleport(0, 100, 0); w.teleport(1, 100.7, 0.4); turn(b, 0.4); b.state.pos.y += 1.7; a.controls.brake = b.controls.brake = 1; let top = 0; for (let i = 0; i < 3000; i++) { w.step(); top = Math.max(top, speed(a), speed(b)); } console.log('stacked: fastest', top.toFixed(1), 'end', speed(a).toFixed(3), speed(b).toFixed(3), 'height difference', (b.state.pos.y - a.state.pos.y).toFixed(2)); expect(ok(a) && ok(b)).toBe(true); expect(top).toBeLessThan(9); /* it lands at 5.8 */ });
  it('following closely is faster flat out than running alone', () => {
    const run = (gap: number) => { const w = new RaceWorld(flat, { ...defaultEnvironment(), windX: 0, windZ: 0 }), lead = car(), v = car(); w.add(v); w.add(lead); const c = flat.corners.reduce((a, b) => (mod(b.s0 - a.s1, flat.length) > 300 ? a : b)), s0 = c.s1 + 170; w.teleport(0, s0, 0, 55); w.teleport(1, s0 + gap, 0, 55); v.controls.throttle = lead.controls.throttle = 1; for (let i = 0; i < 700; i++) w.step(); return { v: v.state.speed, draft: v.state.draft, drag: v.state.drag }; }; const tow = run(14), alone = run(400); console.log('after 1.4 s flat out from 55 m/s: alone', alone.v.toFixed(2), 'in the tow', tow.v.toFixed(2), 'm/s, drag', alone.drag.toFixed(0), tow.drag.toFixed(0), 'N, draft', tow.draft.toFixed(2)); expect(tow.v).toBeGreaterThan(alone.v + 0.15); expect(tow.drag).toBeLessThan(alone.drag * 0.82);
  });
});
