import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TrackModel } from '../src/track/model';
import { TRACKS } from '../src/track/library';
import { CARS } from '../src/cars';
import { defaultEnvironment, type SimEvent } from '../src/core/types';
import { createEffects, FX_CAPACITY } from '../src/render/effects';
import { Ring, quad } from '../src/render/effects/ring';
import type { FrameInput, RenderContext } from '../src/render/types';
import { SimDrive, type SimOpts } from '../dev/effects-sim';

const t = new TrackModel(TRACKS[1]), race = CARS.filter(c => c.class === 'gt' || c.class === 'proto');
const visuals = (n: number) => Array.from({ length: n }, (_, i) => ({ spec: race[i % race.length], paint: '#c33', number: i, name: '' }));
function lab(n: number, o: SimOpts, env: object = {}, particles = 1) {
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 5000), ctx = { scene: new THREE.Scene(), camera: cam, renderer: null, track: t, quality: { particles }, sunDir: new THREE.Vector3(0.3, 0.8, 0.2).normalize(), sunColor: new THREE.Color(1, 1, 1), sunIntensity: 4, night: 0, uniforms: {}, envMap: null } as unknown as RenderContext;
  const sim = new SimDrive(t, visuals(n).map(v => v.spec), o), fx = createEffects(t, ctx, n, visuals(n)), f: FrameInput = { dt: 0, time: 0, snaps: sim.snaps, carCount: n, focus: 0, camera: 'chase', env: { ...defaultEnvironment(), ...env }, events: sim.events, paused: false, look: { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: null, startLights: -1 };
  const run = (secs: number, fps = 60, each?: (i: number) => void) => { for (let i = 0; i < Math.round(secs * fps); i++) { sim.step(1 / fps); f.dt = 1 / fps; f.time = sim.time; cam.position.set(sim.snaps[0] - 6, sim.snaps[1] + 2, sim.snaps[2]); cam.updateMatrixWorld(true); each?.(i); fx.update(f, ctx); } return fx.stats(f.time); };
  return { sim, fx, f, ctx, run };
}
const finite = (fx: any) => { for (const k of ['puffs', 'streaks', 'chunks', 'skids']) { const r: Ring = fx[k].ring, n = r.geometry.instanceCount * r.stride; for (let i = 0; i < n; i++) if (!Number.isFinite(r.data[i])) return `${k}[${i}]`; } return ''; };

describe('effects', () => {
  it('nothing in the air on a clean dry lap start, nothing drawn', () => { const l = lab(2, { act: 'parked' }); const s = l.run(1); expect(s.drawCalls).toBe(0); });
  it('stay inside their buffers with a full field in a downpour', () => {
    const l = lab(24, { gap: 11 }, { wetness: 1, rain: 1 }); let peak = 0; const s = l.run(12, 30, i => { if (i % 15 === 0) peak = Math.max(peak, l.fx.stats(l.f.time).puffs); });
    expect(peak).toBeGreaterThan(800); expect(peak).toBeLessThanOrEqual(s.capacity.puffs * 0.98); expect(s.drawCalls).toBeLessThanOrEqual(7); expect(finite(l.fx)).toBe('');
  });
  it('scale with the particles setting', () => { const hi = lab(6, {}, { wetness: 0.8 }, 1).run(4), lo = lab(6, {}, { wetness: 0.8 }, 0.2).run(4), no = lab(6, {}, { wetness: 0.8 }, 0).run(4); expect(lo.puffs).toBeLessThan(hi.puffs * 0.55); expect(lo.puffs).toBeGreaterThan(10); expect(no.puffs + no.streaks + no.chunks).toBe(0); });
  it('emit about the same at any frame rate', () => { const n = [30, 60, 144].map(fps => lab(2, { act: 'burnout' }).run(3, fps).puffs); expect(Math.max(...n) / Math.min(...n)).toBeLessThan(1.15); });
  it('clear on a jump in time and survive it', () => {
    const l = lab(3, { act: 'drift', start: 400 }); l.run(4); for (const to of [900, 2, 2.05, 1e6, 0]) { l.f.time = to; l.fx.update(l.f, l.ctx); if (to !== 2.05) expect(l.fx.stats(to)).toMatchObject({ puffs: 0, streaks: 0, chunks: 0, skids: 0 }); } expect(finite(l.fx)).toBe('');
  });
  it('hold still while paused', () => { const l = lab(2, { act: 'burnout' }); l.run(2); const r = (l.fx as any).puffs.ring, w = r.written; for (let i = 0; i < 20; i++) l.fx.update(l.f, l.ctx); expect(r.written).toBe(w); });
  it('ignore broken positions and teleports', () => { const l = lab(2, { act: 'drift', start: 300 }, { wetness: 0.5 }); l.run(3, 60, i => { if (i === 60) l.sim.snaps[0] = NaN; if (i === 90) l.sim.seek(l.sim.time + 6); }); expect(finite(l.fx)).toBe(''); });
  it('marks join up, follow the ground and never leap', () => {
    const l = lab(1, { act: 'burnout' }); void l; const m = lab(1, { act: 'lockup', start: t.corners[0].s0 - 200 }); m.run(5); const r: Ring = (m.fx as any).skids.ring, d = r.data, n = r.geometry.instanceCount; expect(n).toBeGreaterThan(40);
    for (let i = 0; i < n; i++) { const o = i * r.stride, L = Math.hypot(d[o + 4] - d[o], d[o + 6] - d[o + 2]); expect(L).toBeLessThan(7); expect(Math.abs(d[o + 1] - t.groundHeight(d[o], d[o + 2]))).toBeLessThan(0.03); }
  });
  it('a big hit throws debris, many events stay bounded', () => {
    const l = lab(1, { start: 100 }); l.run(1); const p = l.sim.snaps, hit = (): SimEvent => ({ type: 'hit', car: 0, other: null, impulse: 9000, x: p[0], y: p[1], z: p[2], nx: 1, nz: 0, wall: 'concrete' }); l.f.events = [hit()]; l.f.time += 0.016; l.fx.update(l.f, l.ctx); expect(l.fx.stats(l.f.time + 0.02).chunks).toBeGreaterThan(20);
    l.f.events = Array.from({ length: 5000 }, hit); l.f.time += 0.016; l.fx.update(l.f, l.ctx); const s = l.fx.stats(l.f.time); expect(s.chunks).toBeLessThanOrEqual(FX_CAPACITY.chunks); expect(s.streaks).toBeLessThanOrEqual(FX_CAPACITY.streaks); expect(finite(l.fx)).toBe('');
  });
});
describe('ring', () => {
  it('uploads only what changed, wrapping round', () => {
    const r = new Ring(10, ['a0', 'a1'], quad()); for (let i = 0; i < 8; i++) r.alloc(5); expect(r.flush(0)).toBe(true); expect(r.buffer.updateRanges).toEqual([{ start: 0, count: 64 }]); r.buffer.clearUpdateRanges();
    for (let i = 0; i < 4; i++) r.alloc(5); r.flush(0); expect(r.buffer.updateRanges).toEqual([{ start: 64, count: 16 }, { start: 0, count: 16 }]); r.alloc(5); r.flush(0); expect(r.buffer.updateRanges).toEqual([{ start: 0, count: 80 }]); expect(r.flush(6)).toBe(false);
  });
});
