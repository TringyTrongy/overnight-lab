import { expect, it } from 'vitest';
import { PHYS_DT, Snap, defaultAssists, defaultEnvironment, type CarState } from '../src/core/types';
import { G, clamp, mod, quat, v3 } from '../src/core/math';
import { makeSnapshot, writeSnapshot } from '../src/core/snapshot';
import { CARS, defaultSetup } from '../src/cars';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';
import { roughSpeeds } from '../src/track/stats';
import { Vehicle } from '../src/physics/vehicle';
import { GhostPlayer, GhostRecorder, quantiseGhost } from '../src/race/ghost';
import { ghostToCode, codeToGhost } from '../src/race/share-ghost';
import { LapRecorder, type RawLap } from '../src/race/telemetry';
import { crossing, quatAngle } from './data-fixtures';

// The real car model on a real circuit, driven by a simple line follower: suspension, bumps and kerbs are as noisy as in the game.
it('a lap of the real physics fits the size target and the accuracy target', () => {
  const track = new TrackModel(TRACKS[0]), spec = CARS.find(c => c.class === 'gt') ?? CARS[0], car = new Vehicle(spec, defaultSetup(spec), { ...defaultAssists(), abs: 'on', tc: 'on', stability: true }), env = defaultEnvironment(), v = roughSpeeds(track, 0.8), L = track.length, st: CarState = car.state, pose = { pos: v3(), quat: quat() };
  const s0 = L - 60; track.poseAt(s0, 0, pose); car.place(track, pose.pos, pose.quat, 25); const rec = new GhostRecorder(L), snap = makeSnapshot(), truth: { t: number; s: Float32Array }[] = []; let raw: RawLap | null = null; const tel = new LapRecorder(L, r => (raw = r)), p = v3(), f = v3(); let dist = -60, prev = s0, t = 0, start = NaN, lap: { frames: Float32Array; n: number } | null = null, end = 0;
  for (let k = 0; k < 500 * 400 && !lap; k++) {
    const sp = Math.max(5, st.speed), s = st.s, look = 6 + sp * 0.35; track.pointAt(s + look, 0, p); const q = st.quat; f.x = 1 - 2 * (q.y * q.y + q.z * q.z); f.z = 2 * (q.x * q.z - q.w * q.y); const dx = p.x - st.pos.x, dz = p.z - st.pos.z, side = f.x * dz - f.z * dx, d2 = dx * dx + dz * dz; car.controls.steer = clamp(((2 * side) / d2) * spec.wheelbase * (1 + (sp * sp) / 2200) / spec.steerLock, -1, 1);
    const want = Math.min(v[track.index(s + sp * 0.25)], 62), e = want - sp; car.controls.throttle = clamp(e * 0.25 + 0.1, 0, 1); car.controls.brake = clamp(-e * 0.12 - 0.05, 0, 0.9); car.step(PHYS_DT, track, env); const t1 = t + PHYS_DT; let ds = st.s - prev; if (ds < -L / 2) ds += L; const d1 = dist + ds; prev = st.s; writeSnapshot(st, snap); rec.push(t1, snap); tel.push(t1, st); if (!Number.isNaN(start) && k % 3 === 0) truth.push({ t: t1 - start, s: snap.slice() });
    if (dist < 0 && d1 >= 0) rec.line((start = crossing(t, dist, t1, d1, 0))); if (dist < L && d1 >= L) lap = rec.line((end = crossing(t, dist, t1, d1, L))); dist = d1; t = t1;
  }
  expect(lap).not.toBeNull(); const time = end - start, g = quantiseGhost(lap!.frames, lap!.n, track, { trackId: 't', carId: spec.id, driver: 'Test', time, sectors: [], valid: true, date: 0 }), code = ghostToCode(g), P = new GhostPlayer(codeToGhost(code), track), o = makeSnapshot(); let ep = 0, ea = 0, bp = 0, ba = 0;
  for (let i = 0; i < g.n; i++) { P.sample(Math.min(i / 30, time), o); const a = i * Snap.SIZE; ep = Math.max(ep, Math.hypot(o[0] - lap!.frames[a], o[1] - lap!.frames[a + 1], o[2] - lap!.frames[a + 2])); ea = Math.max(ea, quatAngle(o, 0, lap!.frames, a)); } for (const q of truth) if (q.t < time) { P.sample(q.t, o); bp = Math.max(bp, Math.hypot(o[0] - q.s[0], o[1] - q.s[1], o[2] - q.s[2])); ba = Math.max(ba, quatAngle(o, 0, q.s, 0)); }
  console.log(`real physics: lap ${time.toFixed(2)} s, code ${code.length} chars = ${((code.length / time) * 120 / 1024).toFixed(1)} KB per 2 min; frames ${(ep * 1000).toFixed(2)} mm ${ea.toFixed(4)} deg; between ${(bp * 1000).toFixed(1)} mm ${ba.toFixed(3)} deg; telemetry time ${raw ? (raw as RawLap).time.toFixed(4) : 'none'}`);
  expect((code.length / time) * 120).toBeLessThan(60 * 1024); expect(ep).toBeLessThan(0.01); expect(ea).toBeLessThan(0.1); expect(bp).toBeLessThan(0.05); expect(ba).toBeLessThan(1); expect(raw).not.toBeNull(); expect(Math.abs((raw as unknown as RawLap).time - time)).toBeLessThan(1e-4); expect(mod(st.s, L)).toBeLessThan(5);
});
