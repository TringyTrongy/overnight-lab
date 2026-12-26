// The scenery of a circuit: plans it from the TrackDef's seed, builds the meshes, and keeps them alive frame by frame.
import * as THREE from 'three';
import { Rng } from '../../core/rng';
import type { TrackModel } from '../../track/model';
import { horizonRise } from '../terrain';
import type { FrameInput, QualitySettings, RenderContext, ScenePart } from '../types';
import { Builder } from './builder';
import { createBirds, createCrowd, createFlags, createGlow, createGrass, createMist, createPools, createSea, LAMP_LIGHT, createStartLights, createTea } from './extras';
import { buildMaterial, makeUniforms } from './materials';
import { planScenery, type Lamp, type Plan } from './plan';
import * as P from './props';
import { paintLayers } from './textures';
import { leafTexture, usedLeaves, Vegetation } from './veg';

export interface SceneryPart extends ScenePart { readonly plan: Plan; readonly seaLevel: number | null; stats(): { draws: number; tris: number; ms: Record<string, number> } }
const CHUNK = 280;
function toGeometry(b: Builder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), f = new THREE.InterleavedBuffer(b.f.slice(0, b.nv * 5), 5), u8 = b.b.slice(0, b.nv * 12), i8 = new THREE.InterleavedBuffer(new Int8Array(u8.buffer), 12), q = new THREE.InterleavedBuffer(u8, 12);
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(f, 3, 0)); g.setAttribute('aUv', new THREE.InterleavedBufferAttribute(f, 2, 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(i8, 3, 0, true)); g.setAttribute('color', new THREE.InterleavedBufferAttribute(q, 3, 4, true)); g.setAttribute('aData', new THREE.InterleavedBufferAttribute(q, 4, 8, false)); g.setIndex(new THREE.BufferAttribute(b.nv < 65536 ? Uint16Array.from(b.idx.subarray(0, b.ni)) : b.idx.slice(0, b.ni), 1));
  g.boundingBox = new THREE.Box3(new THREE.Vector3(b.minX, b.minY, b.minZ), new THREE.Vector3(b.maxX, b.maxY, b.maxZ)); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); return g;
}

