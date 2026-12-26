// Cars: builds the model of a CarSpec, dresses it for one entry and animates it from snapshots.
import * as THREE from 'three';
import { Snap, Surface, type CarSpec } from '../../core/types';
import { SHADOW_ONLY } from '../lighting';
import type { CarModel, CarVisual, FrameInput, QualitySettings, RenderContext } from '../types';
import { buildBody } from './build';
import { dims, type Built, type Dim } from './common';
import { buildHands, buildLimb, buildSteering, wrist } from './cockpit';
import { Em, cl, mix, type P3 } from './geom';
import { flatColor, paintLivery, scheme, tyreTexture, type LiveryInput } from './livery';
import { GlassMaterial, PaintMaterial, TrimMaterial, WheelMaterial, blurDiscMaterial, flareMaterial, ghostDepth, ghostMaterial, makeUniforms, type Charts } from './materials';
import { buildBlur, buildUpright, buildWheel } from './wheels';
import { DashDisplay } from './dash';

export { buildBody } from './build';
export { dims } from './common';

interface LodGeo { paint: THREE.BufferGeometry; trim: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; wheelF: THREE.BufferGeometry | null; wheelR: THREE.BufferGeometry | null;  dim: Dim; built: Built }
interface SpecGeo { near: LodGeo & { inner: THREE.BufferGeometry; head: THREE.BufferGeometry; mirror: THREE.BufferGeometry | null; upF: THREE.BufferGeometry; upR: THREE.BufferGeometry; blurF: THREE.BufferGeometry; blurR: THREE.BufferGeometry; steer: THREE.BufferGeometry; hands: THREE.BufferGeometry; limb: THREE.BufferGeometry; flares: THREE.BufferGeometry } | null; mid: LodGeo | null; far: LodGeo | null; /** Body and wheels in one piece, for the shadow maps: middle and far level. */ cast: (THREE.BufferGeometry | null)[]; refs: number }
const cache = new Map<string, SpecGeo>();
const specKey = (s: CarSpec) => JSON.stringify([s.id, s.body, s.wheelbase, s.frontWeight, s.cgHeight, s.trackFront, s.trackRear, s.tyres.front.radius, s.tyres.front.width, s.tyres.rear.radius, s.tyres.rear.width, s.halfExtents, s.boxCentre, s.class]);
/** Geometry of one level of detail, built the first time it is asked for and shared by all cars of the spec. */
export function geometryFor(spec: CarSpec, lod: 0 | 1 | 2): LodGeo {
  const k = specKey(spec); let g = cache.get(k); if (!g) cache.set(k, (g = { near: null, mid: null, far: null, cast: [null, null], refs: 0 })); const slot = (['near', 'mid', 'far'] as const)[lod], got = g[slot]; if (got) return got;
  const d = dims(spec, lod), b = buildBody(d), dy = spec.cgHeight; let r: LodGeo;
  if (lod === 2) { // one mesh: wheels baked in, paint marked by vertex alpha of the material slot
    const m = b.trim; for (let i = 0; i < 4; i++) { const f = i < 2, s = i & 1 ? 1 : -1, w = buildWheel(f ? b.wheelF : b.wheelR, 2); m.push(new THREE.Matrix4().makeRotationY(s < 0 ? Math.PI : 0).setPosition(f ? d.xF : d.xR, f ? d.yf : d.yr, s * (f ? d.tf : d.tr))); m.merge(w); m.pop(); } if (b.glass.tris) { b.glass.mat = b.glass.mat.map((v, i) => (i % 4 === 0 ? 0.05 : 0)); m.merge(b.glass); }
    for (let i = 1; i < m.pos.length; i += 3) if (m.pos[i] < 0) m.pos[i] = 0; // the tyres sit flat on the ground
    r = { paint: b.paint.build(dy), trim: m.build(dy), glass: null, wheelF: null, wheelR: null, dim: d, built: b };
  } else r = { paint: b.paint.build(dy), trim: b.trim.build(dy), glass: b.glass.tris ? b.glass.build(dy) : null, wheelF: buildWheel(b.wheelF, lod).build(0, true), wheelR: buildWheel(b.wheelR, lod).build(0, true), dim: d, built: b };
  if (lod === 0) {
    const fg = new THREE.BufferGeometry(), L = b.lamps; fg.setAttribute('position', new THREE.Float32BufferAttribute(L.flatMap(l => [l.p[0] + l.n[0] * 0.02, l.p[1] - dy, l.p[2] + l.n[2] * 0.02]), 3)); fg.setAttribute('normal', new THREE.Float32BufferAttribute(L.flatMap(l => l.n), 3)); fg.setAttribute('aL', new THREE.Float32BufferAttribute(L.flatMap(l => [l.ch, l.size, l.pow]), 3)); fg.setIndex(L.map((_, i) => i));
    const ck = b.cockpit; Object.assign(r, { inner: b.inner.build(dy), head: b.head.build(dy), mirror: b.mirror.tris ? b.mirror.build(dy, true) : null, upF: buildUpright(b.wheelF, -1).build(), upR: buildUpright(b.wheelR, 1).build(), blurF: buildBlur(b.wheelF).build(), blurR: buildBlur(b.wheelR).build(), steer: buildSteering(ck, d.accent, true).build(), hands: buildHands(ck, 0x1c1e22, d.accent).build(), limb: buildLimb(0x23272f).build(), flares: fg });
  }
  (g as any)[slot] = r; return r;
}
/** Triangles and draw calls of a level, for tests and the dev page. */
export function carStats(spec: CarSpec, lod: 0 | 1 | 2) { const g = geometryFor(spec, lod) as any, t = (x: THREE.BufferGeometry | null | undefined) => (x ? x.index!.count / 3 : 0); if (lod === 2) return { tris: t(g.paint) + t(g.trim), draws: 2 }; const two = 2 * (t(g.wheelF) + t(g.wheelR) + t(g.upF) + t(g.upR) + t(g.blurF) + t(g.blurR)); return { tris: t(g.paint) + t(g.trim) + t(g.glass) + t(g.inner) + t(g.head) + t(g.mirror) + t(g.steer) + t(g.hands) + t(g.limb) * 4 + two, body: t(g.paint), draws: lod ? 3 + 2 : 4 + (g.built.wiper ? 1 : 0) + 3 + 2 + 2 + 2 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 }; }

