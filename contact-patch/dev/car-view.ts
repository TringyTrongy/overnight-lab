// Car model viewer. URL: ?car=s-hatch|all|<id>  &view=front34,side,...  &lod=0..2 &night=1 &wire=1 &steer=-1..1 &speed=m/s &brake=0..1 &damage=0..1 &rain=0..1 &ghost=1 &paint=%23rrggbb &n=12 &still=1
import { SHADOW_ONLY } from '../src/render/lighting';
import '@fontsource-variable/saira';
import * as THREE from 'three';
import { SAMPLES } from './car-samples';
import { Snap, defaultEnvironment, type CarSpec } from '../src/core/types';
import type { FrameInput, QualitySettings, RenderContext } from '../src/render/types';
import { carStats, createCar, type CarInstance } from '../src/render/cars';

const Q = new URLSearchParams(location.search), num = (k: string, d: number) => (Q.has(k) ? Number(Q.get(k)) : d), roster = await import('../src/cars/index.ts' as string).then(m => (m.CARS as CarSpec[]) ?? []).catch(() => [] as CarSpec[]);
await document.fonts.load('800 40px "Saira Variable"').catch(() => null);
const ALL = [...SAMPLES, ...roster], R = new THREE.WebGLRenderer({ antialias: true }); R.setPixelRatio(num('dpr', 1)); document.body.prepend(R.domElement); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = new URLSearchParams(location.search).get('shadow') !== '0'; R.shadowMap.type = THREE.PCFShadowMap; R.autoClear = false;
const night = num('night', 0), scene = new THREE.Scene(); R.toneMappingExposure = night ? 0.9 : 1.0;
// environment: a hangar-like sky dome with long soft lights, a horizon line and a dark floor, so curvature reads clearly
function environment() {
  const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { n: { value: night } }, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: `varying vec3 d; uniform float n; float h1(float x){ return fract(sin(x*127.1)*43758.5); }
    void main(){ vec3 v = normalize(d); float a = atan(v.z, v.x); vec3 c = mix(vec3(.78,.86,.95)*1.0, vec3(.16,.30,.62)*.95, smoothstep(0., .75, v.y)); c += vec3(1.,.82,.6) * .5 * exp(-abs(v.y) * 7.);
      float cl = smoothstep(.45, .8, sin(v.x*5. + 2.*sin(v.z*4.))*.3 + sin(v.z*7. + v.x*3.)*.25 + .45) * smoothstep(.1,.35,v.y); c = mix(c, vec3(1.15), cl*.55);
      float sky = .045 + .018*sin(a*7.) + .012*sin(a*17.+1.) + .006*sin(a*41.); if (v.y < sky) c = vec3(.06,.075,.065);
      if (v.y < 0.) c = mix(vec3(.13,.125,.12), vec3(.21,.2,.19), exp(v.y*6.)); vec3 sun = normalize(vec3(.55,.62,.5)); c += vec3(1.,.93,.8) * 60. * smoothstep(.9988,.9996,dot(v,sun)) + vec3(1.,.9,.75)*.7*pow(max(dot(v,sun),0.),60.);
      if (n > .5) { c = v.y < 0. ? vec3(.012) : mix(vec3(.03,.035,.05), vec3(.004,.006,.014), v.y); float k = abs(fract(a*1.6)-.5); if (v.y > .1 && v.y < .16 && k < .05) c = vec3(3.,2.7,2.2); }
      gl_FragColor = vec4(c, 1.); }` }); s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), m)); return s;
}
const envS = environment(), pm = new THREE.PMREMGenerator(R), envMap = pm.fromScene(envS, 0, 0.1, 100).texture; scene.environment = envMap; scene.environmentIntensity = night ? 1 : 0.85; scene.background = Q.has('sky') || !night ? new THREE.Color(night ? 0x05070b : 0xaab4bc) : new THREE.Color(0x05070b);
const sun = new THREE.DirectionalLight(0xfff1de, night ? 0.05 : 2.6); sun.position.set(11, 12.4, 10); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.015; scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: night ? 0x24262a : 0x5b5d60, roughness: num('rain', 0) ? 0.25 : 0.92 })); ground.receiveShadow = true; scene.add(ground); scene.fog = new THREE.Fog(scene.background as THREE.Color, 25, 60);
const quality: QualitySettings = { preset: 'high', renderScale: 1, dynamicResolution: false, targetFps: 60, shadows: 2, reflections: 1, antialias: 'msaa', bloom: false, motionBlur: false, ambientOcclusion: false, scenery: 1, drawDistance: 500, particles: 1, mirrors: true, carDetail: num('detail', 2) as 0 | 1 | 2 };
const cam = new THREE.PerspectiveCamera(30, 1, 0.03, 200), env = { ...defaultEnvironment(), rain: num('rain', 0), wetness: num('rain', 0), timeOfDay: night ? 23 : 14 };
cam.layers.enable(SHADOW_ONLY); // this page has no pass of its own for shadows
const uniforms = { uTime: { value: 3 }, uWetness: { value: env.wetness }, uRain: { value: env.rain }, uNight: { value: night } } as Record<string, { value: any }>;
const ctx = { scene, camera: cam, renderer: R, track: null as any, quality, sunDir: new THREE.Vector3(0.55, 0.62, 0.5), sunColor: new THREE.Color(1, 1, 1), sunIntensity: 3, night, uniforms, envMap } as RenderContext;
let cars: CarInstance[] = [], snaps = new Float32Array(0), specs: CarSpec[] = [];
const state = { car: Q.get('car') ?? 's-hatch', steer: num('steer', 0), speed: num('speed', 0), brake: num('brake', 0), damage: num('damage', 0), gear: num('gear', 3), travel: num('travel', 0) };
const err = (e: unknown) => { document.getElementById('s')!.textContent = String((e as Error)?.stack ?? e); console.error(e); };
function load() {
  for (const c of cars) c.dispose(); specs = state.car === 'all' ? SAMPLES : state.car === 'roster' ? roster : state.car.split(',').map(id => ALL.find(s => s.id === id) ?? SAMPLES[0]); snaps = new Float32Array(specs.length * Snap.SIZE);
  const row = state.car === 'all' || specs.length > 1; cars = specs.map((spec, i) => { const t0 = performance.now(), c = createCar({ spec, paint: Q.get('paint') ?? spec.body.defaultPaint, number: num('n', 7 + i * 11), name: ['A. Lindqvist', 'R. Okafor', 'M. Tanaka', 'J. Villareal', 'S. Iyer'][i % 5], ghost: Q.has('ghost') }, ctx); if (Q.has('lod')) c.forceLod = num('lod', 0) as 0 | 1 | 2; scene.add(c.group); console.info(spec.id, 'built in', Math.round(performance.now() - t0), 'ms'); const a = i * Snap.SIZE; if (row) { const k = Math.min(5, specs.length); snaps[a + 2] = ((i % k) - (k - 1) / 2) * 2.9; snaps[a] = -Math.floor(i / k) * 6.5; } return c; });
}
let clock = 3, yaw = num('yaw', 0);
function step(dt: number, interior: boolean) {
  clock += dt; uniforms.uTime.value = clock; specs.forEach((s, i) => { const a = i * Snap.SIZE; snaps[a + 1] = s.cgHeight; snaps[a + 4] = Math.sin(yaw / 2); snaps[a + 6] = Math.cos(yaw / 2); snaps[a + 7] = state.speed; snaps[a + Snap.RPM] = num('rpm', 6400); snaps[a + Snap.GEAR] = state.gear; snaps[a + Snap.BRAKE] = state.brake; snaps[a + Snap.THROTTLE] = 0.7; snaps[a + Snap.STEER] = state.steer; snaps[a + Snap.DAMAGE] = state.damage;
    for (let w = 0; w < 4; w++) { const k = a + Snap.WHEELS + w * Snap.WHEEL_STRIDE; snaps[k] = state.travel; snaps[k + 2] = w < 2 ? state.steer * s.steerLock : 0; snaps[k + 7] = state.speed / 0.33; snaps[k + 1] += snaps[k + 7] * dt; } });
  const f: FrameInput = { dt, time: clock, snaps, carCount: cars.length, focus: 0, camera: 'orbit', env, events: [], paused: false, look: { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: null, startLights: -1 }; cars.forEach((c, i) => c.update(snaps, i * Snap.SIZE, f, ctx, interior && i === 0));
}
type V = [az: number, el: number, dist: number, tx: number, ty: number, tz: number, fov: number];
const D = Math.PI / 180, VIEWS: Record<string, V> = { front34: [36, 8, 8.4, 0, 0.55, 0, 22], side: [90, 3, 9.6, 0, 0.62, 0, 19], rear34: [144, 11, 8.4, 0, 0.55, 0, 22], top: [90, 89, 10, 0, 0, 0, 20], front: [0, 4, 8, 0, 0.6, 0, 17], rear: [180, 6, 8, 0, 0.6, 0, 17], high34: [40, 30, 9.5, 0, 0.45, 0, 30], low34: [32, 2, 7, 0.4, 0.5, 0, 34], left: [-90, 3, 9.6, 0, 0.62, 0, 19], nose: [30, 10, 4.2, 1.5, 0.55, 0.35, 32], tail: [150, 12, 4.2, -1.5, 0.6, 0.35, 32], door: [90, 8, 3.4, 0, 0.65, 0.8, 30], rq: [128, 10, 3.2, -1.7, 0.65, 0.5, 30], fq: [46, 10, 3.0, 1.6, 0.55, 0.5, 30], wheel: [75, 5, 2.4, 1.25, 0.34, 0.7, 30], rwheel: [100, 5, 2.4, -1.25, 0.34, 0.7, 30], cabin: [60, 25, 3.6, -0.2, 0.9, 0.2, 32], crest: [84, 6, 1.1, 0.25, 0.85, 0.9, 30], under: [40, -14, 7, 0, 0.3, 0, 30], row: [35, 22, 26, -1, 0.4, 0, 30], far: [38, 5, 60, 0, 0.5, 0, 8] };
function place(name: string): boolean {
  const c = cars[0], A = c.anchors, base = c.group.position, q = new THREE.Quaternion(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)); const seatCam = (p: THREE.Vector3, ry: number, rx: number, fov: number) => { cam.fov = fov; cam.position.copy(p).applyQuaternion(q).add(base); cam.up.set(0, 1, 0); const t = new THREE.Vector3(Math.cos(rx) * Math.cos(ry), Math.sin(rx), Math.cos(rx) * Math.sin(ry)).applyQuaternion(q).add(cam.position); cam.lookAt(t); };
  if (name === 'cockpit') { seatCam(A.eye, 0, -0.08, 62); return true; } if (name === 'wide') { seatCam(A.eye, 0, -0.18, 95); return true; } if (name === 'lookright') { seatCam(A.eye, 1.1, -0.2, 70); return true; } if (name === 'lookleft') { seatCam(A.eye, -1.1, -0.2, 70); return true; } if (name === 'lookdown') { seatCam(A.eye, 0, -0.75, 60); return true; } if (name === 'lookback') { seatCam(A.eye, 2.6, -0.05, 80); return true; } if (name === 'hood') { seatCam(A.hood, 0, -0.06, 55); return false; } if (name === 'bumper') { seatCam(A.bumper, 0, 0, 55); return false; }
  const v = VIEWS[name] ?? VIEWS.front34, az = (num('az', v[0]) + (yaw * -180) / Math.PI) * D, el = num('el', v[1]) * D, d = num('dist', v[2]); cam.fov = num('fov', v[6]); const t = new THREE.Vector3(num('tx', v[3]), num('ty', v[4]), num('tz', v[5])); cam.position.set(t.x + Math.cos(az) * Math.cos(el) * d, t.y + Math.sin(el) * d, t.z + Math.sin(az) * Math.cos(el) * d); cam.up.set(0, 1, 0); if (el > 1.5) cam.up.set(1, 0, 0); cam.lookAt(t); return false;
}
let views = (Q.get('view') ?? 'front34').split(',');
function draw(dt: number) {
  const n = views.length, cols = n <= 1 ? 1 : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), W = innerWidth, H = innerHeight; R.setScissorTest(true); R.info.autoReset = false; R.info.reset(); ground.visible = !views.includes('under');
  views.forEach((v, i) => { const w = W / cols, h = H / rows, x = (i % cols) * w, y = H - (Math.floor(i / cols) + 1) * h; cam.aspect = w / h; const inside = place(v); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); step(i ? 0 : dt, inside); R.setViewport(x, y, w, h); R.setScissor(x, y, w, h); R.setClearColor(scene.background as THREE.Color); R.clear(); R.render(scene, cam); });
}
const wire = (on: boolean) => scene.traverse(o => { const m = (o as THREE.Mesh).material as any; if (m && 'wireframe' in m && o !== ground) m.wireframe = on; });
function resize() { R.setSize(innerWidth, innerHeight); } addEventListener('resize', resize); resize();
const P = document.getElementById('p')!; if (!Q.has('still')) {
  const sel = (o: string[], v: string, f: (v: string) => void) => { const s = document.createElement('select'); for (const x of o) s.add(new Option(x, x, x === v, x === v)); s.onchange = () => f(s.value); P.append(s); }; sel(['all', 'roster', ...ALL.map(c => c.id)], state.car, v => { state.car = v; try { load(); } catch (e) { err(e); } }); sel(['front34,side,rear34,top', 'cockpit', 'wide', 'row', ...Object.keys(VIEWS)], views.join(), v => { views = v.split(','); });
  const rng = (l: string, k: 'steer' | 'speed' | 'brake' | 'damage' | 'travel', a: number, b: number) => { const L = document.createElement('label'), i = document.createElement('input'); L.textContent = l + ' '; Object.assign(i, { type: 'range', min: a, max: b, step: (b - a) / 100, value: state[k] }); i.oninput = () => { state[k] = Number(i.value); }; L.append(i); P.append(L); }; rng('steer', 'steer', -1, 1); rng('speed', 'speed', 0, 80); rng('brake', 'brake', 0, 1); rng('damage', 'damage', 0, 1); rng('travel', 'travel', -0.06, 0.06);
  let w = false; const b = document.createElement('button'); b.textContent = 'Wireframe'; b.onclick = () => wire((w = !w)); P.append(b); let spin = true; const t = document.createElement('button'); t.textContent = 'Turntable'; t.onclick = () => { spin = !spin; }; P.append(t); Object.assign(window, { __spin: () => spin });
}
try { load(); for (let i = 0; i < 12 && state.brake; i++) step(0.1, false); if (Q.has('wire')) { draw(0); wire(true); } draw(0.016); (window as any).__stats = { calls: R.info.render.calls, tris: R.info.render.triangles, cars: specs.map(s => [s.id, ...[0, 1, 2].map(l => carStats(s, l as 0 | 1 | 2)).map(q => `${q.tris}/${q.draws}`)]) }; } catch (e) { err(e); }
(window as any).__snap = (t: string) => { draw(0); return R.domElement.toDataURL(t, 0.92); }; (window as any).__ready = true; (window as any).__cars = cars;
if (!Q.has('still')) { let last = performance.now(); const loop = (t: number) => { const dt = Math.min(0.05, (t - last) / 1000); last = t; if ((window as any).__spin?.()) yaw += dt * 0.3; try { draw(dt); } catch (e) { err(e); return; } document.getElementById('s')!.textContent = `${R.info.render.calls} draws, ${R.info.render.triangles} triangles in view(s)`; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
