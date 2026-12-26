import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CARS } from '../src/cars';
import { SAMPLES } from '../dev/car-samples';
import { Snap, defaultEnvironment, type CarSpec } from '../src/core/types';
import type { FrameInput, RenderContext } from '../src/render/types';
import { carStats, createCar, geometryFor } from '../src/render/cars';
import { wheelSag } from '../src/render/cars/common';
import { LapClock } from '../src/render/cars/dash';

const ALL: CarSpec[] = [...CARS, ...SAMPLES];
const camera = new THREE.PerspectiveCamera(50, 1.6, 0.05, 500); camera.position.set(6, 2, 4); camera.updateMatrixWorld();
const ctx = (detail: 0 | 1 | 2 = 2) => ({ scene: new THREE.Scene(), camera, renderer: null, quality: { carDetail: detail }, night: 0, uniforms: {}, envMap: null, sunDir: new THREE.Vector3(0, 1, 0) }) as unknown as RenderContext;
const frame = (snaps: Float32Array): FrameInput => ({ dt: 0.016, time: 1, snaps, carCount: 1, focus: 0, camera: 'orbit', env: defaultEnvironment(), events: [], paused: false, look: { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: null, startLights: -1 });
const snap = (s: CarSpec, over: (o: Float32Array) => void = () => {}) => { const o = new Float32Array(Snap.SIZE); o[1] = s.cgHeight; o[6] = 1; o[Snap.RPM] = 4000; o[Snap.GEAR] = 2; over(o); return o; };
const geos = (g: object) => Object.entries(g).filter(([, v]) => v instanceof THREE.BufferGeometry) as [string, THREE.BufferGeometry][];

describe('car models', () => {
  it('covers every body style, and the roster is not empty', () => { expect(CARS.length).toBeGreaterThan(6); expect(new Set(ALL.map(s => s.body.style)).size).toBe(7); });
  for (const s of ALL) it(`${s.id}: sound geometry within budget at every level`, () => {
    for (const lod of [0, 1, 2] as const) {
      const g = geometryFor(s, lod);
      for (const [name, q] of geos(g)) {
        const p = q.attributes.position.array as Float32Array, n = q.attributes.normal, idx = q.index!; let bad = 0, unit = 0, far = 0;
        for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) bad++; for (let i = 0; i < n.count; i++) { const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i)); if (!(l > 0.97 && l < 1.03)) unit++; }
        for (let i = 0; i < idx.count; i++) if (idx.getX(i) >= p.length / 3) bad++; if (['paint', 'trim', 'glass', 'inner'].includes(name)) { const box = q.boundingBox!; if (box.max.x > s.body.length / 2 + 0.75 || box.min.x < -s.body.length / 2 - 0.75 || Math.max(box.max.z, -box.min.z) > s.body.width / 2 + 0.24 || box.max.y > s.body.height - s.cgHeight + 0.2 || box.min.y < -s.cgHeight - 0.005) far++; }
        expect({ id: s.id, lod, name, bad, unit, far }).toEqual({ id: s.id, lod, name, bad: 0, unit: 0, far: 0 });
      }
      const st = carStats(s, lod); expect(st.tris).toBeLessThan([92000, 17500, 5000][lod]); expect(st.tris).toBeGreaterThan([45000, 7000, 1200][lod]); expect(st.draws).toBeLessThanOrEqual([25, 5, 2][lod]);
    }
  });
  for (const s of ALL) it(`${s.id}: smooth paint, nothing of the cabin pokes out, tyres covered`, () => {
    const g = geometryFor(s, 0), F = g.built.skin.F, P = g.built.paint, open = s.body.style === 'formula' || s.body.style === 'roadster';
    // triangles whose own direction disagrees strongly with their shading normals would show as dark cracks
    let off = 0; for (let t = 0; t < P.idx.length; t += 3) { const [a, b, c] = [P.idx[t] * 3, P.idx[t + 1] * 3, P.idx[t + 2] * 3], u = [0, 1, 2].map(k => P.pos[b + k] - P.pos[a + k]), v = [0, 1, 2].map(k => P.pos[c + k] - P.pos[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]); if (l < 1e-5) continue; for (const q of [a, b, c]) if ((n[0] * P.nor[q] + n[1] * P.nor[q + 1] + n[2] * P.nor[q + 2]) / l < 0.2) { off++; break; } }
    expect(off / (P.idx.length / 3)).toBeLessThan(0.004);
    if (!open) { const I = g.built.inner.pos; let out = 0; for (let i = 0; i < I.length; i += 3) if (F(I[i], I[i + 1], I[i + 2]) > 0.06) out++; expect(out).toBe(0); }
    if (s.body.style !== 'formula') for (const [x, t, w] of [[g.dim.xF, g.dim.tf, g.dim.wf], [g.dim.xR, g.dim.tr, g.dim.wr]]) { const top = g.built.skin.onSide(x, Math.max(g.dim.Rf, g.dim.Rr) * 2 + 0.02); expect(top, 'body above the wheel').not.toBeNull(); expect(g.built.skin.onSide(x, 0.45)![2]).toBeGreaterThan(t + w / 2 - 0.012); }
  });
  for (const s of CARS) it(`${s.id}: wheels sit where the spec says, eye and cameras in place`, () => {
    const c = createCar({ spec: s, paint: s.body.defaultPaint, number: 12, name: 'Test' }, ctx()), o = snap(s, q => { q[Snap.STEER] = 0.5; for (let w = 0; w < 4; w++) { const k = Snap.WHEELS + w * Snap.WHEEL_STRIDE; q[k + 1] = 3 + w; q[k + 2] = w < 2 ? 0.2 : 0; q[k + 7] = 60; } }); c.update(o, 0, frame(o), ctx(), false); expect(c.lod).toBe(0);
    const at: THREE.Vector3[] = [], m = new THREE.Matrix4(); c.group.updateMatrixWorld(true); c.group.traverse(q => { const i = q as THREE.InstancedMesh; if (i.isInstancedMesh && i.count === 2 && i.instanceColor && i.visible && !(i.material as THREE.Material).transparent) for (let j = 0; j < 2; j++) { i.getMatrixAt(j, m); at.push(new THREE.Vector3().setFromMatrixPosition(m)); } });
    const front = at.filter(p => p.x > 0).sort((a, b) => a.z - b.z), rear = at.filter(p => p.x < 0).sort((a, b) => a.z - b.z); expect(front.length).toBe(2); expect(rear.length).toBe(2);
    expect(front[0].x - rear[0].x).toBeCloseTo(s.wheelbase, 3); expect(front[1].z - front[0].z).toBeCloseTo(s.trackFront, 3); expect(rear[1].z - rear[0].z).toBeCloseTo(s.trackRear, 3); expect(front[0].x).toBeCloseTo((1 - s.frontWeight) * s.wheelbase, 3);
    expect(front[0].y).toBeCloseTo(-s.cgHeight + s.tyres.front.radius - wheelSag(s, true), 3);
    const A = c.anchors, L = s.body.length / 2, H = s.body.height - s.cgHeight; expect(Math.abs(A.eye.x)).toBeLessThan(L); expect(A.eye.y).toBeLessThan(H - 0.05); expect(A.eye.y).toBeGreaterThan(H - 0.5); expect(Math.abs(A.eye.z)).toBeLessThan(s.body.width / 2 - 0.35); expect(A.headlights.length % 2).toBe(0); expect(A.exhausts.length).toBeGreaterThan(s.engine.kind === 'electric' ? -1 : 0);
    for (const p of [A.hood, A.bumper, A.mirror, ...A.exhausts, ...A.headlights]) { expect(Math.abs(p.x)).toBeLessThan(L + 0.4); expect(p.y).toBeLessThan(H + 0.25); expect(p.y).toBeGreaterThan(-s.cgHeight); }
    if (s.body.style !== 'formula' && s.body.style !== 'roadster') expect(geometryFor(s, 0).built.skin.F(A.eye.x, A.eye.y + s.cgHeight, A.eye.z)).toBeLessThan(-0.08); // well inside the roof and sides
    c.dispose();
  });
  it('turns the steering wheel by steer x lock x ratio, right is clockwise for the driver', () => { const s = CARS[0], c = createCar({ spec: s, paint: '#334455', number: 3, name: 'T' }, ctx()), o = snap(s, q => { q[Snap.STEER] = 0.3; }); c.update(o, 0, frame(o), ctx(), true); expect(c.group.getObjectByName('turn')!.rotation.z).toBeCloseTo(-0.3 * s.steerLock * s.steerRatio, 4); c.dispose(); });
  it('picks the level by distance and shares shapes between cars', () => {
    const s = CARS[0], C = ctx(), a = createCar({ spec: s, paint: '#aa2211', number: 1, name: 'A' }, C), b = createCar({ spec: s, paint: '#1122aa', number: 2, name: 'B' }, C); const seen: number[] = [];
    for (const x of [0, 60, 300]) { const o = snap(s, q => { q[0] = -x; }); a.update(o, 0, frame(o), C, false); seen.push(a.lod); } expect(seen).toEqual([0, 1, 2]); const o = snap(s); a.update(o, 0, frame(o), C, false); b.update(o, 0, frame(o), C, false);
    const first = (g: THREE.Group) => { let r: THREE.BufferGeometry | null = null; g.traverse(q => { if (!r && q.visible && (q as THREE.Mesh).isMesh && (q.parent?.visible ?? true)) r = (q as THREE.Mesh).geometry; }); return r; }; expect(first(a.group)).toBe(first(b.group)); a.dispose(); b.dispose();
  });
  it('draws ghosts and cockpits, takes mirrors early, heats its brakes and disposes cleanly', () => {
    const s = CARS[0], C = ctx(), g = createCar({ spec: s, paint: '#aa2211', number: 1, name: 'A', ghost: true }, C), o = snap(s); g.update(o, 0, frame(o), C, false); expect(g.lod).toBe(1); g.dispose();
    const c = createCar({ spec: s, paint: '#aa2211', number: 1, name: 'A' }, C), tex = new THREE.Texture(); c.setMirror(tex); const q = snap(s, p => { p[Snap.BRAKE] = 1; p[7] = 50; for (let w = 0; w < 4; w++) p[Snap.WHEELS + w * Snap.WHEEL_STRIDE + 7] = 150; }); for (let i = 0; i < 90; i++) c.update(q, 0, frame(q), C, true);
    let hot = 0, mirrored = false; c.group.traverse(x => { const i = x as THREE.InstancedMesh; if (i.isInstancedMesh && i.instanceColor) hot = Math.max(hot, i.instanceColor.getX(0)); const m = (x as THREE.Mesh).material as THREE.MeshBasicMaterial; if (m?.map === tex) mirrored = true; }); expect(hot).toBeGreaterThan(0.2); expect(mirrored).toBe(true); c.setMirror(null); c.dispose(); expect(c.group.parent).toBeNull();
  });
  for (const s of ALL) it(`${s.id}: every point of the skin lies on the shape`, () => { for (const lod of [0, 1, 2] as const) { const k = geometryFor(s, lod).built.skin; let off = 0; for (const i of new Set(k.tris)) if (Math.abs(k.F(k.p[i * 3], k.p[i * 3 + 1], k.p[i * 3 + 2])) > [0.012, 0.012, 0.02][lod]) off++; expect(off).toBe(0); } });
  for (const s of CARS) it(`${s.id}: the driver sees the road close ahead and enough sky`, () => {
    const g = geometryFor(s, 0), E = g.built.cockpit.view ?? g.built.cockpit.eye, nose = Math.max(...g.built.paint.pos.filter((_, i) => i % 3 === 0)), tri: number[][] = [], ray = new THREE.Ray(new THREE.Vector3(...E)), hit = new THREE.Vector3(), [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
    for (const m of [g.built.paint, g.built.trim, g.built.inner]) for (let t = 0; t < m.idx.length; t += 3) { const v: number[] = []; for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) v.push(m.pos[m.idx[t + k] * 3 + q]); if (Math.max(v[0], v[3], v[6]) > E[0] + 0.05) tri.push(v); }
    const open = (el: number, az: number) => { ray.direction.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)); return !tri.some(v => ray.intersectTriangle(a.set(v[0], v[1], v[2]), b.set(v[3], v[4], v[5]), c.set(v[6], v[7], v[8]), false, hit)); }, side = E[2] > 0 ? -1 : 1, az = s.body.style === 'formula' ? 0.12 : 0; // the halo's strut stands dead ahead
    expect(open(-Math.atan2(E[1], nose - E[0] + 8.5), az * side), 'road 8.5 m ahead of the nose').toBe(true); expect(open(0, az * side), 'horizon').toBe(true); for (const up of [3, 6, 9, 12]) if (s.body.style !== 'formula' || up < 8) expect(open((up * Math.PI) / 180, az * side), `${up} degrees up`).toBe(true);
  });
  it('sweeps the wipers in the rain, parks them when it stops, and tells the glass', () => {
    const s = CARS[0], C = ctx(), c = createCar({ spec: s, paint: '#aa2211', number: 1, name: 'A' }, C), o = snap(s), f = frame(o), tip = () => { let y = -9; c.group.traverse(q => { const g = (q as THREE.Mesh).geometry, p = g?.attributes?.position; if (p && p.count === 104) for (let i = 0; i < p.count; i++) y = Math.max(y, p.getY(i)); }); return y; };
    c.update(o, 0, f, C, true); const rest = tip(); expect(rest).toBeGreaterThan(-1); let top = rest; f.env.rain = 0.9; for (let i = 0; i < 90; i++) { c.update(o, 0, f, C, true); top = Math.max(top, tip()); } expect(top - rest).toBeGreaterThan(0.15); f.env.rain = 0; for (let i = 0; i < 200; i++) c.update(o, 0, f, C, true); expect(tip()).toBeCloseTo(rest, 4); c.dispose();
  });
  it('keeps lap times and the gap to the best lap from snapshots alone', () => {
    const k = new LapClock(), L = 3000; let t = 0, d = 2700; const drive = (v: number, to: number) => { while (d < to) { d += v * 0.02; t += 0.02; k.update(d % L, t); } }; drive(50, L + 1); expect(k.delta).toBeNull(); drive(50, 2 * L + 1); expect(k.last).toBeCloseTo(60, 0); drive(60, 2 * L + 1500); expect(k.delta).toBeCloseTo(-5, 0); drive(40, 3 * L + 1); expect(k.best).toBeCloseTo(60, 0); k.update(100, t - 30); expect(k.delta).toBeNull(); expect(k.best).toBe(0);
  });
  it('near cars cast the shadow of their middle level and draw nothing for it otherwise', () => { const s = CARS[0], C = ctx(), c = createCar({ spec: s, paint: '#aa2211', number: 1, name: 'A' }, C), o = snap(s); c.update(o, 0, frame(o), C, false); let cast = 0; c.group.traverse(q => { const m = q as THREE.Mesh; if (!m.isMesh || !m.castShadow || !m.parent!.visible) return; expect(m.name).toBe('shadow'); expect(m.geometry.drawRange.count).toBe(0); cast += (m.geometry.index!.count / 3) * ((m as THREE.InstancedMesh).count ?? 1); }); expect(cast).toBeGreaterThan(5000); expect(cast).toBeLessThan(16000); c.dispose(); });
});
