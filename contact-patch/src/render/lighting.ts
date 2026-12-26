import * as THREE from 'three';
import { clamp01, lerp, smoothstep } from '../core/math';
import type { Environment } from '../core/types';
import { Atmosphere, computeSky, LUT_H, LUT_W, type SkyState } from './atmosphere';
import type { QualityDetail } from './quality';
import type { QualitySettings } from './types';

// ───────────────────────────── Shader patches that reach every material in the scene
// three.js copies uniform values that are its own classes, but passes plain objects by reference. These therefore act as
// global uniforms: written once a frame here, read by every material without any set-up by its author.
type V4 = { x: number; y: number; z: number; w: number };
const v4 = (x = 0, y = 0, z = 0, w = 0): V4 => ({ x, y, z, w });
export const fogUniforms = {
  /** rgb toward the sun, a = density per metre at the base height. */ cpFogSun: { value: v4() },
  /** rgb across, a = height fall-off per metre. */ cpFogSide: { value: v4() },
  /** rgb away from the sun, a = base height. */ cpFogAnti: { value: v4() },
  /** xyz direction to the sun or moon, w = 1 when these are in use. */ cpFogDir: { value: v4() },
  /** Headlight beams: position + strength, direction + unused, for up to HEADS cars. Typed arrays also travel by reference. */
  cpHeadP: { value: new Float32Array(16) }, cpHeadD: { value: new Float32Array(16) }, // strength 0 ends the list (a plain number would be copied, not shared)
};
export const HEADS = 4;
/** Layer for things that throw no shadow near the followed car. The nearest cascade leaves it out, every other camera draws it. */
export const FAR_CASTERS = 11;
/** Layer for stand-ins that exist only to throw a shadow. No camera draws it: the renderer opens it while the shadow maps are drawn, so these cost nothing in the picture and in mirrors. */
export const SHADOW_ONLY = 12;
let patched = false;
/** Installs aerial fog and cascaded shadows in three's shader library. Runs before any material compiles. */
export function patchShaders(): void {
  if (patched) return; patched = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth; varying vec3 vFogRay;
#endif`;
  C.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z; vFogRay = mvPosition.xyz * mat3( viewMatrix );
#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; uniform float fogDensity;
  uniform vec4 cpFogSun, cpFogSide, cpFogAnti, cpFogDir;
  varying float vFogDepth; varying vec3 vFogRay;
  vec4 cpFog( vec3 ray ) {
    float d = length( ray ); vec3 dir = ray / max( d, 1e-4 );
    if ( cpFogDir.w < 0.5 ) return vec4( fogColor, smoothstep( fogNear, max( fogFar, fogNear + 1.0 ), d ) );
    vec2 h = normalize( dir.xz + vec2( 1e-5 ) ), sh = normalize( cpFogDir.xz + vec2( 1e-5 ) ); float c = dot( h, sh );
    vec3 col = c > 0.0 ? mix( cpFogSide.rgb, cpFogSun.rgb, c * c * ( 0.35 + 0.65 * c * c ) ) : mix( cpFogSide.rgb, cpFogAnti.rgb, c * c );
    float k = cpFogSide.a, y0 = cameraPosition.y - cpFogAnti.a, q = k * ray.y;
    float t = cpFogSun.a * d * exp( - k * max( y0, -40.0 ) ) * ( abs( q ) > 1e-3 ? ( 1.0 - exp( - q ) ) / q : 1.0 );
    return vec4( col, 1.0 - exp( - max( t, 0.0 ) ) );
  }
#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  { vec4 cpF = cpFog( vFogRay ); gl_FragColor.rgb = mix( gl_FragColor.rgb, cpF.rgb, cpF.a ); }
#endif`;
  Object.assign(THREE.UniformsLib.fog, fogUniforms);
  for (const k of Object.keys(THREE.ShaderLib)) { const u = (THREE.ShaderLib as any)[k].uniforms; if (u && u.fogColor) Object.assign(u, fogUniforms); }

  // The first NUM_DIR_LIGHT_SHADOWS directional lights are cascades of ONE light, nearest first. Choosing the cascade by what
  // each map covers (not by depth) needs no extra uniforms and wastes no texels.
  C.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  float cpCover( vec4 c ) { vec3 p = c.xyz / c.w; vec2 e = abs( p.xy * 2.0 - 1.0 ); return ( 1.0 - smoothstep( 0.86, 0.98, max( e.x, e.y ) ) ) * step( p.z, 1.0 ) * step( 0.0, p.z ); }
  #define CP_CASCADE( i ) getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ] )
  float cpSunShadow() {
    float w = cpCover( vDirectionalShadowCoord[ 0 ] ), sh = 0.0, left = 1.0;
    if ( w > 0.0 ) { sh += w * CP_CASCADE( 0 ); left -= w; }
    #if NUM_DIR_LIGHT_SHADOWS > 1
      if ( left > 0.0 ) { w = left * cpCover( vDirectionalShadowCoord[ 1 ] ); if ( w > 0.0 ) { sh += w * CP_CASCADE( 1 ); left -= w; } }
    #endif
    #if NUM_DIR_LIGHT_SHADOWS > 2
      if ( left > 0.0 ) { w = left * cpCover( vDirectionalShadowCoord[ 2 ] ); if ( w > 0.0 ) { sh += w * CP_CASCADE( 2 ); left -= w; } }
    #endif
    return sh + left;
  }
#endif`;
  // Headlights of the nearest cars. Shaped beams with a cut-off, not spot lights: no shadow maps, no recompiling at dusk, free by day
  C.lights_pars_begin += `
uniform vec4 cpHeadP[ ${HEADS} ]; uniform vec4 cpHeadD[ ${HEADS} ];
vec3 cpBeam( vec3 p, vec3 f, float up ) { // p from the lamp, f forward: light at that point
  vec3 r = normalize( vec3( - f.z, 0.0, f.x ) ), u = cross( r, f ); float x = dot( p, f ), d = length( p ); if ( x < 0.05 ) return vec3( 0.0 );
  float az = atan( dot( p, r ), x ), el = dot( p, u ) / max( x, 0.3 ), wide = exp( - az * az * 5.2 ) * 0.42 + exp( - az * az * 34.0 ) * 0.95, cut = smoothstep( 0.014, -0.012, el - 0.012 * smoothstep( -0.02, 0.12, az ) ) + 0.035 * exp( - el * el * 14.0 );
  float fall = ( d / 12.0 ) / ( 1.0 + d * d / 200.0 ); return vec3( 1.0, 0.95, 0.87 ) * wide * cut * fall * mix( 0.13, 1.0, up ); }`;
  const src = C.lights_fragment_begin, a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  if (a < 0 || b < 0) throw new Error('three.js changed its light loop: update patchShaders()');
  C.lights_fragment_begin = src.slice(0, a) + `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  DirectionalLight directionalLight;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    directionalLight = directionalLights[ 0 ]; getDirectionalLightInfo( directionalLight, directLight );
    if ( receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) directLight.color *= cpSunShadow();
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    #define CP_FIRST_DIR NUM_DIR_LIGHT_SHADOWS
  #else
    #define CP_FIRST_DIR 0
  #endif
  if ( cpHeadP[ 0 ].w > 0.0 ) {
    vec3 cpW = cameraPosition + geometryPosition * mat3( viewMatrix ), cpNw = geometryNormal * mat3( viewMatrix );
    for ( int i = 0; i < ${HEADS}; i ++ ) { if ( cpHeadP[ i ].w <= 0.0 ) break; vec3 p = cpW - cpHeadP[ i ].xyz; if ( dot( p, p ) > 25000.0 ) continue;
      directLight.color = cpBeam( p, cpHeadD[ i ].xyz, abs( cpNw.y ) ) * cpHeadP[ i ].w; if ( directLight.color.r < 1e-3 ) continue;
      directLight.direction = normalize( mat3( viewMatrix ) * ( vec3( 0.0, 2.6, 0.0 ) - p ) ); directLight.visible = true; RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); }
  }
  #if NUM_DIR_LIGHTS > CP_FIRST_DIR
  for ( int i = CP_FIRST_DIR; i < NUM_DIR_LIGHTS; i ++ ) {
    directionalLight = directionalLights[ i ]; getDirectionalLightInfo( directionalLight, directLight );
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
  #endif
#endif
` + src.slice(b);
}

