import type * as THREE from 'three';
import type { CarSpec, Environment, SimEvent } from '../core/types';
import type { TrackModel } from '../track/model';

export interface QualitySettings {
  preset: 'potato' | 'low' | 'medium' | 'high' | 'ultra';
  renderScale: number;            // 0.5..1.5, multiplied by dynamic resolution
  dynamicResolution: boolean; targetFps: number;
  shadows: 0 | 1 | 2 | 3;         // off, one map, two cascades, three cascades
  reflections: 0 | 1 | 2;         // static sky, sky + track probe, live cube on the followed car
  antialias: 'off' | 'fxaa' | 'msaa';
  bloom: boolean; motionBlur: boolean; ambientOcclusion: boolean;
  scenery: number;                // 0..1 density
  drawDistance: number;           // m
  particles: number;              // 0..1
  mirrors: boolean;
  carDetail: 0 | 1 | 2;
}
export interface CarVisual { spec: CarSpec; paint: string; number: number; ghost?: boolean; name: string }
export type CameraMode = 'cockpit' | 'hood' | 'bumper' | 'chase' | 'far' | 'tv' | 'orbit' | 'heli' | 'wheel' | 'free' | 'showroom';
/** One frame. Everything visible is a function of this, so replays need nothing else. */
export interface FrameInput {
  dt: number;                     // real seconds since the last frame
  time: number;                   // session time, s
  /** cars.length * Snap.SIZE floats, already interpolated. */
  snaps: Float32Array;
  carCount: number;
  /** Which car the camera follows, and how. */
  focus: number; camera: CameraMode;
  env: Environment;
  events: readonly SimEvent[];    // since the last frame
  paused: boolean;
  /** Extra look input: yaw, pitch in rad; look back flag; zoom. */
  look: { yaw: number; pitch: number; back: boolean; zoom: number };
  /** Racing line to draw on the road, or null. */
  line: { lat: Float32Array; speed: Float32Array; ds: number; mode: 'corners' | 'full' } | null;
  startLights: number;            // 0..5 red lights lit, -1 = off/green
  /** The app draws less often on purpose (menus, pause): the time between frames says nothing about the machine. */
  paced?: boolean;
}
/** A piece of the picture. The Renderer owns the scene and calls these. */
export interface ScenePart {
  readonly group: THREE.Group;
  update(f: FrameInput, ctx: RenderContext): void;
  setQuality?(q: QualitySettings): void;
  dispose(): void;
}
export interface RenderContext {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer;
  track: TrackModel; quality: QualitySettings;
  sunDir: THREE.Vector3;          // unit vector toward the sun (or moon)
  sunColor: THREE.Color; sunIntensity: number;
  /** 0 day .. 1 night: lamps and headlights use it. */
  night: number;
  /** Shared uniforms any material may use: uTime, uWetness, uRain, uNight, uSunDir. */
  uniforms: Record<string, { value: any }>;
  envMap: THREE.Texture | null;
}
/** Factories each render worker exports (fixed names):
 *  render/road.ts      createRoad(track, ctx): ScenePart
 *  render/scenery/index.ts createScenery(track, ctx): ScenePart
 *  render/cars/index.ts    createCar(visual, ctx): CarModel
 *  render/effects/index.ts createEffects(track, ctx, carCount): ScenePart
 *  render/cameras.ts   class CameraRig { constructor(track); update(f, ctx, cars: CarModel[]): void }
 */
export interface CarModel {
  readonly group: THREE.Group;                // placed and rotated by the car itself in update()
  /** Reads this car's snapshot at snaps[at..]. `interior` true when the cockpit camera is inside this car. */
  update(snaps: Float32Array, at: number, f: FrameInput, ctx: RenderContext, interior: boolean): void;
  /** Body-frame points relative to the CG: driver's eye, hood, bumper cameras, exhausts, headlights. */
  readonly anchors: { eye: THREE.Vector3; hood: THREE.Vector3; bumper: THREE.Vector3; exhausts: THREE.Vector3[]; mirror: THREE.Vector3 };
  /** Texture shown in the mirrors, set by the renderer when mirrors are on. */
  setMirror(tex: THREE.Texture | null): void;
  setQuality(q: QualitySettings): void;
  dispose(): void;
}
