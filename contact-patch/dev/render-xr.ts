// Runs the VR path against the iwer headset emulator: enter, drive, turn the head, leave, go on flat. Results land in window.XRT.
import { XRDevice, metaQuest3 } from 'iwer';
import * as THREE from 'three';
import { defaultEnvironment, Snap } from '../src/core/types';
import { TrackModel } from '../src/track/model';
import { testOval } from '../tests/fixtures';
import { Renderer } from '../src/render/renderer';
import { presetQuality } from '../src/render/quality';
import { XrSession } from '../src/render/xr';
import type { FrameInput } from '../src/render/types';
const dev = new XRDevice(metaQuest3); dev.installRuntime({ polyfillLayers: false, forceInstall: true } as any); dev.stereoEnabled = true; dev.position.set(0.1, 1.2, 0.2);
const T: Record<string, any> = ((window as any).XRT = {}), env = { ...defaultEnvironment(), timeOfDay: 16 }, track = new TrackModel(testOval()), r = new Renderer(document.getElementById('c') as HTMLCanvasElement, { ...presetQuality('low'), dynamicResolution: false }); r.resize(innerWidth, innerHeight, 1); r.xr.size = [innerWidth, innerHeight, 1];
T.supported = await XrSession.supported(); (r as any).loadEffects = async () => {}; await r.loadTrack(track, env);
const specs: any[] = (await import('../src/cars/index')).CARS;
await r.setCars([{ spec: specs[0], paint: '#c8102e', number: 7, name: 'A' }]);
const snaps = new Float32Array(Snap.SIZE), pose = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 } }; let time = 0;
const frame = (dt: number, camera = 'cockpit') => { time += dt; track.poseAt(60 + time * 30, 0, pose); snaps.set([pose.pos.x, pose.pos.y + (specs[0]?.cgHeight ?? 0.5), pose.pos.z, pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w, 30, 0, 0, 6000, 3]); r.frame({ dt, time, snaps, carCount: 1, focus: 0, camera, env, events: [], paused: false, look: { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: null, startLights: -1 } as FrameInput); };
frame(1 / 60, 'chase'); T.flatBefore = r.stats().drawCalls; let n = 0; const p = new THREE.Vector3(), d = new THREE.Vector3(), eye = new THREE.Vector3();
await new Promise<void>(async done => {
  r.xr.onFrame = dt => { frame(dt); n++; const c = r.gl.xr.getCamera(); if (n === 3 || n === 5) { p.setFromMatrixPosition(c.matrixWorld); eye.copy(r.cars[0].anchors.eye).applyMatrix4(r.cars[0].group.matrixWorld); d.set(0, 0, -1).transformDirection(c.matrixWorld); const f = new THREE.Vector3(1, 0, 0).applyQuaternion(r.cars[0].group.quaternion); (T as any)['f' + n] = { eyeError: +p.distanceTo(eye).toFixed(3), ahead: +d.dot(f).toFixed(3), eyes: (c as any).cameras?.length, calls: r.stats().drawCalls, tris: r.stats().triangles }; } if (n === 3) dev.quaternion.set(0, Math.sin(0.4), 0, Math.cos(0.4)); if (n === 5) done(); };
  try { await r.xr.enter(); T.active = r.xr.active; } catch (e) { T.error = String(e); done(); }
});
T.frames = n; (window as any).__vr = true; if (!new URLSearchParams(location.search).has('stay')) { const ended = new Promise<void>(z => (r.xr.onEnd = z)); r.xr.exit(); await ended; frame(1 / 60, 'chase'); frame(1 / 60, 'chase'); T.flatAfter = r.stats().drawCalls; T.stillActive = r.xr.active; T.parent = r.camera.parent === r.scene; }
(window as any).__ready = true;
