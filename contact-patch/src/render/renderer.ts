import * as THREE from 'three';
import type { Environment } from '../core/types';
import { Snap } from '../core/types';
import type { TrackModel } from '../track/model';
import { FAR_CASTERS, fogUniforms, HEADS, SHADOW_ONLY, Lighting, patchShaders } from './lighting';
import { createLine } from './line';
import { GROUND, type Uniforms } from './materials';
import { PostPipeline, type PostFrame } from './post/pipeline';
import { TONE_GLSL } from './post/tone';
import { qualityDetail, ResolutionGovernor, type QualityDetail } from './quality';
import { createRoad, type RoadPart } from './road';
import { Sky } from './sky';
import { createStudio } from './studio';
import { bakeTextures, type TextureSet } from './textures/bake';
import type { CarModel, CarVisual, FrameInput, QualitySettings, RenderContext, ScenePart } from './types';
import { FallbackRig, placeholderCar } from './fallback';
import { XrSession } from './xr';
import type { CameraSettings } from './cameras';
import type { TvCam } from './camera/tv';

/** What the renderer hands to the parts. Extends the contract with things only some of them need. */
export interface FullContext extends RenderContext { textures: TextureSet; exposure: number; road: RoadPart | null; /** Where television cameras stand and which stretch (s0..s1) each one covers, known before the scenery is built so that it can keep their view clear. */ tvCams: readonly TvCam[] }
/** The part of the display settings the picture depends on. The app's DisplaySettings fits as it is. */
export interface DisplayOptions { fov?: number; cockpitFov?: number; headMotion?: number; shake?: number; lookToApex?: number; reducedMotion?: boolean }
export interface RenderStats { drawCalls: number; triangles: number; shadowCalls: number; shadowTriangles: number; frameMs: number; cpuMs: number; gpuMs: number | null; scale: number; width: number; height: number; geometries: number; textures: number; programs: number }
type Rig = { update(f: FrameInput, ctx: RenderContext, cars: CarModel[]): void; setCars?(v: readonly CarVisual[]): void; prepare?(): number; cut?: boolean; interior?: boolean; subject?: number; settings?: CameraSettings; fly?: { x: number; y: number; z: number; fast: boolean }; director?: { cams: TvCam[] } };
type Mod = Record<string, any>; type Plain = CarModel & { plain?(on: boolean): void };
// Loaded on demand, so the menu can show before the heavy parts arrive. The picture survives any of them failing.
const PARTS: Record<string, () => Promise<Mod>> = { scenery: () => import('./scenery/index'), cars: () => import('./cars/index'), effects: () => import('./effects/index'), cameras: () => import('./cameras') };
const part = async (p: string): Promise<Mod | null> => { try { return await PARTS[p](); } catch (e) { console.warn(`render: ${p} did not load, using a stand-in`, e); return null; } };

patchShaders();
THREE.ShaderChunk.tonemapping_pars_fragment = (THREE.ShaderChunk.tonemapping_pars_fragment as string).replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `${TONE_GLSL}\nvec3 CustomToneMapping( vec3 color ) { return cpTone( color * toneMappingExposure, 0.0 ); }`);

