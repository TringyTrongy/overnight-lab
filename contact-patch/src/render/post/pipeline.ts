import * as THREE from 'three';
import type { QualityDetail } from '../quality';
import type { QualitySettings } from '../types';
import { TONE_GLSL } from './tone';

const VS = 'in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const HEAD = 'precision highp float; precision highp int; in vec2 vUv; out vec4 o_;\n';
const HALF = HEAD + /* glsl */`
uniform sampler2D tScene, tDepth; uniform vec2 uPx, uNF; uniform mat4 uInvVP, uBox[ 5 ]; uniform vec3 uHalf[ 5 ], uCam; uniform int uBoxes;
void main() {
  vec3 c = vec3( 0.0 ); float w = 0.0; for ( int i = 0; i < 4; i ++ ) { vec3 s = min( texture( tScene, vUv + ( vec2( i & 1, i >> 1 ) - 0.5 ) * uPx ).rgb, vec3( 200.0 ) ); float k = 1.0 / ( 1.0 + max( s.r, max( s.g, s.b ) ) ); c += s * k; w += k; } c /= w;
  float z = texture( tDepth, vUv ).r, n = uNF.x, f = uNF.y, lin = n * f / ( f - z * ( f - n ) ), sg = 1.0;
  if ( uBoxes > 0 && lin < 80.0 ) { vec4 p = uInvVP * vec4( vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0 ); vec4 wp = vec4( p.xyz / p.w, 1.0 ); for ( int i = 0; i < uBoxes; i ++ ) { vec3 q = abs( ( uBox[i] * wp ).xyz ) - uHalf[i]; if ( max( q.x, max( q.y, q.z ) ) < 0.0 ) { sg = -1.0; break; } } }
  o_ = vec4( c, min( lin, 60000.0 ) * sg ); }`;
const AO = HEAD + /* glsl */`
uniform sampler2D tHalf; uniform vec2 uPx, uProj; uniform float uFrame;
float Z( vec2 uv ) { return abs( textureLod( tHalf, uv, 0.0 ).a ); }
vec3 P( vec2 uv, float z ) { return vec3( ( uv * 2.0 - 1.0 ) * uProj * z, - z ); }
void main() {
  float z = Z( vUv ); if ( z > 120.0 ) { o_ = vec4( 1.0 ); return; } vec3 p = P( vUv, z );
  vec2 X = vec2( uPx.x, 0.0 ), Y = vec2( 0.0, uPx.y ); vec3 r = P( vUv + X, Z( vUv + X ) ) - p, l = p - P( vUv - X, Z( vUv - X ) ), u = P( vUv + Y, Z( vUv + Y ) ) - p, d = p - P( vUv - Y, Z( vUv - Y ) );
  vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( d.z ) ? u : d ) );
  float R = clamp( 0.55 / ( uProj.y * z ) * 0.5, 0.004, 0.13 ), phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853, s = 0.0;
  for ( int i = 0; i < 9; i ++ ) { float a = float( i ) * 2.3999632 + phi, q = sqrt( ( float( i ) + 0.6 ) / 9.0 ); vec2 uv = vUv + vec2( cos( a ) * uProj.y / uProj.x, sin( a ) ) * R * q; vec3 v = P( uv, Z( uv ) ) - p; float dd = dot( v, v ), k = max( 0.0, dot( v, n ) - 0.012 - 0.0022 * z ); s += k * k / ( dd + 0.01 ) * smoothstep( 1.0, 0.25, dd ) ; }
  o_ = vec4( clamp( 1.0 - s * 2.4 / 9.0, 0.0, 1.0 ) ); o_ = mix( o_, vec4( 1.0 ), smoothstep( 60.0, 120.0, z ) ); }`;
