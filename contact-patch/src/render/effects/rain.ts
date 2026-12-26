import * as THREE from 'three';
import type { TrackModel } from '../../track/model';
import type { FrameInput, RenderContext } from '../types';
import { Snap } from '../../core/types';
import { clamp, mod } from '../../core/math';
import { Rng } from '../../core/rng';
import { quad } from './ring';
import { fxMaterial, fxMesh, LAMP_GLSL, LIGHT_GLSL, OUTPUT_GLSL, type SharedUniforms } from './shared';

const BOX = 26, FALL = 8.5;
const RAIN_VERT = /* glsl */ `
attribute vec4 aR;                   // 3 random coordinates, size
uniform vec3 uWrap, uCamVel, uFallV, uCentre; uniform float uBox, uPixel, uShutter, uZoom; uniform mat4 uCabin; uniform vec3 uCabinH;
varying vec2 vQ; varying vec4 vC;
#include <common>
#include <fog_pars_vertex>
${LIGHT_GLSL}
${LAMP_GLSL}
void main() {
  vec3 q = fract(aR.xyz + uWrap) - 0.5; vec3 p = uCentre + q * uBox;
  vec4 A = viewMatrix * vec4(p, 1.0); vec3 tailW = p - (uFallV * (0.85 + 0.3 * aR.w) - uCamVel) * uShutter; vec4 B = viewMatrix * vec4(tailW, 1.0);
  vec3 cab = abs((uCabin * vec4(p, 1.0)).xyz) - uCabinH;
  if (A.z > -0.45 || B.z > -0.45 || max(cab.x, max(cab.y, cab.z)) < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 dir = A.xy / -A.z - B.xy / -B.z; float l = length(dir); dir = l > 1e-6 ? dir / l : vec2(0.0, 1.0);
  vec4 M = position.x > 0.0 ? A : B; float dist = -M.z, w = mix(0.0011, 0.0024, aR.w) * uZoom, ww = max(w, uPixel * dist * 0.6);
  M.xy += vec2(-dir.y, dir.x) * position.y * ww;
  // A long blur spreads the same drop thinner
  float a = min(1.0, w / ww) * mix(1.0, 0.45, smoothstep(0.03, 0.35, l)) * 0.5 * smoothstep(0.45, 1.6, dist);
  vec3 r = abs(q) * 2.0; a *= smoothstep(1.0, 0.8, max(r.x, max(r.y, r.z)));
  vC = vec4((uSkyE * 1.15 + uSunE * 0.18 + lamps(p) * 1.6) * 0.3183 * 1.15, a); vQ = position.xy;
  gl_Position = projectionMatrix * M; vec4 mvPosition = M;
  #include <fog_vertex>
}`;
const RAIN_FRAG = /* glsl */ `
varying vec2 vQ; varying vec4 vC;
#include <common>
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(vC.rgb, vC.a * (1.0 - vQ.y * vQ.y) * smoothstep(-1.0, -0.4, vQ.x) * smoothstep(1.0, 0.75, vQ.x)); if (gl_FragColor.a < 0.003) discard;
  ${OUTPUT_GLSL()}
}`;
const SPLASH_VERT = /* glsl */ `
attribute vec4 aR;                   // along, across, phase, size
uniform highp sampler2D uRoadA, uRoadB; uniform float uS, uCount, uDs, uReach, uFxTime, uPixel;
varying vec2 vQ; varying vec4 vC; varying float vU;
#include <common>
#include <fog_pars_vertex>
${LIGHT_GLSL}
${LAMP_GLSL}
float hs(float n) { return fract(sin(n * 12.9898 + aR.x * 78.233) * 43758.5453); }
vec4 at(sampler2D t, float i) { i = mod(i, uCount); return texelFetch(t, ivec2(int(mod(i, 1024.0)), int(floor(i / 1024.0))), 0); }
void main() {
  float rate = 5.0, c = uFxTime * rate + aR.z * 64.0, u = fract(c), id = mod(floor(c), 997.0); vU = u;
  // Fixed spots on the road: the window slides with the car without moving a splash
  float cells = uReach * 2.0, s0 = hs(id) * cells, base = uS - uReach, s = base + mod(s0 - base, cells);
  float q = mod(s, uCount * uDs) / uDs, i = floor(q); vec4 A = mix(at(uRoadA, i), at(uRoadA, i + 1.0), q - i), B = mix(at(uRoadB, i), at(uRoadB, i + 1.0), q - i);
  float lat = mix(-B.z, B.w, hs(id + 5.3)); vec2 tan2 = normalize(vec2(A.w, B.x));
  vec3 p = vec3(A.x - tan2.y * lat, A.y - lat * B.y, A.z + tan2.x * lat);
  vec4 mv = viewMatrix * vec4(p, 1.0); float dist = -mv.z; if (dist < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float size = mix(0.018, 0.05, aR.w) * (0.4 + 0.9 * u), px = uPixel * dist, big = max(size, px * 0.8);
  vec3 up = vec3(viewMatrix[1][0], viewMatrix[1][1], viewMatrix[1][2]);
  mv.xyz += vec3(position.x, 0.0, 0.0) * big + up * (position.y * 0.5 + 0.5) * big * 1.3; mv.xyz *= 0.997;
  vC = vec4((uSkyE + uSunE * 0.2 + lamps(p)) * 0.3183 * 1.3, 0.6 * min(1.0, (size * size) / (big * big) * 1.3) * (1.0 - u) * smoothstep(uReach, uReach * 0.6, abs(s - uS))); vQ = position.xy;
  gl_Position = projectionMatrix * mv; vec4 mvPosition = mv;
  #include <fog_vertex>
}`;
const SPLASH_FRAG = /* glsl */ `
varying vec2 vQ; varying vec4 vC; varying float vU;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec2 p = vec2(vQ.x, vQ.y * 0.5 + 0.5);
  float crown = smoothstep(0.32, 0.0, abs(length(vec2(p.x, p.y * 1.15)) - mix(0.25, 0.85, vU))) * step(0.02, p.y), foot = smoothstep(0.22, 0.0, p.y) * (1.0 - p.x * p.x);
  gl_FragColor = vec4(vC.rgb, vC.a * max(crown * 0.8, foot)); if (gl_FragColor.a < 0.01) discard;
  ${OUTPUT_GLSL()}
}`;
const LENS_VERT = /* glsl */ `
attribute vec4 aR; uniform float uFxTime, uAspect, uAmount, uLens; varying vec2 vQ; varying float vA;
float hs(float n) { return fract(sin(n * 12.9898 + aR.x * 78.233) * 43758.5453); }
void main() {
  float life = 2.5 + 4.0 * aR.w, c = uFxTime / life + aR.z * 32.0, u = fract(c), id = mod(floor(c), 997.0);
  vec2 p = vec2(hs(id + 1.0), hs(id + 2.0)) * 2.0 - 1.0; float s = mix(0.006, 0.026, pow(hs(id + 3.0), 3.0));
  p.y -= smoothstep(0.35, 1.0, u) * s * 9.0 * hs(id + 4.0);
  vQ = position.xy; vA = step(aR.y, uAmount) * smoothstep(0.0, 0.02, u) * smoothstep(1.0, 0.75, u);
  gl_Position = vec4(p + position.xy * vec2(s / uAspect, s * (1.0 + 0.25 * u)), 0.0, 1.0); if (vA <= 0.0 || abs(projectionMatrix[1][1] / uLens - 1.0) > 1e-3) /* mirrors and reflections have no lens */ gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LENS_FRAG = /* glsl */ `
