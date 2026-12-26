// Stand-ins that keep the picture alive while the real car models and cameras are missing.
import * as THREE from 'three';
import { Snap } from '../core/types';
import type { CarModel, CarVisual, FrameInput, RenderContext } from './types';

const BOX = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export function placeholderCar(v: CarVisual): CarModel {
  const group = new THREE.Group(), h = v.spec.halfExtents, paint = new THREE.MeshPhysicalMaterial({ color: v.paint, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 }), dark = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.5 }), geos: THREE.BufferGeometry[] = [], put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { geos.push(g); const e = new THREE.Mesh(g, m); e.position.set(x, y, z); e.castShadow = e.receiveShadow = true; group.add(e); return e; }, c = v.spec.boxCentre;
  put(BOX(h.x * 2, h.y * 0.9, h.z * 2), paint, c.x, c.y - h.y * 0.35, 0); put(BOX(h.x * 0.95, h.y * 0.9, h.z * 1.5), dark, c.x - 0.15, c.y + h.y * 0.5, 0);
  const wheels: THREE.Mesh[] = [], F = v.spec.wheelbase * (1 - v.spec.frontWeight), R = F - v.spec.wheelbase; for (let i = 0; i < 4; i++) { const t = i < 2 ? v.spec.tyres.front : v.spec.tyres.rear, g = new THREE.CylinderGeometry(t.radius, t.radius, t.width, 20).rotateX(Math.PI / 2); wheels.push(put(g, dark, i < 2 ? F : R, t.radius - v.spec.cgHeight, ((i % 2 ? 1 : -1) * (i < 2 ? v.spec.trackFront : v.spec.trackRear)) / 2)); }
  return { group, anchors: { eye: new THREE.Vector3(-0.1, 0.55, -0.35), hood: new THREE.Vector3(0.9, 0.55, 0), bumper: new THREE.Vector3(h.x + 0.05, 0.1, 0), exhausts: [new THREE.Vector3(-h.x, -0.25, 0.4)], mirror: new THREE.Vector3(0.4, 0.7, 0) }, setMirror() {}, setQuality() {},
    update(s, at) { group.position.set(s[at], s[at + 1], s[at + 2]); group.quaternion.set(s[at + 3], s[at + 4], s[at + 5], s[at + 6]); for (let i = 0; i < 4; i++) wheels[i].rotation.set(0, -s[at + Snap.WHEELS + i * Snap.WHEEL_STRIDE + Snap.W_STEER], -s[at + Snap.WHEELS + i * Snap.WHEEL_STRIDE + Snap.W_SPIN], 'YXZ'); },
    dispose() { for (const g of geos) g.dispose(); paint.dispose(); dark.dispose(); group.removeFromParent(); } };
}
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), A = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), BODY = new THREE.Quaternion().setFromAxisAngle(UP, -Math.PI / 2);
export class FallbackRig {
  cut = false;
  update(f: FrameInput, ctx: RenderContext, cars: CarModel[]): void {
    const at = Math.min(f.focus, Math.max(0, f.carCount - 1)) * Snap.SIZE, s = f.snaps, c = ctx.camera; if (f.carCount < 1 || f.camera === 'free') return; P.set(s[at], s[at + 1], s[at + 2]); Q.set(s[at + 3], s[at + 4], s[at + 5], s[at + 6]);
    const car = cars[f.focus], on = f.camera === 'cockpit' ? car?.anchors.eye : f.camera === 'hood' ? car?.anchors.hood : f.camera === 'bumper' ? car?.anchors.bumper : null; if (on) { c.position.copy(on).applyQuaternion(Q).add(P); c.quaternion.copy(Q).multiply(BODY); return; }
    if (f.camera === 'showroom' || f.camera === 'orbit') { const a = 0.62 + f.time * 0.06 + f.look.yaw, e = Math.min(1.3, Math.max(0.01, 0.13 + f.look.pitch)), d = 7.4 / Math.max(0.4, f.look.zoom); c.position.set(P.x + Math.cos(a) * Math.cos(e) * d, P.y - 0.25 + Math.sin(e) * d, P.z - Math.sin(a) * Math.cos(e) * d); c.fov = 30; c.near = 0.1; c.updateProjectionMatrix(); c.lookAt(P.x, P.y + 0.05, P.z); return; }
    A.set(-6.2, 2, 0).applyAxisAngle(UP, f.look.yaw).applyQuaternion(Q); if (f.camera === 'heli') A.set(-40, 70, 20); c.position.copy(P).add(A); P.y += 0.7; c.lookAt(P);
  }
}