export class Renderer {
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 9000); readonly gl: THREE.WebGLRenderer; readonly canvas: HTMLCanvasElement;
  readonly xr: XrSession; ctx!: FullContext; cars: CarModel[] = [];
  /** Called when the GPU context is lost (true) and restored (false). */
  onContext: ((lost: boolean) => void) | null = null;
  private q: QualitySettings; private d: QualityDetail; private light: Lighting; private sky: Sky; private post: PostPipeline; private textures: TextureSet; private track: TrackModel | null = null; private road: RoadPart | null = null; private scenery: ScenePart | null = null; private readonly parts: ScenePart[] = []; private effects: (ScenePart & { setCars?: (v: readonly CarVisual[], m?: readonly CarModel[]) => void }) | null = null;
  /** Free camera movement, -1..1 (x right, y up, z forward). Write it each frame; it survives a change of circuit. */
  readonly fly = { x: 0, y: 0, z: 0, fast: false };
  private display: DisplayOptions = {}; private story: CameraSettings['director'] = 'focus'; private ready = false;
  private rig: Rig; private visuals: CarVisual[] = []; private studio: ReturnType<typeof createStudio> | null = null; private studioEnv: THREE.WebGLRenderTarget | null = null; private carGen = 0; private loadGen = 0;
  private w = 1280; private h = 720; private dpr = 1; private readonly gov = new ResolutionGovernor(); private lost = false; private readonly halfFloat: boolean; private lastEnv: Environment | null = null; private cutNext = true; private cutNow = true; private lastFocus = -1; private lastMode = ''; private frames = 0; private readonly prevCam = new THREE.Vector3();
  private timer: { ext: any; pending: WebGLQuery[]; free: WebGLQuery[]; ms: number | null } | null = null; private cpu = 0; private real = 16; private lastNow = 0; private readonly st: RenderStats = { drawCalls: 0, triangles: 0, shadowCalls: 0, shadowTriangles: 0, frameMs: 0, cpuMs: 0, gpuMs: null, scale: 1, width: 0, height: 0, geometries: 0, textures: 0, programs: 0 };
  private mirror: { rt: THREE.WebGLRenderTarget; cam: THREE.PerspectiveCamera } | null = null; private cube: { cam: THREE.CubeCamera; rt: THREE.WebGLCubeRenderTarget; pm: THREE.PMREMGenerator; env: THREE.WebGLRenderTarget | null; face: number; car: CarModel | null } | null = null; private mirrorCar = -1;
  private readonly boxes: PostFrame['boxes'] = Array.from({ length: 5 }, () => ({ inverse: new THREE.Matrix4(), half: new THREE.Vector3() })); private readonly focusPos = new THREE.Vector3(); private readonly unbind: () => void;

  constructor(canvas: HTMLCanvasElement, quality: QualitySettings) {
    this.canvas = canvas; this.q = { ...quality }; this.d = qualityDetail(quality);
    const context = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance' }); if (!context) throw new Error('This browser or graphics card cannot run WebGL 2');
    // The canvas needs no multisampling (targets have their own), but three asks these attributes whether the HEADSET should have it, and it should
    const attributes = context.getContextAttributes.bind(context); context.getContextAttributes = () => { const a = attributes(); return a && { ...a, antialias: true }; };
    this.gl = new THREE.WebGLRenderer({ canvas, context }); const gl = this.gl;
    gl.debug.checkShaderErrors = (import.meta as any).env?.DEV === true; /* asking for logs makes the browser wait for every program in turn */ gl.info.autoReset = false; gl.shadowMap.type = THREE.PCFShadowMap; gl.setClearColor(0x000000, 1); this.halfFloat = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
    this.textures = bakeTextures(gl, this.d.anisotropy, quality.preset === 'potato'); this.light = new Lighting(this.scene); this.post = new PostPipeline(gl);
    const u: Uniforms = { uTime: { value: 0 }, uWetness: { value: 0 }, uRain: { value: 0 }, uNight: { value: 0 }, uSunDir: { value: this.light.dir }, uSkyIrradiance: { value: new THREE.Color() }, uExposure: { value: 1 }, uSsr: { value: new THREE.Vector4() }, tPrev: { value: null }, uPrevVP: { value: this.post.prevVP }, uPrevView: { value: this.post.prevView }, uPrevP: { value: new THREE.Vector2(1, 1) } };
    this.sky = new Sky(gl, this.scene, this.light, this.textures.noise, u, this.halfFloat); u.uSkyIrradiance.value = this.sky.irradiance;
    this.ctx = { scene: this.scene, camera: this.camera, renderer: gl, track: null as unknown as TrackModel, quality: this.q, sunDir: this.light.dir, sunColor: this.light.color, sunIntensity: 1, night: 0, uniforms: u, envMap: null, textures: this.textures, exposure: 1, road: null, tvCams: [] };
    this.camera.layers.enable(FAR_CASTERS); this.scene.add(this.camera); this.rig = new FallbackRig(); this.xr = new XrSession(this); this.applyQuality();
    const lost = (e: Event) => { e.preventDefault(); this.lost = true; this.release(); this.onContext?.(true); }, back = () => { this.lost = false; this.rebuild(); void this.revive().then(() => { if (!this.lost) this.onContext?.(false); }); }; canvas.addEventListener('webglcontextlost', lost); canvas.addEventListener('webglcontextrestored', back); this.unbind = () => { canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', back); };
    const sm = gl.shadowMap, draw = sm.render; sm.render = (...a: Parameters<typeof draw>) => { const i = gl.info.render, c = i.calls, t = i.triangles, eye = a[2].layers; eye.enable(SHADOW_ONLY); draw.apply(sm, a); eye.disable(SHADOW_ONLY); this.st.shadowCalls += i.calls - c; this.st.shadowTriangles += i.triangles - t; };
    this.startTimer();
  }
  get quality(): QualitySettings { return this.q; }
  /** Field of view, head motion and shake for this and every later circuit. Takes the app's DisplaySettings as it is. */
  setDisplay(d: DisplayOptions): void { this.display = { ...this.display, ...d }; this.applyDisplay(); }
  /** Who television follows: 'focus' stays on the followed car, 'battles' lets the director pick the closest fight (replays). */
  setDirector(mode: CameraSettings['director']): void { this.story = mode; this.applyDisplay(); }
  /** Car in the picture: the director may show another one than `focus`. */
  get subject(): number { return this.rig.subject ?? this.lastFocus; }
  private applyDisplay(): void {
    const s = this.rig.settings, d = this.display, calm = d.reducedMotion === true; if (!s) return; const n = (v: number | undefined, old: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : old);
    s.fov = n(d.fov, s.fov, 20, 110); s.cockpitFov = n(d.cockpitFov, s.cockpitFov, 20, 110); s.headMotion = calm ? 0 : n(d.headMotion, s.headMotion, 0, 1.5); s.shake = calm ? 0 : n(d.shake, s.shake, 0, 1); s.lookToApex = calm ? 0 : n(d.lookToApex, s.lookToApex, 0, 1); s.director = this.story;
  }
  /** Applies new settings at once; nothing needs to be reloaded. */
  setQuality(q: QualitySettings): void { this.q = { ...q }; this.d = qualityDetail(q); this.ctx.quality = this.q; this.applyQuality(); for (const p of this.parts) p.setQuality?.(this.q); for (const c of this.cars) c.setQuality(this.q); }
  private applyQuality(): void {
    this.gl.shadowMap.enabled = this.q.shadows > 0; this.light.configure(this.q, this.d); this.gov.target = 1000 / this.q.targetFps; this.gov.min = this.q.preset === 'ultra' ? 0.7 : 0.55; this.gov.reset(); this.sizeTargets(); this.cutNext = true;
    this.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; });
    if (this.q.reflections < 2) this.dropCube(); if (!this.q.mirrors) this.dropMirror();
  }
  private get direct(): boolean { return !PostPipeline.wanted(this.q, this.halfFloat); }
  private sizeTargets(): void {
    const want = this.w * this.dpr * this.h * this.dpr, cap = Math.min(1, Math.sqrt(this.d.maxPixels / Math.max(1, want))), k = this.q.renderScale * this.gov.scale * cap;
    if (this.direct) { this.gl.setPixelRatio(1); this.gl.setSize(Math.max(320, Math.round(this.w * this.dpr * k)), Math.max(180, Math.round(this.h * this.dpr * k)), false); this.st.width = this.canvas.width; this.st.height = this.canvas.height; }
    else { this.gl.setPixelRatio(1); const cw = Math.round(this.w * this.dpr), ch = Math.round(this.h * this.dpr); if (this.canvas.width !== cw || this.canvas.height !== ch) this.gl.setSize(cw, ch, false); const rw = Math.max(64, Math.round((this.w * this.dpr * k) / 8) * 8), rh = Math.max(64, Math.round(this.h * this.dpr * k)); this.post.configure(this.q, this.d, rw, rh); this.st.width = rw; this.st.height = rh; }
    this.camera.aspect = this.w / this.h; this.camera.updateProjectionMatrix(); this.st.scale = k;
  }
  resize(w: number, h: number, dpr = 1): void { this.w = Math.max(2, w); this.h = Math.max(2, h); this.dpr = Math.min(dpr, 2); this.sizeTargets(); }

  /** Builds a circuit and everything on it. Safe to call again while an earlier load is still running: the last one wins. */
  async loadTrack(track: TrackModel, env: Environment, onProgress?: (label: string, f: number) => void): Promise<void> {
    const gen = ++this.loadGen, step = async (l: string, f: number) => { onProgress?.(l, f); await new Promise<void>(r => setTimeout(r, 0)); return gen === this.loadGen; };
    if (!(await step('Clearing the old circuit', 0.02))) return; this.unloadTrack(); this.closeStudio(); this.track = track; this.ctx.track = track; this.lastEnv = env; this.light.baseHeight = track.bounds.minY;
    const g = GROUND[track.def.theme]; this.sky.groundTint.setHex(g.base === 1 ? g.sand : g.base === 2 ? 0x55534f : g.grassA, THREE.SRGBColorSpace).lerp(new THREE.Color().setHex(g.asphalt, THREE.SRGBColorSpace), 0.65).multiplyScalar(0.85); // a car stands on asphalt, land is further off
    this.sky.skyline = { coast: 0.06, teahills: 0.13, desert: 0.035, forest: 0.17, alpine: 0.11, city: 0.24 }[track.def.theme]; this.prime(env);
    if (!(await step('Laying the asphalt', 0.1))) return; this.road = createRoad(track, this.ctx); this.ctx.road = this.road; this.add(this.road); this.add(createLine(track)); this.applyAniso();
    if (!(await step('Placing the cameras', 0.3))) return; const cm = await part('cameras'); if (gen !== this.loadGen) return; try { this.rig = cm?.CameraRig ? new cm.CameraRig(track) : new FallbackRig(); this.rig.prepare?.(); this.ctx.tvCams = this.rig.director?.cams ?? []; } catch (e) { console.warn('render: camera rig failed, using a stand-in', e); this.rig = new FallbackRig(); }
    this.applyDisplay(); this.rig.setCars?.(this.visuals);
    if (!(await step('Building the surroundings', 0.4))) return; if (!(await this.loadScenery(gen))) return;
    await this.loadEffects(gen); if (!(await step('Warming up', 0.85))) return; this.cutNext = true; this.light.cut(); this.light.snapExposure(); this.gov.reset(); await this.warm(); if (gen !== this.loadGen) return; this.ready = true; onProgress?.('Ready', 1);
  }
  private async loadScenery(gen: number): Promise<boolean> { const sc = await part('scenery'); if (gen !== this.loadGen || !this.track) return false; if (this.scenery) { this.remove(this.scenery); this.scenery = null; } if (sc?.createScenery) this.scenery = this.addSafe(() => sc.createScenery(this.track, this.ctx), 'scenery'); this.light.casters = []; this.scenery?.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.castShadow && !m.frustumCulled && m.geometry.attributes.iA) this.light.casters.push(m); }); return true; }
  /**
   * Compiles every program and uploads every buffer the circuit can need, so that dusk, rain, the first car in the mirror or a new level of
   * detail cost nothing later. Programs differ by the number of lamps (the scenery switches its own on at dusk), so both sets are made.
   */
  private async warm(carsOnly = false): Promise<void> {
    if (this.lost || !this.track) return; const gl = this.gl, S = this.scene, groups = new Set<THREE.Object3D>(); S.traverse(o => { if ((o as THREE.PointLight).isPointLight && o.parent && o.parent !== S) groups.add(o.parent); });
    this.warmCars(); S.updateMatrixWorld(true); const flip = () => { for (const g of groups) g.visible = !g.visible; }, target = () => { gl.setRenderTarget(this.direct ? null : this.post.scene); gl.toneMapping = this.direct ? THREE.CustomToneMapping : THREE.NoToneMapping; };
    const compile = (): Promise<unknown> => { target(); try { return gl.compileAsync(S, this.camera).catch(() => {}); } finally { gl.setRenderTarget(null); } };
    // Start both sets, then wait: browsers that can, compile them side by side
    let alive = true; const limit = new Promise<void>(r => setTimeout(() => { alive = false; r(); }, 20000)), wait = (p: Promise<unknown>) => Promise.race([p, limit]), track = this.track;
    const a = compile(); if (groups.size) { flip(); const b = compile(); flip(); await wait(b); } await wait(a); if (alive) await wait(compile()); if (this.lost || this.track !== track) return;
    // One tiny frame with everything in view, by day and by night: uploads buffers and textures, builds shadow programs and those of the post passes
    const cull: THREE.Object3D[] = [], hidden: THREE.Object3D[] = [], small = new THREE.WebGLRenderTarget(32, 18, { type: this.halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType }), ssr = this.ctx.uniforms.uSsr.value.x; if (this.q.reflections === 2) this.makeCube(); this.ctx.uniforms.uSsr.value.x = 0; this.ctx.uniforms.tPrev.value ??= this.textures.noise;
    const done = new Set<THREE.Object3D>(); if (carsOnly) for (const p of this.parts) if (p !== this.effects) p.group.traverse(o => { if ((o as THREE.Mesh).isMesh && o.visible) { done.add(o); o.visible = false; } }); // the circuit itself has been through this already
    S.traverse(o => { if ((o as THREE.PointLight).isPointLight || groups.has(o) || done.has(o)) return; if (!o.visible) { o.visible = true; hidden.push(o); } if (o.frustumCulled) { o.frustumCulled = false; cull.push(o); } });
    try { gl.toneMapping = THREE.NoToneMapping; for (let k = 0; k < (groups.size ? 2 : 1); k++) { this.light.cut(); this.light.updateShadows(this.camera, null); /* both times: three makes other shadow programs for another number of lamps */ gl.setRenderTarget(small); gl.render(S, this.camera); flip(); } if (groups.size === 0) flip(); if (!this.direct) { this.post.finish({ exposure: 1, night: 0, time: 0, dt: 0, camera: this.camera, cut: true, boxes: this.boxes, boxCount: 0, blurScale: 1 }, small); this.post.forget(); } } catch (e) { console.warn('render: warming up failed', e); }
    for (const o of hidden) o.visible = false; for (const o of done) o.visible = true; for (const o of cull) o.frustumCulled = true; gl.setRenderTarget(null); small.dispose(); this.ctx.uniforms.uSsr.value.x = ssr; this.light.cut(); this.cutNext = true;
  }
  /** Makes the programs that draw straight to a headset (or to the canvas), with the film curve built in, so that putting it on does not freeze the picture. */
  async compileDirect(): Promise<void> { if (this.direct || this.lost) return; const gl = this.gl; gl.setRenderTarget(null); gl.toneMapping = THREE.CustomToneMapping; await Promise.race([gl.compileAsync(this.scene, this.camera).catch(() => {}), new Promise(r => setTimeout(r, 15000))]); }
  /** Cars build their levels of detail when first seen. Asks for them now: all levels of one car per model, the outer two of the others. */
  private warmCars(): void {
    const seen = new Set<string>(), s = new Float32Array(Snap.SIZE), f = { dt: 0, time: 0, snaps: s, carCount: 1, focus: 0, camera: 'chase', env: this.lastEnv, events: [], paused: true, look: { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: null, startLights: -1 } as unknown as FrameInput; s[Snap.QW] = 1; const e = this.camera.matrixWorld.elements; s[0] = e[12]; s[1] = e[13] - 30; s[2] = e[14];
    this.cars.forEach((c, i) => { const m = c as CarModel & { forceLod?: 0 | 1 | 2 | null }; if (!('forceLod' in m)) return; const id = this.visuals[i].spec.id, first = !seen.has(id); seen.add(id); try { for (const l of first ? ([0, 1, 2] as const) : ([1, 2] as const)) { m.forceLod = l; m.update(s, 0, f, this.ctx, l === 0); } } catch (x) { console.warn('render: car did not warm up', x); } m.forceLod = null; });
  }
  private async loadEffects(gen: number): Promise<void> {
    const fx = await part('effects'); if (gen !== this.loadGen || !this.track) return; if (this.effects) { this.remove(this.effects); this.effects = null; }
    if (fx?.createEffects) this.effects = this.addSafe(() => fx.createEffects(this.track!, this.ctx, Math.max(1, this.visuals.length), this.visuals, this.cars), 'effects');
  }
  private addSafe(f: () => ScenePart, name: string): ScenePart | null { try { const p = f(); this.add(p); return p; } catch (e) { console.warn(`render: ${name} failed and is left out`, e); return null; } }
  private add(p: ScenePart) { this.parts.push(p); this.scene.add(p.group); }
  private remove(p: ScenePart) { const i = this.parts.indexOf(p); if (i >= 0) this.parts.splice(i, 1); p.dispose(); p.group.removeFromParent(); }
  /** Removes the circuit and frees its GPU memory. */
  unloadTrack(): void { while (this.parts.length) this.remove(this.parts[this.parts.length - 1]); this.effects = this.scenery = null; this.light.casters = []; this.road = null; this.ctx.road = null; this.ctx.tvCams = []; this.track = null; this.ready = false; this.rig = new FallbackRig(); this.gl.renderLists.dispose(); }

  async setCars(cars: CarVisual[]): Promise<void> {
    const gen = ++this.carGen, m = await part('cars'); if (gen !== this.carGen) return; for (const c of this.cars) { c.group.removeFromParent(); c.dispose(); } this.cars = []; this.visuals = cars; this.mirrorCar = -1; if (this.cube) { this.cube.car = null; this.cube.face = 0; }
    for (const v of cars) { let c: CarModel; try { c = m?.createCar ? m.createCar(v, this.ctx) : placeholderCar(v); } catch (e) { console.warn('render: car model failed, using a box', e); c = placeholderCar(v); } this.cars.push(c); this.scene.add(c.group); }
    this.rig.setCars?.(cars); if (this.effects?.setCars) this.effects.setCars(cars, this.cars); else if (this.track) await this.loadEffects(this.loadGen); this.cutNext = true; if (this.ready && gen === this.carGen) await this.warm(true);
  }
  /** Shows the dark studio floor instead of a circuit (garage and menus). Feed frames with camera 'showroom'. */
  openStudio(): void { this.loadGen++; this.unloadTrack(); if (this.studio) return; this.studio = createStudio(); this.scene.add(this.studio.group); if (!this.halfFloat) return; const pm = new THREE.PMREMGenerator(this.gl); this.studioEnv = pm.fromScene(this.studio.envScene, 0.02); pm.dispose(); }
  /** The camera rig in use, for its settings (field of view, head motion). A stand-in without settings until a circuit is loaded. */
  get cameraRig(): Rig { return this.rig; }
  private closeStudio(): void { if (!this.studio) return; this.studio.dispose(); this.studio = null; this.studioEnv?.dispose(); this.studioEnv = null; this.sky.invalidate(); this.sky.mesh.visible = true; }
  /** The line the rubber lies on; without it a line is estimated from the road's shape. */
  setRubberLine(lat: ArrayLike<number>, ds: number): void { this.road?.setRubberLine(lat, ds); }
  /** Tell the renderer the next frame shows something unrelated: no blur, no eye adaptation across it. */
  cut(): void { this.cutNext = true; }

  private prime(env: Environment): void { this.light.updateSky(env, 0); this.syncLight(env, 0); this.sky.update(env, 0, this.d.cloudSteps, this.scene, this.d.envSize); this.ctx.envMap = this.sky.envMap; }
  private syncLight(env: Environment, time: number): void { const c = this.ctx, u = c.uniforms; c.sunIntensity = this.light.intensity; c.night = this.light.state.night; c.exposure = this.light.exposure; u.uTime.value = time; u.uWetness.value = env.wetness; u.uRain.value = env.rain; u.uNight.value = c.night; u.uExposure.value = c.exposure; }

  /** A new size waits for the next frame: changing it after drawing would wipe the canvas and show one black picture. */
  private sizeNext = false;
  frame(f: FrameInput): void {
    if (this.lost) return; if (this.sizeNext) { this.sizeNext = false; this.sizeTargets(); } const now = performance.now(), gl = this.gl, inXr = gl.xr.isPresenting, headset = inXr ? gl.getRenderTarget() : null; /* three binds the headset's own target before each VR frame */ if (this.lastNow) this.real = now - this.lastNow; this.lastNow = now; this.frames++; this.pollTimer(); this.lastEnv = f.env;
    const n = Math.min(f.carCount, this.cars.length), fo = Math.min(f.focus, Math.max(0, n - 1)), at = fo * Snap.SIZE; if (f.focus !== this.lastFocus || f.camera !== this.lastMode) { this.lastFocus = f.focus; this.lastMode = f.camera; }
    // Light and sky first: every part reads them
    if (this.studio) this.studioLight(); else { this.light.updateSky(f.env, f.dt); this.sky.update(f.env, f.time, inXr ? Math.min(5, this.d.cloudSteps) : this.d.cloudSteps, this.scene, this.d.envSize); this.ctx.envMap = this.sky.envMap; }
    this.syncLight(f.env, f.time); if (n > 0) this.focusPos.set(f.snaps[at], f.snaps[at + 1], f.snaps[at + 2]);
    // Camera, then things that look at it
    this.camera.updateMatrixWorld(); this.prevCam.setFromMatrixPosition(this.camera.matrixWorld); if (this.rig.fly) Object.assign(this.rig.fly, this.fly); if (this.track || this.studio) this.rig.update(f, this.ctx, this.cars); if (this.camera.far !== 9000) { this.camera.far = 9000; this.camera.updateProjectionMatrix(); } this.xr.update(f, this.cars[fo] ?? null); this.camera.updateMatrixWorld(); const cp = this.eye.setFromMatrixPosition(this.camera.matrixWorld);
    const cut = this.cutNext || !!this.rig.cut || cp.distanceTo(this.prevCam) > 14 + f.dt * 130; this.cutNext = false; this.cutNow = cut; if (cut) this.light.cut();
    const inside = f.camera === 'cockpit' && !f.look.back; for (let i = 0; i < this.cars.length; i++) { const c = this.cars[i]; c.group.visible = i < n; if (i < n) c.update(f.snaps, i * Snap.SIZE, f, this.ctx, (f.camera === 'cockpit' || inXr) && i === fo); } void inside;
    // The followed car's solid parts first: from the driving seat they hide half of a costly picture
    if (n > 0) this.cars[fo].group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.renderOrder === 0 && !(m.material as THREE.Material).transparent) m.renderOrder = -5; });
    this.headlights(f, n, fo); for (const p of this.parts) p.update(f, this.ctx);
    gl.info.reset(); this.st.shadowCalls = this.st.shadowTriangles = 0; this.light.updateShadows(this.camera, n > 0 ? this.focusPos : null); const u = this.ctx.uniforms, ssr = !this.direct && !inXr && this.d.ssrSteps > 0 && f.env.wetness > 0.04 && this.post.hasPrevious && !cut; u.uSsr.value.set(ssr ? 1 : 0, this.d.ssrSteps, 0, 0); u.tPrev.value = ssr ? this.post.previous! : this.textures.noise; if (this.post.half) u.uPrevP.value.set(1 / this.post.half.width, 1 / this.post.half.height);
    const q = this.beginTimer(); if (this.q.mirrors && f.camera === 'cockpit' && !inXr) this.drawMirror(f, fo); if (this.q.reflections === 2 && !inXr && this.track) this.drawCube(fo, n);
    if (inXr || this.direct) { gl.toneMapping = THREE.CustomToneMapping; gl.toneMappingExposure = this.light.exposure; gl.setRenderTarget(headset); gl.render(this.scene, this.camera); }
    else {
      gl.toneMapping = THREE.NoToneMapping; gl.setRenderTarget(this.post.scene); gl.render(this.scene, this.camera);
      let b = 0; if (this.q.motionBlur) { const order = fo; for (let k = 0; k < n && b < this.boxes.length; k++) { const i = k === 0 ? order : k <= order ? k - 1 : k, g = this.cars[i].group; if (g.position.distanceTo(cp) > 70) continue; const s = this.visuals[i].spec, o = this.boxes[b++]; o.inverse.copy(g.matrixWorld).invert(); o.half.set(s.halfExtents.x + 0.35, s.halfExtents.y + 0.5, s.halfExtents.z + 0.2); } }
      this.post.finish({ exposure: this.light.exposure, night: this.ctx.night, time: f.time, dt: f.paused ? 0 : f.dt, camera: this.camera, cut, boxes: this.boxes, boxCount: b, blurScale: 1 });
    }
    this.endTimer(q); const s = this.st, i = gl.info; s.drawCalls = i.render.calls; s.triangles = i.render.triangles; s.geometries = i.memory.geometries; s.textures = i.memory.textures; s.programs = i.programs?.length ?? 0; this.cpu = performance.now() - now; s.cpuMs += (this.cpu - s.cpuMs) * 0.1; s.frameMs += (this.real - s.frameMs) * 0.1; s.gpuMs = this.timer?.ms ?? null;
    if (this.q.dynamicResolution && !inXr && this.frames > 20) { const a = this.gov.scale; if (this.gov.update(this.real, this.timer?.ms ?? null, this.cpu, f.paced) !== a) this.sizeNext = true; }
  }
  /** Beams of the followed car and those nearest to the camera. They come on at dusk and in heavy weather. */
  private headlights(f: FrameInput, n: number, fo: number): void {
    const on = Math.max(0, Math.min(1, (this.ctx.night - 0.12) / 0.4)), P = fogUniforms.cpHeadP.value, D = fogUniforms.cpHeadD.value; let k = 0; for (let i = 0; i < HEADS; i++) P[i * 4 + 3] = 0; if (on <= 0 || this.studio) return;
    const c = this.camera.position, pick = this.near; while (pick.length < n) pick.push({ i: 0, d: 0 }); pick.length = n; for (let i = 0; i < n; i++) { const a = i * Snap.SIZE, e = pick[i]; e.i = i; e.d = this.visuals[i]?.ghost ? 1e9 : i === fo ? -1 : Math.hypot(f.snaps[a] - c.x, f.snaps[a + 2] - c.z); } pick.sort(byDistance);
    for (const { i, d } of pick) { if (k >= HEADS || d > 140) break; const g = this.cars[i].group, l = (this.cars[i].anchors as { headlights?: THREE.Vector3[] }).headlights, h = this.visuals[i].spec.halfExtents; if (l?.length) { V.set(0, 0, 0); for (const q of l) V.add(q); V.multiplyScalar(1 / l.length); } else V.set(h.x, 0.1, 0); V.x += 0.05; V.applyQuaternion(g.quaternion).add(g.position); V.toArray(P, k * 4); P[k * 4 + 3] = (i === fo && f.camera !== 'tv' ? 6 : 4) * on; V.set(1, -0.012, 0).applyQuaternion(g.quaternion).normalize(); V.toArray(D, k * 4); k++; }
  }
  private readonly near: { i: number; d: number }[] = []; private readonly eye = new THREE.Vector3();
  private studioLight(): void { const L = this.light; if (!L.state) L.updateSky({ timeOfDay: 13, airTemp: 20, trackTemp: 20, wetness: 0, rain: 0, cloud: 0, windX: 0, windZ: 0, rubber: 0 }, 0); L.dir.set(0.35, 0.86, 0.36).normalize(); L.color.setRGB(1, 0.97, 0.93); L.intensity = 2.8; L.exposure = 1; this.sky.mesh.visible = false; this.scene.environment = this.ctx.envMap = this.studioEnv?.texture ?? null; }

  // ── Mirrors: the view backward from the followed car, at a third of the rate
  private drawMirror(f: FrameInput, fo: number): void {
    const car = this.cars[fo]; if (!car) return; if (!this.mirror) { this.mirror = { rt: new THREE.WebGLRenderTarget(this.q.preset === 'medium' ? 384 : 640, this.q.preset === 'medium' ? 128 : 208, { type: this.halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType }), cam: new THREE.PerspectiveCamera(20, 3, 0.4, this.q.preset === 'medium' ? 130 : 420) }; this.mirrorCar = -1; this.mirror.cam.layers.enable(FAR_CASTERS); }
    const fresh = this.mirrorCar !== fo; if (fresh) { this.cars.forEach((c, i) => c.setMirror(i === fo ? this.mirror!.rt.texture : null)); this.mirrorCar = fo; } if (!fresh && !this.cutNow && this.frames % 3 !== 0) return;
    const m = this.mirror, g = car.group, gl = this.gl, sh = gl.shadowMap.autoUpdate; g.updateMatrixWorld(true); m.cam.position.copy(car.anchors.mirror).applyMatrix4(g.matrixWorld); V.set(-20, 0.2, 0).add(car.anchors.mirror).applyMatrix4(g.matrixWorld); m.cam.up.set(0, 1, 0); m.cam.lookAt(V); m.cam.updateMatrixWorld();
    const vis = g.visible, cheap = this.q.preset === 'medium', hidden: THREE.Object3D[] = []; if (cheap) { for (const c of this.cars) if (c.group.visible && c.group.position.distanceTo(g.position) > 60) hidden.push(c.group); if (this.effects) hidden.push(this.effects.group); for (const o of hidden) o.visible = false; } g.visible = false; for (const c of this.cars as Plain[]) if (c !== car) c.plain?.(true); gl.shadowMap.autoUpdate = false; gl.toneMapping = THREE.NoToneMapping; const ssr = this.ctx.uniforms.uSsr.value.x; this.ctx.uniforms.uSsr.value.x = 0; gl.setRenderTarget(m.rt); gl.render(this.scene, m.cam); for (const c of this.cars as Plain[]) if (c !== car) c.plain?.(false); gl.setRenderTarget(null); this.ctx.uniforms.uSsr.value.x = ssr; gl.shadowMap.autoUpdate = sh; g.visible = vis; for (const o of hidden) o.visible = true; void f;
  }
  private dropMirror() { if (!this.mirror) return; for (const c of this.cars) c.setMirror(null); this.mirror.rt.dispose(); this.mirror = null; this.mirrorCar = -1; }
  // ── Live reflections: one cube face a frame, blurred into an environment map after the sixth. Only the followed car wears it: the rest of the
  // scene is lit by the sky's map, which does not change as the car moves. Same size as the sky's map, so the car keeps its programs
  private makeCube(): void { const size = this.d.envSize; if (this.cube) return; const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false }); this.cube = { rt, cam: new THREE.CubeCamera(0.3, 1500, rt), pm: new THREE.PMREMGenerator(this.gl), env: null, face: 0, car: null }; for (const k of this.cube.cam.children) k.layers.enable(FAR_CASTERS); this.scene.add(this.cube.cam); this.cube.pm.compileCubemapShader(); }
  private drawCube(fo: number, n: number): void {
    if (n === 0) return; const gl = this.gl; this.makeCube();
    const c = this.cube!, car = this.cars[fo]; if (c.car && c.car !== car) { this.wear(c.car, null); c.car = null; c.face = 0; } if (this.cutNow) c.face = 0;
    const kids = c.cam.children as THREE.Camera[]; if (c.face === 0) { c.cam.position.copy(this.focusPos); c.cam.position.y += 0.35; if (c.cam.coordinateSystem !== gl.coordinateSystem) { c.cam.coordinateSystem = gl.coordinateSystem; c.cam.updateCoordinateSystem(); } c.cam.updateMatrixWorld(true); }
    if (c.face < 6) { const g = car.group, fx = this.effects?.group, v = g.visible, w = fx?.visible, sh = gl.shadowMap.autoUpdate, ssr = this.ctx.uniforms.uSsr.value.x; g.visible = false; if (fx) fx.visible = false; gl.shadowMap.autoUpdate = false; this.ctx.uniforms.uSsr.value.x = 0; gl.toneMapping = THREE.NoToneMapping; gl.setRenderTarget(c.rt, c.face); gl.render(this.scene, kids[c.face]); gl.setRenderTarget(null); gl.shadowMap.autoUpdate = sh; g.visible = v; if (fx) fx.visible = w!; this.ctx.uniforms.uSsr.value.x = ssr; c.face++; }
    else { c.env = (c.pm as any).fromCubemap(c.rt.texture, c.env); c.face = 0; if (c.car !== car) { this.wear(car, c.env!.texture); c.car = car; } }
  }
  private wear(car: CarModel | null, env: THREE.Texture | null): void { car?.group.traverse(o => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && !Array.isArray(m) && m.isMeshStandardMaterial) m.envMap = env; }); }
  private dropCube() { const c = this.cube; if (!c) return; this.wear(c.car, null); c.rt.dispose(); c.env?.dispose(); c.pm.dispose(); c.cam.removeFromParent(); this.cube = null; }

  // ── Timing
  private startTimer(): void { const g = this.gl.getContext() as WebGL2RenderingContext, ext = g.getExtension('EXT_disjoint_timer_query_webgl2'); this.timer = ext ? { ext, pending: [], free: [], ms: null } : null; }
  private beginTimer(): WebGLQuery | null { const t = this.timer; if (!t || t.pending.length > 4) return null; const g = this.gl.getContext() as WebGL2RenderingContext, q = t.free.pop() ?? g.createQuery(); if (!q) return null; g.beginQuery(t.ext.TIME_ELAPSED_EXT, q); return q; }
  private endTimer(q: WebGLQuery | null): void { if (!q) return; (this.gl.getContext() as WebGL2RenderingContext).endQuery(this.timer!.ext.TIME_ELAPSED_EXT); this.timer!.pending.push(q); }
  private pollTimer(): void { const t = this.timer; if (!t) return; const g = this.gl.getContext() as WebGL2RenderingContext; while (t.pending.length && g.getQueryParameter(t.pending[0], g.QUERY_RESULT_AVAILABLE)) { const q = t.pending.shift()!, ns = g.getQueryParameter(q, g.QUERY_RESULT) as number; t.free.push(q); if (!g.getParameter(t.ext.GPU_DISJOINT_EXT) && ns > 0) { const ms = ns / 1e6; t.ms = t.ms === null ? ms : t.ms + (ms - t.ms) * 0.2; } } }
  /** Numbers for a debug overlay. The object is reused. */
  stats(): RenderStats { return this.st; }
  private applyAniso() { /* textures are shared and already filtered for the preset they were baked at */ }

  /** A lost context takes everything drawn on the GPU with it. What three.js uploads itself comes back by itself, the rest is made again. */
  private release(): void { if (this.scenery) { this.remove(this.scenery); this.scenery = null; this.light.casters = []; } this.textures.dispose(); this.post.release(); this.sky.release(); this.dropCube(); this.dropMirror(); this.timer = null; }
  /** What the parts drew on the GPU themselves (pictures of distant trees) went as well: the scenery is built again. The road is on screen meanwhile. */
  private async revive(): Promise<void> { if (this.studio) { this.closeStudio(); this.openStudio(); } if (!this.track) return; const was = this.ready; this.ready = false; if (!(await this.loadScenery(this.loadGen))) return; await this.warm(); this.ready = was; }
  private rebuild(): void { const old = this.textures; this.textures = bakeTextures(this.gl, this.d.anisotropy, this.q.preset === 'potato'); const map: [THREE.Texture, THREE.Texture][] = (['asphalt', 'ground', 'groundN', 'noise'] as const).map(k => [old[k], this.textures[k]]); const swap = (u: Uniforms) => { for (const k in u) for (const [a, b] of map) if (u[k].value === a) u[k].value = b; }; if (this.road) swap(this.road.materials.uniforms); swap(this.sky.material.uniforms as Uniforms); swap(this.ctx.uniforms); this.ctx.textures = this.textures; this.startTimer(); this.sky.restore(); this.sizeTargets(); this.light.configure(this.q, this.d); this.cutNext = true; }
  dispose(): void { this.unbind(); this.loadGen++; this.carGen++; this.xr.dispose(); this.unloadTrack(); this.closeStudio(); for (const c of this.cars) { c.group.removeFromParent(); c.dispose(); } this.cars = []; this.dropCube(); this.dropMirror(); this.post.dispose(); this.sky.dispose(); this.light.dispose(); this.textures.dispose(); this.gl.dispose(); }
}
const V = new THREE.Vector3(), byDistance = (a: { d: number }, b: { d: number }) => a.d - b.d;
