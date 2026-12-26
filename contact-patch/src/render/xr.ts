import * as THREE from 'three';
import type { Renderer } from './renderer';
import type { CarModel, FrameInput } from './types';

const BODY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
export interface XrOptions { /** 0 = the view leans with the car, 1 = the horizon stays level. */ level: number; /** Metres from the seat to raise or push the viewpoint. */ seat: { up: number; back: number }; foveation: number; scale: number }

/**
 * Virtual reality, seated. The rig carries the headset: it sits at the car's eye point and turns with the car's heading, while roll and
 * pitch are only partly passed on, because a horizon that moves without the inner ear is what makes people ill.
 * Post effects are off in VR: the picture goes straight to the headset with the same film curve built into the materials.
 */
export class XrSession {
  readonly rig = new THREE.Group(); readonly options: XrOptions = { level: 0.75, seat: { up: 0, back: 0 }, foveation: 0.6, scale: 1 };
  session: XRSession | null = null; onEnd: (() => void) | null = null; onStart: (() => void) | null = null;
  /** The app's drawing loop while in VR; the browser calls it once per headset frame. */
  onFrame: ((dt: number, frame: XRFrame) => void) | null = null;
  private readonly r: Renderer; private recentre = true; private readonly base = new THREE.Matrix4(); private last = 0; private readonly q = new THREE.Quaternion(); private readonly flat = new THREE.Quaternion(); private readonly f = new THREE.Vector3(); private readonly smooth = new THREE.Quaternion(); private first = true; private busy = false; private savedFov = 55; private panel: THREE.Mesh | null = null;
  constructor(r: Renderer) { this.r = r; this.rig.name = 'xr-rig'; }
  get active(): boolean { return this.session !== null; }
  static async supported(): Promise<boolean> { const x = (typeof navigator !== 'undefined' ? (navigator as any).xr : null) as XRSystem | null; if (!x) return false; try { return await x.isSessionSupported('immersive-vr'); } catch { return false; } }
  /** Must be called from a click or key press. */
  async enter(): Promise<void> {
    if (this.session || this.busy) return; const x = (navigator as any).xr as XRSystem | undefined; if (!x) throw new Error('This browser has no WebXR'); this.busy = true;
    try {
      const s = await x.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] }), gl = this.r.gl; gl.xr.enabled = true; gl.xr.setReferenceSpaceType('local'); gl.xr.setFramebufferScaleFactor(this.options.scale);
      s.addEventListener('end', this.ended, { once: true }); try { await this.r.compileDirect(); await gl.xr.setSession(s); } catch (e) { gl.xr.enabled = false; s.removeEventListener('end', this.ended); void s.end().catch(() => {}); throw e; }
      gl.xr.setFoveation(this.options.foveation); this.session = s; this.savedFov = this.r.camera.fov; this.recentre = this.first = true; this.last = 0; this.r.scene.add(this.rig);
      gl.setAnimationLoop((t: number, frame?: XRFrame) => { if (!this.session || !frame) return; const dt = this.last ? Math.min(0.1, (t - this.last) / 1000) : 1 / 72; this.last = t; this.onFrame?.(dt, frame); }); this.onStart?.();
    } finally { this.busy = false; }
  }
  exit(): void { void this.session?.end().catch(() => {}); }
  /** Next frame, wherever the driver is looking becomes straight ahead and wherever the head is becomes the seat. */
  recentreView(): void { this.recentre = true; }
  private readonly ended = () => {
    const r = this.r; r.gl.setAnimationLoop(null); r.gl.xr.enabled = false; this.session = null; this.rig.removeFromParent(); if (r.camera.parent !== r.scene) r.scene.add(r.camera); r.camera.position.set(0, 0, 0); r.camera.quaternion.identity(); r.camera.scale.set(1, 1, 1); r.camera.fov = this.savedFov; this.closePanel(); r.gl.setRenderTarget(null); r.cut(); r.resize(...this.size); this.onEnd?.();
  };
  size: [number, number, number] = [1280, 720, 1];
  /** A flat panel in front of the driver for menus and messages: draw your interface on a canvas and pass it here. */
  showPanel(c: HTMLCanvasElement, width = 1.1, distance = 1.3): THREE.CanvasTexture { this.closePanel(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(width, (width * c.height) / c.width), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, toneMapped: false, fog: false })); m.renderOrder = 2000; m.position.set(0, -0.05, -distance); m.frustumCulled = false; this.rig.add(m); this.panel = m; return t; }
  closePanel(): void { if (!this.panel) return; const m = this.panel.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose(); this.panel.geometry.dispose(); this.panel.removeFromParent(); this.panel = null; }

  /** Runs after the flat camera was placed. Takes over its place in VR. */
  update(f: FrameInput, car: CarModel | null): void {
    if (!this.session) return; const cam = this.r.camera, rig = this.rig, gl = this.r.gl;
    if (car && f.camera !== 'tv' && f.camera !== 'heli' && f.camera !== 'free') {
      const g = car.group; g.position.set(f.snaps[f.focus * 52], f.snaps[f.focus * 52 + 1], f.snaps[f.focus * 52 + 2]); g.quaternion.set(f.snaps[f.focus * 52 + 3], f.snaps[f.focus * 52 + 4], f.snaps[f.focus * 52 + 5], f.snaps[f.focus * 52 + 6]);
      this.f.set(1, 0, 0).applyQuaternion(g.quaternion); this.flat.setFromAxisAngle(V1.set(0, 1, 0), Math.atan2(-this.f.z, this.f.x)); this.q.copy(g.quaternion).slerp(this.flat, this.options.level);
      if (this.first) this.smooth.copy(this.q); else this.smooth.slerp(this.q, 1 - Math.exp(-Math.max(f.dt, 1e-3) / 0.05)); this.first = false;
      // Heading is followed at once, only lean and pitch are smoothed
      rig.position.copy(car.anchors.eye); rig.position.y += this.options.seat.up; rig.position.x -= this.options.seat.back; rig.position.applyQuaternion(g.quaternion).add(g.position); rig.quaternion.copy(this.smooth).multiply(BODY);
    } else { rig.position.copy(cam.position); this.f.set(0, 0, -1).applyQuaternion(cam.quaternion); rig.quaternion.setFromAxisAngle(V1.set(0, 1, 0), Math.atan2(-this.f.x, -this.f.z)); }
    // The headset writes its own pose into the camera, relative to the rig
    if (cam.parent !== rig) rig.add(cam); const frame = gl.xr.getFrame(), ref = gl.xr.getReferenceSpace();
    if (this.recentre && frame && ref) { const pose = frame.getViewerPose(ref); if (pose) { const p = pose.transform.position, o = pose.transform.orientation; this.q.set(o.x, o.y, o.z, o.w); this.f.set(0, 0, -1).applyQuaternion(this.q); const yaw = Math.atan2(-this.f.x, -this.f.z), RT = (globalThis as any).XRRigidTransform; if (RT) { gl.xr.setReferenceSpace(ref.getOffsetReferenceSpace(new RT({ x: p.x, y: p.y, z: p.z }, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }))); this.recentre = false; } } }
    cam.near = 0.06; rig.updateMatrixWorld(true); gl.xr.updateCamera(cam);
  }
  dispose(): void { this.exit(); this.closePanel(); this.rig.removeFromParent(); }
}
const V1 = new THREE.Vector3();
