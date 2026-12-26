import * as THREE from 'three';
import { fogUniforms, type Lighting } from './lighting';
import type { Uniforms } from './materials';
import type { Environment } from '../core/types';

const VERT = /* glsl */`
varying vec3 vRay;
void main() { vec4 v = inverse( projectionMatrix ) * vec4( position.xy, 1.0, 1.0 ); vRay = ( v.xyz / v.w ) * mat3( viewMatrix ); gl_Position = vec4( position.xy, 0.9999999, 1.0 ); }`;
const FRAG = /* glsl */`
varying vec3 vRay;
uniform sampler2D tLut, tNoise; uniform vec3 uSun, uMoon, uLid, uSunCol, uGroundCol; uniform vec4 uCloud, uMisc; // uCloud: cover, overcast, wind x, wind z (metres moved). uMisc: night, steps, environment pass, time
uniform vec4 cpFogSun, cpFogSide, cpFogAnti; uniform float uRain, uRidge;
#define PI_ 3.14159265
float hash( vec3 p ) { p = fract( p * vec3( 443.897, 441.423, 437.195 ) ); p += dot( p, p.yzx + 19.19 ); return fract( ( p.x + p.y ) * p.z ); }
vec3 horizon( vec3 d ) { vec2 h = normalize( d.xz + 1e-5 ), s = normalize( uSun.xz + 1e-5 ); float c = dot( h, s ); return c > 0.0 ? mix( cpFogSide.rgb, cpFogSun.rgb, c * c * ( 0.35 + 0.65 * c * c ) ) : mix( cpFogSide.rgb, cpFogAnti.rgb, c * c ); }
vec3 clear_( vec3 d ) { float el = asin( clamp( d.y, 0.0, 1.0 ) ), az = acos( clamp( dot( normalize( d.xz + 1e-6 ), normalize( uSun.xz + 1e-6 ) ), -1.0, 1.0 ) ); vec2 uv = vec2( sqrt( az / PI_ ), sqrt( el / ( PI_ * 0.5 ) ) ); return texture2D( tLut, ( uv * vec2( 31.0, 47.0 ) + 0.5 ) / vec2( 32.0, 48.0 ) ).rgb; }
float shell( float y, float h ) { const float R = 6.0e4; float b = R * y; return sqrt( b * b + 2.0 * R * h + h * h ) - b; } // distance to a gently curved cloud deck
// Cloud amount at a point of the deck; q = 0 base .. 1 top
float dens( vec2 p, float q, float cover, bool fine ) {
  float n = texture2D( tNoise, p / 11000.0 ).r * 0.62 + texture2D( tNoise, p.yx / 4700.0 + 0.3 ).b * 0.5; float thr = mix( 0.80, 0.30, cover ); float d = n - thr - 0.30 * q * q - 0.10 * ( 1.0 - smoothstep( 0.0, 0.12, q ) );
  if ( fine && d > -0.10 ) d -= ( 0.62 - texture2D( tNoise, ( p + q * 420.0 ) / 1350.0 ).b ) * 0.20 + ( 0.5 - texture2D( tNoise, ( p.yx - q * 300.0 ) / 430.0 ).a ) * 0.05;
  return smoothstep( 0.0, 0.30, d ); }
void main() {
  vec3 d = normalize( vRay ); float night = uMisc.x, env = uMisc.z; vec3 up = vec3( d.x, max( d.y, 0.0 ), d.z ); up = normalize( up );
  vec3 hz = horizon( d ), col = clear_( up ); float el = d.y, mu = dot( d, uSun ), over = uCloud.y;
  col = mix( hz, col, smoothstep( -0.01, 0.075, el ) );
  // Aureole and disc
  float haze = exp( - max( el, 0.0 ) * 3.0 ), g = pow( max( mu, 0.0 ), 900.0 ) * 0.5 + pow( max( mu, 0.0 ), 90.0 ) * 0.07 + pow( max( mu, 0.0 ), 12.0 ) * 0.012; vec3 glow = uSunCol * g * ( 0.6 + haze );
  float disc = smoothstep( 0.999965, 0.99998, mu ) * step( env, 0.5 ); vec3 sunLight = glow + uSunCol * disc * 45.0;
  // Stars and moon
  if ( night > 0.01 && el > 0.0 && env < 0.5 ) {
    vec3 s = d * 190.0, i = floor( s ); float h = hash( i ); if ( h > 0.985 ) { vec3 o = vec3( hash( i + 3.1 ), hash( i + 7.7 ), hash( i + 11.3 ) ) * 0.6 + 0.2; float r = length( s - i - o ), m = pow( fract( h * 317.0 ), 6.0 ), w = max( 0.09, 0.7 * length( fwidth( s ) ) ); vec3 tint = mix( vec3( 1.0, 0.8, 0.62 ), vec3( 0.7, 0.82, 1.0 ), fract( h * 911.0 ) ); col += tint * ( 0.02 + 0.45 * m ) * exp( - r * r / ( w * w ) ) * ( 0.8 + 0.2 * sin( uMisc.w * 5.0 + h * 900.0 ) ) * night * smoothstep( 0.0, 0.25, el ) * min( 1.0, 0.02 / ( w * w ) ); }
    float mw = texture2D( tNoise, d.xy * 0.6 + d.z * 0.35 ).r, bandm = exp( - pow( dot( d, normalize( vec3( 0.55, 0.45, -0.7 ) ) ) * 3.6, 2.0 ) ); col += vec3( 0.016, 0.017, 0.022 ) * bandm * smoothstep( 0.35, 0.75, mw ) * night * smoothstep( 0.05, 0.4, el );
  }
  float mm = dot( d, uMoon ), mr = 0.0105; if ( night > 0.01 ) { col += vec3( 0.55, 0.68, 0.9 ) * ( pow( max( mm, 0.0 ), 260.0 ) * 0.045 + pow( max( mm, 0.0 ), 2600.0 ) * 0.09 ) * night; if ( env < 0.5 && mm > 0.9998 ) { vec3 x = normalize( cross( uMoon, vec3( 0.0, 1.0, 0.0 ) ) ), y = cross( x, uMoon ); vec2 q = vec2( dot( d, x ), dot( d, y ) ) / mr; float r = length( q ), a = 1.0 - smoothstep( 1.0 - fwidth( r ) * 1.5, 1.0, r ), z = sqrt( max( 0.0, 1.0 - r * r ) ), lit = smoothstep( -0.05, 0.35, dot( vec3( q, z ), normalize( vec3( 0.55, 0.25, 0.8 ) ) ) ); float sea = texture2D( tNoise, q * 0.16 + 0.2 ).r * 0.7 + texture2D( tNoise, q * 0.4 ).b * 0.3; col = mix( col, vec3( 0.95, 0.93, 0.88 ) * ( 0.35 + 0.95 * smoothstep( 0.35, 0.65, sea ) ) * lit * 0.8 + col * 0.5, a ); } }
  float cover = uCloud.x, T = 1.0; vec3 C = vec3( 0.0 ); vec3 L = uSunCol; vec2 wind = uCloud.zw; vec3 amb = mix( mix( clear_( vec3( 0.0, 1.0, 0.0 ) ), cpFogSide.rgb, 0.35 ) * 1.15, uLid, max( over, 0.15 ) );
  if ( el > 0.004 ) {
    // High ice: long combed streaks
    float t = shell( el, 7600.0 ); vec2 p = d.xz * t + wind * 1.6; float a = texture2D( tNoise, vec2( p.x * 0.35 + p.y * 0.12, p.y * 1.5 - p.x * 0.4 ) / 19000.0 ).r, b = texture2D( tNoise, p / 43000.0 ).g, ci = smoothstep( 0.52, 0.85, a * 0.55 + b * 0.62 ) * smoothstep( 0.02, 0.3, cover + 0.12 ) * 0.5 * ( 1.0 - over ); float av = exp( - t / 60000.0 );
    vec3 cc = L * ( 0.10 + 0.25 * pow( max( mu, 0.0 ), 8.0 ) ) + amb * 0.75; col = mix( col, mix( hz, cc, av ), ci );
    sunLight *= 1.0 - 0.6 * ci;
    // The main deck
    float steps = uMisc.y, h0 = 1250.0, H = 780.0; vec3 lid = uLid;
    if ( cover > 0.02 && over < 0.995 ) {
      float t0 = shell( el, h0 ), fade = exp( - t0 / 26000.0 ), phase = 0.55 + 0.9 * pow( max( mu, 0.0 ), 6.0 ) + 2.2 * pow( max( mu, 0.0 ), 60.0 );
      if ( steps < 1.0 ) { vec2 q = d.xz * t0 + wind; float n = dens( q, 0.25, cover, true ), s = dens( q + uSun.xz * 420.0, 0.35, cover, false ); T = 1.0 - n * 0.92; C = ( L * 0.24 * phase * exp( - 2.2 * s - n ) + amb * ( 1.05 - 0.4 * n ) ) * ( 1.0 - T ); }
      else { H = min( H, 210.0 * min( steps, 10.0 ) * max( el, 0.02 ) ); float t1 = shell( el, h0 + H ), dt = ( t1 - t0 ) / steps, j = texture2D( tNoise, ( d.xz * t0 + wind ) / 1900.0 ).a, dl = min( dt, 900.0 ) / 780.0; j = clamp( 0.5 + ( j - 0.5 ) * 1.6, 0.0, 1.0 ); dl = max( dl, 0.35 / steps );
        for ( int i = 0; i < 24; i ++ ) { if ( float( i ) >= steps || T < 0.03 ) break; float q = ( float( i ) + j ) / steps; vec2 x = d.xz * mix( t0, t1, q ) + wind; float n = dens( x, q, cover, true ); if ( n <= 0.0 ) continue;
          vec2 sx = uSun.xz / max( uSun.y, 0.22 ); float s = dens( x + sx * 130.0, q + 0.17, cover, false ) + 1.6 * dens( x + sx * 380.0, min( 1.0, q + 0.48 ), cover, false ); float e = exp( - n * dl * 7.0 ), powder = 1.0 - 0.55 * exp( - n * 5.0 );
          vec3 li = L * 0.30 * phase * ( exp( - 2.6 * s ) * 0.85 + 0.15 * exp( - 0.6 * s ) ) * powder + amb * ( 0.62 + 0.62 * q ); C += T * ( 1.0 - e ) * li; T *= e; } }
      col = mix( col, hz, 0.0 ); C = mix( hz * ( 1.0 - T ), C, fade );
    }
    // Closed lid when overcast, with slow, heavy relief
    if ( over > 0.0 ) { float t2 = shell( el, 900.0 ); vec2 q = d.xz * t2 + wind * 0.8; float n = texture2D( tNoise, q / 9000.0 ).r * 0.6 + texture2D( tNoise, q / 3100.0 ).b * 0.4 + ( texture2D( tNoise, q / 1200.0 ).r - 0.5 ) * 0.22; vec3 c = lid * ( 0.62 + 0.62 * el ) * ( 0.62 + 0.80 * n ) + L * 0.9 * pow( max( mu, 0.0 ), 5.0 ); c = mix( hz, c, exp( - t2 / 14000.0 ) ); C = mix( C, c, over ); T = mix( T, 0.0, over ); }
  }
  col = ( col + sunLight ) * T + C;
  if ( env > 0.5 ) { // what the car's paint sees below and along the horizon: land, not void
    float land = smoothstep( 0.0, -0.02, el ), n = texture2D( tNoise, vec2( atan( d.z, d.x ) * 0.8, 0.3 ) ).r, ridge = uRidge * ( 0.45 + 1.1 * n ); col = mix( col, uGroundCol * mix( 0.55, 1.0, land ), max( land, 1.0 - smoothstep( ridge - 0.02, ridge + 0.015, el ) ) );
  } else col = mix( hz, col, smoothstep( -0.015, 0.004, el ) );
  gl_FragColor = vec4( max( col, 0.0 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The dome, and the environment map made from it. One full-screen triangle drawn behind everything. */
export class Sky {
  readonly mesh: THREE.Mesh; readonly material: THREE.ShaderMaterial; readonly irradiance = new THREE.Color();
  private pm: THREE.PMREMGenerator; private env: THREE.WebGLRenderTarget | null = null; private readonly envScene = new THREE.Scene(); private readonly envMesh: THREE.Mesh; private version = -1; private windX = 0; private windZ = 0; private lastT = NaN;
  private readonly light: Lighting; private readonly renderer: THREE.WebGLRenderer;
  /** Stands in for the environment map on devices that cannot draw into float textures. */
  private hemi: THREE.HemisphereLight | null = null;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, light: Lighting, noise: THREE.Texture, shared: Uniforms, float = true) {
    if (!float) { this.hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 1); scene.add(this.hemi); } this.light = light; this.renderer = renderer; this.pm = new THREE.PMREMGenerator(renderer);
    const u: Uniforms = { tLut: { value: light.lut }, tNoise: { value: noise }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, 1, 0) }, uLid: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Vector3() }, uGroundCol: { value: new THREE.Vector3() }, uCloud: { value: new THREE.Vector4() }, uMisc: { value: new THREE.Vector4() }, uRain: shared.uRain, uRidge: { value: 0.08 }, cpFogSun: fogUniforms.cpFogSun, cpFogSide: fogUniforms.cpFogSide, cpFogAnti: fogUniforms.cpFogAnti };
    this.material = new THREE.ShaderMaterial({ name: 'cp-sky', vertexShader: VERT, fragmentShader: FRAG, uniforms: u, depthWrite: false, depthTest: true, fog: false }); this.material.userData.keep = true;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1000; this.mesh.name = 'sky'; this.mesh.matrixAutoUpdate = false; scene.add(this.mesh);
    this.envMesh = new THREE.Mesh(g, this.material); this.envMesh.frustumCulled = false; this.envScene.add(this.envMesh);
  }
  /** Ground colour the environment map shows below the horizon (linear). */
  groundTint = new THREE.Color(0.12, 0.13, 0.1);
  /** Height of the tree line or skyline in that map, as sine of its elevation. */
  set skyline(v: number) { this.material.uniforms.uRidge.value = v; this.version = -1; }
  update(env: Environment, time: number, cloudSteps: number, scene: THREE.Scene, envSize: number): boolean {
    const s = this.light.state, u = this.material.uniforms, dt = Number.isNaN(this.lastT) ? 0 : Math.max(-1, Math.min(1, time - this.lastT)); this.lastT = time;
    if (Number.isNaN(this.windX) || dt === 0) { this.windX = env.windX * 9 * time; this.windZ = env.windZ * 9 * time; } else { this.windX += env.windX * 9 * dt; this.windZ += env.windZ * 9 * dt; }
    u.uSun.value.set(s.sun.x, s.sun.y, s.sun.z); u.uMoon.value.set(s.moon.x, s.moon.y, s.moon.z); u.uLid.value.set(...s.lid); const L = s.light; if (L.isMoon) u.uSunCol.value.set(0, 0, 0); else u.uSunCol.value.set(L.r, L.g, L.b);
    if (L.isMoon) u.uSunCol.value.set(L.r * 0.25, L.g * 0.25, L.b * 0.25); u.uCloud.value.set(env.cloud, s.overcast, this.windX, this.windZ);
    const zen = [0, 1, 2].map(q => s.lid[q] * s.overcast + (1 - s.overcast) * (s.fog[1][q] * 0.45 + s.fog[2][q] * 0.12)); this.irradiance.setRGB(zen[0] * Math.PI, zen[1] * Math.PI, zen[2] * Math.PI);
    u.uMisc.value.set(s.night, cloudSteps, 0, time);
    if (this.version === this.light.skyVersion && (this.env || this.hemi)) return false; this.version = this.light.skyVersion;
    // Light bounced off the land: what sun and sky put on it, times its colour
    const up = Math.max(0, L.y), e = (c: number, i: number) => (c * up + zen[i] * Math.PI * 0.8) / Math.PI; u.uGroundCol.value.set(e(L.r, 0) * this.groundTint.r, e(L.g, 1) * this.groundTint.g, e(L.b, 2) * this.groundTint.b);
    if (this.hemi) { const h = this.hemi, m = Math.max(this.irradiance.r, this.irradiance.g, this.irradiance.b, 1e-6); h.color.copy(this.irradiance).multiplyScalar(1 / m); h.groundColor.setRGB(u.uGroundCol.value.x, u.uGroundCol.value.y, u.uGroundCol.value.z).multiplyScalar(Math.PI / m); h.intensity = m; return true; }
    u.uMisc.value.set(s.night, 5, 1, time); const old = this.env, xr = this.renderer.xr.enabled, tm = this.renderer.toneMapping; this.renderer.xr.enabled = false; this.renderer.toneMapping = THREE.NoToneMapping;
    this.env = (this.pm as any).fromScene(this.envScene, 0, 0.1, 10, { size: envSize }); this.renderer.xr.enabled = xr; this.renderer.toneMapping = tm; scene.environment = this.env!.texture; old?.dispose(); u.uMisc.value.set(s.night, cloudSteps, 0, time); return true;
  }
  get envMap(): THREE.Texture | null { return this.env?.texture ?? null; }
  invalidate() { this.version = -1; }
  release() { this.env?.dispose(); this.env = null; this.pm.dispose(); }
  restore() { this.pm = new THREE.PMREMGenerator(this.renderer); this.version = -1; }
  dispose() { this.hemi?.removeFromParent(); this.env?.dispose(); this.pm.dispose(); this.mesh.geometry.dispose(); this.material.dispose(); this.mesh.removeFromParent(); }
}
