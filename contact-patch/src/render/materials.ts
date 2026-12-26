import * as THREE from 'three';
import type { ThemeId } from '../core/types';
import type { TextureSet } from './textures/bake';

/** Ground palette of each kind of place. Colours are linear-light albedos as sRGB hex. `snow` = height above the base where caps begin. */
export interface GroundTheme { grassA: number; grassB: number; dry: number; soil: number; rock: number; sand: number; gravel: number; dryness: number; base: 0 | 1 | 2; snow: number; rockSlope: number; asphalt: number; kerbA: number; kerbB: number }
export const GROUND: Record<ThemeId, GroundTheme> = {
  coast: { grassA: 0x5a6b36, grassB: 0x7a8048, dry: 0xa1935f, soil: 0x7a6547, rock: 0x8d8272, sand: 0xc9b48a, gravel: 0xb0a48e, dryness: 0.75, base: 0, snow: 1e6, rockSlope: 0.8, asphalt: 0x6f6f70, kerbA: 0xb32a22, kerbB: 0xe6e3da },
  teahills: { grassA: 0x42602c, grassB: 0x5f7c38, dry: 0x828447, soil: 0x7a4526, rock: 0x6f675a, sand: 0xb09468, gravel: 0x9c8f7d, dryness: 0.25, base: 0, snow: 1e6, rockSlope: 0.78, asphalt: 0x636465, kerbA: 0xc9921c, kerbB: 0x1f3d2c },
  desert: { grassA: 0x8c8150, grassB: 0xa08f5e, dry: 0xb79e6c, soil: 0xa9784d, rock: 0x9c6f52, sand: 0xc4a57c, gravel: 0xb39c7c, dryness: 1, base: 1, snow: 1e6, rockSlope: 0.86, asphalt: 0x7b766f, kerbA: 0xb8452a, kerbB: 0xe9e0cd },
  forest: { grassA: 0x47592f, grassB: 0x65713c, dry: 0x8b8350, soil: 0x5c4630, rock: 0x6c6a63, sand: 0xa8956f, gravel: 0xa39a8a, dryness: 0.4, base: 0, snow: 1e6, rockSlope: 0.78, asphalt: 0x666769, kerbA: 0xb3241f, kerbB: 0xe4e2dc },
  alpine: { grassA: 0x4f6b32, grassB: 0x708345, dry: 0x938b58, soil: 0x66523c, rock: 0x7b7a78, sand: 0xa89c84, gravel: 0xa5a29b, dryness: 0.3, base: 0, snow: 170, rockSlope: 0.8, asphalt: 0x6a6b6e, kerbA: 0x1e4e94, kerbB: 0xe8e8e6 },
  city: { grassA: 0x4f6d30, grassB: 0x6b8140, dry: 0x8f8a55, soil: 0x6b5b48, rock: 0x77746e, sand: 0xb5a788, gravel: 0x9b968c, dryness: 0.4, base: 2, snow: 1e6, rockSlope: 0.7, asphalt: 0x606163, kerbA: 0xb3241f, kerbB: 0xe4e2dc },
};
const lin = (hex: number) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
export type Uniforms = Record<string, { value: any }>;

/** Adds code to a standard material without losing any of three's lighting, fog or shadows. */
export function extend(m: THREE.MeshStandardMaterial, key: string, uniforms: Uniforms, o: { vPars?: string; vMain?: string; pars: string; colour?: string; rough?: string; normal?: string; beforeLight?: string; emissive?: string; spec?: string }): void {
  m.customProgramCacheKey = () => key + JSON.stringify(m.defines ?? {});
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms); const put = (a: string, b: string) => { s.fragmentShader = s.fragmentShader.replace(`#include <${a}>`, b); };
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${o.vPars ?? ''}`).replace('#include <fog_vertex>', `#include <fog_vertex>\n${o.vMain ?? ''}`);
    put('common', `#include <common>\n${o.pars}`); if (o.colour) put('map_fragment', o.colour); if (o.rough) put('roughnessmap_fragment', `#include <roughnessmap_fragment>\n${o.rough}`);
    if (o.normal) put('normal_fragment_maps', `#include <normal_fragment_maps>\n${o.normal}`); if (o.beforeLight) put('lights_fragment_end', `${o.beforeLight}\n#include <lights_fragment_end>`); if (o.emissive) put('emissivemap_fragment', o.emissive); if (o.spec) put('lights_physical_fragment', `#include <lights_physical_fragment>\n{ float cpK = ${o.spec}; material.specularColor *= cpK; material.specularColorBlended *= cpK; material.specularF90 *= cpK; }`);
  };
}
const SHARED = /* glsl */`
uniform float uTime, uWetness, uRain; uniform sampler2D tNoise;
vec3 cpWorldN( vec3 viewN ) { return normalize( viewN * mat3( viewMatrix ) ); }
vec3 cpViewN( vec3 worldN ) { return normalize( mat3( viewMatrix ) * worldN ); }
float cpHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
`;
/**
 * Screen-space reflections of the previous frame on wet ground. Off when uSsr.x = 0. Free of noise on purpose: there is no later pass that could
 * smooth it, so a ray that misses must do so together with its neighbours. A ray that meets nothing takes what lies far away in its direction
 * (sky, tree line, stands), which is what fills most of a wet road; only then does the caller's environment map have to do.
 */
