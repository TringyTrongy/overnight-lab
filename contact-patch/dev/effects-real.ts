// The same scenes as effects-lab, drawn by the real Renderer with real cars, road and scenery. Same parameters, plus &q=medium.
import { TrackModel } from '../src/track/model';
import { TRACKS } from '../src/track/library';
import { CARS, findCar } from '../src/cars';
import { defaultEnvironment } from '../src/core/types';
import { mod } from '../src/core/math';
import { Renderer } from '../src/render/renderer';
import { presetQuality } from '../src/render/quality';
import type { CameraMode } from '../src/render/types';
import { SimDrive, type Act } from './effects-sim';
import { frameOf } from './lab-stage';
const page = new URLSearchParams(location.search), win = window as any, getN = (q: URLSearchParams) => (k: string, d: number) => Number(q.get(k) ?? d), pn = getN(page);
const track = new TrackModel(TRACKS.find(t => t.id === page.get('track')) ?? TRACKS[pn('ti', 1)]), pick = (page.get('car') ?? '').split(',').map(findCar).filter(c => !!c), race = CARS.filter(c => c.class === 'gt' || c.class === 'proto'), n = pn('cars', 3), specs = Array.from({ length: n }, (_, i) => (pick.length ? pick[i % pick.length]! : race[i % race.length]));
const quality = { ...presetQuality((page.get('q') ?? 'medium') as any), dynamicResolution: false, renderScale: pn('scale', 1), scenery: pn('scenery', 0.5), particles: pn('particles', 1) }, paints = ['#b3261e', '#e8e4da', '#1f4e8c', '#d99a1c', '#2c6e49', '#5b2a6e', '#101214', '#c4c7ca'];
const gl = document.createElement('canvas'), R = new Renderer(gl, quality), r = R as any, out = document.getElementById('c') as HTMLCanvasElement, c2 = out.getContext('2d')!, visuals = specs.map((spec, i) => ({ spec, paint: paints[i % 8], number: i + 1, name: `Car ${i + 1}` }));
await R.setCars(visuals); await R.loadTrack(track, defaultEnvironment());
/** Plays one scene and draws its strip. `s` takes the same parameters as effects-lab. */
win.scene = (s: string): string[] => {
  const q = new URLSearchParams(s), num = getN(q), strip = num('strip', 1), cols = strip > 1 ? num('cols', 2) : 1, W = Math.floor(innerWidth / cols), H = strip > 1 ? Math.floor((W * 9) / 16) : innerHeight; R.resize(W, H, 1);
  const env = { ...defaultEnvironment(), wetness: num('wet', 0), rain: num('rain', 0), cloud: num('cloud', 0.25), timeOfDay: num('hour', 15), windX: num('wx', 2), windZ: num('wz', 1) };
  let start = num('start', 60); if (q.has('corner')) start = track.corners[num('corner', 0) % track.corners.length].s0 + num('from', -200);
  const sim = new SimDrive(track, specs, { act: (q.get('act') ?? 'race') as Act, start: mod(start, track.length), gap: num('gap', 14), vmax: num('vmax', 84), grip: num('grip', 1.7), fixedSpeed: num('v', 0), off: num('off', 2.6) }), f = frameOf(sim.snaps, n, env, (q.get('cam') ?? 'chase') as CameraMode);
  f.focus = num('focus', 0); f.look.yaw = num('yaw', 0); f.look.pitch = num('pitch', 0); f.look.zoom = num('zoom', 1); f.look.back = q.has('back'); const dt = 1 / 60, info: string[] = []; out.width = W * cols; out.height = H * Math.ceil(strip / cols);
  r.effects.clear(); r.rig.reset(); r.rig.settings.director = q.has('battles') ? 'battles' : 'focus'; R.cut(); r.light.snapExposure();
  const step = () => { sim.step(dt); f.dt = dt; f.time = sim.time; f.events = sim.events; }, quiet = () => { step(); r.rig.update(f, r.ctx, R.cars); r.effects.update(f, r.ctx); };
  const upTo = (t: number) => { while (sim.time < t - 3 * dt) quiet(); step(); R.frame(f); step(); R.frame(f); }, hit = num('hit', -1);
  for (let i = 0; i < strip; i++) {
    if (i === 0 && hit > 0) { while (sim.time < hit) quiet(); step(); f.events = [{ type: 'hit', car: 0, other: null, impulse: num('impulse', 8000), x: sim.snaps[0], y: sim.snaps[1], z: sim.snaps[2] + 1, nx: 0, nz: -1, wall: 'concrete' }]; r.effects.update(f, r.ctx); }
    upTo(num('t', 4) + i * num('every', 0.4)); c2.drawImage(gl, (i % cols) * W, Math.floor(i / cols) * H, W, H); const sh = r.rig.director.shot, s = r.effects.stats(f.time); info.push([sim.time.toFixed(2), Math.round(Math.hypot(sim.snaps[7], sim.snaps[9]) * 3.6) + 'km/h', 'fov ' + R.camera.fov.toFixed(1), f.camera === 'tv' ? `${sh.kind} ${sh.cam?.kind} ${sh.cam?.id}` : f.camera, `fx ${s.drawCalls} calls ${s.puffs} puffs ${s.streaks} streaks`, `all ${R.stats().drawCalls}`].join(' | '));
  }
  return info;
};
win.R = R; if (!page.has('wait')) win.__info = win.scene(location.search); win.__ready = true;
