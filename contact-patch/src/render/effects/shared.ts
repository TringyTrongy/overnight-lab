import * as THREE from 'three';
import type { FrameInput, RenderContext } from '../types';
import { Snap } from '../../core/types';
import { fogUniforms } from '../lighting';

export const MAX_LAMPS = 8;
/** Uniforms every effect material shares (same objects, set once per frame). */
export class SharedUniforms {
  readonly u = {
    uFxTime: { value: 0 },
    uCamVel: { value: new THREE.Vector3() },
    uWindV: { value: new THREE.Vector3() },
    uSunE: { value: new THREE.Color() },              // sun irradiance
    uSkyE: { value: new THREE.Color() },              // sky irradiance
    uSunW: { value: new THREE.Vector3(0, 1, 0) },
    uPixel: { value: 0.001 },                         // height of one pixel at 1 m
    uWet: { value: 0 },
    /** Brightness of things that glow, following the exposure of the scene so sparks keep their colour from noon to midnight. */
    uGlow: { value: 1 },
    uLampPos: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4()) },  // w = strength, 0 off
    uLampDir: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4()) },  // w = cosine of the half angle
    uLampCol: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Color()) },
  };
  private readonly lights: THREE.PointLight[] = []; private look = 0;
  /** Street lamps and floodlights near the followed car also light spray and smoke. Taken as one soft light for the whole picture. */
  private local(f: FrameInput, ctx: RenderContext): void {
    if (ctx.night < 0.15) { this.look = 0; return; }
    if (this.look-- <= 0) { this.look = 150; this.lights.length = 0; ctx.scene.traverseVisible(o => { if ((o as THREE.PointLight).isPointLight) this.lights.push(o as THREE.PointLight); }); }
    if (f.focus >= f.carCount) return; const at = f.focus * Snap.SIZE, x = f.snaps[at], y = f.snaps[at + 1], z = f.snaps[at + 2], out = this.u.uSkyE.value; if (!(x === x && z === z)) return;
    for (let i = 0; i < this.lights.length; i++) { const l = this.lights[i], e = l.matrixWorld.elements, d2 = (e[12] - x) ** 2 + (e[13] - y) ** 2 + (e[14] - z) ** 2, k = (l.intensity / Math.max(30, d2)) * Math.max(0, 1 - d2 / Math.max(1, l.distance * l.distance)) * 0.6; out.r += l.color.r * k; out.g += l.color.g * k; out.b += l.color.b * k; }
  }
  update(f: FrameInput, ctx: RenderContext): void {
    const u = this.u, cloud = f.env.cloud, night = ctx.night;
    u.uFxTime.value = f.time;
    u.uWindV.value.set(f.env.windX, 0, f.env.windZ);
    u.uSunW.value.copy(ctx.sunDir);
    const up = Math.max(0, ctx.sunDir.y), direct = (1 - 0.92 * cloud * cloud);
    u.uSunE.value.copy(ctx.sunColor).multiplyScalar(ctx.sunIntensity);
    // Skylight: published by the renderer, or taken from the horizon colours the fog uses, or a guess from sun and clouds
    const F = fogUniforms, a = F.cpFogSide.value, b = F.cpFogSun.value, e = F.cpFogAnti.value;
    const sky = ctx.uniforms.uSkyIrradiance?.value as THREE.Color | undefined;
    if (sky && sky.isColor) u.uSkyE.value.copy(sky);
    else if (F.cpFogDir.value.w > 0.5) { const q = Math.PI * 0.8; u.uSkyE.value.setRGB((a.x * 0.6 + b.x * 0.22 + e.x * 0.18) * q, (a.y * 0.6 + b.y * 0.22 + e.y * 0.18) * q, (a.z * 0.6 + b.z * 0.22 + e.z * 0.18) * q); }
    else { const k = (1 - night) * (0.35 + 0.9 * Math.min(1, up * 2.5)) * (0.9 + 0.5 * cloud) + 0.02; u.uSkyE.value.setRGB(0.66 + 0.2 * (1 - direct), 0.8 + 0.08 * (1 - direct), 1).multiplyScalar(k); }
    this.local(f, ctx); u.uWet.value = f.env.wetness; const E = u.uSunE.value, K = u.uSkyE.value, lum = (E.r * 0.3 + E.g * 0.55 + E.b * 0.15) * Math.max(0.2, up) + (K.r * 0.3 + K.g * 0.55 + K.b * 0.15);
    const ex = ctx.uniforms.uExposure?.value as number | undefined; u.uGlow.value = ex && ex > 0 ? Math.min(1.15, Math.max(0.24, 1 / ex)) : Math.min(1.15, Math.max(0.24, Math.pow(lum / 3.9, 0.62)));
    const h = Math.max(1, ctx.renderer?.domElement?.height ?? 720);
    u.uPixel.value = (2 * Math.tan((ctx.camera.fov * Math.PI) / 360)) / h;
  }
}

export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uSunE, uSkyE, uSunW;
`;
export const LAMP_GLSL = /* glsl */ `
uniform vec4 uLampPos[${MAX_LAMPS}]; uniform vec4 uLampDir[${MAX_LAMPS}]; uniform vec3 uLampCol[${MAX_LAMPS}];
// Irradiance from car lamps scattered by water or smoke at p
vec3 lamps(vec3 p) {
  vec3 e = vec3(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    float s = uLampPos[i].w; if (s <= 0.0) continue;
    vec3 d = p - uLampPos[i].xyz; float r2 = dot(d, d) + 2.0; float c = dot(d, uLampDir[i].xyz) / sqrt(r2);
    e += uLampCol[i] * s * smoothstep(uLampDir[i].w, mix(uLampDir[i].w, 1.0, 0.5), c) / r2;
  }
  return e / (1.0 + 0.45 * max(e.r, max(e.g, e.b)));   // near a lamp the water is as bright as it gets
}`;
/** End of every fragment shader: straight colour in, fogged, tone mapped, encoded, then premultiplied. `additive` keeps the background. */
export const OUTPUT_GLSL = (additive = 'false') => /* glsl */ `
  float outA = gl_FragColor.a;
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * outA, (${additive}) ? 0.0 : outA);
`;
export function fxMaterial(o: { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }>; side?: THREE.Side; blend?: boolean; depthTest?: boolean }): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ vertexShader: o.vertexShader, fragmentShader: o.fragmentShader, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...o.uniforms }, fog: true, side: o.side ?? THREE.DoubleSide, transparent: o.blend !== false, depthWrite: o.blend === false, depthTest: o.depthTest !== false });
  if (o.blend !== false) { m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; }
  return m;
}
export function fxMesh(g: THREE.BufferGeometry, m: THREE.Material, order: number, name: string): THREE.Mesh {
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order; o.name = name; o.castShadow = o.receiveShadow = false; o.visible = false; return o;
}