/** Builds the shapes of several cars ahead of time, giving the browser a breath between them. */
export async function prepareCars(specs: readonly CarSpec[], progress?: (done: number) => void): Promise<void> { const list = [...new Map(specs.map(s => [specKey(s), s])).values()]; for (let i = 0; i < list.length; i++) for (const l of [0, 1, 2] as const) { geometryFor(list[i], l); progress?.((i + (l + 1) / 3) / list.length); await new Promise(r => setTimeout(r, 0)); } }
const texCache = new Map<string, { tex: THREE.Texture; refs: number }>();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _u = new THREE.Vector3(), _k = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), PIY = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI), _c = new THREE.Color();

export interface CarAnchors { eye: THREE.Vector3; hood: THREE.Vector3; bumper: THREE.Vector3; exhausts: THREE.Vector3[]; mirror: THREE.Vector3; headlights: THREE.Vector3[]; taillights: THREE.Vector3[] }
export class CarInstance implements CarModel {
  readonly group = new THREE.Group(); readonly anchors: CarAnchors; readonly visual: CarVisual;
  /** Level drawn in the last update: 0 near, 1 mid, 2 far. Set `forceLod` to pin it. */
  lod: 0 | 1 | 2 = 2; forceLod: 0 | 1 | 2 | null = null;
  private un = makeUniforms(); private d: Dim; private detail: 0 | 1 | 2 = 2; private levels: (THREE.Group | null)[] = [null, null, null]; private mats: THREE.Material[] = []; private key: string;
  private wheels: { mesh: THREE.InstancedMesh; kind: 'rot' | 'up' | 'blur'; front: boolean; lod: number }[] = []; private heat = [0, 0, 0, 0]; private dirt = 0; private brake = 0;
  private steer: THREE.Group | null = null; private hands: THREE.Group | null = null; private arms: THREE.InstancedMesh | null = null; private head: THREE.Mesh | null = null; private glassIn: THREE.Mesh | null = null; private inner: THREE.Mesh | null = null; private flares: THREE.Points | null = null; private mirrorMat: THREE.MeshBasicMaterial | null = null; private mirrorOff: THREE.MeshStandardMaterial | null = null; private mirrorMesh: THREE.Mesh | null = null; private dash: DashDisplay | null = null;
  private paintMats: PaintMaterial[] = []; private livery: LiveryInput; private texKey = ''; private texSize = 0; private ghost: THREE.ShaderMaterial | null = null; private ghostZ: THREE.Material | null = null; private lastBrake = 0; private readonly built: Built;

