import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TrackModel } from '../src/track/model';
import { TRACKS } from '../src/track/library';
import { CARS } from '../src/cars';
import { Snap, type TrackDef } from '../src/core/types';
import { mod } from '../src/core/math';
import { CameraRig } from '../src/render/cameras';
import { Spring, Tracker, lag } from '../src/render/camera/spring';
import { coverage, generateTvCameras, insideCorridor, sees } from '../src/render/camera/tv';
import { Director, MIN_SHOT } from '../src/render/camera/director';
import type { CameraMode, FrameInput, RenderContext } from '../src/render/types';
import { SimDrive } from '../dev/effects-sim';
import { testOval } from './fixtures';

const models = new Map<string, TrackModel>(), model = (d: TrackDef) => { let m = models.get(d.id); if (!m) models.set(d.id, (m = new TrackModel(d))); return m; };
const ctxOf = (track: TrackModel) => ({ camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 5000), track, quality: { particles: 1 } }) as unknown as RenderContext;
const frame = (sim: SimDrive, camera: CameraMode, dt: number): FrameInput => ({ dt, time: sim.time, snaps: sim.snaps, carCount: sim.n, focus: 0, camera, env: {} as any, events: sim.events, paused: false, look: { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: null, startLights: -1 });
const gt = CARS.filter(c => c.class === 'gt'), MODES: CameraMode[] = ['cockpit', 'hood', 'bumper', 'chase', 'far', 'tv', 'orbit', 'heli', 'wheel', 'free', 'showroom'];
const visuals = (n: number) => Array.from({ length: n }, (_, i) => ({ spec: gt[i % gt.length], paint: '#fff', number: i, name: '' }));

describe('springs', () => {
  it('give the same motion at any step', () => {
    const run = (n: number, z: number) => { const s = new Spring(); s.v = 2; for (let i = 0; i < n; i++) s.step(1 / n, 9, z, 14); return s.x; };
    for (const z of [0.4, 0.8, 1]) { const ref = run(1000, z); for (const n of [1, 7, 20, 240]) expect(run(n, z)).toBeCloseTo(ref, 9); }
    const l = (n: number) => { let e = 0; for (let i = 0; i < n; i++) e = lag(e, 1.3 / n, 0.2, 1 / n); return e; }; expect(l(20)).toBeCloseTo(l(240), 9); expect(l(240)).toBeCloseTo(-1.3 * 0.2 * (1 - Math.exp(-5)), 9);
  });
  it('a tracker has no lag at a steady rate', () => { const t = new Tracker(true); t.reset(0); let a = 0; for (let i = 0; i < 300; i++) { a += 0.02; t.step(a, 1 / 60, 6, 0.75); } expect(Math.abs(t.error)).toBeLessThan(1e-3); });
});

describe.each(TRACKS.map(d => [d.id, d] as const))('TV cameras on %s', (_id, def) => {
  const t = model(def), cams = generateTvCameras(t), P = { x: 0, y: 0, z: 0 };
  it('stand outside the barriers and above the ground', () => {
    expect(cams.length).toBeGreaterThanOrEqual(Math.min(6, t.corners.length));
    for (const c of cams) { expect(insideCorridor(t, c.x, c.z, 1), `cam ${c.id}`).toBe(false); const g = t.groundHeight(c.x, c.z); expect(c.y - g).toBeGreaterThan(1.3); expect(c.y - g).toBeLessThan(24); }
  });
  it('see the road they cover', () => {
    for (const c of cams) { let n = 0, ok = 0; for (let s = c.s0; s <= c.s1; s += 12) { n++; if (sees(t, c.x, c.y, c.z, mod(s, t.length))) ok++; } expect(ok / n, `cam ${c.id} ${c.kind}`).toBeGreaterThan(0.95); }
  });
  it('leave no part of the lap unseen', () => {
    let gap = 0, worst = 0; for (let s = 0; s < t.length * 1.1; s += 10) { gap = cams.some(c => coverage(c, mod(s, t.length), t.length) >= 0) ? 0 : gap + 10; worst = Math.max(worst, gap); } expect(worst).toBeLessThanOrEqual(60);
  });
  it('mix heights', () => { expect(new Set(cams.map(c => c.kind)).size).toBeGreaterThanOrEqual(2); });
  it('cut calmly over a lap', () => {
    const d = new Director(t), sim = new SimDrive(t, [gt[0], gt[1]], { start: 50 }), cuts: number[] = []; const dt = 1 / 30;
    for (let i = 0; i < 90 * 30; i++) { sim.step(dt); if (d.update(sim.time, sim.snaps, 2, 0, false)) cuts.push(sim.time); }
    const gaps = cuts.slice(1).map((c, i) => c - cuts[i]), short = gaps.filter(g => g < 2).length; expect(cuts.length).toBeGreaterThan(7); expect(cuts.length).toBeLessThan(90 / MIN_SHOT); expect(short / Math.max(1, gaps.length)).toBeLessThan(0.12);
  });
  it('keep the car in the picture', () => {
    const rig = new CameraRig(t), ctx = ctxOf(t), sim = new SimDrive(t, gt.slice(0, 1), { start: 50 }), v = new THREE.Vector3(); rig.setCars(visuals(1)); let out = 0, n = 0;
    for (let i = 0; i < 60 * 60; i++) { sim.step(1 / 60); rig.update(frame(sim, 'tv', 1 / 60), ctx, []); if (rig.director.shot.kind !== 'track') continue; n++; v.set(sim.snaps[0], sim.snaps[1], sim.snaps[2]).project(ctx.camera); if (Math.abs(v.x) > 0.8 || Math.abs(v.y) > 0.8 || v.z > 1) out++; }
    expect(out / n).toBeLessThan(0.01);
  });
  void P;
});

describe('camera rig', () => {
  const t = model(TRACKS[1]);
  const drive = (mode: CameraMode, fps: number, secs = 9) => { const rig = new CameraRig(t), ctx = ctxOf(t), sim = new SimDrive(t, gt.slice(0, 1), { start: 200 }), rel: number[] = []; rig.settings.shake = 0; rig.setCars(visuals(1)); for (let i = 1; i <= secs * fps; i++) { for (let k = 0; k < 240 / fps; k++) sim.step(1 / 240); /* same car, seen less often */ rig.update(frame(sim, mode, 1 / fps), ctx, []); if (i % (fps / 2) === 0) rel.push(ctx.camera.position.x - sim.snaps[0], ctx.camera.position.y - sim.snaps[1], ctx.camera.position.z - sim.snaps[2]); } return rel; };
  it.each([['cockpit', 0.02], ['chase', 0.14], ['far', 0.16], ['heli', 0.5]] as const)('%s moves alike from 20 to 240 fps', (mode, tol) => {
    const ref = drive(mode, 240); for (const fps of [20, 30, 60, 120]) { const r = drive(mode, fps); let worst = 0; for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(r[i] - ref[i])); expect(worst, `${fps} fps`).toBeLessThan(tol); }
  });
  it('the car stands still in the chase picture at 330 km/h', () => {
    const o = new TrackModel(testOval()), rig = new CameraRig(o), ctx = ctxOf(o), sim = new SimDrive(o, gt.slice(0, 1), { start: 10, fixedSpeed: 92 }), v = new THREE.Vector3(), xs: number[] = [], ys: number[] = []; rig.settings.shake = 0;
    for (let i = 0; i < 60 * 3; i++) { sim.step(1 / 60); rig.update(frame(sim, 'chase', 1 / 60), ctx, []); v.set(sim.snaps[0], sim.snaps[1], sim.snaps[2]).project(ctx.camera); xs.push(v.x * 960); ys.push(v.y * 540); }
    // Jitter is motion that changes direction every frame: look at the second difference, in pixels at 1080p
    let j = 0; for (let i = 32; i < 90; i++) j = Math.max(j, Math.abs(xs[i] - 2 * xs[i - 1] + xs[i - 2]), Math.abs(ys[i] - 2 * ys[i - 1] + ys[i - 2])); expect(j).toBeLessThan(1.2);
  });
  it.each(MODES)('%s stays finite and above ground through time jumps, pauses, focus changes and bad data', mode => {
    const rig = new CameraRig(t), ctx = ctxOf(t), sim = new SimDrive(t, gt.slice(0, 2), { start: 0, act: 'offroad' }); rig.setCars(visuals(2)); const f = frame(sim, mode, 1 / 60);
    for (let i = 0; i < 700; i++) {
      sim.step(1 / 60); f.time = sim.time; f.dt = 1 / 60; f.focus = i % 211 > 160 ? 1 : 0; f.camera = i % 97 > 88 ? MODES[i % 11] : mode; f.look.yaw = Math.sin(i / 30); f.look.back = i % 50 > 40;
      if (i % 120 === 60) f.time = 5000; if (i % 120 === 61) f.time = -3; if (i % 90 === 30) f.time = f.time; if (i % 150 === 149) f.dt = 0; const keep = sim.snaps[0]; if (i % 180 === 90) sim.snaps[0] = NaN;
      rig.update(f, ctx, []); sim.snaps[0] = keep; const p = ctx.camera.position, q = ctx.camera.quaternion; for (const x of [p.x, p.y, p.z, q.x, q.y, q.z, q.w, ctx.camera.fov, ctx.camera.near]) expect(Number.isFinite(x)).toBe(true);
      if (f.camera === mode && !['cockpit', 'hood', 'bumper', 'wheel'].includes(mode) && i % 7 === 0) expect(p.y).toBeGreaterThan(t.groundHeight(p.x, p.z) + 0.05);
    }
  });
  it('chase never crosses the barrier', () => {
    const rig = new CameraRig(t), ctx = ctxOf(t), sim = new SimDrive(t, gt.slice(0, 1), { start: 0 }), o = { s: 0, lat: 0 }; const f = frame(sim, 'chase', 1 / 60);
    for (let i = 0; i < 2400; i++) { sim.step(1 / 60); f.time = sim.time; f.look.yaw = 1.4 * Math.sin(i / 40); rig.update(f, ctx, []); const p = ctx.camera.position; t.project(p.x, p.z, t.index(sim.snaps[Snap.S]), o); const w = t.wallAt(o.s, o.lat > 0 ? 'R' : 'L'); expect(Math.abs(o.lat)).toBeLessThan(w); }
  });
});