export function createScenery(track: TrackModel, ctx: RenderContext): SceneryPart {
  const ms: Record<string, number> = {}; let t0 = performance.now(); const lap = (k: string) => { const t = performance.now(); ms[k] = Math.round(t - t0); t0 = t; };
  const group = new THREE.Group(); group.name = 'scenery'; const U = makeUniforms(), plan = planScenery(track, (ctx as { road?: { corridor?: Plan['field']['drawn'] } }).road?.corridor), theme = plan.theme, parts: { dispose(): void }[] = [], add = <T extends { object: THREE.Object3D; dispose(): void }>(p: T): T => { group.add(p.object); parts.push(p); return p; }; lap('plan');

  // ── everything built, merged by map square
  const layers = new Map<string, number>(), cells = new Map<string, Builder>(), cell = (x: number, z: number, big = false) => { const k = big ? 'big' : `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`; let b = cells.get(k); if (!b) cells.set(k, (b = new Builder(layers))); return b; };
  for (const it of plan.items) it.draw(cell(it.rect.x, it.rect.z)); for (const f of plan.flags) if (!f.marshal) { const b = cell(f.x, f.z); b.at(f.x, f.y, f.z, 0); b.tube(0, -3.2, 0, 0.05, 0.04, 3.3, 5, { tex: 'plain', color: 0xdadcd8 }); }
  if (theme === 'city' || theme === 'desert') skyline(track, theme, cell(0, 0, true), plan);
  for (const e of plan.distant) e.draw(cell(0, 0, true));
  const boats = new Builder(layers); for (let i = 0; i < plan.boats.length; i += 5) { const q = plan.boats; const big = q[i + 3] > 2; boats.at(q[i], plan.sea ?? 0, q[i + 1], q[i + 2], big ? 1.9 : 1); P.boat(boats, big ? 2 : q[i + 3], q[i + 4]); }
  const air: { b: Builder; x: number; y: number; z: number }[] = []; for (let i = 0; i < plan.balloons.length; i += 4) { const b = new Builder(layers), q = plan.balloons; b.at(0, 0, 0, q[i + 3]); P.balloon(b, q[i + 3]); air.push({ b, x: q[i], y: q[i + 1], z: q[i + 2] }); } lap('build');
  const tex = paintLayers([...layers.keys()], ctx.quality.scenery >= 0.3 ? 512 : 256, 3); lap('paint'); const mat = buildMaterial(tex, U); parts.push({ dispose() { tex.dispose(); mat.dispose(); } });
  const buildMesh = (b: Builder, name: string) => { const g = toGeometry(b), m = new THREE.Mesh(g, mat); m.name = name; m.castShadow = true; m.receiveShadow = true; group.add(m); parts.push(g); return m; };
  const marks = new Set(plan.views.map(v => `${Math.floor(v.x / CHUNK)},${Math.floor(v.z / CHUNK)}`)), built: THREE.Mesh[] = []; for (const [k, b] of cells) if (b.ni) { const m = buildMesh(b, 'built'); m.matrixAutoUpdate = false; m.userData.big = k === 'big'; m.userData.mark = marks.has(k); // landmarks never vanish with distance
    if (k === 'big') m.castShadow = false; built.push(m); } const fleet = boats.ni ? buildMesh(boats, 'boats') : null, balloons = air.map(a => { const m = buildMesh(a.b, 'balloon'); m.position.set(a.x, a.y, a.z); m.castShadow = false; return m; }); lap('merge');

  // ── growing things
  const leaf = leafTexture(ctx.quality.scenery >= 0.5 ? 512 : 256, usedLeaves(plan), Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy())); parts.push(leaf); lap('leaves'); const veg = new Vegetation(plan, leaf, U, ctx); group.add(veg.group); parts.push(veg); lap('plants');
  const tea = plan.rows.length ? add(createTea(plan.rows, leaf, U)) : null, grass = add(createGrass(plan, leaf, U)), sea = plan.sea !== null ? add(createSea(track, plan.sea, U)) : null, crowd = add(createCrowd(plan, U)), flags = add(createFlags(plan, U)), start = plan.startLights ? add(createStartLights(plan.startLights)) : null, glow = add(createGlow(plan.lamps, U)), pools = add(createPools(plan, U)), mist = plan.mist.length ? add(createMist(plan.mist, U)) : null; if (plan.birds.length) add(createBirds(plan.birds, theme, U)); void sea;

  // ── a few real lights that hop to the lamps nearest the camera
  const lampList = plan.lamps.filter(l => l.kind !== 'small'), real: THREE.PointLight[] = []; const lightGroup = new THREE.Group(); lightGroup.visible = false; group.add(lightGroup);
  const setLights = (n: number) => { while (real.length > n) lightGroup.remove(real.pop()!); while (real.length < n) { const l = new THREE.PointLight(0xffffff, 0, 80, 2); lightGroup.add(l); real.push(l); } };
  const owner: (Lamp | null)[] = []; let lx = 1e9, lz = 0; const best: { l: Lamp; d: number }[] = [];
  const moveLights = (x: number, z: number, dx: number, dz: number) => { if (Math.hypot(x - lx, z - lz) > 3) { lx = x; lz = z; best.length = 0; for (const l of lampList) { const ax = l.x - x - dx * 28, az = l.z - z - dz * 28, d = Math.hypot(ax, az); if (d < 150) best.push({ l, d }); } best.sort((a, b) => a.d - b.d); best.length = Math.min(best.length, real.length); for (let i = 0; i < real.length; i++) if (owner[i] && !best.some(b => b.l === owner[i])) owner[i] = null; for (const b of best) if (!owner.includes(b.l)) { const i = real.findIndex((_, k) => !owner[k]); if (i >= 0) owner[i] = b.l; } }
    const edge = best.length ? best[best.length - 1].d + 6 : 1; U.uSPool.value.set(x + dx * 28, z + dz * 28, real.length ? edge : -100, 0); for (let i = 0; i < real.length; i++) { const l = owner[i], p = real[i]; if (!l) { p.intensity = 0; continue; } const d = Math.hypot(l.x - x - dx * 28, l.z - z - dz * 28), k = Math.min(1, Math.max(0, (edge - d) / 22)); p.position.set(l.x, l.y - 0.3, l.z); p.color.set(l.color); p.distance = LAMP_LIGHT[l.kind][1]; p.intensity = LAMP_LIGHT[l.kind][0] * k * U.uSNight.value; } };

  let q = ctx.quality; const setQuality = (nq: QualitySettings) => { q = nq; veg.setQuality(nq); tea?.setQuality(nq.scenery); grass.setQuality(nq.scenery); crowd.setKeep(Math.min(1, 0.25 + nq.scenery * 0.85)); setLights(nq.scenery < 0.3 ? 2 : nq.scenery < 0.8 ? 4 : 6); owner.length = 0; lx = 1e9; if (mist) mist.object.visible = nq.scenery >= 0.3; for (const m of built) m.castShadow = !m.userData.big; }; setQuality(ctx.quality); lap('rest');

  return {
    group, plan, seaLevel: plan.sea, setQuality,
    update(f: FrameInput, c: RenderContext) {
      const dt = f.paused ? 0 : Math.min(0.1, f.dt), cam = c.camera, e = cam.matrixWorld.elements; U.uSTime.value += dt; U.uSNight.value = c.night; U.uSSun.value.copy(c.sunDir); U.uSWet.value = f.env.wetness; U.uSWind.value.set(f.env.windX, f.env.windZ).multiplyScalar(1); if (U.uSWind.value.lengthSq() < 0.09) U.uSWind.value.set(0.3, 0.1);
      veg.update(cam); tea?.update(cam); grass.update(cam); flags.update(f); start?.set(Math.max(0, f.startLights)); glow.object.visible = pools.object.visible = c.night > 0.02; mist?.update(c, f); const t = U.uSTime.value; if (fleet) { fleet.position.y = Math.sin(t * 0.9) * 0.07; } balloons.forEach((b, i) => { b.position.y = air[i].y + Math.sin(t * 0.07 + i * 2) * 9; b.position.x = air[i].x + Math.sin(t * 0.011 + i) * 40; });
      const far = q.drawDistance; for (const m of built) if (!m.userData.big && !m.userData.mark) { const s = m.geometry.boundingSphere!; m.visible = Math.hypot(s.center.x - e[12], s.center.z - e[14]) - s.radius < far; }
      const on = c.night > 0.05 && lampList.length > 0; if (on !== lightGroup.visible) lightGroup.visible = on; if (on) moveLights(e[12], e[14], -e[8], -e[10]);
    },
    stats() { let draws = 0, tris = 0; const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse)); group.traverseVisible(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; if (m.frustumCulled && !fr.intersectsObject(m)) return; const g = m.geometry as THREE.InstancedBufferGeometry, n = (m as any).isInstancedMesh ? (m as any).count : (g as any).isInstancedBufferGeometry ? g.instanceCount : 1; if (!n) return; draws++; tris += (Math.min(g.index ? g.index.count : g.attributes.position.count, g.drawRange.count) / 3) * n; }); return { draws, tris: Math.round(tris), ms }; },
    dispose() { for (const p of parts) p.dispose(); group.removeFromParent(); },
  };
}
/** Towers on the horizon, thickest in one direction so that the place has a downtown. */
function skyline(track: TrackModel, theme: string, b: Builder, plan: Plan) {
  const r = new Rng(plan.field.track.def.scenery.seed + 99), B = track.bounds, cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2, half = Math.hypot(B.maxX - B.minX, B.maxZ - B.minZ) / 2, main = r.range(0, 6.28), n = theme === 'city' ? 90 : 46;
  for (let i = 0; i < n; i++) { const g = r.gauss() * (theme === 'city' ? 0.9 : 0.2) + (i % 5 === 0 ? r.range(-1.5, 1.5) : 0), a = main + g, d = half + (theme === 'city' ? r.range(480, 1300) : r.range(950, 1500)), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, out = Math.max(0, d - half - 420), y = track.terrainHeight(x, z) + horizonRise(track, x, z, out), k = Math.exp(-g * g * 1.6), w = r.range(26, 52), sd = r.int(1, 9999), yaw = r.range(0, 1.57), h = (theme === 'city' ? r.range(40, 95) + 110 * k * r.next() : r.range(80, 160) + 330 * k * r.next() * r.next() + 40); if (plan.clearings.some(c => { const ux = c.x - c.ex, uz = c.z - c.ez, L = Math.hypot(ux, uz), f = ((x - c.ex) * ux + (z - c.ez) * uz) / (L * L); return f > 0 && f < 1.15 && Math.abs((x - c.ex) * uz - (z - c.ez) * ux) / L < c.r * Math.min(1, f) + 30; })) continue; b.at(x, y, z, yaw); P.skyTower(b, w, h, -40, sd); }
}