  constructor(visual: CarVisual, ctx: RenderContext) {
    this.visual = visual; const spec = visual.spec; this.key = specKey(spec); this.detail = ctx.quality?.carDetail ?? 2; const g = geometryFor(spec, 0); castFor(spec, 1); castFor(spec, 2); cache.get(this.key)!.refs++;
    this.d = g.dim; const b = (this.built = g.built), dy = spec.cgHeight, V = (p: P3) => new THREE.Vector3(p[0], p[1] - dy, p[2]);
    this.anchors = { eye: V(b.cockpit.view ?? b.cockpit.eye), hood: V(b.hood), bumper: V(b.bumper), exhausts: b.exhausts.map(V), mirror: V(b.mirrorEye), headlights: b.headlights.map(V), taillights: b.lamps.filter(l => l.ch === Em.Tail).slice(0, 2).map(l => V(l.p)) };
    this.un.uHalf.value.set(this.d.L / 2, this.d.H / 2, this.d.W / 2); this.un.uCy.value = this.d.H / 2 - dy;
    for (const k of ['uRain', 'uTime'] as const) if (ctx.uniforms?.[k]) (this.un as any)[k] = ctx.uniforms[k]; if (ctx.uniforms?.uWetness) this.un.uWet = ctx.uniforms.uWetness;
    const ch = b.charts, S = spec.body.style, race = spec.class !== 'club' && spec.class !== 'sport', door = b.liveryAt; this.livery = { style: S, paint: visual.paint || spec.body.defaultPaint, accent: spec.body.accent, number: visual.number, name: visual.name, id: spec.id, race: race || S === 'gt' || S === 'proto' || S === 'formula', box: { x0: ch.x0, x1: ch.x1, y0: ch.y0 - dy, y1: ch.y1 - dy, w: ch.w }, xF: this.d.xF, xR: this.d.xR, doorX: door.doorX, doorY: door.doorY, hoodX: door.hoodX, hoodW: door.hoodW, roofX: door.roofX, sideY: door.sideY, decalX: door.decalX, rearY: door.rearY, archY: this.d.yr + this.d.Rr + 0.04 };
    this.group.name = `car ${visual.number} ${spec.id}`; this.group.matrixAutoUpdate = true;
  }
  // ───────────── building the levels on demand
  private texture(size: number): { tex: THREE.Texture; charts: Charts } | null {
    // liveries are drawn in car space with y from the CG, but the painter thinks in heights above ground
    const L = this.livery, dy = this.visual.spec.cgHeight, k = [L.id, L.paint, L.number, L.name, size].join('|'), hit = texCache.get(k); const input = { ...L, box: { ...L.box, y0: L.box.y0 + dy, y1: L.box.y1 + dy } }; const made = hit ? null : paintLivery(input, size); if (!hit && !made) return null;
    const e = hit ?? { tex: made!.texture, refs: 0 }; if (!hit) texCache.set(k, e); e.refs++; if (this.texKey) this.dropTex(this.texKey); this.texKey = k; this.texSize = size; return { tex: e.tex, charts: made?.charts ?? (e.tex.userData.charts as Charts) };
  }
  private dropTex(k: string) { const e = texCache.get(k); if (e && --e.refs <= 0) { e.tex.dispose(); texCache.delete(k); } }
  private setLivery(size: number) { if (this.texSize >= size) return; const t = this.texture(size); if (!t) return; if (t.charts) t.tex.userData.charts = t.charts; for (const m of this.paintMats) if (m.u.uLivery) m.u.uLivery.value = t.tex; }
  private paintMat(): PaintMaterial {
    const s = scheme(this.livery), f = s.finish; let m = this.paintMats[0]; if (m) return m; const t = this.texture(this.detail === 2 ? 1024 : 768); if (t) t.tex.userData.charts = t.charts; const dy = this.visual.spec.cgHeight, c = t?.charts ?? { x0: 0, len: 1, y0: 0, h: 1, w: 1, hs: 0.3, wt: 0.3, hf: 0.1 };
    m = new PaintMaterial({ livery: t?.tex ?? null, charts: { ...c, y0: c.y0 - dy }, flake: f.flake, metal: f.metal, rough: f.rough, flat: flatColor(this.livery), topK: this.livery.style === 'formula' ? 1.9 : 1.5, un: this.un }); this.paintMats.push(m); this.mats.push(m); return m;
  }
  private inst(geo: THREE.BufferGeometry, m: THREE.Material, kind: 'rot' | 'up' | 'blur', front: boolean, lod: number, into: THREE.Group, shadow: boolean) {
    const mesh = new THREE.InstancedMesh(geo, m, 2); if (kind === 'rot' || kind === 'blur') { mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(6), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); } mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.d.L * 0.6); mesh.castShadow = shadow; mesh.receiveShadow = kind !== 'blur'; into.add(mesh); this.wheels.push({ mesh, kind, front, lod }); return mesh;
  }
  private level(l: 0 | 1 | 2): THREE.Group {
    const have = this.levels[l]; if (have) return have; const g = new THREE.Group(); this.levels[l] = g; this.group.add(g); g.visible = false; const geo = geometryFor(this.visual.spec, l), mesh = (q: THREE.BufferGeometry, m: THREE.Material, cast = true, order = 0) => { const o = new THREE.Mesh(q, m); o.castShadow = cast; o.receiveShadow = true; o.renderOrder = order; g.add(o); return o; };
    if (this.visual.ghost) { // depth first, then one translucent layer
      this.ghost ??= this.keep(ghostMaterial(new THREE.Color(this.livery.paint).lerp(new THREE.Color(0x9fd0ff), 0.45))); this.ghostZ ??= this.keep(ghostDepth());
      for (const [m, order] of [[this.ghostZ, 4], [this.ghost, 5]] as const) { for (const q of [geo.paint, geo.trim, geo.glass]) if (q) mesh(q, m, false, order).receiveShadow = false; if (geo.wheelF) { this.inst(geo.wheelF, m, 'rot', true, l, g, false).renderOrder = order; this.inst(geo.wheelR!, m, 'rot', false, l, g, false).renderOrder = order; } } return g;
    }
    const trim = (this.trimM ??= this.keep(new TrimMaterial(this.un))); mesh(geo.paint, this.paintMat(), false); mesh(geo.trim, trim, false); shadowOnly(mesh(castFor(this.visual.spec, l === 2 ? 2 : 1), trim)); if (l === 2) return g;
    const wheelM = (this.wheelM ??= this.keep(new WheelMaterial(this.un, tyreTexture()))); this.inst(geo.wheelF!, wheelM, 'rot', true, l, g, false); this.inst(geo.wheelR!, wheelM, 'rot', false, l, g, false);
    if (geo.glass) { const gl = mesh(geo.glass, (this.glassM ??= this.keep(new GlassMaterial(this.un, false))), false, 3); gl.receiveShadow = false; } if (l === 1) return g;
    const n = geo as NonNullable<SpecGeo['near']>, ck = this.built.cockpit, dy = this.visual.spec.cgHeight, inM = this.keep(new TrimMaterial(this.un, { interior: true })); this.inner = mesh(n.inner, inM, false); this.head = mesh(n.head, inM, false);
    this.inst(n.upF, trim, 'up', true, 0, g, false); this.inst(n.upR, trim, 'up', false, 0, g, false); const bl = this.keep(blurDiscMaterial()); this.inst(n.blurF, bl, 'blur', true, 0, g, false).renderOrder = 2; this.inst(n.blurR, bl, 'blur', false, 0, g, false).renderOrder = 2;
    if (n.glass) { this.glassIn = mesh(n.glass, this.keep(new GlassMaterial(this.un, true)), false, 4); this.glassIn.receiveShadow = false; this.glassIn.visible = false; }
    if (n.mirror) { this.mirrorOff = this.keep(new THREE.MeshStandardMaterial({ color: 0xc8d0d6, roughness: 0.03, metalness: 1 })); this.mirrorMat = this.keep(new THREE.MeshBasicMaterial({ color: 0xe4eaee })); this.mirrorMesh = mesh(n.mirror, this.mirrorOff, false); }
    const wp = this.built.wiper; if (wp) { // the blades are this car's own copy: they move
      const n0 = wp.poses[0].length / 3, w = (this.wiperGeo = new THREE.BufferGeometry()), c = new Float32Array(n0 * 4).fill(1), a = new Uint8Array(n0 * 4); for (let i = 0; i < n0; i++) { c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = 0.006; a[i * 4] = 140; }
      w.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n0 * 3), 3).setUsage(THREE.DynamicDrawUsage)); w.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n0 * 3), 3).setUsage(THREE.DynamicDrawUsage)); w.setAttribute('color', new THREE.BufferAttribute(c, 4)); w.setAttribute('aMat', new THREE.BufferAttribute(a, 4)); w.setIndex(wp.idx); w.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.d.L * 0.6); this.poseWiper(0); mesh(w, trim, false);
      const U = this.un; wp.blades.forEach((b, i) => U.uWipe.value[i].set(b[0], b[1], b[2], 1)); U.uWipeK.value.set(wp.y0 - dy, wp.sinr, wp.th0, wp.th1); U.uWipeT.value.set(0, 1, 0, wp.side);
    }
    // steering wheel, hands, arms
    const tl = ck.wheelTilt, col = (this.steer = new THREE.Group()), s = Math.sin(tl), c = Math.cos(tl); col.matrixAutoUpdate = true; col.quaternion.setFromRotationMatrix(_m.makeBasis(_v.set(0, 0, 1), _u.set(s, c, 0), _w.set(-c, s, 0))); col.position.set(ck.wheel[0], ck.wheel[1] - dy, ck.wheel[2]); const rim = new THREE.Mesh(n.steer, inM); rim.receiveShadow = true; const turn = new THREE.Group(); turn.name = 'turn'; turn.add(rim); col.add(turn); g.add(col);
    this.hands = new THREE.Group(); const hd = new THREE.Mesh(n.hands, inM); hd.receiveShadow = true; this.hands.add(hd); col.add(this.hands); this.arms = new THREE.InstancedMesh(n.limb, inM, 4); this.arms.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.d.L * 0.6); this.arms.receiveShadow = true; g.add(this.arms);
    this.dash = new DashDisplay(ck, this.visual.spec, this.visual.spec.year < 1985); this.dash.delta = this.gap; const q = ck.dash; if (q.onWheel) { this.dash.mesh.position.set(q.p[0], q.p[1], q.p[2]); turn.add(this.dash.mesh); } else { this.dash.mesh.position.set(q.p[0], q.p[1] - dy, q.p[2]); this.dash.mesh.quaternion.setFromRotationMatrix(_m.makeBasis(_v.set(0, 0, 1), _u.set(Math.sin(q.tilt), Math.cos(q.tilt), 0), _w.set(-Math.cos(q.tilt), Math.sin(q.tilt), 0))); g.add(this.dash.mesh); }
    this.flares = new THREE.Points(n.flares, this.keep(flareMaterial(this.un))); this.flares.frustumCulled = false; this.flares.renderOrder = 6; g.add(this.flares); this.setMirror(this.wantMirror); return g;
  }
  private wiperGeo: THREE.BufferGeometry | null = null; private wipeT = 0; private wipeOn = false;
  /** Blades at `u`, 0 parked .. 1 fully across. */
  private poseWiper(u: number) { const w = this.built.wiper!, g = this.wiperGeo!, dy = this.visual.spec.cgHeight, f = cl(u, 0, 1) * (w.poses.length - 1), i = Math.min(w.poses.length - 2, f | 0), t = f - i, P = g.attributes.position.array as Float32Array, N = g.attributes.normal.array as Float32Array, a = w.poses[i], b = w.poses[i + 1], c = w.norms[i], d = w.norms[i + 1]; for (let k = 0; k < P.length; k++) { P[k] = a[k] + (b[k] - a[k]) * t; N[k] = c[k] + (d[k] - c[k]) * t; } for (let k = 1; k < P.length; k += 3) P[k] -= dy; g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; }
  /** One stroke there and back takes about a second; light rain waits between strokes. */
  private wipe(rain: number, dt: number) {
    if (!this.wiperGeo) return; const T = this.un.uWipeT.value, stroke = rain > 0.55 ? 0.95 : 1.2, cycle = stroke + (rain > 0.55 ? 0 : (0.55 - rain) * 5); if (rain < 0.04 && !this.wipeOn) { T.z = 0; return; }
    if (!this.wipeOn) { this.wipeOn = true; this.wipeT = 0; } this.wipeT += dt; if (this.wipeT >= cycle) { this.wipeT -= cycle; if (this.wipeT > cycle) this.wipeT = 0; if (rain < 0.04) this.wipeOn = false; } T.set(this.wipeT, cycle, this.wipeOn ? stroke : 0, T.w); this.poseWiper(this.wipeT < stroke ? 0.5 - 0.5 * Math.cos((this.wipeT / stroke) * Math.PI * 2) : 0);
  }
  private trimM?: TrimMaterial; private wheelM?: WheelMaterial; private glassM?: GlassMaterial;
  private keep<T extends THREE.Material>(m: T): T { this.mats.push(m); return m; }

  // ───────────── animation
  update(snaps: Float32Array, at: number, f: FrameInput, ctx: RenderContext, interior: boolean): void {
    const P = Snap, G = this.group, sp = this.visual.spec, d = this.d, dy = sp.cgHeight, dt = Math.min(f.dt, 0.1);
    G.position.set(snaps[at], snaps[at + 1], snaps[at + 2]); G.quaternion.set(snaps[at + 3], snaps[at + 4], snaps[at + 5], snaps[at + 6]);
    const v = Math.hypot(snaps[at + 7], snaps[at + 8], snaps[at + 9]), cam = ctx.camera, dist = _v.copy(G.position).distanceTo(_w.setFromMatrixPosition(cam.matrixWorld)), eff = dist * Math.tan((cam.fov * Math.PI) / 360) / 0.45;
    // level of detail by apparent size, with a little hysteresis
    const near = NEAR[this.detail] * (this.lod === 0 ? 1.08 : 1), mid = MID[this.detail] * (this.lod <= 1 ? 1.08 : 1); let l: 0 | 1 | 2 = eff < near ? 0 : eff < mid ? 1 : 2; if (interior) l = 0; if (this.visual.ghost && l === 0) l = 1; if (this.forceLod !== null) l = this.forceLod; this.lod = l;
    const cur = this.level(l); for (let i = 0; i < 3; i++) { const q = this.levels[i]; if (q) q.visible = i === l; } void cur;
    if (this.detail === 2 && l === 0 && eff < 11 && this.texSize < 2048 && this.paintMats.length) this.setLivery(2048);
    if (!ctx.scene?.environment && ctx.envMap) for (const m of this.mats as any[]) if ('envMap' in m && m.envMap !== ctx.envMap) { m.envMap = ctx.envMap; m.needsUpdate = true; }
    const U = this.un; U.uDamage.value = snaps[at + P.DAMAGE]; U.uSpeed.value = v; if (!ctx.uniforms?.uRain) U.uRain.value = f.env.rain; if (!ctx.uniforms?.uTime) U.uTime.value = f.time; if (!ctx.uniforms?.uWetness) U.uWet.value = f.env.wetness;
    this.dash?.lap.update(snaps[at + P.S], f.time);
    // lamps
    const br = snaps[at + P.BRAKE], gear = snaps[at + P.GEAR], em = U.uEm.value, lights = Math.max(ctx.night, f.env.rain > 0.15 ? 0.6 : 0, d.spec.class === 'proto' || d.spec.class === 'gt' ? 0.35 : 0); this.lastBrake += ((br > 0.04 ? 1 : 0) - this.lastBrake) * (1 - Math.exp(-dt / 0.03));
    em[Em.Head] = lights > 0.3 ? 5 + 11 * ctx.night : 0; em[Em.Tail] = lights > 0.3 ? 0.9 + 0.8 * ctx.night : 0.12; U.uCabin.value = 0.06 * ctx.night; em[Em.Brake] = 2.6 * this.lastBrake + (lights > 0.3 ? 0.5 : 0); em[Em.Reverse] = gear < -0.5 ? 4 : 0; em[Em.Drl] = 2.2 + ctx.night * 1.5; em[Em.Dash] = 0.25 + ctx.night * 0.15; em[Em.Amber] = 0;
    // wheels
    let onDirt = 0;
    for (let i = 0; i < 4; i++) { const k = at + P.WHEELS + i * P.WHEEL_STRIDE, om = Math.abs(snaps[k + P.W_OMEGA]), sf = snaps[k + P.W_SURFACE], share = i < 2 ? sp.brakes.bias : 1 - sp.brakes.bias; if (sf === Surface.Grass || sf === Surface.Gravel || sf === Surface.Dirt || sf === Surface.Sand) onDirt++; this.heat[i] = cl(this.heat[i] + dt * (br * om * share * 0.007 - this.heat[i] * (0.1 + 0.0035 * v)), 0, 1); }
    this.dirt = cl(this.dirt + dt * (onDirt * v * 0.0009 - f.env.rain * 0.01), 0, 0.85); U.uDirt.value = this.dirt;
    if (l < 2) for (const w of this.wheels) {
      if (w.lod !== l && !(this.twin && l === 0 && w.lod === 1)) continue; const col = w.mesh.instanceColor; let blurOn = false;
      for (let j = 0; j < 2; j++) {
        const i = (w.front ? 0 : 2) + j, k = at + P.WHEELS + i * P.WHEEL_STRIDE, s = j ? 1 : -1, tv = snaps[k], ax = w.front ? sp.suspension?.front : sp.suspension?.rear, camb = (ax?.camber ?? 0) - (ax?.camberGain ?? 0) * tv, om = snaps[k + P.W_OMEGA];
        _q.setFromAxisAngle(Y, -snaps[k + P.W_STEER]); _q2.setFromAxisAngle(_u.set(1, 0, 0), s * camb); _q.multiply(_q2); if (s < 0) _q.multiply(PIY); if (w.kind !== 'up') { _q2.setFromAxisAngle(Z, -s * snaps[k + P.W_SPIN]); _q.multiply(_q2); }
        _v.set(w.front ? d.xF : d.xR, (w.front ? d.yf : d.yr) - dy + tv, s * (w.front ? d.tf : d.tr)); if (w.kind === 'up' && s < 0) _s.set(-1, 1, 1); else _s.set(1, 1, 1); w.mesh.setMatrixAt(j, _m.compose(_v, _q, _s));
        if (col) { const bl = cl((Math.abs(om) - 38) / 45, 0, 1); if (bl > 0.01) blurOn = true; col.setXYZ(j, this.heat[i] ** 1.6, w.kind === 'rot' && w.lod === 1 ? 0 : bl, this.dirt); }
      }
      w.mesh.instanceMatrix.needsUpdate = true; if (col) col.needsUpdate = true; if (w.kind === 'blur') w.mesh.visible = blurOn;
    }
    if (l !== 0 || !this.steer) return;
    this.wipe(U.uRain.value, dt); const seen = interior || eff < 13; // through another car's glass, hands and dials are smaller than a pixel or two from here on
    this.steer.visible = this.arms!.visible = seen; this.dash!.mesh.visible = seen; if (this.mirrorMesh) this.mirrorMesh.visible = seen; this.head!.visible = !interior; if (this.glassIn) this.glassIn.visible = interior;
    (this.flares!.material as THREE.ShaderMaterial).uniforms.uPx.value = (ctx.renderer?.getDrawingBufferSize?.(new2)?.y ?? 720) / (2 * Math.tan((cam.fov * Math.PI) / 360)); this.flares!.visible = !interior; if (!seen) return;
    // cockpit
    const a = cl(snaps[at + P.STEER] * sp.steerLock * sp.steerRatio, -8.6, 8.6), turn = this.steer.children[0]; turn.rotation.z = -a; const lim = this.built.cockpit.wheelKind === 'gt' || this.built.cockpit.wheelKind === 'formula' ? 1.45 : 1.75, ha = Math.abs(a) <= lim ? a : Math.sign(a) * (lim - 0.35 * (1 - Math.exp(-(Math.abs(a) - lim)))); this.hands!.rotation.z = -ha; this.placeArms(ha, dy);
    this.dash!.light(ctx.night); this.dash!.update(snaps, at, f, dist < 6 || interior);
  }
  private placeArms(ha: number, dy: number) {
    const ck = this.built.cockpit, st = this.steer!, race = ck.wheelKind !== 'round' && ck.wheelKind !== 'flat', y0 = race ? 0 : 0.03; let n = 0;
    for (let s = -1; s <= 1; s += 2) {
      // the wheel's +X is the car's right, so hand s belongs to shoulder s
      const w = wrist(ck, s, WRISTS); _v.set(w[0], w[1] + y0, w[2]).applyAxisAngle(Z, -ha).applyQuaternion(st.quaternion).add(st.position); _w.set(ck.shoulder[0] + 0.02, ck.shoulder[1] - dy - 0.02, ck.eye[2] + s * 0.185);
      const L1 = 0.29, L2 = 0.275, D = Math.min(_u.subVectors(_v, _w).length(), (L1 + L2) * 0.999), t = cl((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1), off = Math.sqrt(1 - t * t) * L1; _u.normalize(); _k.set(0.05, -1, s * 0.55); _k.addScaledVector(_u, -_k.dot(_u)).normalize(); _k.multiplyScalar(off).addScaledVector(_u, t * L1).add(_w);
      this.limb(n++, _w, _k, 0.052, 0.045); this.limb(n++, _k, _v, 0.042, 0.034);
    } this.arms!.instanceMatrix.needsUpdate = true;
  }
  /** Stretches the unit limb (along -Z, radius 1) between two points. */
  private limb(i: number, a: THREE.Vector3, b: THREE.Vector3, r0: number, _r1: number) { _e.set(0, 0, 0); const D = tmpA.subVectors(a, b), L = D.length(); _q.setFromUnitVectors(Z, D.normalize()); this.arms!.setMatrixAt(i, _m.compose(a, _q, _s.set(r0, r0, L * 1.02))); _s.set(1, 1, 1); }
  /** Shows the game's own gap on the dash; null goes back to the gap to this car's best lap. */
  setDelta(seconds: number | null): void { this.gap = seconds; if (this.dash) this.dash.delta = seconds; }
  private gap: number | null = null;
  setMirror(tex: THREE.Texture | null): void { this.wantMirror = tex; if (!this.mirrorMesh || !this.mirrorMat || !this.mirrorOff) return; if (this.mirrorMat.map !== tex) { this.mirrorMat.map = tex; this.mirrorMat.needsUpdate = true; } this.mirrorMesh.material = tex ? this.mirrorMat : this.mirrorOff; }
  private wantMirror: THREE.Texture | null = null;
  /** Shows the middle level in place of the near one while a mirror is drawn: a mirror is a few hundred pixels wide. */
  plain(on: boolean): void { this.twin = true; if (this.lod !== 0 || this.visual.ghost) return; this.level(1).visible = on; this.level(0).visible = !on; }
  private twin = false;
  setQuality(q: QualitySettings): void { this.detail = q.carDetail; }
  dispose(): void {
    this.group.removeFromParent(); for (const w of this.wheels) w.mesh.dispose(); this.arms?.dispose(); this.wiperGeo?.dispose(); for (const m of this.mats) m.dispose(); this.dash?.dispose(); if (this.texKey) this.dropTex(this.texKey);
    const g = cache.get(this.key); if (g && --g.refs <= 0) { for (const l of [g.near, g.mid, g.far]) if (l) for (const q of Object.values(l)) if (q instanceof THREE.BufferGeometry) q.dispose(); for (const q of g.cast) q?.dispose(); cache.delete(this.key); }
  }
}
const castFor = (spec: CarSpec, l: 1 | 2): THREE.BufferGeometry => { const g = geometryFor(spec, l); return (cache.get(specKey(spec))!.cast[l - 1] ??= caster(g, spec.cgHeight)); };
/** The shadow of a car is one draw: body, trim and wheels of its middle or far level in one piece, places only. Near cars borrow the middle level's. It has an empty draw range except while a shadow map is drawn, and a layer of its own, so that nothing is set up for it in the picture. */
function caster(l: LodGeo, dy: number): THREE.BufferGeometry {
  const d = l.dim, list: [THREE.BufferGeometry, THREE.Matrix4 | null][] = [[l.paint, null], [l.trim, null]]; if (l.wheelF) for (let i = 0; i < 4; i++) { const f = i < 2, s = i & 1 ? 1 : -1; list.push([f ? l.wheelF : l.wheelR!, new THREE.Matrix4().makeRotationY(s < 0 ? Math.PI : 0).setPosition(f ? d.xF : d.xR, (f ? d.yf : d.yr) - dy, s * (f ? d.tf : d.tr))]); }
  let nv = 0, ni = 0; for (const [g] of list) { nv += g.attributes.position.count; ni += g.index!.count; } const p = new Float32Array(nv * 3), idx = nv < 65536 ? new Uint16Array(ni) : new Uint32Array(ni); let v = 0, k = 0;
  for (const [g, m] of list) { const P = g.attributes.position, I = g.index!; for (let i = 0; i < P.count; i++) { _v.fromBufferAttribute(P, i); if (m) _v.applyMatrix4(m); _v.toArray(p, (v + i) * 3); } for (let i = 0; i < I.count; i++) idx[k++] = I.getX(i) + v; v += P.count; }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(p, 3)); o.setIndex(new THREE.BufferAttribute(idx, 1)); o.computeBoundingSphere(); o.setDrawRange(0, 0); return o;
}
const openRange = (_r: unknown, _o: unknown, _c: unknown, _s: unknown, g: THREE.BufferGeometry) => { g.drawRange.count = Infinity; }, shutRange = (_r: unknown, _o: unknown, _c: unknown, _s: unknown, g: THREE.BufferGeometry) => { g.drawRange.count = 0; };
function shadowOnly(o: THREE.Mesh) { o.name = 'shadow'; o.receiveShadow = false; o.layers.set(SHADOW_ONLY); o.onBeforeShadow = openRange as any; o.onAfterShadow = shutRange as any; }
const NEAR = [0, 16, 30], MID = [45, 80, 130], WRISTS: P3 = [0, 0, 0];
const tmpA = new THREE.Vector3(), new2 = new THREE.Vector2(); void _c; void mix;
export function createCar(visual: CarVisual, ctx: RenderContext): CarInstance { return new CarInstance(visual, ctx); }
