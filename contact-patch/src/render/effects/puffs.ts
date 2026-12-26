import * as THREE from 'three';
import { Ring, quad } from './ring';
import { fxMaterial, fxMesh, LAMP_GLSL, LIGHT_GLSL, OUTPUT_GLSL, type SharedUniforms } from './shared';
import { makePuffAtlas } from './puff-texture';

const VERT = /* glsl */ `
attribute vec4 a0, a1, a2, a3, a4;   // pos birth | vel life | size0 size1 alpha seed | albedo erode | drag rise ground wind
uniform float uFxTime; uniform vec3 uWindV, uSunW;
varying vec2 vUv, vRot; varying vec3 vCol, vLamp; varying vec4 vP; varying float vSoft;   // vP: alpha, age, erode, sun through
#include <common>
#include <fog_pars_vertex>
${LAMP_GLSL}
void main() {
  float t = uFxTime - a0.w, u = t / a1.w;
  if (t < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float k = a4.x, e = (1.0 - exp(-k * t)) / k;
  vec3 p = a0.xyz + a1.xyz * e + vec3(uWindV.x * a4.w, a4.y, uWindV.z * a4.w) * (t - e);
  float s = a2.w * 6.2831853, size = mix(a2.x, a2.y, 1.0 - exp(-2.6 * u)) ;
  p += vec3(sin(s * 3.0 + t * 1.7), 0.35 * sin(s * 5.0 + t * 1.3), cos(s * 7.0 + t * 1.5)) * size * 0.16 * min(1.0, t * 2.0);
  p.y = max(p.y, a4.z + size * 0.22);
  vec4 mv = viewMatrix * vec4(p, 1.0); float dist = -mv.z;
  float rot = s + (fract(a2.w * 17.0) - 0.5) * 1.6 * t, c = cos(rot), n = sin(rot);
  vec2 q = position.xy; vRot = vec2(c, n);
  vec2 off = vec2(c * q.x - n * q.y, n * q.x + c * q.y) * size;
  // World height of this corner, for a soft meeting with the ground
  float wy = p.y + off.x * viewMatrix[1][0] + off.y * viewMatrix[1][1];
  vSoft = (wy - a4.z) / (0.10 + 0.32 * size);
  mv.xy += off;
  float a = a2.z * smoothstep(-0.008, 0.035, t) * pow(1.0 - u, 1.35);
  a *= smoothstep(0.15, 0.9 + size * 0.85, dist);        // never a wall in front of the lens
  vP = vec4(a, u, abs(a3.w), pow(max(0.0, dot(normalize(p - cameraPosition), uSunW)), 6.0));
  vUv = (q * 0.5 + 0.5) * 0.5 * 0.98 + 0.005 + vec2(step(a3.w, 0.0), step(0.5, fract(a2.w * 7.31))) * 0.5;   // negative erode = water mist
  vCol = a3.rgb; vLamp = lamps(p);
  gl_Position = projectionMatrix * mv; if (a < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vec4 mvPosition = mv;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
uniform sampler2D uPuff;
varying vec2 vUv, vRot; varying vec3 vCol, vLamp; varying vec4 vP; varying float vSoft;
#include <common>
#include <fog_pars_fragment>
${LIGHT_GLSL}
void main() {
  vec4 t = texture2D(uPuff, vUv);
  float er = vP.z * (0.12 + 0.62 * vP.y);
  float d = smoothstep(er, er + 0.62, t.a) * smoothstep(0.0, 1.0, vSoft);
  float a = vP.x * d; if (a < 0.003) discard;
  vec2 n2 = t.rg * 2.0 - 1.0; vec3 n = vec3(vRot.x * n2.x - vRot.y * n2.y, vRot.y * n2.x + vRot.x * n2.y, 0.0); n.z = sqrt(max(0.05, 1.0 - dot(n.xy, n.xy)));
  vec3 sunV = (viewMatrix * vec4(uSunW, 0.0)).xyz;   // from the matrix in use, so mirrors and reflections are lit right too
  float w = clamp((dot(n, sunV) + 0.55) / 1.55, 0.0, 1.0); w = mix(w * w, w, 0.4);
  float through = vP.w * (1.0 - 0.75 * t.b) * 2.4;       // sun behind: thin edges glow
  float skyw = 0.72 + 0.28 * dot(n, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  float occ = mix(1.0, 0.55 + 0.45 * smoothstep(0.0, 1.6, vSoft), 0.7);
  vec3 c = vCol * (uSunE * (0.10 + 0.95 * w + through) + uSkyE * skyw + vLamp) * occ * 0.3183;
  gl_FragColor = vec4(c, a);
  ${OUTPUT_GLSL()}
}`;

/** Smoke, dust and spray mist: one draw call, one look, lit by sun, sky and car lamps. */
export class Puffs {
  readonly ring: Ring; readonly mesh: THREE.Mesh; private readonly mat: THREE.ShaderMaterial; private readonly tex: THREE.Texture;
  constructor(capacity: number, sh: SharedUniforms) {
    this.ring = new Ring(capacity, ['a0', 'a1', 'a2', 'a3', 'a4'], quad()); this.tex = makePuffAtlas();
    this.mat = fxMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...sh.u, uPuff: { value: this.tex } } });
    this.mesh = fxMesh(this.ring.geometry, this.mat, 20, 'fx-puffs');
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, birth: number, life: number, s0: number, s1: number, alpha: number, r: number, g: number, b: number, erode: number, drag: number, rise: number, ground: number, wind: number, seed: number): void {
    const o = this.ring.alloc(birth + life), d = this.ring.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = birth; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = alpha; d[o + 11] = seed; d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = erode;
    d[o + 16] = drag; d[o + 17] = rise; d[o + 18] = ground; d[o + 19] = wind;
  }
  flush(now: number): void { this.mesh.visible = this.ring.flush(now); }
  dispose(): void { this.ring.dispose(); this.mat.dispose(); this.tex.dispose(); }
}
