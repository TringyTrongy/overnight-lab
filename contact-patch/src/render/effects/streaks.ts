import * as THREE from 'three';
import { Ring, quad } from './ring';
import { fxMaterial, fxMesh, LAMP_GLSL, LIGHT_GLSL, OUTPUT_GLSL, type SharedUniforms } from './shared';

export const GRAVITY = 9.81;
/** Height above the start after t seconds of flight with one or two bounces on flat ground `h` below the start. Mirrors the shader. */
export const BOUNCE_GLSL = /* glsl */ `
// y offset from the start for a body thrown up at v, ground at -h, restitution e. Returns y, and in 'tl' the time it moved freely before resting.
float bounceY(float t, float v, float h, float e, out float tl, out float vy) {
  float g = 9.81, t1 = (v + sqrt(max(0.0, v * v + 2.0 * g * h))) / g;
  if (t < t1) { tl = t; vy = v - g * t; return v * t - 0.5 * g * t * t; }
  float v2 = e * (g * t1 - v), t2 = 2.0 * v2 / g, q = t - t1;
  if (q < t2) { tl = t; vy = v2 - g * q; return -h + v2 * q - 0.5 * g * q * q; }
  tl = t1 + t2; vy = 0.0; return -h;
}`;
const VERT = /* glsl */ `
attribute vec4 a0, a1, a2, a3;       // pos birth | vel life | colour width | drag ground kind length
uniform float uFxTime, uPixel, uShutter, uGlow; uniform vec3 uCamVel;
varying vec2 vQ; varying vec4 vC; varying float vKind;
#include <common>
#include <fog_pars_vertex>
${LIGHT_GLSL}
${LAMP_GLSL}
${BOUNCE_GLSL}
void main() {
  float t = uFxTime - a0.w, u = t / a1.w; vKind = a3.z;
  if (t < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 p, v; float w = a2.w; vec3 col = a2.rgb; float a = 1.0;
  if (a3.z > 1.5) {                                      // flame: rides with the car, streak backwards along its own axis
    p = a0.xyz + a1.xyz * t; v = vec3(0.0);
  } else {
    float k = a3.x, tl, vy, y = bounceY(t, a1.y, max(0.0, a0.y - a3.y), a3.z < 0.5 ? 0.42 : 0.0, tl, vy);
    float e = (1.0 - exp(-k * tl)) / k; p = a0.xyz + vec3(a1.x * e, y, a1.z * e);
    v = vec3(a1.x, 0.0, a1.z) * exp(-k * tl) + vec3(0.0, vy, 0.0);
  }
  vec4 A = viewMatrix * vec4(p, 1.0); vec3 tail;
  if (a3.z > 1.5) {
    float g = sin(min(1.0, u * 1.15 + 0.12) * 3.14159); tail = p + vec3(a3.x, 0.0, a3.y) * a3.w * (0.35 + 0.65 * g); w *= 0.55 + 0.6 * g; a = 1.0 - u * u; col *= mix(vec3(1.0), vec3(1.0, 0.55, 0.3), u);
  } else tail = p - (v - uCamVel) * uShutter;
  vec4 B = viewMatrix * vec4(tail, 1.0);
  if (A.z > -0.12 || B.z > -0.12) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 sa = A.xy / -A.z, sb = B.xy / -B.z, dir = sa - sb; float l = length(dir); dir = l > 1e-6 ? dir / l : vec2(0.0, 1.0);
  bool head = position.x > 0.0; vec4 M = head ? A : B; float dist = -M.z;
  float px = uPixel * dist, ww = max(w, px * 0.75); a *= min(1.0, w / ww * 1.35);
  M.xy += (vec2(-dir.y, dir.x) * position.y + dir * position.x) * ww;
  if (a3.z < 0.5) { float h = 1.0 - u; col *= mix(vec3(1.0, 0.18, 0.02), vec3(1.0, 0.86, 0.62), h * h) * (0.25 + h * h * 1.6); a *= smoothstep(0.0, 0.25, h); }
  else if (a3.z < 1.5) { col = col * (uSunE * 0.55 + uSkyE + lamps(p) * 1.5) * 0.3183; a *= a3.w * smoothstep(1.0, 0.6, u); }
  if (a3.z < 0.5 || a3.z > 1.5) col *= uGlow;
  vC = vec4(col, a); vQ = position.xy;
  gl_Position = projectionMatrix * M; vec4 mvPosition = M;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
varying vec2 vQ; varying vec4 vC; varying float vKind;
#include <common>
#include <fog_pars_fragment>
void main() {
  bool glow = vKind < 0.5 || vKind > 1.5; float a;
  if (vKind > 1.5) { float x = vQ.x * 0.5 + 0.5, r = abs(vQ.y) / max(0.05, mix(0.35, 0.95, x) * sqrt(max(0.0, 1.0 - pow(abs(vQ.x), 3.0)))); a = pow(max(0.0, 1.0 - r), 1.4) * smoothstep(0.0, 0.5, x + 0.1); gl_FragColor = vec4(mix(vC.rgb, vC.rgb * vec3(0.3, 0.9, 7.0), smoothstep(0.55, 0.95, x) * 0.75), a * vC.a); }
  else { float r = abs(vQ.y); a = (1.0 - r * r) * smoothstep(-1.0, vKind < 0.5 ? 0.6 : 0.0, vQ.x); gl_FragColor = vec4(vC.rgb, a * vC.a); }
  if (gl_FragColor.a < 0.004) discard;
  ${OUTPUT_GLSL('glow')}
}`;

export const STREAK_SPARK = 0, STREAK_DROP = 1, STREAK_FLAME = 2;
/** Sparks, thrown water and exhaust flames: motion-blurred streaks in one draw call. Glowing ones add light, drops cover. */
export class Streaks {
  readonly ring: Ring; readonly mesh: THREE.Mesh; private readonly mat: THREE.ShaderMaterial;
  readonly shutter = { value: 0.01 };
  constructor(capacity: number, sh: SharedUniforms) {
    this.ring = new Ring(capacity, ['a0', 'a1', 'a2', 'a3'], quad());
    this.mat = fxMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...sh.u, uShutter: this.shutter } });
    this.mesh = fxMesh(this.ring.geometry, this.mat, 22, 'fx-streaks');
  }
  /** Sparks and drops: p3, p4 = drag, ground height; `len` = opacity of a drop. Flames: p3, p4 = backward direction x, z; `len` = length, m. */
  spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, birth: number, life: number, r: number, g: number, b: number, width: number, p3: number, p4: number, len: number): void {
    const o = this.ring.alloc(birth + life), d = this.ring.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = birth; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = width; d[o + 12] = p3; d[o + 13] = p4; d[o + 14] = kind; d[o + 15] = len;
  }
  flush(now: number): void { this.mesh.visible = this.ring.flush(now); }
  dispose(): void { this.ring.dispose(); this.mat.dispose(); }
}