const AOBLUR = HEAD + /* glsl */`
uniform sampler2D tAo, tHalf; uniform vec2 uPx;
void main() { float z = abs( texture( tHalf, vUv ).a ), s = 0.0, w = 0.0; for ( int y = -2; y <= 1; y ++ ) for ( int x = -2; x <= 1; x ++ ) { vec2 o = ( vec2( x, y ) + 0.5 ) * uPx; float k = exp( - abs( abs( texture( tHalf, vUv + o ).a ) - z ) * 6.0 / ( 0.4 + 0.05 * z ) ); s += texture( tAo, vUv + o ).r * k; w += k; } o_ = vec4( s / max( w, 1e-4 ) ); }`;
const DOWN = HEAD + /* glsl */`
uniform sampler2D tIn; uniform vec2 uPx; uniform vec2 uKnee; // threshold, on
void main() { vec3 c = texture( tIn, vUv ).rgb * 0.25; for ( int i = 0; i < 4; i ++ ) c += texture( tIn, vUv + ( vec2( i & 1, i >> 1 ) * 2.0 - 1.0 ) * uPx * 1.5 ).rgb * 0.1875; if ( uKnee.y > 0.5 ) { float l = max( c.r, max( c.g, c.b ) ), k = max( 0.0, l - uKnee.x ); c *= k * k / ( ( k + uKnee.x ) * max( l, 1e-4 ) ); } o_ = vec4( c, 1.0 ); }`;
const UP = HEAD + /* glsl */`
uniform sampler2D tIn; uniform vec2 uPx; uniform float uK;
void main() { vec3 c = texture( tIn, vUv ).rgb * 0.25; vec4 d = vec4( uPx, - uPx ); c += ( texture( tIn, vUv + d.xy ).rgb + texture( tIn, vUv + d.zy ).rgb + texture( tIn, vUv + d.xw ).rgb + texture( tIn, vUv + d.zw ).rgb ) * 0.0625 + ( texture( tIn, vUv + vec2( d.x, 0.0 ) ).rgb + texture( tIn, vUv + vec2( d.z, 0.0 ) ).rgb + texture( tIn, vUv + vec2( 0.0, d.y ) ).rgb + texture( tIn, vUv + vec2( 0.0, d.w ) ).rgb ) * 0.125; o_ = vec4( c * uK, 1.0 ); }`;
const FINAL = HEAD + TONE_GLSL + /* glsl */`
uniform sampler2D tScene, tHalf, tBloom, tAo, tDepth; uniform vec4 uOn; uniform vec2 uNF, uSize; uniform mat4 uReproj; uniform float uExposure, uNight, uBloomK, uTime, uVignette; // uOn: blur, ao, bloom, luma in alpha
void main() {
  vec3 c = texture( tScene, vUv ).rgb; float ign = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + mod( uTime * 60.0, 64.0 ) * 5.588238, vec2( 0.06711056, 0.00583715 ) ) ) );
  if ( uOn.x > 0.0 ) { ivec2 hs = textureSize( tHalf, 0 ), b = ivec2( floor( vUv * vec2( hs ) - 0.5 ) ); float zz = texture( tDepth, vUv ).r, a = uNF.x * uNF.y / ( uNF.y - zz * ( uNF.y - uNF.x ) ), best = 1e9, sg = 1.0; for ( int i = 0; i < 4; i ++ ) { float t = texelFetch( tHalf, clamp( b + ivec2( i & 1, i >> 1 ), ivec2( 0 ), hs - 1 ), 0 ).a, e = abs( abs( t ) - a ); if ( e < best ) { best = e; sg = sign( t ); } } a = min( a, 60000.0 ) * sg; // full depth, and the car mask from the half-size texel that lies at that depth
    if ( a > 0.0 ) { float n = uNF.x, f = uNF.y, z = ( f - n * f / a ) / ( f - n ); vec4 q = uReproj * vec4( vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0 ); vec2 v = ( vUv - ( q.xy / q.w * 0.5 + 0.5 ) ) * uOn.x; float l = length( v * uSize ); v *= min( 1.0, uSize.y * 0.035 / max( l, 1e-3 ) );
    if ( l > 1.0 && q.w > 0.0 ) { float w = 1.0; for ( int i = 0; i < 8; i ++ ) { vec2 uv = vUv + v * ( ( float( i ) + ign ) / 8.0 - 0.5 ); float k = step( 0.0, texelFetch( tHalf, clamp( ivec2( uv * vec2( hs ) ), ivec2( 0 ), hs - 1 ), 0 ).a ); c += texture( tScene, uv ).rgb * k; w += k; } c /= w; } } }
  if ( uOn.y > 0.0 ) { float d = uNF.x * uNF.y / ( uNF.y - texture( tDepth, vUv ).r * ( uNF.y - uNF.x ) ); c *= mix( 1.0, texture( tAo, vUv ).r, uOn.y * ( 1.0 - smoothstep( 35.0, 80.0, d ) ) ); } // full depth: the shade of a leaf must not spill on the sky behind it
  if ( uOn.z > 0.0 ) c += texture( tBloom, vUv ).rgb * uBloomK;
  vec2 p = vUv * 2.0 - 1.0; c *= 1.0 - uVignette * dot( p, p ) * ( 0.5 + 0.5 * dot( p, p ) * 0.5 );
  c = cpEncode( cpTone( c * uExposure, uNight ) ); c += ( ign - 0.5 ) / 255.0; o_ = vec4( c, uOn.w > 0.5 ? dot( c, vec3( 0.299, 0.587, 0.114 ) ) : 1.0 ); }`;
