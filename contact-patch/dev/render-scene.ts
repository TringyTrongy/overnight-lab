// Renderer test bench. Query: track, t (hour), cloud, wet, rain, rubber, s (metres), lat, cam (a CameraMode or road|aerial|side), q (preset), cars, frames, h/back (custom view), line, parts=0 (only the renderer's own work)
import * as THREE from 'three';
import { defaultEnvironment, Snap } from '../src/core/types';
import { mod } from '../src/core/math';
import { TrackModel } from '../src/track/model';
import { trackById, TRACKS } from '../src/track/library';
import { testOval } from '../tests/fixtures';
import { Renderer } from '../src/render/renderer';
import { presetQuality, type PresetId } from '../src/render/quality';
import type { FrameInput } from '../src/render/types';
let Q = new URLSearchParams(location.search); const num = (k: string, d: number) => (Q.has(k) ? Number(Q.get(k)) : d), str = (k: string, d: string) => Q.get(k) ?? d;
const def = str('track', 'test-oval') === 'test-oval' ? testOval() : trackById(str('track', '')) ?? TRACKS[0], track = new TrackModel(def);
const env = {} as ReturnType<typeof defaultEnvironment>; const setEnv = () => Object.assign(env, { ...defaultEnvironment(), ...(def.defaultEnv ?? {}), timeOfDay: num('t', 14), cloud: num('cloud', 0.3), wetness: num('wet', 0), rain: num('rain', 0), rubber: num('rubber', 0.7) }); setEnv();
const q = presetQuality(str('q', 'medium') as PresetId); q.dynamicResolution = false; q.renderScale = num('scale', q.renderScale); for (const k of ['shadows', 'reflections']) if (Q.has(k)) (q as any)[k] = num(k, 0); if (Q.has('aa')) q.antialias = str('aa', 'fxaa') as any; if (Q.has('mb')) q.motionBlur = num('mb', 1) > 0;
const r = new Renderer(document.getElementById('c') as HTMLCanvasElement, q); r.resize(innerWidth, innerHeight, 1); (window as any).R = r; (window as any).T = track;
const cars = num('cars', 1), snaps = new Float32Array(Math.max(1, cars) * Snap.SIZE), pose = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 } }, up = new THREE.Vector3(), qq = new THREE.Quaternion();
const specs: any[] = (await import('../src/cars/index')).CARS;
const cols = ['#c8102e', '#1c5fb8', '#e8e6e0', '#1d7a4c', '#e6a417', '#23262b', '#6b2fa0', '#d85a1a'];
function place(i: number, time: number) {
  const s0 = num('s', 60), v = num('v', 55);
  const s = mod(s0 + v * time - i * num('gap', 9), track.length), lat = num('lat', 0) + (i ? (i % 2 ? 2.2 : -2.2) : 0), sp = specs[i % Math.max(1, specs.length)], o = i * Snap.SIZE; track.poseAt(s, lat, pose); qq.set(pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w); up.set(0, 1, 0).applyQuaternion(qq).multiplyScalar(sp?.cgHeight ?? 0.5); const f = new THREE.Vector3(1, 0, 0).applyQuaternion(qq).multiplyScalar(v);
  snaps.set([pose.pos.x + up.x, pose.pos.y + up.y, pose.pos.z + up.z, qq.x, qq.y, qq.z, qq.w, f.x, f.y, f.z, 6500, 4, 0.8, num('brake', 0), 0, s, lat, 0, 0, 0], o); for (let w = 0; w < 4; w++) snaps.set([0, (v * time) / 0.33, 0, 0.2, 0, 3500, 0, v / 0.33], o + 20 + w * 8);
}
const log: string[] = [];
if (Q.get('parts') === '0') (r as any).loadEffects = async () => {};
await r.loadTrack(track, env, (l, f) => log.push(`${f} ${l}`)); if (specs.length && cars) await r.setCars(Array.from({ length: cars }, (_, i) => ({ spec: specs[(i + num('car', 0)) % specs.length], paint: cols[i % 8], number: i + 7, name: `Car ${i}` })));
const realRig = (r as any).rig;
/** Draws a few frames for the current query. */
async function show() {
  const s0 = num('s', 60), cam = str('cam', 'chase'), custom = ['road', 'aerial', 'side', 'at'].includes(cam); setEnv(); r.cut();
  if (Q.has('hide')) for (const n of str('hide', '').split(',')) r.scene.traverse(o => { if (o.name === n) o.visible = false; });
  if (custom) { const p = { x: 0, y: 0, z: 0 }, d = { x: 0, y: 0, z: 0 }, s = s0; track.pointAt(s, num('lat', 0), p); track.dirAt(s, d); const C = r.camera, h = num('h', cam === 'road' ? 1.2 : cam === 'aerial' ? 60 : 3), a = num('ahead', cam === 'aerial' ? 110 : 40), yaw = num('yaw', 0); (r as any).rig = { update() { const x = d.x * Math.cos(yaw) - d.z * Math.sin(yaw), z = d.z * Math.cos(yaw) + d.x * Math.sin(yaw); C.position.set(p.x, p.y + h, p.z); C.fov = num('fov', 60); C.near = 0.1; C.updateProjectionMatrix(); C.lookAt(p.x + x * a, p.y + num('ty', 0.6), p.z + z * a); } }; } else (r as any).rig = realRig;
  const line = Q.get('line') ? { lat: r.ctx.road!.corridor.line, speed: Float32Array.from(r.ctx.road!.corridor.heavy, h => 70 - 45 * h), ds: track.ds, mode: 'full' as const } : null;
  (r as any).light.snapExposure(); const frames = num('frames', 3); for (let k = 0; k < frames; k++) { const time = num('time', 5) + k / 60; for (let i = 0; i < cars; i++) place(i, time - num('time', 5)); const f: FrameInput = { dt: 1 / 60, time, snaps, carCount: cars, focus: 0, camera: (custom ? 'free' : cam) as any, env, events: [], paused: false, look: { yaw: num('look', 0), pitch: 0, back: false, zoom: 1 }, line, startLights: -1 }; r.frame(f); await new Promise(z => setTimeout(z, 0)); }
  const st = r.stats(); (window as any).S = { calls: st.drawCalls, tris: st.triangles, geo: st.geometries, tex: st.textures, prog: st.programs, w: st.width, h: st.height, exp: r.ctx.exposure.toFixed(2) }; document.getElementById('o')!.textContent = Q.has('clean') ? '' : `${def.id} ${r.quality.preset} t=${env.timeOfDay} calls=${st.drawCalls} tris=${(st.triangles / 1000) | 0}k`; return (window as any).S;
}
(window as any).show = async (qs: string) => { Q = new URLSearchParams(qs); return show(); };
(window as any).preset = (p: PresetId) => { const n = presetQuality(p); n.dynamicResolution = false; r.setQuality(n); r.resize(innerWidth, innerHeight, 1); };
await show(); (window as any).__ready = true;
