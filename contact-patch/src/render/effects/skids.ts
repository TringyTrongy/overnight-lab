import * as THREE from 'three';
import { Ring } from './ring';
import { fxMaterial, fxMesh, LIGHT_GLSL, OUTPUT_GLSL, type SharedUniforms } from './shared';

/** Seconds until a mark has faded away. */
export const SKID_LIFE = 260;
const VERT = /* glsl */ `
attribute vec4 a0, a1, a2, a3;       // start alpha | end alpha | half width at start, birth | half width at end, kind
uniform float uFxTime, uHead, uLimit;
varying vec4 vS; varying vec2 vW; varying float vKind;
#include <common>
#include <fog_pars_vertex>
void main() {
  float age = uFxTime - a2.w; if (age < 0.0 || age > ${SKID_LIFE.toFixed(1)}) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float u = position.x, v = position.y;
  vec3 p = mix(a0.xyz, a1.xyz, u) + mix(a2.xyz, a3.xyz, u) * v; p.y += 0.006 + 0.0003 * distance(p, cameraPosition);
  // The oldest marks fade before the ring overwrites them
  float order = mod(uHead - 1.0 - float(gl_InstanceID) + uLimit, uLimit) / uLimit;
  float a = mix(a0.w, a1.w, u) * (1.0 - smoothstep(${(SKID_LIFE * 0.35).toFixed(1)}, ${SKID_LIFE.toFixed(1)}, age)) * smoothstep(1.0, 0.86, order);
  vS = vec4(v, a, length(mix(a2.xyz, a3.xyz, u)), 0.0); vW = p.xz; vKind = a3.w;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  // Depth from a point slightly nearer along the same line of sight: the mark wins over the road at any distance, its pixels do not move
  vec4 n = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.004, 0.02 / max(1.0, -mvPosition.z)) - 0.0012), 1.0);
  gl_Position.z = n.z / n.w * gl_Position.w;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
varying vec4 vS; varying vec2 vW; varying float vKind; uniform float uWet;
#include <common>
#include <fog_pars_fragment>
${LIGHT_GLSL}
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float r = abs(vS.x), fw = fwidth(vS.x), edge = 1.0 - smoothstep(1.0 - max(0.18, fw), 1.0, r);
  float detail = clamp(1.0 - fw * 3.0, 0.0, 1.0);
  float grain = mix(0.8, 0.55 + 0.5 * vn(vW * 38.0) * (0.5 + vn(vW * 6.0)), detail);
  float ribs = mix(1.0, 0.72 + 0.28 * smoothstep(0.0, 0.35, abs(sin(vS.x * 7.0))), detail) * (0.82 + 0.3 * r * r);
  float a; vec3 c;
  if (vKind < 0.5) { a = vS.y * grain * ribs * (1.0 - 0.75 * uWet); c = vec3(0.012, 0.012, 0.013); }
  else { a = vS.y * grain; c = (vKind < 1.5 ? vec3(0.055, 0.04, 0.024) : vKind < 2.5 ? vec3(0.17, 0.14, 0.10) : vec3(0.42, 0.45, 0.5)) * (0.75 + 0.45 * r); }
  a *= edge; if (a < 0.004) discard;
  gl_FragColor = vec4(c * (uSunE * max(0.0, uSunW.y) + uSkyE) * 0.3183, a);
  ${OUTPUT_GLSL()}
}`;
/** Tyre marks: ribbon pieces that share their end points, in a fixed-size ring, one draw call. */
export class Skids {
  readonly ring: Ring; readonly mesh: THREE.Mesh; private readonly mat: THREE.ShaderMaterial; private readonly head = { value: 0 }; private readonly limit = { value: 1 };
  constructor(capacity: number, sh: SharedUniforms) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.ring = new Ring(capacity, ['a0', 'a1', 'a2', 'a3'], g);
    this.mat = fxMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...sh.u, uHead: this.head, uLimit: this.limit } });
    this.mat.polygonOffset = true; this.mat.polygonOffsetFactor = -1; this.mat.polygonOffsetUnits = -2;
    this.mesh = fxMesh(this.ring.geometry, this.mat, 5, 'fx-skids');
  }
  /** Opens a piece and returns its slot. */
  open(now: number): number { const s = this.ring.head; this.ring.alloc(now + SKID_LIFE); return s; }
  write(slot: number, now: number, kind: number, x0: number, y0: number, z0: number, l0x: number, l0y: number, l0z: number, al0: number, x1: number, y1: number, z1: number, l1x: number, l1y: number, l1z: number, al1: number): void {
    const o = slot * this.ring.stride, d = this.ring.data; this.ring.touch(slot);
    d[o] = x0; d[o + 1] = y0; d[o + 2] = z0; d[o + 3] = al0; d[o + 4] = x1; d[o + 5] = y1; d[o + 6] = z1; d[o + 7] = al1;
    d[o + 8] = l0x; d[o + 9] = l0y; d[o + 10] = l0z; d[o + 11] = now; d[o + 12] = l1x; d[o + 13] = l1y; d[o + 14] = l1z; d[o + 15] = kind;
  }
  flush(now: number): void { this.head.value = this.ring.head; this.limit.value = this.ring.limit; this.mesh.visible = this.ring.flush(now); }
  dispose(): void { this.ring.dispose(); this.mat.dispose(); }
}