varying vec2 vQ; varying float vA;
#include <common>
${LIGHT_GLSL}
void main() {
  float r = length(vQ * vec2(1.0, 1.0 + 0.12 * vQ.y)); if (r > 1.0) discard;
  // A drop turns the picture upside down: sky at the bottom, road at the top, a dark rim and a glint
  float up = smoothstep(-0.9, 0.7, -vQ.y); vec3 c = mix(uSkyE * 0.045 + uSunE * 0.012, uSkyE * 0.30 + uSunE * 0.05, up);
  float glint = smoothstep(0.28, 0.0, length(vQ - vec2(-0.3, 0.42)));
  float a = mix(0.16, 0.5, smoothstep(0.35, 0.98, r)) * smoothstep(1.0, 0.8, r);
  gl_FragColor = vec4(c + glint * uSkyE * 0.5, vA * min(1.0, a + glint * 0.6));
  float outA = gl_FragColor.a;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * outA, outA);
}`;

function instanced(n: number, seed: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), q = quad(), r = new Rng(seed), a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = r.next();
  g.setAttribute('position', q.attributes.position); g.setIndex(q.index); g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = 0; return g;
}
/** Centreline samples as textures, so the shader can put splashes exactly on the road. */
export function roadTextures(track: TrackModel): [THREE.DataTexture, THREE.DataTexture] {
  const n = track.n, h = Math.ceil(n / 1024), a = new Float32Array(1024 * h * 4), b = new Float32Array(1024 * h * 4);
  for (let i = 0; i < n; i++) { const o = i * 4; a[o] = track.x[i]; a[o + 1] = track.y[i]; a[o + 2] = track.z[i]; a[o + 3] = track.tx[i]; b[o] = track.tz[i]; b[o + 1] = track.bank[i]; b[o + 2] = track.wl[i]; b[o + 3] = track.wr[i]; }
  const mk = (d: Float32Array) => { const t = new THREE.DataTexture(d, 1024, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
  return [mk(a), mk(b)];
}

/** Falling rain, splashes and drops on the lens. All of it lives in the shaders: no per-drop work on the CPU. Three draw calls, none when dry. */
export class Rain {
  readonly streaks: THREE.Mesh; readonly splashes: THREE.Mesh; readonly lens: THREE.Mesh;
  private readonly gS: THREE.InstancedBufferGeometry; private readonly gP: THREE.InstancedBufferGeometry; private readonly gL: THREE.InstancedBufferGeometry;
  private readonly tex: [THREE.DataTexture, THREE.DataTexture];
  // Fall of the rain integrated in double precision and wrapped, so drops stay smooth however long the session is
  private ox = 0; private oy = 0; private oz = 0;
  private readonly wrap = new THREE.Vector3(); private readonly fallV = new THREE.Vector3(); private readonly centre = new THREE.Vector3(); private readonly fwd = new THREE.Vector3();
  private readonly box = { value: BOX }; private readonly zoom = { value: 1 }; private readonly cabin = new THREE.Matrix4(); private readonly cabinH = new THREE.Vector3(-1, -1, -1);
  private readonly uS = { value: 0 }; private readonly uAspect = { value: 1.78 }; private readonly uLens = { value: 1 }; private readonly uAmount = { value: 0 };
  private readonly maxStreaks: number; private readonly maxSplashes: number; private readonly len: number;
  constructor(track: TrackModel, sh: SharedUniforms, shutter: { value: number }, maxStreaks = 9000, maxSplashes = 3500) {
    this.maxStreaks = maxStreaks; this.maxSplashes = maxSplashes; this.len = track.length;
    this.gS = instanced(maxStreaks, 5); this.gP = instanced(maxSplashes, 6); this.gL = instanced(70, 7); this.gL.instanceCount = 70; this.tex = roadTextures(track);
    this.streaks = fxMesh(this.gS, fxMaterial({ vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, uniforms: { ...sh.u, uWrap: { value: this.wrap }, uFallV: { value: this.fallV }, uCentre: { value: this.centre }, uBox: this.box, uZoom: this.zoom, uShutter: shutter, uCabin: { value: this.cabin }, uCabinH: { value: this.cabinH } } }), 24, 'fx-rain');
    this.splashes = fxMesh(this.gP, fxMaterial({ vertexShader: SPLASH_VERT, fragmentShader: SPLASH_FRAG, uniforms: { ...sh.u, uRoadA: { value: this.tex[0] }, uRoadB: { value: this.tex[1] }, uS: this.uS, uCount: { value: track.n }, uDs: { value: track.ds }, uReach: { value: 60 } } }), 18, 'fx-splashes');
    this.lens = fxMesh(this.gL, fxMaterial({ vertexShader: LENS_VERT, fragmentShader: LENS_FRAG, uniforms: { ...sh.u, uLens: this.uLens, uAspect: this.uAspect, uAmount: this.uAmount }, depthTest: false }), 60, 'fx-lens');
  }
  update(f: FrameInput, ctx: RenderContext, dt: number, cabin: THREE.Matrix4 | null, cabinHalf: THREE.Vector3): void {
    const rain = f.env.rain, on = rain > 0.01, cam = ctx.camera, p = ctx.quality.particles;
    this.streaks.visible = this.splashes.visible = on && p > 0; this.lens.visible = false; if (!on || p <= 0) return;
    this.fallV.set(f.env.windX * 0.9, -FALL, f.env.windZ * 0.9);
    // Long lenses see through a deeper volume of rain
    const half = Math.tan((cam.fov * Math.PI) / 360), z = clamp(0.52 / half, 1, 7), B = BOX * z; this.box.value = B; this.zoom.value = Math.sqrt(z);
    const u = Math.min(dt, 0.1); this.ox += (this.fallV.x * u) / z; this.oy += (this.fallV.y * u) / z; this.oz += (this.fallV.z * u) / z; this.ox = mod(this.ox, BOX); this.oy = mod(this.oy, BOX); this.oz = mod(this.oz, BOX);
    cam.getWorldDirection(this.fwd); this.centre.copy(cam.position).addScaledVector(this.fwd, B * 0.34);
    this.wrap.set(mod(this.ox / BOX - this.centre.x / B, 1), mod(this.oy / BOX - this.centre.y / B, 1), mod(this.oz / BOX - this.centre.z / B, 1));
    if (cabin) { this.cabin.copy(cabin); this.cabinH.copy(cabinHalf); } else { this.cabin.identity(); this.cabinH.set(-1, -1, -1); }
    this.gS.instanceCount = Math.floor(this.maxStreaks * p * Math.min(1, 0.12 + rain));
    this.gP.instanceCount = Math.floor(this.maxSplashes * p * Math.min(1, rain * 1.15));
    const at = f.focus * Snap.SIZE, s = f.focus < f.carCount ? f.snaps[at + Snap.S] : 0;
    this.uS.value = mod(s, this.len);
    this.uAspect.value = cam.aspect; this.uLens.value = cam.projectionMatrix.elements[5]; this.uAmount.value = rain * 0.55;
    this.lens.visible = p > 0.2 && f.camera !== 'cockpit' && f.camera !== 'showroom' && f.camera !== 'orbit' && f.camera !== 'free';
  }
  hide(): void { this.streaks.visible = this.splashes.visible = this.lens.visible = false; }
  dispose(): void { for (const m of [this.streaks, this.splashes, this.lens]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } for (const t of this.tex) t.dispose(); }
}
