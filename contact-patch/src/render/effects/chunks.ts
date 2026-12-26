import * as THREE from 'three';
import { Ring } from './ring';
import { fxMaterial, fxMesh, LAMP_GLSL, LIGHT_GLSL, type SharedUniforms } from './shared';
import { BOUNCE_GLSL } from './streaks';

const VERT = /* glsl */ `
attribute vec4 a0, a1, a2, a3;       // pos birth | vel life | size seed ground spin | colour flatness
uniform float uFxTime;
varying vec3 vCol;
#include <common>
#include <fog_pars_vertex>
${LIGHT_GLSL}
${LAMP_GLSL}
${BOUNCE_GLSL}
vec3 turn(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void main() {
  float t = uFxTime - a0.w, u = t / a1.w;
  if (t < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float tl, vy, size = a2.x, rest = a2.z + size * mix(0.45, 0.12, a3.w), y = bounceY(t, a1.y, max(0.0, a0.y - rest), 0.38, tl, vy);
  float k = 0.25 + 0.5 * a3.w, e = (1.0 - exp(-k * tl)) / k;
  vec3 p = a0.xyz + vec3(a1.x * e, y, a1.z * e);
  float s = a2.y; vec3 ax = normalize(vec3(fract(s * 13.7), fract(s * 31.1), fract(s * 57.3)) - 0.5);
  float settled = step(tl + 1e-4, t); if (settled > 0.5 && a3.w > 0.5) ax = vec3(0.0, 1.0, 0.0);
  float ang = s * 40.0 + a2.w * (settled > 0.5 ? tl : t);
  vec3 sc = vec3(1.0, mix(0.8, 0.07, a3.w), mix(0.7 + 0.5 * fract(s * 91.0), 0.35 + 0.6 * fract(s * 91.0), a3.w)) * size * smoothstep(1.0, 0.93, u);
  vec3 q = turn(position * sc, ax, ang), n = normalize(turn(normal / max(sc, vec3(1e-4)) * size, ax, ang));
  float nl = max(0.0, dot(n, uSunW));
  vCol = a3.rgb * (uSunE * nl + uSkyE * (0.65 + 0.35 * n.y) + lamps(p)) * 0.3183;
  vec4 mvPosition = viewMatrix * vec4(p + q, 1.0); gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
varying vec3 vCol;
#include <common>
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(vCol, 1.0);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
/** An uneven stone: a squashed octahedron with flat faces. */
function stone(): THREE.BufferGeometry { const g = new THREE.OctahedronGeometry(1, 0), p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (p.getX(i) > 0 ? 1 : 0.7), p.getY(i) * 0.85, p.getZ(i) * (p.getZ(i) > 0 ? 0.8 : 1.05)); g.computeVertexNormals(); g.deleteAttribute('uv'); return g; }

/** Stones, turf and broken bodywork. Solid, tumbling, one bounce, then they lie where they fell. One draw call. */
export class Chunks {
  readonly ring: Ring; readonly mesh: THREE.Mesh; private readonly mat: THREE.ShaderMaterial;
  constructor(capacity: number, sh: SharedUniforms) {
    this.ring = new Ring(capacity, ['a0', 'a1', 'a2', 'a3'], stone());
    this.mat = fxMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...sh.u }, blend: false, side: THREE.FrontSide });
    this.mesh = fxMesh(this.ring.geometry, this.mat, 0, 'fx-chunks');
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, birth: number, life: number, size: number, seed: number, ground: number, spin: number, r: number, g: number, b: number, flat: number): void {
    const o = this.ring.alloc(birth + life), d = this.ring.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = birth; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = size; d[o + 9] = seed; d[o + 10] = ground; d[o + 11] = spin; d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = flat;
  }
  flush(now: number): void { this.mesh.visible = this.ring.flush(now); }
  dispose(): void { this.ring.dispose(); this.mat.dispose(); }
}