// ───────────────────────────── Sun, shadows, exposure
export class Lighting {
  readonly group = new THREE.Group();
  readonly atmosphere = new Atmosphere(1);
  readonly lut: THREE.DataTexture; private readonly lutF = new Float32Array(LUT_W * LUT_H * 3); private readonly lutH: Uint16Array;
  state!: SkyState;
  /** Direction to the sun or moon, whichever lights the scene. */
  readonly dir = new THREE.Vector3(0, 1, 0); readonly color = new THREE.Color(1, 1, 1); intensity = 1;
  /** Current exposure, already adapted. */
  exposure = 1; private adapted = false;
  /** Rises by one whenever the sky changed enough to need a new environment map. */
  skyVersion = 0;
  private lights: THREE.DirectionalLight[] = []; private sizes: number[] = []; private frame = 0;
  private keyT = NaN; private keyC = NaN; private keyR = NaN; private envT = NaN; private envC = NaN; private envR = NaN;
  private readonly fog = new THREE.Fog(0xffffff, 10, 10000); private readonly right = new THREE.Vector3(); private readonly up = new THREE.Vector3(); private readonly at = new THREE.Vector3(); private readonly shadowDir = new THREE.Vector3(0, 1, 0);
  baseHeight = 0;

  constructor(scene: THREE.Scene) {
    patchShaders(); this.lutH = new Uint16Array(LUT_W * LUT_H * 4); this.lut = new THREE.DataTexture(this.lutH, LUT_W, LUT_H, THREE.RGBAFormat, THREE.HalfFloatType);
    this.lut.magFilter = this.lut.minFilter = THREE.LinearFilter; this.lut.wrapS = this.lut.wrapT = THREE.ClampToEdgeWrapping; this.lut.generateMipmaps = false;
    scene.fog = this.fog; scene.add(this.group); this.group.name = 'lighting';
  }
  configure(q: QualitySettings, d: QualityDetail): void {
    for (const l of this.lights) { this.group.remove(l, l.target); l.shadow.map?.dispose(); l.dispose(); } this.lights = []; this.sizes = d.cascades;
    const n = Math.max(1, d.cascades.length);
    for (let i = 0; i < n; i++) {
      const l = new THREE.DirectionalLight(0xffffff, 0); l.name = `sun${i}`;
      if (d.cascades.length) {
        const r = d.cascades[i], c = l.shadow.camera, texel = (2 * r) / d.shadowSize; l.castShadow = true; l.shadow.mapSize.set(d.shadowSize, d.shadowSize);
        c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 700; c.updateProjectionMatrix();
        l.shadow.normalBias = texel * 1.6; l.shadow.bias = -0.00006 - texel * 0.00035; l.shadow.radius = Math.min(3.2, Math.max(1.1, 0.045 / texel)); if (i === 0 && d.cascades.length > 1) { c.layers.enable(0); c.layers.enable(10); c.layers.enable(SHADOW_ONLY); } /* bit 10 only makes three use this camera's layers: see FAR_CASTERS */ l.shadow.autoUpdate = false; l.shadow.needsUpdate = true;
      }
      this.lights.push(l); this.group.add(l, l.target);
    }
    this.frame = 0;
  }
  /** Recomputes the sky when time or weather moved. Returns true when the table changed. */
  updateSky(env: Environment, dt: number): boolean {
    let changed = false;
    if (!this.state || Math.abs(env.timeOfDay - this.keyT) > 0.004 || Math.abs(env.cloud - this.keyC) > 0.004 || Math.abs(env.rain - this.keyR) > 0.004) {
      changed = true; this.keyT = env.timeOfDay; this.keyC = env.cloud; this.keyR = env.rain;
      this.state = computeSky(this.atmosphere, env.timeOfDay, env.cloud, env.rain, this.lutF); const F = this.lutF, H = this.lutH, half = THREE.DataUtils.toHalfFloat;
      for (let i = 0, k = 0; i < F.length; i += 3, k += 4) { H[k] = half(F[i]); H[k + 1] = half(F[i + 1]); H[k + 2] = half(F[i + 2]); H[k + 3] = 15360; } this.lut.needsUpdate = true;
      const s = this.state, L = s.light, m = Math.max(L.r, L.g, L.b, 1e-6); this.dir.set(L.x, L.y, L.z).normalize(); this.color.setRGB(L.r / m, L.g / m, L.b / m); this.intensity = m < 1e-5 ? 0 : m;
      const F0 = fogUniforms, put = (o: V4, c: number[], w: number) => { o.x = c[0]; o.y = c[1]; o.z = c[2]; o.w = w; };
      put(F0.cpFogSun.value, s.fog[0], s.fogDensity); put(F0.cpFogSide.value, s.fog[1], lerp(1 / 260, 1 / 900, env.rain)); put(F0.cpFogAnti.value, s.fog[2], this.baseHeight);
      F0.cpFogDir.value.x = s.sun.x; F0.cpFogDir.value.y = s.sun.y; F0.cpFogDir.value.z = s.sun.z; F0.cpFogDir.value.w = 1;
      this.fog.color.setRGB(s.fog[1][0], s.fog[1][1], s.fog[1][2]); this.fog.far = 1.6 / s.fogDensity;
      const low = this.state.sun.elevation < 0.35; // near the horizon the colours change fast
      if (!(Math.abs(env.timeOfDay - this.envT) < (low ? 0.05 : 0.2)) || !(Math.abs(env.cloud - this.envC) < 0.06) || !(Math.abs(env.rain - this.envR) < 0.08)) { this.envT = env.timeOfDay; this.envC = env.cloud; this.envR = env.rain; this.skyVersion++; }
    }
    const goal = this.state.exposure; this.exposure = this.adapted ? goal + (this.exposure - goal) * Math.exp(-dt / 0.9) : goal; this.adapted = true;
    return changed;
  }
  /** Places the cascades round the camera. Far ones are redrawn less often: nothing out there moves a texel in a frame or two. */
  updateShadows(camera: THREE.Camera, focus: THREE.Vector3 | null): void {
    const f = this.frame++, moved = this.shadowDir.dot(this.dir) < 0.999998; if (moved) this.shadowDir.copy(this.dir);
    camera.getWorldDirection(this.at); const fx = this.at.x, fz = this.at.z, fl = Math.hypot(fx, fz) || 1, cx = camera.matrixWorld.elements[12], cy = camera.matrixWorld.elements[13], cz = camera.matrixWorld.elements[14];
    this.right.set(0, 1, 0).cross(this.dir); if (this.right.lengthSq() < 1e-4) this.right.set(1, 0, 0); this.right.normalize(); this.up.copy(this.dir).cross(this.right).normalize();
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i]; l.color.copy(this.color); l.intensity = i === 0 ? this.intensity : 0;
      if (!l.castShadow) { l.position.copy(this.dir).multiplyScalar(400).add(this.at.set(cx, cy, cz)); l.target.position.set(cx, cy, cz); l.updateMatrixWorld(); l.target.updateMatrixWorld(); continue; }
      const every = i === 0 ? 1 : i === 1 ? 2 : 6; if (!moved && f > 2 && (f + i) % every !== 0) continue;
      const r = this.sizes[i], ahead = r * (i === 0 ? 0.55 : 0.7), tx = this.at.set(cx + (fx / fl) * ahead, 0, cz + (fz / fl) * ahead);
      if (i === 0 && focus && Math.hypot(focus.x - cx, focus.z - cz) < r * 1.6) { tx.x = focus.x + (fx / fl) * r * 0.3; tx.z = focus.z + (fz / fl) * r * 0.3; }
      tx.y = Math.min(cy, focus && i < 2 ? focus.y : cy);
      // Snap to whole texels in the light's own plane, so edges stand still while the camera moves
      const texel = (2 * r) / l.shadow.mapSize.x, u = tx.dot(this.right), v = tx.dot(this.up), du = Math.round(u / texel) * texel - u, dv = Math.round(v / texel) * texel - v; tx.addScaledVector(this.right, du).addScaledVector(this.up, dv);
      l.target.position.copy(tx); l.position.copy(this.dir).multiplyScalar(420).add(tx); l.updateMatrixWorld(); l.target.updateMatrixWorld(); l.shadow.needsUpdate = true; if (i === 0 && this.lights.length > 1) this.sortCasters(tx, r);
    }
  }
  /** Instanced plants whose place in the picture is decided per instance, so three cannot leave them out by itself. Set by the renderer. */
  casters: THREE.Mesh[] = [];
  /** Trees cost most of a shadow pass and rarely reach the few metres round the car: asks each kind whether any of its shadows can. */
  private sortCasters(c: THREE.Vector3, r: number): void {
    const R = this.right, U = this.up, D = this.dir, reach = r + 7, tall = 30 * U.y;
    for (const m of this.casters) {
      const g = m.geometry as THREE.InstancedBufferGeometry, A = g.attributes.iA?.array as Float32Array | undefined; let hit = !A; if (A && m.visible) for (let k = 0, n = g.instanceCount * 4; k < n; k += 4) { const x = A[k] - c.x, y = A[k + 1] - c.y, z = A[k + 2] - c.z, u = x * R.x + y * R.y + z * R.z; if (u > reach || u < -reach || x * D.x + y * D.y + z * D.z + 30 * D.y * A[k + 3] < -reach) continue; const v = x * U.x + y * U.y + z * U.z; if (v < reach && v > -reach - tall * A[k + 3]) { hit = true; break; } }
      m.layers.set(hit ? 0 : FAR_CASTERS);
    }
  }
  /** Forces every shadow map to redraw (after a camera cut). */
  cut(): void { this.frame = 0; }
  snapExposure(): void { this.adapted = false; }
  dispose(): void { for (const l of this.lights) { l.shadow.map?.dispose(); l.dispose(); } this.lut.dispose(); this.group.removeFromParent(); }
}
