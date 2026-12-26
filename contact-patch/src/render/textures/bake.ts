import * as THREE from 'three';
/** Tiling textures drawn once on the GPU at start-up, so the game ships no image files. */
export interface TextureSet {
  /** 2.4 m tile of road surface. rg = normal xz, b = height, a = stone brightness. */ asphalt: THREE.Texture;
  /** 3 m tile of ground. r = grass, g = soil, b = gravel brightness, a = gravel height. */ ground: THREE.Texture;
  /** Matching slopes. rg = grass and soil, ba = gravel. */ groundN: THREE.Texture;
  /** Smooth tiling noise. r, g = independent fbm, b = billows (inverted cells), a = fine fbm. */ noise: THREE.Texture;
  dispose(): void;
}
const NOISE = /* glsl */`
precision highp float; precision highp int;
uint hu( uint x ) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
vec4 h4( ivec2 p, int seed ) { uint a = hu( uint( p.x ) + hu( uint( p.y ) + hu( uint( seed ) ) ) ), b = hu( a + 1u ), c = hu( b + 1u ), d = hu( c + 1u ); return vec4( a, b, c, d ) / 4294967295.0; }
ivec2 wrap( ivec2 p, int n ) { return ( p % n + n ) % n; }
float vn( vec2 p, int n, int seed ) { vec2 i = floor( p ), f = p - i; f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ); ivec2 q = ivec2( i );
  return mix( mix( h4( wrap( q, n ), seed ).x, h4( wrap( q + ivec2( 1, 0 ), n ), seed ).x, f.x ), mix( h4( wrap( q + ivec2( 0, 1 ), n ), seed ).x, h4( wrap( q + ivec2( 1, 1 ), n ), seed ).x, f.x ), f.y ); }
float gn( vec2 p, int n, int seed ) { vec2 i = floor( p ), f = p - i, u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ); ivec2 q = ivec2( i ); float r[4];
  for ( int k = 0; k < 4; k ++ ) { ivec2 o = ivec2( k & 1, k >> 1 ); float a = h4( wrap( q + o, n ), seed ).x * 6.2831853; r[k] = dot( vec2( cos( a ), sin( a ) ), f - vec2( o ) ); }
  return mix( mix( r[0], r[1], u.x ), mix( r[2], r[3], u.x ), u.y ); }
float fbm( vec2 uv, int n, int oct, int seed ) { float s = 0.0, a = 0.5; for ( int i = 0; i < oct; i ++ ) { s += a * gn( uv * float( n ), n, seed + i * 7 ); n *= 2; a *= 0.5; } return s; }
// Cells: x = distance to the nearest point, y = second nearest, z = random of the cell
vec3 cells( vec2 p, int n, int seed, float jit ) { ivec2 q = ivec2( floor( p ) ); vec2 f = fract( p ); vec3 r = vec3( 9.0, 9.0, 0.0 );
  for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) { vec4 h = h4( wrap( q + ivec2( x, y ), n ), seed ); vec2 o = vec2( x, y ) + 0.5 + ( h.xy - 0.5 ) * jit - f; float d = length( o ) / ( 0.75 + 0.5 * h.w ); if ( d < r.x ) { r.y = r.x; r.x = d; r.z = h.z; } else if ( d < r.y ) r.y = d; }
  return r; }
in vec2 vUv; out vec4 o_; uniform float uPx;
`;
const ASPHALT_H = /* glsl */`
vec2 surf( vec2 uv ) { // height, stone tint
  vec3 a = cells( uv * 230.0, 230, 1, 0.95 ), b = cells( uv * 420.0 + 3.7, 420, 2, 0.95 );
  float big = smoothstep( 0.62, 0.18, a.x ) * ( 0.55 + 0.45 * a.z ), small = smoothstep( 0.6, 0.2, b.x ) * ( 0.3 + 0.4 * b.z );
  float show = step( 0.42, a.z ), h = mix( small * 0.7, max( big, small * 0.55 ), show ); float w = fbm( uv, 9, 4, 11 ); h = h * ( 0.82 + 0.8 * w ) + 0.12 * w;
  return vec2( h, mix( b.z * 0.75, a.z, show * step( 0.12, big ) ) ); }
`;
const GROUND_H = /* glsl */`
float grassH( vec2 uv ) { // matted blades: thin streaks in many directions
  float h = 0.0; for ( int k = 0; k < 5; k ++ ) { int n = 46 + k * 14; vec2 p = uv * float( n ); ivec2 q = ivec2( floor( p ) );
    for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) { ivec2 c = q + ivec2( x, y ); vec4 r = h4( wrap( c, n ), 31 + k ); vec2 d = p - ( vec2( c ) + r.xy ); float a = r.z * 6.2831853, l = 0.75 + 0.5 * r.w; vec2 t = vec2( cos( a ), sin( a ) ); float u = dot( d, t ), v = dot( d, vec2( - t.y, t.x ) ) + u * u * ( r.w - 0.5 ) * 0.7;
      h = max( h, smoothstep( 0.13, 0.0, abs( v ) ) * smoothstep( l, l * 0.35, abs( u ) ) * ( 0.45 + 0.55 * fract( r.w * 7.3 ) ) ); } }
  return h; }
vec2 gravelH( vec2 uv ) { vec3 a = cells( uv * 86.0, 86, 5, 0.9 ), b = cells( uv * 150.0 + 1.3, 150, 6, 0.9 ); float x = sqrt( max( 0.0, 1.0 - a.x * a.x * 2.6 ) ), y = 0.6 * sqrt( max( 0.0, 1.0 - b.x * b.x * 2.8 ) ); return x > y ? vec2( x, a.z ) : vec2( y, b.z ); }
float soilH( vec2 uv ) { vec3 a = cells( uv * 60.0, 60, 8, 1.0 ); return 0.55 + 0.7 * fbm( uv, 12, 6, 21 ) + 0.18 * smoothstep( 0.35, 0.1, a.x ) * step( 0.7, a.z ); }
`;
const SHADERS: Record<string, [number, string]> = {
  asphaltH: [1024, ASPHALT_H + `void main() { vec2 c = surf( vUv ); o_ = vec4( c.x, c.y, 0.0, 1.0 ); }`],
  asphalt: [1024, `uniform sampler2D tSrc; void main() { vec2 X = vec2( uPx, 0.0 ), Y = X.yx, c = texture( tSrc, vUv ).rg; vec2 d = vec2( texture( tSrc, vUv + X ).r - texture( tSrc, vUv - X ).r, texture( tSrc, vUv + Y ).r - texture( tSrc, vUv - Y ).r ); o_ = vec4( clamp( d * 0.55 + 0.5, 0.0, 1.0 ), c ); }`],
  ground: [1024, GROUND_H + `void main() { vec2 g = gravelH( vUv ); o_ = vec4( grassH( vUv ), soilH( vUv ), g.y, g.x ); }`],
  groundN: [1024, `uniform sampler2D tSrc; vec2 hh( vec2 u ) { vec4 t = texture( tSrc, u ); return vec2( max( t.r, 0.35 * t.g ), t.a ); } void main() { vec2 X = vec2( uPx, 0.0 ), Y = X.yx, a = hh( vUv + X ) - hh( vUv - X ), b = hh( vUv + Y ) - hh( vUv - Y ); o_ = clamp( vec4( a.x * 0.5, b.x * 0.5, a.y * 0.6, b.y * 0.6 ) + 0.5, 0.0, 1.0 ); }`],
  noise: [512, `void main() { float r = fbm( vUv, 4, 7, 41 ), g = fbm( vUv, 5, 7, 42 ), a = fbm( vUv, 24, 4, 43 ), w = 0.0, k = 0.6; int n = 6; for ( int i = 0; i < 4; i ++ ) { w += k * ( 1.0 - min( 1.0, cells( vUv * float( n ), n, 51 + i, 1.0 ).x ) ); n *= 2; k *= 0.45; } o_ = vec4( r * 1.05 + 0.5, g * 1.05 + 0.5, clamp( w, 0.0, 1.0 ), a + 0.5 ); }`],
};
export function bakeTextures(renderer: THREE.WebGLRenderer, anisotropy = 8, small = false): TextureSet {
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new THREE.Mesh(geo); mesh.frustumCulled = false; scene.add(mesh); const rts: THREE.WebGLRenderTarget[] = [], out: Record<string, THREE.Texture> = {}, prev = renderer.getRenderTarget(), max = renderer.capabilities.getMaxAnisotropy(), info = renderer.info.autoReset, float = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  for (const k of Object.keys(SHADERS)) {
    const n = small ? SHADERS[k][0] / 2 : SHADERS[k][0], rt = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, type: k === 'asphaltH' && float ? THREE.HalfFloatType : THREE.UnsignedByteType, anisotropy: k === 'noise' ? Math.min(2, max) : Math.min(anisotropy, max) });
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { uPx: { value: 1 / n }, tSrc: { value: k === 'asphalt' ? out.asphaltH : k === 'groundN' ? out.ground : null } }, vertexShader: 'in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: NOISE + SHADERS[k][1] });
    mesh.material = m; renderer.setRenderTarget(rt); renderer.render(scene, cam); m.dispose(); rt.texture.name = `cp-${k}`; rts.push(rt); out[k] = rt.texture;
  }
  rts.shift()!.dispose(); delete out.asphaltH; // only a stepping stone
  renderer.setRenderTarget(prev); renderer.info.autoReset = info; geo.dispose();
  return { ...(out as any), dispose() { for (const r of rts) r.dispose(); } };
}
/** Stand-in used by tests, which have no GPU. */
export function flatTextures(): TextureSet { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1); return { asphalt: t, ground: t, groundN: t, noise: t, dispose() { t.dispose(); } }; }