export const SSR_GLSL = /* glsl */`
uniform vec4 uSsr; uniform sampler2D tPrev; uniform mat4 uPrevVP; uniform vec2 uPrevP; // uSsr: strength, steps
vec3 cpPrev( vec2 uv, float rough ) { vec2 s = uPrevP * ( 0.8 + 11.0 * rough ); return min( texture2D( tPrev, uv ).rgb * 0.4 + ( texture2D( tPrev, uv + vec2( 0.0, s.y ) ).rgb + texture2D( tPrev, uv - vec2( 0.0, s.y ) ).rgb + texture2D( tPrev, uv + vec2( s.x, 0.0 ) ).rgb ) * 0.2, vec3( 12.0 ) ); }
float cpRim( vec2 uv ) { vec2 e = abs( uv * 2.0 - 1.0 ); return ( 1.0 - smoothstep( 0.82, 1.0, e.x ) ) * ( 1.0 - smoothstep( 0.86, 1.0, e.y ) ); }
vec4 cpSsr( vec3 wp, vec3 dir, float rough ) {
  if ( uSsr.x <= 0.0 ) return vec4( 0.0 );
  int N = int( uSsr.y ); float t = 0.35, prev = 0.0, grow = pow( 90.0 / 0.35, 1.0 / float( N ) );
  for ( int i = 0; i < 32; i ++ ) { if ( i >= N ) break;
    vec4 c = uPrevVP * vec4( wp + dir * t, 1.0 ); if ( c.w <= 0.05 ) break; vec2 uv = c.xy / c.w * 0.5 + 0.5; if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) break;
    float z = c.w, d = abs( texture2D( tPrev, uv ).a ), gap = z - d; // clip w is the distance along the view
    if ( gap > 0.02 * t && gap < max( 0.6, ( t - prev ) * 1.3 ) ) { // passed behind something: find where
      float a = prev, b = t; for ( int k = 0; k < 6; k ++ ) { float m = ( a + b ) * 0.5; vec4 e = uPrevVP * vec4( wp + dir * m, 1.0 ); if ( e.w > abs( texture2D( tPrev, e.xy / e.w * 0.5 + 0.5 ).a ) ) b = m; else a = m; }
      vec4 h = uPrevVP * vec4( wp + dir * b, 1.0 ); uv = h.xy / h.w * 0.5 + 0.5; if ( abs( h.w - abs( texture2D( tPrev, uv ).a ) ) < 0.25 + 0.03 * h.w ) return vec4( cpPrev( uv, rough ), cpRim( uv ) * uSsr.x ); }
    prev = t; t *= grow; }
  vec4 f = uPrevVP * vec4( dir, 0.0 ); if ( f.w <= 0.01 ) return vec4( 0.0 ); vec2 uv = f.xy / f.w * 0.5 + 0.5; if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) return vec4( 0.0 );
  return vec4( cpPrev( uv, rough ), cpRim( uv ) * uSsr.x * smoothstep( 40.0, 80.0, abs( texture2D( tPrev, uv ).a ) ) );
}
`;
export interface MaterialSet { hard: THREE.MeshStandardMaterial; ground: THREE.MeshStandardMaterial; barrier: THREE.MeshStandardMaterial; fence: THREE.MeshStandardMaterial; uniforms: Uniforms; dispose(): void }

