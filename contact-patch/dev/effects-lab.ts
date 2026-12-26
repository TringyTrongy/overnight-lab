// ?track=coast&cars=4&act=race&cam=chase&t=6&every=0.25&strip=1&wet=0&rain=0&hour=15&cloud=0.3&start=100&car=oriole&particles=1&vmax=80
// Drives synthetic cars for t seconds, then draws a strip of frames `every` seconds apart into one canvas.
import * as THREE from 'three';
import { TrackModel } from '../src/track/model';
import { TRACKS } from '../src/track/library';
import { CARS, findCar } from '../src/cars';
import { SimDrive, type Act } from './effects-sim';
import { Stage, frameOf } from './lab-stage';
import { createEffects } from '../src/render/effects';
import { CameraRig } from '../src/render/cameras';
import type { CameraMode } from '../src/render/types';
import { mod } from '../src/core/math';
const q = new URLSearchParams(location.search), num = (k: string, d: number) => Number(q.get(k) ?? d), str = (k: string, d: string) => q.get(k) ?? d;
const def = TRACKS.find(t => t.id === str('track', '')) ?? TRACKS[num('ti', 1)], track = new TrackModel(def);
const cars = str('car', '').split(',').map(findCar).filter(c => !!c), race = CARS.filter(c => c.class === 'gt' || c.class === 'proto'), n = num('cars', 3), specs = Array.from({ length: n }, (_, i) => (cars.length ? cars[i % cars.length]! : race[i % race.length]));
const strip = num('strip', 1), colsN = strip > 1 ? num('cols', Math.min(3, strip)) : 1, W = Math.floor(innerWidth / colsN), H = strip > 1 ? Math.floor((W * 9) / 16) : innerHeight;
const env = { wetness: num('wet', 0), rain: num('rain', 0), cloud: num('cloud', 0.25), timeOfDay: num('hour', 15), windX: num('wx', 2), windZ: num('wz', 1) };
const canvas = document.getElementById('c') as HTMLCanvasElement, gl = document.createElement('canvas'), st = new Stage(gl, track, specs, env, W, H); st.ctx.quality.particles = num('particles', 1);
let start = num('start', 60); if (q.has('corner')) start = track.corners[num('corner', 0) % track.corners.length].s0 + num('from', -200);
const sim = new SimDrive(track, specs, { act: str('act', 'race') as Act, start: mod(start, track.length), gap: num('gap', 14), vmax: num('vmax', 84), grip: num('grip', 1.7), fixedSpeed: num('v', 0), off: num('off', 2.6) });
const fx = createEffects(track, st.ctx, n, st.visuals, st.cars); st.scene.add(fx.group); const rig = new CameraRig(track); rig.setCars(st.visuals); if (q.has('battles')) rig.settings.director = 'battles';
const f = frameOf(sim.snaps, n, st.env, str('cam', 'chase') as CameraMode); f.focus = num('focus', 0); f.look.yaw = num('yaw', 0); f.look.pitch = num('pitch', 0); f.look.zoom = num('zoom', 1); f.look.back = q.has('back');
const dt = 1 / num('fps', 60), info: unknown[] = []; canvas.width = W * colsN; canvas.height = H * Math.ceil(strip / colsN); canvas.style.width = canvas.width + 'px'; const c2 = canvas.getContext('2d')!;
const tick = () => { sim.step(dt); f.dt = dt; f.time = sim.time; f.events = str('ev', '1') === '1' ? sim.events : []; rig.update(f, st.ctx, st.cars); fx.update(f, st.ctx); };
const hit = num('hit', -1);
const custom = (window as any); custom.api = { sim, fx, rig, st, f, tick };
const until = num('t', 4); let hitDone = false;
while (sim.time < until - 1e-6) { tick(); if (hit >= 0 && !hitDone && sim.time >= hit) { hitDone = true; const P = sim.snaps; (sim.events as any).push({ type: 'hit', car: 0, other: null, impulse: num('impulse', 8000), x: P[0] + 0.5, y: P[1], z: P[2] + 1, nx: 0, nz: -0.6, wall: str('wall', 'concrete') }); f.time += 1e-4; fx.update({ ...f, events: sim.events, time: f.time }, st.ctx); sim.time += 1e-4; } }
for (let i = 0; i < strip; i++) {
  if (i) { const e = sim.time + num('every', 0.25); while (sim.time < e - 1e-6) tick(); }
  st.place(f, rig.interior); st.renderer.info.reset(); st.render(new THREE.Vector3(sim.snaps[f.focus * 52], sim.snaps[f.focus * 52 + 1], sim.snaps[f.focus * 52 + 2])); c2.drawImage(gl, (i % colsN) * W, Math.floor(i / colsN) * H);
  const shot = rig.director.shot; info.push({ t: +sim.time.toFixed(2), kmh: Math.round(Math.hypot(sim.snaps[7], sim.snaps[9]) * 3.6), fov: +st.camera.fov.toFixed(1), ...(f.camera === 'tv' ? { shot: shot.kind, cam: shot.cam?.kind, id: shot.cam?.id } : {}), ...fx.stats(f.time), capacity: undefined });
}
custom.__info = info; custom.__ready = true;