const FXAA = HEAD + /* glsl */`
uniform sampler2D tIn; uniform vec2 uPx;
float L( vec2 o ) { return textureLod( tIn, vUv + o * uPx, 0.0 ).a; }
void main() { vec4 m = textureLod( tIn, vUv, 0.0 ); float nw = L( vec2( -0.5, -0.5 ) ), ne = L( vec2( 0.5, -0.5 ) ), sw = L( vec2( -0.5, 0.5 ) ), se = L( vec2( 0.5, 0.5 ) ), lo = min( m.a, min( min( nw, ne ), min( sw, se ) ) ), hi = max( m.a, max( max( nw, ne ), max( sw, se ) ) );
  if ( hi - lo < max( 0.035, hi * 0.11 ) ) { o_ = vec4( m.rgb, 1.0 ); return; }
  vec2 d = vec2( - ( ( nw + ne ) - ( sw + se ) ), ( nw + sw ) - ( ne + se ) ); float r = max( ( nw + ne + sw + se ) * 0.03125, 0.0078 ), k = 1.0 / ( min( abs( d.x ), abs( d.y ) ) + r ); d = clamp( d * k, -8.0, 8.0 ) * uPx;
  vec3 a = 0.5 * ( textureLod( tIn, vUv + d * ( 1.0 / 3.0 - 0.5 ), 0.0 ).rgb + textureLod( tIn, vUv + d * ( 2.0 / 3.0 - 0.5 ), 0.0 ).rgb ), b = a * 0.5 + 0.25 * ( textureLod( tIn, vUv - d * 0.5, 0.0 ).rgb + textureLod( tIn, vUv + d * 0.5, 0.0 ).rgb ); float l = dot( b, vec3( 0.299, 0.587, 0.114 ) ); o_ = vec4( l < lo || l > hi ? a : b, 1.0 ); }`;

export interface PostFrame { exposure: number; night: number; time: number; dt: number; camera: THREE.PerspectiveCamera; cut: boolean; boxes: { inverse: THREE.Matrix4; half: THREE.Vector3 }[]; /** How many of `boxes` are in use. */ boxCount: number; blurScale: number }