export function createMaterials(theme: ThemeId, tex: TextureSet, shared: Uniforms): MaterialSet {
  const g = GROUND[theme], c = (h: number) => ({ value: lin(h) });
  const U: Uniforms = {
    ...shared, tNoise: { value: tex.noise }, tAsphalt: { value: tex.asphalt }, tGround: { value: tex.ground }, tGroundN: { value: tex.groundN },
    cAsphalt: c(g.asphalt), cKerbA: c(g.kerbA), cKerbB: c(g.kerbB), cGrassA: c(g.grassA), cGrassB: c(g.grassB), cDry: c(g.dry), cSoil: c(g.soil), cRock: c(g.rock), cSand: c(g.sand), cGravel: c(g.gravel),
    uTheme: { value: new THREE.Vector4(g.dryness, g.base, g.snow, g.rockSlope) }, uRubber: { value: 0.6 },
    uGrid: { value: new THREE.Vector4(0, 0, 0, 0) }, uLen: { value: 1 }, uPitA: { value: new THREE.Vector4(-1, 0, 0, 0) }, uPitB: { value: new THREE.Vector4(0, 14, 0, 3) },
  };
  // ── Everything paved: road, kerbs, tarmac runoff and pit lane
  const hard = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }); hard.name = 'cp-hard';
  extend(hard, 'cp-hard', U, {
    vPars: 'attribute vec4 aA, aB; attribute vec2 aC; varying vec4 vA, vB; varying vec2 vC; varying vec3 vW;',
    vMain: 'vA = aA; vB = aB; vC = aC; vW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    pars: SHARED + SSR_GLSL + /* glsl */`
varying vec4 vA, vB; varying vec2 vC; varying vec3 vW;
uniform sampler2D tAsphalt; uniform vec3 cAsphalt, cKerbA, cKerbB, cSoil; uniform float uRubber, uLen; uniform vec4 uGrid, uPitA, uPitB;
float gRough = 0.9, gPud = 0.0, gWet = 0.0; vec3 gN = vec3( 0.0, 1.0, 0.0 ), gFlat = vec3( 0.0, 1.0, 0.0 );
// A painted band of half-width w about d = 0, antialiased, never thinner than the eye can hold
float band( float d, float w ) { float f = max( fwidth( d ), 1e-4 ); return clamp( ( w - abs( d ) ) / f + 0.5, 0.0, 1.0 ) * min( 1.0, ( 2.0 * w + f * 0.4 ) / f ); }
float inside( float d ) { return clamp( d / max( fwidth( d ), 1e-4 ) + 0.5, 0.0, 1.0 ); }
`,
    colour: /* glsl */`
{
  float s = vA.x, lat = vA.y, dL = lat + vA.z, dR = vA.w - lat, edge = min( dL, dR ); int kind = int( vB.x + 0.5 );
  vec2 p = vW.xz; float dist = length( vViewPosition ), nearF = 1.0 - smoothstep( 25.0, 90.0, dist );
  vec4 n1 = texture2D( tNoise, p / 61.0 ), n2 = texture2D( tNoise, vec2( p.x * 0.83 + p.y * 0.55, p.y * 0.83 - p.x * 0.55 ) / 13.7 );
  // Two copies of the tile at unrelated angles and sizes, traded by noise: no repeat to see
  #ifdef CP_LEAN
  vec4 a = texture2D( tAsphalt, p / 2.4 ); vec2 an = a.rg - 0.5; // one copy on the two lowest presets
  #else
  vec2 q = vec2( p.x * 0.6 - p.y * 0.8, p.x * 0.8 + p.y * 0.6 ); vec4 a1 = texture2D( tAsphalt, p / 2.4 ), a2 = texture2D( tAsphalt, q / 3.1 + 0.37 ); float mx = smoothstep( 0.42, 0.58, n2.g + ( a1.b - a2.b ) * 0.3 ); vec4 a = mix( a1, a2, mx );
  vec2 an = mix( a1.rg - 0.5, vec2( a2.r - 0.5, a2.g - 0.5 ) * mat2( 0.6, -0.8, 0.8, 0.6 ), mx );
  #endif
  vec3 col; float rough = 0.93, bump = 1.0, paint = 0.0; vec3 Nw = cpWorldN( normalize( vNormal ) ); gFlat = Nw; vec2 extra = vec2( 0.0 );
  float macro = ( n1.r - 0.5 ) * 0.34 + ( n2.r - 0.5 ) * 0.2;
  if ( kind == 1 || kind == 4 || kind == 5 ) {
    // Kerbs: blocks of paint, worn on top, with real ripples in the light
    float q0 = vC.x, blk = s / 1.25, fw = fwidth( blk ), st = clamp( ( abs( fract( blk * 0.5 ) - 0.5 ) - 0.25 ) / max( fw * 0.5, 1e-4 ) + 0.5, 0.0, 1.0 ); st = mix( st, 0.5, smoothstep( 0.6, 1.6, fw ) );
    col = mix( cKerbA, cKerbB, st ); if ( kind == 5 && q0 > 0.45 ) col = mix( col, vec3( 0.62, 0.36, 0.02 ), inside( q0 - 0.47 ) );
    float wear = smoothstep( 0.45, 0.75, n2.a * 0.6 + n2.r * 0.35 + a.b * 0.35 + 0.18 * ( 1.0 - q0 ) ); vec3 conc = vec3( 0.2, 0.195, 0.185 ) * ( 0.7 + 0.6 * a.a ); col = mix( col, conc, wear * 0.42 );
    float scuff = smoothstep( 0.7, 0.0, q0 ) * ( 0.25 + 0.35 * vB.z ) * ( 0.5 + n2.g ); col = mix( col, vec3( 0.03 ), clamp( scuff, 0.0, 0.6 ) * uRubber ); col *= 0.9 + 0.5 * macro;
    rough = 0.62 + 0.25 * wear; bump = 0.45; paint = 1.0 - wear;
    if ( kind == 4 ) { float ph = s * 10.134, f = fwidth( ph ), k = ( 1.0 - smoothstep( 0.8, 2.6, f ) ) * smoothstep( 0.0, 0.3, q0 ) * ( 1.0 - smoothstep( 0.92, 1.0, q0 ) ); vec2 dir = normalize( dFdx( s ) * vec2( dFdx( p.x ), dFdx( p.y ) ) + dFdy( s ) * vec2( dFdy( p.x ), dFdy( p.y ) ) + 1e-6 ); extra = - dir * cos( ph ) * 0.24 * k; col *= 1.0 - 0.22 * k * ( 0.5 - 0.5 * sin( ph ) ); }
    float gap = band( fract( blk ) - 0.5, 0.008 ) * nearF; col *= 1.0 - 0.5 * gap;
  } else {
    vec3 base = cAsphalt; float age = 0.0;
    if ( kind == 2 ) { base = cAsphalt * vec3( 1.22, 1.2, 1.17 ); }
    if ( kind == 3 ) { base = cAsphalt * vec3( 1.32, 1.3, 1.26 ); }
    // Resurfaced lengths: whole panels of slightly different tar, with a sealed joint where they meet
    float pl = s / 46.0, pi_ = floor( pl ), jl = ( pl - pi_ ) * 46.0; float tone = cpHash( vec2( pi_, 7.0 ) ), lane = step( 0.0, lat - ( cpHash( vec2( pi_, 3.0 ) ) - 0.5 ) * 3.0 );
    float t2 = cpHash( vec2( pi_, 11.0 + lane ) ); base *= 0.84 + 0.26 * tone + 0.12 * t2 * step( 0.55, tone );
    col = base * ( 0.62 + 0.62 * a.a ) * ( 0.8 + 0.4 * a.b ); col = mix( col, base * 0.92, 0.35 ) * ( 1.0 + macro );
    // Paler, polished stones on the oldest panels and dust toward the edges
    col = mix( col, col * vec3( 1.16, 1.12, 1.04 ), smoothstep( 1.6, 0.2, edge ) * ( kind == 0 ? 0.8 : 0.3 ) );
    if ( kind == 0 ) {
      // Rubber: a dark, smooth groove on the line, heavier where cars brake; marbles just outside it
      float off = abs( lat - vB.y ), wob = ( n1.g - 0.5 ) * 0.9, groove = 1.0 - smoothstep( 0.7, 2.5 + 0.7 * vB.z, off + wob ); float str = uRubber * ( 0.5 + 0.36 * vB.z );
      float two = 0.8 + 0.2 * cos( clamp( ( lat - vB.y ) * 3.9, -3.14, 3.14 ) * 2.0 ); // two wheel tracks
      float streak = 0.75 + 0.5 * texture2D( tNoise, vec2( lat * 0.21, s * 0.0045 ) ).a; col *= 1.0 - groove * str * two * streak; rough -= 0.16 * groove * str * 2.0; bump *= 1.0 - 0.45 * groove * str;
      float marb = smoothstep( 2.6, 3.4, off + wob ) * ( 1.0 - smoothstep( 4.2, 6.0, off ) ) * vB.z * uRubber; float grit = step( 0.80, texture2D( tNoise, p * 1.9 ).a + 0.12 * a.b ); col = mix( col, vec3( 0.018 ), marb * grit * 0.75 * nearF ); col *= 1.0 - 0.07 * marb;
      // Seam down the middle of the paving, a sealed joint where panels meet
      float seam = band( lat + ( n2.r - 0.5 ) * 0.05 - ( vA.w - vA.z ) * 0.5, 0.014 ) * 0.4; float jt = band( jl - 0.05, 0.03 ) * step( 0.4, tone );
      float tar = max( seam, jt ); col = mix( col, vec3( 0.022, 0.022, 0.024 ), tar * 0.8 ); rough = mix( rough, 0.62, tar );
    } else {
      float jt = max( band( jl - 0.05, 0.03 ), band( fract( vC.x / 4.0 + 0.5 ) * 4.0 - 2.0, 0.015 ) ); col *= 1.0 - 0.45 * jt;
      if ( kind == 2 ) { float sk = smoothstep( 0.62, 0.8, texture2D( tNoise, vec2( lat * 0.06, s * 0.006 ) ).g ); col *= 1.0 - 0.25 * sk * uRubber; }
    }
    // ── Paint
    float w = 0.0; vec3 pc = vec3( 0.74, 0.735, 0.71 );
    if ( kind == 0 ) {
      w = max( band( dL - 0.075, 0.075 ), band( dR - 0.075, 0.075 ) );
      float back = uLen - s, near0 = min( s, back );
      if ( near0 < 4.0 ) { float sg = s < uLen * 0.5 ? s : -back; // chequered line across the road
        vec2 k = vec2( sg / 0.45, lat / 0.45 ); float ch = mod( floor( k.x ) + floor( k.y ), 2.0 ), on = inside( 0.45 - abs( sg ) ) * step( 0.12, edge ); ch = mix( ch, 0.5, smoothstep( 0.4, 1.1, max( fwidth( k.x ), fwidth( k.y ) ) ) ); pc = mix( pc, mix( vec3( 0.02 ), pc, ch ), on ); w = max( w, on ); }
      if ( uGrid.w > 0.0 && back > 2.5 && back < 2.5 + 8.0 * uGrid.w ) { // grid boxes: a bar in front of the nose and two short legs
        float k = floor( ( back - 2.5 ) / 8.0 ), gl = mod( k, 2.0 ) < 0.5 ? uGrid.x : uGrid.y, x = abs( lat - gl ), y = back - 3.3 - k * 8.0;
        w = max( w, max( band( y, 0.07 ) * inside( 1.25 - x ), band( x - 1.18, 0.07 ) * inside( y + 0.07 ) * inside( 1.1 - y ) ) ); }
    }
    if ( kind == 3 || kind == 2 ) {
      if ( kind == 3 ) { float o = vC.x, hw = uPitB.w; // o: metres outward from the lane's centre
        w = max( band( o + hw - 0.1, 0.075 ), vC.y > 0.5 ? band( o - hw, 0.06 ) : band( o - hw + 0.1, 0.075 ) );
        float a0 = mod( s - uPitA.x, uLen ), b0 = mod( s - uPitA.y, uLen ); w = max( w, max( band( min( a0, uLen - a0 ), 0.2 ), band( min( b0, uLen - b0 ), 0.2 ) ) * step( abs( o ), hw ) );
        if ( vC.y > 0.5 && o > hw ) { float bs = mod( s - uPitB.x + 0.5 * uPitB.y + uLen, uLen ), k = floor( bs / uPitB.y ); if ( k < uPitB.z ) { float x = abs( bs - ( k + 0.5 ) * uPitB.y ), y = o - hw; float hx = 3.1; w = max( w, max( band( x - hx, 0.06 ) * inside( y - 0.5 ) * inside( 3.7 - y ), max( band( y - 0.5, 0.06 ), band( y - 3.7, 0.06 ) ) * inside( hx - x ) ) ); 
          float stopm = band( bs - ( k + 0.5 ) * uPitB.y - 2.6, 0.12 ) * inside( y - 0.9 ) * inside( 3.3 - y ); if ( stopm > 0.0 ) { pc = mix( pc, vec3( 0.72, 0.4, 0.03 ), stopm ); w = max( w, stopm ); } } } }
    }
    float worn = smoothstep( 0.3, 0.62, n2.a * 0.55 + a.b * 0.75 - ( kind == 0 ? 0.12 : 0.05 ) ); float cover = w * ( 1.0 - 0.45 * worn ); col = mix( col, pc * ( 0.86 + 0.2 * a.a ), cover ); rough = mix( rough, 0.66, cover ); bump *= 1.0 - 0.6 * cover; paint = cover;
  }
  // ── Water: a film darkens and smooths, then low spots join into puddles
  float film = smoothstep( 0.02, 0.45, uWetness ), wetVar = 0.75 + 0.5 * n1.b; float dryline = kind == 0 ? ( 1.0 - smoothstep( 0.6, 2.6, abs( lat - vB.y ) ) ) * ( 1.0 - smoothstep( 0.35, 0.75, uWetness ) ) * ( 1.0 - smoothstep( 0.0, 0.2, uRain ) ) : 0.0;
  gWet = clamp( film * wetVar * ( 1.0 - 0.8 * dryline ), 0.0, 1.0 );
  float hollow = vB.w * 0.32 + ( n1.r - 0.5 ) * 0.9 + ( n2.g - 0.5 ) * 0.5 + 0.10 * smoothstep( 1.5, 0.2, edge ) - 0.05 * a.b; float lvl = mix( 0.62, 0.05, smoothstep( 0.25, 1.0, uWetness ) );
  gPud = smoothstep( lvl, lvl + 0.09, hollow ) * smoothstep( 0.22, 0.4, uWetness ) * ( 1.0 - dryline ); if ( kind == 1 || kind == 4 || kind == 5 ) gPud *= 0.15;
  col *= mix( 1.0, mix( 0.5, 0.72, paint ), gWet ); col = mix( col, col * vec3( 0.62, 0.66, 0.7 ), gPud );
  rough = mix( rough, 0.42 - 0.1 * a.b, gWet * 0.9 ); rough = mix( rough, 0.035, gPud ); bump *= mix( 1.0, 0.45, gWet ) * ( 1.0 - gPud );
  float foot = max( length( dFdx( p ) ), length( dFdy( p ) ) ); // a ring narrower than a pixel would turn single reflections black or white
  if ( uRain > 0.01 && gWet > 0.1 ) { // drops: rings that grow and die in small cells
    float amt = ( 1.0 - smoothstep( 0.02, 0.07, foot ) ) * uRain * ( 0.25 + 0.75 * gPud ); if ( amt > 0.01 ) for ( int k = 0; k < 2; k ++ ) { vec2 c = p * ( k == 0 ? 5.0 : 7.3 ) + float( k ) * 9.1, i = floor( c ); float r = cpHash( i + float( k ) ), t = fract( uTime * 1.9 + r ), e = cpHash( i + floor( uTime * 1.9 + r ) ); vec2 d = fract( c ) - 0.5 - ( vec2( e, fract( e * 17.0 ) ) - 0.5 ) * 0.4; float l = length( d ), ring = sin( ( l - t * 0.45 ) * 42.0 ) * smoothstep( 0.09, 0.0, abs( l - t * 0.45 ) ) * ( 1.0 - t ); extra += d / max( l, 1e-3 ) * ring * 0.10 * amt * ( 1.0 - smoothstep( 8.0, 30.0, dist ) ); } }
  float distFlat = 1.0 - smoothstep( 6.0, 45.0, dist ) * 0.75;
  Nw = normalize( Nw + vec3( - an.x * bump * 1.05 * distFlat + extra.x, 0.0, - an.y * bump * 1.05 * distFlat + extra.y ) );
  gN = Nw; gRough = clamp( rough, 0.03, 1.0 ); diffuseColor.rgb = max( col, vec3( 0.004 ) );
}
#include <map_fragment>`,
    spec: 'mix( 0.7, mix( 0.66, 1.0, gPud ), gWet )', rough: 'roughnessFactor = gRough;', normal: 'normal = cpViewN( gN );',
    beforeLight: /* glsl */`
#if defined( RE_IndirectSpecular )
  if ( gWet > 0.05 ) { vec3 V = normalize( vW - cameraPosition ), R = reflect( V, normalize( mix( gN, gFlat, 0.94 * ( 1.0 - gPud ) ) ) ); R.y = max( R.y, 0.012 ); vec4 r = cpSsr( vW + vec3( 0.0, 0.03, 0.0 ), normalize( R ), gRough ); radiance = mix( radiance, r.rgb, r.a * mix( 0.6, 1.0, gPud ) * gWet ); }
#endif`,
  });
  // ── Soft ground: verges, gravel traps, terrain and mountains share it, so no seam shows where the meshes meet
  const ground = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }); ground.name = 'cp-ground';
  extend(ground, 'cp-ground', U, {
    vPars: 'attribute vec4 aA, aG; varying vec4 vA, vG; varying vec3 vW;',
    vMain: 'vA = aA; vG = aG; vW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    pars: SHARED + /* glsl */`
varying vec4 vA, vG; varying vec3 vW; // vA: s, distance from the paved edge, dirt, 1 = open terrain. vG: gravel, sand, snow, grass
uniform sampler2D tGround, tGroundN; uniform vec3 cGrassA, cGrassB, cDry, cSoil, cRock, cSand, cGravel; uniform vec4 uTheme;
float gRough = 1.0; vec3 gN = vec3( 0.0, 1.0, 0.0 );
`,
    colour: /* glsl */`
{
  vec2 p = vW.xz; float dist = length( vViewPosition ); vec3 Nw = cpWorldN( normalize( vNormal ) );
  vec4 n0 = texture2D( tNoise, p / 420.0 ), n1 = texture2D( tNoise, vec2( p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6 ) / 83.0 ), n2 = texture2D( tNoise, vec2( p.x * 0.5 - p.y * 0.86, p.y * 0.5 + p.x * 0.86 ) / 17.0 );
  #ifdef CP_LEAN
  vec4 g = texture2D( tGround, p / 3.0 ), m = texture2D( tGroundN, p / 3.0 ) - 0.5;
  #else
  vec2 q = vec2( p.x * 0.6 - p.y * 0.8, p.x * 0.8 + p.y * 0.6 ); vec4 g1 = texture2D( tGround, p / 3.0 ), g2 = texture2D( tGround, q / 4.3 + 0.21 ), m1 = texture2D( tGroundN, p / 3.0 ) - 0.5, m2 = texture2D( tGroundN, q / 4.3 + 0.21 ) - 0.5;
  float mx = smoothstep( 0.4, 0.6, n2.g ); vec4 g = mix( g1, g2, mx ), m = mix( m1, vec4( m2.xy * mat2( 0.6, -0.8, 0.8, 0.6 ), m2.zw * mat2( 0.6, -0.8, 0.8, 0.6 ) ), mx );
  #endif
  float farF = smoothstep( 60.0, 400.0, dist ), wall = vA.w; float open = clamp( wall, 0.0, 1.0 );
  if ( farF > 0.0 ) { vec4 r1 = texture2D( tNoise, p / 1500.0 + vW.y / 2600.0 ), r2 = texture2D( tNoise, p.yx / 520.0 + vW.y / 900.0 ); float hill = smoothstep( 0.985, 0.88, Nw.y ) * farF * open; Nw = normalize( Nw + vec3( ( r1.r - 0.5 ) * 1.5 + ( r2.r - 0.5 ) * 0.9, 0.0, ( r1.g - 0.5 ) * 1.5 + ( r2.g - 0.5 ) * 0.9 ) * hill ); } // gullies on far slopes
  // Grass: hue drifts over tens of metres, blades show up close
  float hue = clamp( ( n0.r - 0.5 ) * 1.5 + ( n1.g - 0.5 ) * 1.1 + ( n2.r - 0.5 ) * 0.7 + 0.5, 0.0, 1.0 ); vec3 grass = mix( cGrassA, cGrassB, hue );
  float dry = smoothstep( 0.86 - 0.42 * uTheme.x, 1.12 - 0.3 * uTheme.x, n0.g * 0.55 + n1.r * 0.55 + ( n2.b - 0.3 ) * 0.3 ); grass = mix( grass, cDry, dry * 0.85 );
  grass *= 0.52 + 0.95 * g.r; float bare = smoothstep( 0.6, 0.78, n2.r * 0.5 + n1.b * 0.35 + ( 1.0 - g.r ) * 0.18 + 0.08 * uTheme.x ); vec3 soil = cSoil * ( 0.55 + 0.8 * g.g ); grass = mix( grass, soil, bare * 0.6 );
  float band_ = ( 1.0 - open ) * ( 1.0 - smoothstep( 14.0, 26.0, vA.y ) ); if ( band_ > 0.0 ) { float st = sin( vA.y * 2.2 + ( n1.r - 0.5 ) * 0.6 ); grass *= 1.0 + 0.085 * band_ * clamp( st * 5.0, -1.0, 1.0 ) * ( 1.0 - smoothstep( 90.0, 260.0, dist ) ); }
  // Sand, gravel, paving, snow, rock
  float rip = sin( ( p.x * 0.8 + p.y * 0.45 + ( n2.r - 0.5 ) * 5.0 ) * 7.0 ) * smoothstep( 0.4, 0.7, n1.r ) * ( 1.0 - smoothstep( 15.0, 60.0, dist ) ); vec3 sand = mix( cSand, cSand * vec3( 0.86, 0.8, 0.74 ), smoothstep( 0.35, 0.7, n1.r * 0.6 + n0.g * 0.4 ) ) * ( 0.8 + 0.26 * g.g + 0.04 * rip ) * ( 0.93 + 0.2 * n2.a );
  float scrub = smoothstep( 0.60, 0.74, n1.g * 0.5 + n2.r * 0.35 + n2.a * 0.2 ) * step( 0.5, uTheme.y ) * step( uTheme.y, 1.5 ) * 0.5; sand = mix( sand, cGrassA * ( 0.6 + 0.6 * g.r ), scrub );
  vec3 gravel = cGravel * ( 0.42 + 0.72 * g.b ) * ( 0.42 + 0.85 * g.a ) * ( 0.88 + 0.3 * n2.r );
  vec2 sl = p / 0.6, sf = abs( fract( sl ) - 0.5 ); float jn = smoothstep( 0.5 - max( 0.012, fwidth( sl.x ) ), 0.5, max( sf.x, sf.y ) ) * ( 1.0 - smoothstep( 25.0, 60.0, dist ) ); vec3 pave = vec3( 0.235, 0.23, 0.22 ) * ( 0.82 + 0.3 * cpHash( floor( sl ) ) * ( 1.0 - smoothstep( 20.0, 60.0, dist ) ) + 0.3 * ( n1.r - 0.5 ) + 0.3 * ( n2.a - 0.5 ) ) * ( 1.0 - 0.55 * jn );
  vec3 base = uTheme.y < 0.5 ? grass : uTheme.y < 1.5 ? sand : pave;
  float brk = ( n2.a - 0.5 ) * 0.9 + ( g.b - 0.5 ) * 0.5; float wGr = smoothstep( 0.3, 0.7, vG.x + brk * step( 0.01, vG.x ) * step( vG.x, 0.99 ) ), wSa = smoothstep( 0.3, 0.7, vG.y + brk * step( 0.01, vG.y ) * step( vG.y, 0.99 ) ), wGs = smoothstep( 0.35, 0.65, vG.w );
  vec3 col = mix( base, grass, wGs ); col = mix( col, sand, wSa ); col = mix( col, gravel, wGr ); col = mix( col, soil, clamp( vA.z, 0.0, 1.0 ) );
  // Dust and tyre-worn soil right beside the tarmac
  float side = ( 1.0 - open ) * ( 1.0 - smoothstep( 0.1, 0.75, vA.y + ( n2.a - 0.5 ) * 1.1 ) ) * step( uTheme.y, 1.5 ); col = mix( col, mix( soil, cSand * 0.6, 0.35 ), side * 0.75 * ( 1.0 - wGr ) );
  float steep = 1.0 - smoothstep( uTheme.w - 0.1, uTheme.w + 0.05, Nw.y + ( n1.r - 0.5 ) * 0.16 + ( n2.r - 0.5 ) * 0.08 ); vec4 st = texture2D( tNoise, vec2( ( p.x + p.y ) / 70.0, vW.y / 23.0 ) ); vec3 rock = cRock * ( 0.5 + 0.75 * st.r + 0.35 * ( g.g - 0.5 ) ) * ( 0.85 + 0.35 * st.a ); steep *= max( open, 0.35 ); col = mix( col, rock, steep );
  float hs = vW.y - uTheme.z + ( n0.r - 0.5 ) * 160.0 + ( n1.r - 0.5 ) * 60.0, snow = max( smoothstep( 0.0, 55.0, hs ) * smoothstep( 0.52, 0.72, Nw.y + ( n1.g - 0.5 ) * 0.2 ), vG.z ); col = mix( col, vec3( 0.78, 0.81, 0.86 ) * ( 0.92 + 0.12 * n2.r ), snow );
  if ( farF > 0.0 && uTheme.y < 0.5 ) { float w = smoothstep( 0.42, 0.62, n1.b * 0.6 + n0.g * 0.6 ) * ( 1.0 - steep ) * ( 1.0 - snow ) * open; col = mix( col, col * vec3( 0.5, 0.58, 0.5 ), w * farF * 0.8 ); }
  float wet = smoothstep( 0.02, 0.5, uWetness ) * ( 1.0 - snow ); col *= 1.0 - 0.38 * wet;
  float gv = max( wGr, 0.0 ); vec2 nn = mix( m.xy, m.zw * 1.5, gv ) * mix( 1.0, 0.4, max( wSa, step( 0.5, uTheme.y ) * ( 1.0 - wGs ) ) ); nn += vec2( 0.8, 0.45 ) * rip * 0.05 * max( wSa, step( 0.5, uTheme.y ) * step( uTheme.y, 1.5 ) ); if ( uTheme.y > 1.5 ) nn *= mix( 0.15, 1.0, max( gv, max( wGs, wSa ) ) );
  gN = normalize( Nw + vec3( - nn.x, 0.0, - nn.y ) * 1.5 + vec3( st.r - 0.5, 0.0, st.a - 0.5 ) * steep * 0.9 );
  gRough = mix( 0.96, 0.6, wet * ( uTheme.y > 1.5 ? 1.0 : 0.6 ) ); diffuseColor.rgb = max( col, vec3( 0.004 ) );
}
#include <map_fragment>`,
    spec: 'mix( 0.22, 1.0, smoothstep( 0.05, 0.5, uWetness ) )', rough: 'roughnessFactor = gRough;', normal: 'normal = cpViewN( gN );',
  });
  // ── Barriers of every kind in one material. aM: pattern, metres along, height, random
  const barrier = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, side: THREE.DoubleSide }); barrier.name = 'cp-barrier';
  extend(barrier, 'cp-barrier', U, {
    vPars: 'attribute vec4 aM; varying vec4 vM; varying vec3 vW;', vMain: 'vM = aM; vW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    pars: SHARED + 'varying vec4 vM; varying vec3 vW; uniform vec3 cKerbA, cKerbB, cSoil; float gRough = 0.6, gMetal = 0.0; vec3 gB = vec3( 0.0 );',
    colour: /* glsl */`
{
  int k = int( vM.x + 0.5 ); float u = vM.y, h = vM.z, dist = length( vViewPosition ), nearF = 1.0 - smoothstep( 30.0, 110.0, dist ); vec4 n = texture2D( tNoise, vec2( u / 11.0, h / 5.0 + vM.w ) ), f = texture2D( tNoise, vec2( u / 1.9, h / 0.9 ) ); vec3 col;
  float grime = smoothstep( 0.55, 0.0, h ) * 0.6 + 0.25 * n.g;
  if ( k == 0 ) { // galvanised steel: spangled, dull, streaked with rust at the joints
    col = vec3( 0.46, 0.475, 0.49 ) * ( 0.78 + 0.3 * n.r + 0.12 * ( f.a - 0.5 ) ); float j = abs( fract( u / 4.0 + 0.5 ) - 0.5 ) * 4.0; col *= 1.0 - 0.5 * ( 1.0 - smoothstep( 0.0, 0.02 + fwidth( u ), abs( j - 0.16 ) ) ) * nearF; float bolt = ( 1.0 - smoothstep( 0.018, 0.026, length( vec2( j - 0.08, fract( h * 6.4 ) / 6.4 - 0.08 ) ) ) ) * nearF; col *= 1.0 - 0.45 * bolt;
    float rust = smoothstep( 0.62, 0.86, n.g + 0.25 * ( 1.0 - smoothstep( 0.0, 0.5, j ) ) ); col = mix( col, vec3( 0.2, 0.09, 0.04 ), rust * 0.45 ); gMetal = 0.72 * ( 1.0 - rust ); gRough = 0.46 + 0.22 * n.r; col = mix( col, cSoil * 0.5, grime * 0.28 );
  } else if ( k == 1 ) { // cast concrete with formwork joints and drips
    col = vec3( 0.42, 0.41, 0.385 ) * ( 0.72 + 0.4 * n.r + 0.16 * ( f.r - 0.5 ) ); float j = abs( fract( u / 4.0 ) - 0.5 ) * 4.0; col *= 1.0 - 0.6 * smoothstep( 2.0 - 0.025 - fwidth( u ), 2.0, j ) * nearF; float drip = texture2D( tNoise, vec2( u / 5.1, h / 40.0 ) ).g; col *= 1.0 - 0.3 * smoothstep( 0.52, 0.74, drip ) * smoothstep( 0.1, 1.0, h ); float sk = smoothstep( 0.6, 0.72, texture2D( tNoise, vec2( u / 24.0, h * 1.4 ) ).a ) * step( 0.2, h ) * step( h, 0.65 ); col = mix( col, vec3( 0.03 ), sk * 0.5 ); col = mix( col, cSoil * 0.45, grime * 0.35 ); gRough = 0.9;
  } else if ( k == 2 ) { // conveyor belt in front of a tyre wall: bays of colour, scarred
    float bay = floor( u / 6.0 ); col = mix( cKerbA, cKerbB, mod( bay, 2.0 ) ) * ( 0.7 + 0.35 * n.r ); float e = abs( fract( u / 6.0 ) - 0.5 ) * 6.0; col *= 1.0 - 0.7 * smoothstep( 2.97 - fwidth( u ), 3.0, e ); float sk = smoothstep( 0.56, 0.7, texture2D( tNoise, vec2( u / 17.0, h * 1.7 ) ).a ); col = mix( col, vec3( 0.025 ), sk * 0.7 ); col = mix( col, cSoil * 0.4, grime * 0.4 ); gRough = 0.72;
  } else if ( k == 3 ) { // stacked tyres seen from above or behind
    vec2 c = vec2( fract( u / 0.62 ) - 0.5, fract( h / 0.62 ) - 0.5 ) * 0.62; float r = length( c ), hole = 1.0 - smoothstep( 0.13, 0.15 + fwidth( r ), r ), rim = smoothstep( 0.29, 0.31, r ); col = vec3( 0.035 ) * ( 0.7 + 0.8 * f.r ) * ( 1.0 - 0.85 * hole * nearF ) * ( 1.0 - 0.8 * rim * nearF ); gB = vec3( c * ( smoothstep( 0.14, 0.2, r ) - smoothstep( 0.24, 0.3, r ) ) * nearF * 3.0, 0.0 ); gRough = 0.88;
  } else if ( k == 4 ) { col = vec3( 0.30, 0.31, 0.32 ) * ( 0.8 + 0.3 * n.r ); gMetal = 0.6; gRough = 0.5; } // posts
  else if ( k == 5 ) { col = vec3( 0.035 ) * ( 0.8 + 0.7 * n.r ) * ( 1.0 - 0.6 * smoothstep( 0.42, 0.5, abs( fract( h / 0.26 ) - 0.5 ) ) ); gRough = 0.85; }
  else { float st = step( 0.5, fract( ( u + h ) / 1.2 ) ); col = mix( vec3( 0.03 ), vec3( 0.72, 0.46, 0.03 ), st ) * ( 0.75 + 0.35 * n.r ); gRough = 0.6; }
  float wet = smoothstep( 0.05, 0.4, uWetness ); col *= 1.0 - 0.25 * wet; gRough = mix( gRough, 0.3, wet * 0.6 ); diffuseColor.rgb = col;
}
#include <map_fragment>`,
    rough: 'roughnessFactor = gRough;', normal: 'if ( gB.x != 0.0 || gB.y != 0.0 ) normal = normalize( normal + mat3( viewMatrix ) * vec3( gB.x, 0.0, gB.y ) );',
    beforeLight: '', emissive: '',
  });
  const bc = barrier.onBeforeCompile; barrier.onBeforeCompile = (s, r) => { bc.call(barrier, s, r); s.fragmentShader = s.fragmentShader.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;'); };
  // ── Chain link: real wires near, an even veil far away
  const fence = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.4, color: 0x9aa0a4, side: THREE.DoubleSide, transparent: true, depthWrite: false }); fence.name = 'cp-fence';
  extend(fence, 'cp-fence', U, {
    vPars: 'attribute vec4 aM; varying vec4 vM;', vMain: 'vM = aM;', pars: 'varying vec4 vM;',
    colour: /* glsl */`
{ vec2 c = vec2( vM.y + vM.z, vM.y - vM.z ) / 0.085, w = max( fwidth( c ), vec2( 1e-4 ) ), d = abs( fract( c ) - 0.5 ); vec2 l = clamp( ( d - 0.5 + 0.045 ) / w + 0.5, 0.0, 1.0 ); float wire = max( l.x, l.y ), av = 0.17, far = smoothstep( 0.35, 0.9, max( w.x, w.y ) );
  float cable = 1.0 - smoothstep( 0.008, 0.012 + fwidth( vM.z ), abs( fract( vM.z / 0.95 ) - 0.5 ) * 0.95 ); diffuseColor.a = max( mix( wire, av, far ), cable * 0.75 ); if ( diffuseColor.a < 0.02 ) discard; }
#include <map_fragment>`,
  });
  return { hard, ground, barrier, fence, uniforms: U, dispose() { hard.dispose(); ground.dispose(); barrier.dispose(); fence.dispose(); } };
}
