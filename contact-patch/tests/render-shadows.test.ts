import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { defaultEnvironment } from '../src/core/types';
import { FAR_CASTERS, Lighting } from '../src/render/lighting';
import { presetQuality, qualityDetail } from '../src/render/quality';

const setup = (preset: 'low' | 'medium' | 'high', hour = 14) => { const scene = new THREE.Scene(), L = new Lighting(scene), q = presetQuality(preset), d = qualityDetail(q); L.configure(q, d); L.updateSky({ ...defaultEnvironment(), timeOfDay: hour }, 0); const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 9000); cam.position.set(0, 2, 6); cam.lookAt(0, 0.5, -10); cam.updateMatrixWorld(); return { L, d, cam, suns: (L as any).lights as THREE.DirectionalLight[] }; };
const tree = (...at: [number, number, number][]) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('iA', new THREE.InstancedBufferAttribute(Float32Array.from(at.flatMap(p => [...p, 1])), 4)); g.instanceCount = at.length; const m = new THREE.Mesh(g); m.castShadow = true; return m; };
const near = (m: THREE.Mesh) => m.layers.isEnabled(0);
describe('sun shadows', () => {
  it('leave trees out of the nearest map unless a shadow of theirs can reach the car', () => {
    const { L, cam } = setup('medium', 14), o = new THREE.Vector3(), far = tree([80, 0, 0], [0, 0, 90]), close = tree([80, 0, 0], [6, 0, -4]); L.casters = [far, close]; L.updateShadows(cam, o); expect(near(far)).toBe(false); expect(far.layers.isEnabled(FAR_CASTERS)).toBe(true); expect(near(close)).toBe(true);
    // At dusk a tree far toward the sun throws its shadow over the car, one far the other way does not
    const e = setup('medium', 17.8), s = e.L.dir, k = 70 / Math.hypot(s.x, s.z), toward = tree([s.x * k, 0, s.z * k]), away = tree([-s.x * k, 0, -s.z * k]); e.L.casters = [toward, away]; e.L.updateShadows(e.cam, o); expect(near(toward)).toBe(true); expect(near(away)).toBe(false);
  });
  it('the nearest map draws ordinary things but not that layer, the others draw both', () => { const { suns } = setup('high'), test = (i: number, layer: number) => { const l = new THREE.Layers(); l.set(layer); return suns[i].shadow.camera.layers.test(l); }; expect(test(0, 0)).toBe(true); expect(test(0, FAR_CASTERS)).toBe(false); for (const i of [1, 2]) expect(suns[i].shadow.camera.layers.mask & ~1).toBe(0); /* then three takes the view's own layers */ });
  it('a single map keeps every tree', () => { const { L, cam, suns } = setup('low'), t = tree([80, 0, 0]); L.casters = [t]; L.updateShadows(cam, new THREE.Vector3()); expect(near(t)).toBe(true); expect(suns.length).toBe(1); });
  it('move in whole texels, so edges stand still while the car creeps', () => {
    const { L, d, cam, suns } = setup('medium'), right = new THREE.Vector3(), texel = (2 * d.cascades[0]) / d.shadowSize, was = new THREE.Vector3(), now = new THREE.Vector3(), f = new THREE.Vector3(); L.updateShadows(cam, f); right.set(0, 1, 0).cross(L.dir).normalize(); was.copy(suns[0].target.position);
    for (let i = 1; i < 60; i++) { f.x = i * 0.0131; cam.position.x = f.x; cam.updateMatrixWorld(); L.updateShadows(cam, f); now.copy(suns[0].target.position).sub(was); const u = now.dot(right) / texel; expect(Math.abs(u - Math.round(u))).toBeLessThan(0.02); }
  });
  it('far maps are redrawn less often, and all of them after a cut', () => {
    const { L, cam, suns } = setup('high'), f = new THREE.Vector3(), run = (n: number) => { const c = [0, 0, 0]; for (let k = 0; k < n; k++) { L.updateShadows(cam, f); suns.forEach((s, i) => { if (s.shadow.needsUpdate) c[i]++; s.shadow.needsUpdate = false; }); } return c; }; run(6); expect(run(60)).toEqual([60, 30, 10]); L.cut(); expect(run(1)).toEqual([1, 1, 1]);
  });
});
