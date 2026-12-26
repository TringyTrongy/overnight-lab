// Draws everything that grows: real meshes near the camera, baked pictures of the same meshes beyond.
import * as THREE from 'three';
import type { QualitySettings, RenderContext } from '../types';
import { LEAF, LEAF_LAYERS, buildSpecies, paintLeaves, type PlantGeo, type SpeciesId } from './plants';
import { LEAF_LIGHT, THROUGH, noSpecEnv, patch, plantMaterial, rep, type SceneryUniforms } from './materials';
import { PLANT, type Plan } from './plan';

/** Low plants have no distant picture: they fade out at this distance (m). */
const SMALL: Partial<Record<SpeciesId, number>> = { fern: 46, dwarf: 95 };
const VIEWS = 8, CELL = 64, CHUNK = 512, SINK = 0.4;
export function plantBuffer(g: PlantGeo): THREE.InstancedBufferGeometry {
  const b = new THREE.InstancedBufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3)); b.setAttribute('normal', new THREE.Int8BufferAttribute(Int8Array.from(g.nor, v => Math.round(v * 127)), 3, true)); b.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2)); b.setAttribute('aLeaf', new THREE.Float32BufferAttribute(g.leaf, 3)); b.setAttribute('aTint', new THREE.Uint8BufferAttribute(g.tint, 4, true)); b.setIndex(new THREE.Uint16BufferAttribute(g.idx, 1)); return b;
}
/** Instance data that is rewritten every time the camera has moved. */
export class DynInstances {
  readonly mesh: THREE.Mesh; readonly a: Float32Array; readonly b: Float32Array; n = 0; readonly cap: number; private readonly A: THREE.InstancedBufferAttribute; private readonly B: THREE.InstancedBufferAttribute; readonly tris: number;
  constructor(geo: THREE.InstancedBufferGeometry, mat: THREE.Material, depth: THREE.Material | null, cap: number) {
    this.cap = cap; this.a = new Float32Array(cap * 4); this.b = new Float32Array(cap * 4); this.A = new THREE.InstancedBufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage); this.B = new THREE.InstancedBufferAttribute(this.b, 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('iA', this.A); geo.setAttribute('iB', this.B); geo.instanceCount = 0; this.tris = geo.index!.count / 3;
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.castShadow = !!depth; this.mesh.receiveShadow = true; if (depth) this.mesh.customDepthMaterial = depth;
  }
  add(x: number, y: number, z: number, s: number, yaw: number, ph: number, ti: number, st: number) { if (this.n >= this.cap) return; const i = this.n++ * 4; this.a[i] = x; this.a[i + 1] = y; this.a[i + 2] = z; this.a[i + 3] = s; this.b[i] = yaw; this.b[i + 1] = ph; this.b[i + 2] = ti; this.b[i + 3] = st; }
  flush() { (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n; this.mesh.visible = this.n > 0; for (const t of [this.A, this.B]) { t.clearUpdateRanges(); t.addUpdateRange(0, this.n * 4); t.needsUpdate = true; } }
}
interface Sp { id: SpeciesId; data: Float32Array; cells: { x: number; z: number; from: number; to: number }[]; lod: DynInstances[]; small: number }

export function leafTexture(size: number, used: Set<number>, aniso: number): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(paintLeaves(size, used) as Uint8Array<ArrayBuffer>, size, size, LEAF_LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
}

export class Vegetation {
  readonly group = new THREE.Group(); readonly sp: Sp[] = []; private readonly U: SceneryUniforms; private readonly small: SceneryUniforms; private readonly disposables: { dispose(): void }[] = [];
  private readonly mats: THREE.MeshStandardMaterial[] = []; private impostor: THREE.MeshStandardMaterial | null = null; private readonly keep = { value: 1 }; private near = 34; private last = new THREE.Vector4(1e9, 0, 0, 0); private fovCos = 0.5;
  /** Near-detail radius for the finest meshes. */
  constructor(plan: Plan, leaf: THREE.DataArrayTexture, U: SceneryUniforms, ctx: RenderContext) {
    this.U = U; this.group.name = 'plants'; this.small = { ...U, uSLod: { value: new THREE.Vector4(30, 60, 0.5, 14) } };
    const big = plantMaterial(leaf, U, { fade: true, key: '' }), lil = plantMaterial(leaf, this.small, { fade: true, key: '' }); this.mats.push(big.mat, lil.mat); this.disposables.push(big.mat, big.depth, lil.mat, lil.depth);
    const geos: { id: SpeciesId; g: PlantGeo; r: number; h: number; row: number }[] = [];
    for (const [id, list] of plan.plants) {
      const n = list.length / PLANT; if (!n) continue; const key = (i: number) => (Math.floor(list[i * PLANT] / CELL) + 512) * 1024 + Math.floor(list[i * PLANT + 2] / CELL) + 512, ord = Array.from({ length: n }, (_, i) => i), ks = ord.map(key); ord.sort((a, b) => ks[a] - ks[b]);
      const data = new Float32Array(list.length), cells: Sp['cells'] = []; let last = -1; ord.forEach((o, i) => { for (let k = 0; k < PLANT; k++) data[i * PLANT + k] = list[o * PLANT + k]; if (ks[o] !== last) { last = ks[o]; cells.push({ x: (Math.floor(last / 1024) - 512 + 0.5) * CELL, z: ((last % 1024) - 512 + 0.5) * CELL, from: i, to: i + 1 }); } else cells[cells.length - 1].to = i + 1; });
      const small = SMALL[id] ?? 0, m = small ? lil : big, g0 = buildSpecies(id, 0), g1 = buildSpecies(id, 1), lod = [new DynInstances(plantBuffer(g0), m.mat, m.depth, 700), new DynInstances(plantBuffer(g1), m.mat, small ? null : m.depth, 2600)]; for (const [k, l] of lod.entries()) { l.mesh.name = `${id}-${k}`; this.group.add(l.mesh); this.disposables.push(l.mesh.geometry); }
      this.sp.push({ id, data, cells, lod, small }); if (!small) { const b = g0.bounds(); geos.push({ id, g: g0, r: b.r, h: b.h, row: geos.length }); }
    }
    if (geos.length) this.bake(geos, leaf, ctx, plan);
    this.setQuality(ctx.quality);
  }
  /** Renders every species from eight sides into one colour and one normal atlas, then scatters them as camera-facing cards. */
  private bake(geos: { id: SpeciesId; g: PlantGeo; r: number; h: number; row: number }[], leaf: THREE.DataArrayTexture, ctx: RenderContext, plan: Plan) {
    const rows = geos.length <= 4 ? 4 : 8, tile = ctx.quality.scenery >= 0.6 ? 256 : 128, W = VIEWS * tile, H = rows * tile, R = ctx.renderer, scene = new THREE.Scene(), cam = new THREE.Camera(), disp: { dispose(): void }[] = [];
    const mk = () => { const t = new THREE.WebGLRenderTarget(W, H, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, type: THREE.UnsignedByteType }); t.texture.anisotropy = 4; return t; }, colT = mk(), norT = mk();
    const mat = (normal: boolean) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { uLeafA: { value: leaf } }, vertexShader: `in vec3 aLeaf; in vec4 aTint; in vec4 iT; out vec3 vL; out vec4 vT; out vec3 vN; vec3 rot(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x*c+p.z*s, p.y, -p.x*s+p.z*c); }
      void main(){ float th = -iT.x * 6.2831853 / ${VIEWS}.; vec3 p = rot(position, th); vN = rot(normal, th); vL = vec3(uv, aLeaf.x); vT = aTint; gl_Position = vec4((iT.x + .5 + p.x / iT.z) / ${VIEWS}. * 2. - 1., (iT.y + (p.y + ${SINK}) / iT.z) / ${rows}. * 2. - 1., -p.z / iT.z * .9, 1.); }`,
      fragmentShader: `precision highp float; precision highp sampler2DArray; uniform sampler2DArray uLeafA; in vec3 vL; in vec4 vT; in vec3 vN; out vec4 o; void main(){ vec4 t = texture(uLeafA, vL); if (vL.z > 1.5 && t.a < .45) discard; vec3 n = normalize(vN); if (vL.z < 1.5 && !gl_FrontFacing) n = -n; ${normal ? 'o = vec4(n * .5 + .5, 1.);' : 'o = vec4(sqrt(t.rgb * vT.rgb * mix(.55, 1., vT.a)), 1.);'} }` });
    const mc = mat(false), mn = mat(true); disp.push(mc, mn); const size = new Map<SpeciesId, number>();
    for (const e of geos) { const T = Math.max(2 * e.r + 0.1, e.h + SINK + 0.1), g = plantBuffer(e.g), d = new Float32Array(VIEWS * 4); size.set(e.id, T); for (let k = 0; k < VIEWS; k++) { d[k * 4] = k; d[k * 4 + 1] = e.row; d[k * 4 + 2] = T; } g.setAttribute('iT', new THREE.InstancedBufferAttribute(d, 4)); g.instanceCount = VIEWS; const m = new THREE.Mesh(g, mc); m.frustumCulled = false; scene.add(m); disp.push(g); }
    const old = R.getRenderTarget(), cc = R.getClearColor(new THREE.Color()).clone(), ca = R.getClearAlpha(), ac = R.autoClear, sh = R.shadowMap.enabled, xr = R.xr.enabled; R.xr.enabled = false; R.shadowMap.enabled = false; R.autoClear = true;
    R.setRenderTarget(colT); R.setClearColor(new THREE.Color().setRGB(0.3, 0.34, 0.2, THREE.LinearSRGBColorSpace), 0); R.render(scene, cam); scene.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = mn; }); R.setRenderTarget(norT); R.setClearColor(new THREE.Color().setRGB(0.5, 0.75, 0.6, THREE.LinearSRGBColorSpace), 0); R.render(scene, cam);
    R.setRenderTarget(old); R.setClearColor(cc, ca); R.autoClear = ac; R.shadowMap.enabled = sh; R.xr.enabled = xr; for (const d of disp) d.dispose(); this.disposables.push(colT, norT);

    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, alphaTest: 0.5 }); this.impostor = m; this.mats.push(m); this.disposables.push(m);
    patch(m, 'sc-impostor' + rows, s => {
      Object.assign(s.uniforms, this.U, { uCol: { value: colT.texture }, uNor: { value: norT.texture }, uKeep: this.keep });
      s.vertexShader = rep(s.vertexShader, '#include <common>', `#include <common>
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; uniform vec3 uSCam; uniform vec4 uSLod; uniform vec2 uSDir; uniform float uSFar; uniform float uKeep; varying vec2 vC; varying vec2 vViews; varying float vMixV; varying vec3 vTintI; varying float vFade; varying vec3 vR; varying vec3 vF;`);
      s.vertexShader = rep(s.vertexShader, '#include <beginnormal_vertex>', `vec2 toC = cameraPosition.xz - iA.xz; vec3 iF = normalize(vec3(toC.x, .0001, toC.y)); iF.y = 0.; vec3 iR = vec3(iF.z, 0., -iF.x); float mir = fract(iB.y * 7.31) > .5 ? -1. : 1.; vec3 objectNormal = iF; vR = iR * mir; vF = iF;`);
      s.vertexShader = rep(s.vertexShader, '#include <begin_vertex>', `vec2 dv = iA.xz - uSCam.xz; float dd = length(dv); bool wedge = dd < uSLod.x || dot(dv / max(dd, .01), uSDir) > uSLod.z;
 vFade = wedge ? smoothstep(uSLod.y - uSLod.w, uSLod.y, dd) : 1.; vFade *= 1. - smoothstep(uSFar * .9, uSFar, dd); float show = step(.004, vFade) * step(iC.w, uKeep);
 float T = iC.y * iA.w, hw = iC.z * iA.w; vec3 transformed = iA.xyz + iR * (position.x * 2. * hw) + vec3(0., (position.y * T - ${SINK} * iA.w) * iB.w, 0.); transformed = mix(iA.xyz, transformed, show);
 float ang = mir * (atan(iF.x, iF.z) - iB.x) / 6.2831853 * ${VIEWS}.; float k0 = floor(ang); vMixV = ang - k0; vViews = vec2(mod(k0, ${VIEWS}.), mod(k0 + 1., ${VIEWS}.)); vC = vec2(position.x * mir * 2. * iC.z / iC.y + .5, (iC.x + clamp(position.y, .004, .996)) / ${rows}.);
 vTintI = vec3(.82 + .36 * iB.z) * mix(vec3(.93, 1., .95), vec3(1.12, 1.02, .82), iB.y);`);
      s.fragmentShader = rep(s.fragmentShader, '#include <common>', `#include <common>\nuniform sampler2D uCol; uniform sampler2D uNor; uniform vec3 uSSun; varying vec2 vC; varying vec2 vViews; varying float vMixV; varying vec3 vTintI; varying float vFade; varying vec3 vR; varying vec3 vF;`);
      s.fragmentShader = rep(s.fragmentShader, '#include <map_fragment>', `float dz = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); if (dz < 1. - vFade) discard;
 vec2 auv = vec2(((fract(dz * 7.31) < smoothstep(.41, .59, vMixV) ? vViews.y : vViews.x) + vC.x) / ${VIEWS}., vC.y); vec2 gx = dFdx(vC) * vec2(1. / ${VIEWS}., 1.), gy = dFdy(vC) * vec2(1. / ${VIEWS}., 1.);
 vec4 scT = textureGrad(uCol, auv, gx, gy); float mip = max(0., .5 * log2(max(dot(gx * vec2(${W}., ${H}.), gx * vec2(${W}., ${H}.)), dot(gy * vec2(${W}., ${H}.), gy * vec2(${W}., ${H}.))))); scT.a *= 1. + min(mip, 4.) * .11; diffuseColor.rgb = scT.rgb * scT.rgb * vTintI; diffuseColor.a = scT.a; float scLeafy = 1.;`);
      s.fragmentShader = rep(s.fragmentShader, '#include <normal_fragment_begin>', `vec3 nT = textureGrad(uNor, auv, gx, gy).xyz * 2. - 1.; vec3 normal = normalize((viewMatrix * vec4(vR * nT.x + vec3(0., nT.y, 0.) + vF * nT.z, 0.)).xyz); vec3 nonPerturbedNormal = normal;` + LEAF_LIGHT); noSpecEnv(s);
      // A distant crown shades itself: darken the side away from the sun a little, as the shadow map does nearby
      s.fragmentShader = rep(s.fragmentShader, '#include <lights_fragment_end>', `#include <lights_fragment_end>\n float scShade = .85; reflectedLight.directDiffuse *= .7; reflectedLight.indirectDiffuse *= .85;` + THROUGH);
    });
    const farM = m.clone(); farM.onBeforeCompile = (sh, rr) => { m.onBeforeCompile(sh, rr); sh.uniforms.uSFar = { value: 1e5 }; }; farM.customProgramCacheKey = m.customProgramCacheKey; this.mats.push(farM); this.disposables.push(farM);
    // One draw per large square of the map; the card's own shader hides trees that are drawn as meshes
    const buckets = new Map<string, number[]>(); for (const e of geos) for (const d of [this.sp.find(q => q.id === e.id)!.data, plan.far.get(e.id) ?? []]) { const T = size.get(e.id)!, far = Array.isArray(d), C = far ? 1800 : CHUNK; for (let i = 0; i < d.length; i += PLANT) { const k = `${far ? 'f' : ''}${Math.floor(d[i] / C)},${Math.floor(d[i + 2] / C)}`; let b = buckets.get(k); if (!b) buckets.set(k, (b = [])); b.push(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6], d[i + 7], e.row, T, e.r + 0.05, d[i + 8]); } }
    for (const [key, b] of buckets) {
      const n = b.length / 12, g = new THREE.InstancedBufferGeometry(), A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4), box = new THREE.Box3(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      // Sorted by rank, so that thinning out is just a shorter draw
      const ord = Array.from({ length: n }, (_, i) => i).sort((p, q) => b[p * 12 + 11] - b[q * 12 + 11]); ord.forEach((o, i) => { for (let k = 0; k < 4; k++) { A[i * 4 + k] = b[o * 12 + k]; B[i * 4 + k] = b[o * 12 + 4 + k]; C[i * 4 + k] = b[o * 12 + 8 + k]; } box.expandByPoint(new THREE.Vector3(A[i * 4], A[i * 4 + 1], A[i * 4 + 2])); });
      g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 4)); g.instanceCount = n; g.userData.ranks = Float32Array.from(ord, o => b[o * 12 + 11]); box.expandByScalar(14); box.max.y += 14; g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(g, key[0] === 'f' ? farM : m); mesh.matrixAutoUpdate = false; mesh.receiveShadow = false; mesh.name = 'far-trees'; mesh.userData.far = true; this.group.add(mesh); this.disposables.push(g);
    }
  }
  setQuality(q: QualitySettings) {
    const s = q.scenery; this.keep.value = Math.min(1, 0.3 + s * 0.95); this.near = 14 + 44 * s; const d1 = 50 + 135 * s; this.U.uSLod.value.set(26 + 20 * s, d1, 0.5, 6); (this.small.uSLod.value as THREE.Vector4).set(20, 30 + 70 * s, 0.5, 7); this.U.uSFar.value = Math.max(900, q.drawDistance * 1.5); this.last.x = 1e9;
    for (const m of this.mats) { const a = q.antialias === 'msaa'; if (m.alphaToCoverage !== a) { m.alphaToCoverage = a; m.needsUpdate = true; } }
    this.group.traverse(o => { if (o.userData.far) { const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry, r = g.userData.ranks as Float32Array; let n = r.length; while (n > 0 && r[n - 1] > this.keep.value) n--; g.instanceCount = n; } });
  }
  update(cam: THREE.PerspectiveCamera) {
    const e = cam.matrixWorld.elements, x = e[12], z = e[14]; let dx = -e[8], dz = -e[10]; const l = Math.hypot(dx, dz); if (l < 0.2) { dx = this.last.z || 1; dz = this.last.w; } else { dx /= l; dz /= l; }
    // Half angle of the view, with room for shadows and for the next few frames
    const half = Math.min(2.6, Math.atan(Math.tan((cam.fov * Math.PI) / 360) * Math.max(1, cam.aspect) * (l < 0.7 ? 1.6 : 1)) + 0.16); this.fovCos = l < 0.35 ? -1 : Math.cos(half);
    if (Math.hypot(x - this.last.x, z - this.last.y) < 0.6 && dx * this.last.z + dz * this.last.w > 0.9996 && Math.abs(this.U.uSLod.value.z - this.fovCos) < 1e-4) return; this.last.set(x, z, dx, dz);
    this.U.uSCam.value.set(x, e[13], z); this.U.uSDir.value.set(dx, dz); this.U.uSLod.value.z = this.fovCos; (this.small.uSLod.value as THREE.Vector4).z = this.fovCos; const keep = this.keep.value, r0 = this.U.uSLod.value.x, R1 = this.U.uSLod.value.y, near2 = this.near * this.near, smallR = this.small.uSLod.value.y as number;
    for (const s of this.sp) {
      const lim = s.small ? smallR : R1, lim2 = lim * lim, reach = lim + CELL * 0.71, D = s.data, L0 = s.lod[0], L1 = s.lod[1]; L0.n = L1.n = 0;
      for (const c of s.cells) { if ((c.x - x) ** 2 + (c.z - z) ** 2 > reach * reach) continue; for (let i = c.from * PLANT, to = c.to * PLANT; i < to; i += PLANT) { if (D[i + 8] > keep) continue; const ax = D[i] - x, az = D[i + 2] - z, d2 = ax * ax + az * az; if (d2 > lim2) continue; if (d2 > r0 * r0 && ax * dx + az * dz < this.fovCos * Math.sqrt(d2)) continue; (d2 < near2 ? L0 : L1).add(D[i], D[i + 1], D[i + 2], D[i + 3], D[i + 4], D[i + 5], D[i + 6], D[i + 7]); } }
      L0.flush(); L1.flush();
    }
  }
  dispose() { for (const d of this.disposables) d.dispose(); }
}
/** Leaf layers a plan needs, so that nothing is painted for nothing. */
export function usedLeaves(plan: Plan): Set<number> {
  const u = new Set<number>([LEAF.grass, LEAF.meadow, LEAF.dry]); if (plan.rows.length) u.add(LEAF.bush); for (const id of plan.plants.keys()) for (const l of buildSpecies(id, 0).leaf.filter((_, i) => i % 3 === 0)) u.add(l); u.add(LEAF.bark); return u;
}