/** Scene target, then: half-size colour and depth, ambient occlusion, bloom, one combined finish, FXAA. */
export class PostPipeline {
  readonly prevVP = new THREE.Matrix4(); readonly prevView = new THREE.Matrix4(); private havePrev = false;
  private readonly r: THREE.WebGLRenderer; private q!: QualitySettings; private d!: QualityDetail; private w = 0; private h = 0;
  scene: THREE.WebGLRenderTarget | null = null; half: THREE.WebGLRenderTarget | null = null; private stale: THREE.WebGLRenderTarget | null = null; private ao: THREE.WebGLRenderTarget[] = []; private mips: THREE.WebGLRenderTarget[] = []; private ldr: THREE.WebGLRenderTarget | null = null;
  private readonly quadScene = new THREE.Scene(); private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private readonly geo = new THREE.BufferGeometry(); private readonly quad: THREE.Mesh; private readonly mats: Record<string, THREE.RawShaderMaterial> = {}; private readonly m = new THREE.Matrix4(); private readonly blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  constructor(r: THREE.WebGLRenderer) {
    this.r = r; this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.quad = new THREE.Mesh(this.geo); this.quad.frustumCulled = false; this.quadScene.add(this.quad); this.blank.needsUpdate = true;
    const mk = (n: string, fs: string, u: Record<string, unknown>, blend = false) => { const un: Record<string, { value: any }> = {}; for (const k in u) un[k] = { value: u[k] }; this.mats[n] = new THREE.RawShaderMaterial({ name: `cp-post-${n}`, glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms: un, depthTest: false, depthWrite: false, blending: blend ? THREE.CustomBlending : THREE.NoBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation }); };
    const V2 = () => new THREE.Vector2();
    mk('half', HALF, { tScene: null, tDepth: null, uPx: V2(), uNF: V2(), uInvVP: new THREE.Matrix4(), uBox: Array.from({ length: 5 }, () => new THREE.Matrix4()), uHalf: Array.from({ length: 5 }, () => new THREE.Vector3()), uBoxes: 0, uCam: new THREE.Vector3() });
    mk('ao', AO, { tHalf: null, uPx: V2(), uProj: V2(), uFrame: 0 }); mk('aoblur', AOBLUR, { tAo: null, tHalf: null, uPx: V2() }); mk('down', DOWN, { tIn: null, uPx: V2(), uKnee: V2() }); mk('up', UP, { tIn: null, uPx: V2(), uK: 1 }, true);
    mk('final', FINAL, { tScene: null, tDepth: null, tHalf: null, tBloom: null, tAo: null, uOn: new THREE.Vector4(), uNF: V2(), uSize: V2(), uReproj: new THREE.Matrix4(), uExposure: 1, uNight: 0, uBloomK: 0.06, uTime: 0, uVignette: 0.13 }); mk('fxaa', FXAA, { tIn: null, uPx: V2() });
  }
  /** False when the picture should go straight to the canvas. */
  static wanted(q: QualitySettings, halfFloat: boolean): boolean { return halfFloat && q.preset !== 'potato'; }
  get needsHalf(): boolean { return this.q.bloom || this.q.motionBlur || this.q.ambientOcclusion || this.d.ssrSteps > 0; }
  configure(q: QualitySettings, d: QualityDetail, w: number, h: number): void {
    if (this.scene && this.w === w && this.h === h && this.q && this.q.antialias === q.antialias && this.q.bloom === q.bloom && this.q.ambientOcclusion === q.ambientOcclusion && this.d.ssrSteps === d.ssrSteps && this.q.motionBlur === q.motionBlur) { this.q = q; this.d = d; return; }
    // A new size alone keeps the last frame for the reflections, so a step of dynamic resolution does not show
    const same = !!this.half && this.q && this.q.bloom === q.bloom && this.q.ambientOcclusion === q.ambientOcclusion && this.q.motionBlur === q.motionBlur && this.d.ssrSteps === d.ssrSteps, keep = same ? (this.stale ?? this.half) : null; if (keep === this.half) this.half = null; else if (this.stale && !same) this.stale.dispose(); this.stale = null;
    this.free(); this.stale = keep; this.q = { ...q }; this.d = d; this.w = w; this.h = h; if (!same) this.havePrev = false; const T = THREE.HalfFloatType, rt = (a: number, b: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(Math.max(1, a | 0), Math.max(1, b | 0), { type: T, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
    const depth = this.needsHalf ? new THREE.DepthTexture(w, h, THREE.UnsignedIntType) : null; if (depth) { depth.minFilter = depth.magFilter = THREE.NearestFilter; }
    this.scene = rt(w, h, { depthBuffer: true, samples: d.msaa, ...(depth ? { depthTexture: depth } : {}) }); if (this.needsHalf) this.half = rt(w / 2, h / 2); if (q.ambientOcclusion) this.ao = [0, 1].map(() => rt(w / 2, h / 2, { type: THREE.UnsignedByteType }));
    if (q.bloom) for (let i = 0, a = w / 4, b = h / 4; i < 5 && b > 6; i++, a /= 2, b /= 2) this.mips.push(rt(a, b)); if (q.antialias === 'fxaa') this.ldr = rt(w, h, { type: THREE.UnsignedByteType });
  }
  private pass(m: THREE.RawShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.quadScene, this.cam); }
  /** Finishes the picture that was drawn into `scene`. Puts it on the canvas (or `out`). */
  finish(f: PostFrame, out: THREE.WebGLRenderTarget | null = null): void {
    const M = this.mats, cam = f.camera, s = this.scene!, w = this.w, h = this.h, ac = this.r.autoClear, sh = this.r.shadowMap.autoUpdate; this.r.autoClear = false; this.r.shadowMap.autoUpdate = false; if (f.cut) this.havePrev = false;
    const F = M.final.uniforms; F.tScene.value = s.texture; F.tHalf.value = F.tBloom.value = F.tAo.value = this.blank; F.tDepth.value = s.depthTexture ?? this.blank;
    if (this.half) { const u = M.half.uniforms; u.tScene.value = s.texture; u.tDepth.value = s.depthTexture; u.uPx.value.set(1 / w, 1 / h); u.uNF.value.set(cam.near, cam.far); this.m.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); u.uInvVP.value.copy(this.m); u.uBoxes.value = this.q.motionBlur ? Math.min(5, f.boxCount) : 0; for (let i = 0; i < u.uBoxes.value; i++) { u.uBox.value[i].copy(f.boxes[i].inverse); u.uHalf.value[i].copy(f.boxes[i].half); } this.pass(M.half, this.half); F.tHalf.value = this.half.texture; }
    if (this.ao.length) { const a = M.ao.uniforms, b = M.aoblur.uniforms, e = cam.projectionMatrixInverse.elements; a.tHalf.value = b.tHalf.value = this.half!.texture; a.uPx.value.set(2 / w, 2 / h); b.uPx.value.set(2 / w, 2 / h); a.uProj.value.set(e[0], e[5]); this.pass(M.ao, this.ao[0]); b.tAo.value = this.ao[0].texture; this.pass(M.aoblur, this.ao[1]); F.tAo.value = this.ao[1].texture; }
    if (this.mips.length) { let src = this.half!, u = M.down.uniforms; this.mips.forEach((m, i) => { u.tIn.value = src.texture; u.uPx.value.set(1 / src.width, 1 / src.height); u.uKnee.value.set(0.95 / f.exposure, i === 0 ? 1 : 0); this.pass(M.down, m); src = m; }); u = M.up.uniforms; for (let i = this.mips.length - 1; i > 0; i--) { u.tIn.value = this.mips[i].texture; u.uPx.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); u.uK.value = 0.85; this.pass(M.up, this.mips[i - 1]); } F.tBloom.value = this.mips[0].texture; }
    const vp = this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); F.uReproj.value.copy(this.prevVP).multiply(cam.matrixWorld).multiply(cam.projectionMatrixInverse); F.uOn.value.set(this.q.motionBlur && this.havePrev && f.dt > 0 ? Math.min(1, 0.0078 / Math.max(f.dt, 0.004)) * f.blurScale : 0, this.ao.length ? 0.85 : 0, this.mips.length ? 1 : 0, this.ldr ? 1 : 0); F.uNF.value.set(cam.near, cam.far); F.uSize.value.set(w, h); F.uExposure.value = f.exposure; F.uNight.value = f.night; F.uTime.value = f.time; F.uBloomK.value = 0.10 + 0.08 * f.night;
    this.pass(M.final, this.ldr ?? out); if (this.ldr) { M.fxaa.uniforms.tIn.value = this.ldr.texture; M.fxaa.uniforms.uPx.value.set(1 / w, 1 / h); this.pass(M.fxaa, out); }
    if (this.stale) { this.stale.dispose(); this.stale = null; } this.prevVP.copy(vp); this.prevView.copy(cam.matrixWorldInverse); this.havePrev = true; this.r.setRenderTarget(null); this.r.autoClear = ac; this.r.shadowMap.autoUpdate = sh;
  }
  /** The next frame has no past: no blur, no reflections. */
  forget(): void { this.havePrev = false; }
  get hasPrevious(): boolean { return this.havePrev && !!this.half; }
  /** Half-size colour and depth of the frame before. */
  get previous(): THREE.Texture | null { return (this.stale ?? this.half)?.texture ?? null; }
  /** Drops every target; configure() makes them again. */
  release() { this.free(); this.havePrev = false; }
  private free() { this.stale?.dispose(); this.stale = null; this.scene?.depthTexture?.dispose(); this.scene?.dispose(); this.half?.dispose(); this.ldr?.dispose(); for (const x of [...this.ao, ...this.mips]) x.dispose(); this.scene = this.half = this.ldr = null; this.ao = []; this.mips = []; }
  dispose() { this.free(); for (const k in this.mats) this.mats[k].dispose(); this.geo.dispose(); this.blank.dispose(); }
}
