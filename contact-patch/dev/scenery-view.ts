// view=<n> stands where a composed view begins (s adds metres); tv=<n> u=<0..1> looks through a TV camera; aer=<m> az el circles the place at s (or the whole circuit).
// Scenery bench. Query: track (library id, mock id or theme:<theme> on the test oval), t, cloud, q, s, lat, h, yaw, pitch, fov, off (metres beyond the barrier), side, item=<kind> n dist yaw h aim (looks at a built thing)
import * as THREE from 'three';
import { defaultEnvironment, Snap, type ThemeId } from '../src/core/types';
import { mod } from '../src/core/math';
import { TrackModel } from '../src/track/model';
import { TRACKS, trackById } from '../src/track/library';
import { MOCK_TRACKS } from './mock-tracks';
import { Renderer } from '../src/render/renderer';
import { presetQuality, type PresetId } from '../src/render/quality';
import { generateTvCameras } from '../src/render/camera/tv';
import { createScenery } from '../src/render/scenery/index';
import type { FrameInput } from '../src/render/types';
let Q = new URLSearchParams(location.search); const num = (k: string, d: number) => (Q.has(k) ? Number(Q.get(k)) : d), str = (k: string, d: string) => Q.get(k) ?? d;
const id = str('track', 'coast'), def = trackById(id) ?? TRACKS.find(t => t.theme === (id as ThemeId)) ?? MOCK_TRACKS.find(t => t.id === id) ?? TRACKS[0], t0 = performance.now(), track = new TrackModel(def), t1 = performance.now();
const q = presetQuality(str('q', 'medium') as PresetId); q.dynamicResolution = false; if (Q.has('shadows')) q.shadows = num('shadows', 2) as any; if (Q.has('aa')) q.antialias = str('aa', 'fxaa') as any;
const r = new Renderer(document.getElementById('c') as HTMLCanvasElement, q); r.resize(innerWidth, innerHeight, 1); const env = { ...defaultEnvironment(), ...(def.defaultEnv ?? {}) }; const setEnv = () => { env.timeOfDay = num('t', 14.5); env.cloud = num('cloud', 0.25); env.rain = num('rain', 0); env.wetness = num('wet', env.rain); }; setEnv();
await r.loadTrack(track, env); let part = (r as any).parts.find((p: any) => p.plan); if (!part) { part = createScenery(track, r.ctx); (r as any).add(part); } const snaps = new Float32Array(Snap.SIZE); let clock = 20;
const tvs = generateTvCameras(track); (window as any).TV = tvs;
const p = { x: 0, y: 0, z: 0 }, d = { x: 0, y: 0, z: 0 };
function view() { // yaw 0 = along the road, positive turns left
  const V = Q.has('view') ? part.plan.views[num('view', 0)] : null, C = r.camera, s = mod(V ? V.s + num('s', 0) : num('s', 40), track.length), side = str('side', ''), lat = side ? (track.wallAt(s, side as 'L' | 'R') + num('off', 6)) * (side === 'R' ? 1 : -1) : num('lat', 0); track.pointAt(s, lat, p); track.dirAt(s, d); if (side) p.y = Math.max(track.groundHeight(p.x, p.z), part.seaLevel ?? -1e9);
  const a = Math.atan2(d.z, d.x) - (num('yaw', 0) * Math.PI) / 180, e = (num('pitch', 0) * Math.PI) / 180; C.fov = num('fov', 55); C.updateProjectionMatrix(); C.position.set(p.x, p.y + num('h', 1.25), p.z); if (Q.has('x')) C.position.set(num('x', 0), num('y', 30), num('z', 0)); C.lookAt(C.position.x + Math.cos(a) * Math.cos(e), C.position.y + Math.sin(e), C.position.z + Math.sin(a) * Math.cos(e)); if (Q.has('item')) { const l = part.plan.items.filter((i: any) => i.kind === str('item', '')), it = l[num('n', 0) % l.length], R = it.rect, k = R.yaw + (num('yaw', 25) * Math.PI) / 180, D = num('dist', 24) + R.hd; C.position.set(R.x + Math.sin(k) * D, it.y + num('h', 3), R.z + Math.cos(k) * D); C.lookAt(R.x, it.y + num('aim', 3), R.z); } 
  if (Q.has('tv')) { const c = tvs[num('tv', 0) % tvs.length], w = mod(c.s0 + (c.s1 - c.s0) * num('u', 0.5), track.length); track.pointAt(w, 0, p); C.position.set(c.x, c.y, c.z); C.lookAt(p.x, p.y + 0.5, p.z); const D = C.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z)); C.fov = Math.min(50, Math.max(6, (Math.atan(num('span', 9) / D) * 180) / Math.PI)); C.updateProjectionMatrix(); }
  if (Q.has('aer')) { const D = num('aer', 400), az = (num('az', 30) * Math.PI) / 180, el = (num('el', 28) * Math.PI) / 180; if (!Q.has('s')) { const B = track.bounds; p.x = (B.minX + B.maxX) / 2; p.z = (B.minZ + B.maxZ) / 2; p.y = B.minY; } C.position.set(p.x + Math.sin(az) * Math.cos(el) * D, p.y + Math.sin(el) * D, p.z + Math.cos(az) * Math.cos(el) * D); C.lookAt(p.x, p.y, p.z); }
  C.updateMatrixWorld(); }
(r as any).rig = { update: view, cut: true };
async function show(qs?: string) { if (qs !== undefined) Q = new URLSearchParams(qs); setEnv(); r.cut(); (r as any).light.snapExposure(); if (Q.has('q')) { const n = presetQuality(str('q', 'medium') as PresetId); n.dynamicResolution = false; if (n.preset !== r.quality.preset) { r.setQuality(n); r.resize(innerWidth, innerHeight, 1); } }
  for (let k = 0; k < num("frames", 3); k++) { clock += 1 / 60; const f: FrameInput = { dt: 1 / 60, time: clock, snaps, carCount: 0, focus: 0, camera: 'free', env, events: k === 0 && Q.has('flag') ? [{ type: 'flag', flag: str('flag', 'yellow') as any, car: null, sector: null }] : [], paused: false, look: { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: null, startLights: num('lights', -1) }; r.frame(f); await new Promise(e => requestAnimationFrame(e)); }
  const a = part.stats(), st = r.stats(); const S = { track: def.id, s: num('s', 40), scenery: { draws: a.draws, tris: a.tris }, all: { draws: st.drawCalls, tris: st.triangles }, ms: a.ms, model: Math.round(t1 - t0) }; (window as any).S = S; document.getElementById('o')!.textContent = Q.has('clean') ? '' : JSON.stringify(S.scenery); return S; }
(window as any).show = show; (window as any).R = r; (window as any).T = track; (window as any).P = part; (window as any).THREE = THREE;
await show(); (window as any).__ready = true;
