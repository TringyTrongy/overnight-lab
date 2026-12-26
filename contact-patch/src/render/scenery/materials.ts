// The shared materials: one for everything built, one for everything that grows, one for distant tree pictures.
import * as THREE from 'three';

/** Uniforms every scenery shader reads. Owned by createScenery, refreshed once a frame. */
export interface SceneryUniforms { [k: string]: { value: any };
  uSTime: { value: number }; uSNight: { value: number }; uSWind: { value: THREE.Vector2 }; uSCam: { value: THREE.Vector3 }; uSDir: { value: THREE.Vector2 }; uSSun: { value: THREE.Vector3 };
  /** x near ring radius, y mesh radius in front, z cos of the front wedge, w fade band. */
  uSLod: { value: THREE.Vector4 }; uSFar: { value: number }; uSWet: { value: number };
  /** Where the real lamp lights are: centre x, z and radius. The baked light on the road takes over outside. */
  uSPool: { value: THREE.Vector4 } }
export const makeUniforms = (): SceneryUniforms => ({ uSTime: { value: 0 }, uSNight: { value: 0 }, uSWind: { value: new THREE.Vector2(1, 0.3) }, uSCam: { value: new THREE.Vector3() }, uSDir: { value: new THREE.Vector2(1, 0) }, uSSun: { value: new THREE.Vector3(0, 1, 0) }, uSLod: { value: new THREE.Vector4(40, 130, 0.5, 14) }, uSFar: { value: 1400 }, uSWet: { value: 0 }, uSPool: { value: new THREE.Vector4(0, 0, -100, 0) } });

type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, any> };
/** Installs a shader patch that cooperates with one already on the material (the renderer may add its own). */
export function patch(m: THREE.Material, key: string, f: (s: Shader) => void) { m.onBeforeCompile = f as any; m.customProgramCacheKey = () => key; }
export const rep = (s: string, a: string, b: string) => { if (!s.includes(a)) throw new Error('Shader chunk not found: ' + a); return s.replace(a, b); };

export function buildMaterial(tex: THREE.DataArrayTexture, U: SceneryUniforms, instanced = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, vertexColors: true });
  patch(m, 'sc-build' + (instanced ? 'i' : ''), s => {
    Object.assign(s.uniforms, U, { uTexA: { value: tex } });
    s.vertexShader = rep(s.vertexShader, '#include <common>', `#include <common>\nattribute vec2 aUv; attribute vec4 aData; varying vec2 vTuv; flat varying vec4 vData; varying float vSwDist;`);
    s.vertexShader = rep(s.vertexShader, '#include <project_vertex>', `#include <project_vertex>\nvTuv = aUv; vData = aData; vSwDist = -mvPosition.z;`);
    s.fragmentShader = rep(s.fragmentShader, '#include <common>', `#include <common>\nuniform sampler2DArray uTexA; uniform float uSNight; uniform float uSWet; varying vec2 vTuv; flat varying vec4 vData; varying float vSwDist;
float scHash(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }`);
    s.fragmentShader = rep(s.fragmentShader, '#include <map_fragment>', `vec4 scT = texture(uTexA, vec3(vTuv, floor(vData.x + .5))); diffuseColor.rgb *= scT.rgb; float scGlass = scT.a;`);
    s.fragmentShader = rep(s.fragmentShader, '#include <roughnessmap_fragment>', `float scSeed = floor(vData.y + .5); float scGloss = max(vData.w / 255., scSeed > .5 ? scGlass * .92 : 0.); float roughnessFactor = mix(roughness, .08, scGloss); roughnessFactor = mix(roughnessFactor, min(roughnessFactor, .45), uSWet * .7);`);
    s.fragmentShader = rep(s.fragmentShader, '#include <emissivemap_fragment>', `{
  float gl = vData.z / 255. * scGlass; if (gl > .003) {
    vec3 lamp = scT.rgb * vColor.rgb * 1.6 + .05;
    if (scSeed > .5) { vec2 c = scSeed > 127.5 ? vec2(1.) : floor(vTuv * 4.); float h = scHash(vec3(c + scSeed * 7.13, scSeed)), h2 = scHash(vec3(c.yx + 3.7, scSeed + 5.)); float far = smoothstep(500., 1400., vSwDist); float on = mix(step(.56, h) * (.3 + .5 * h2), .15, far);
      // A room, not a lamp: every pane has its own blind and curtain, bright under the ceiling, dark furniture along the sill
      if (far < 1. && scSeed < 127.5) { vec2 w = fract(vTuv * 4.); float pane = step(.5, w.x), h3 = scHash(vec3(c + pane * 5.3, scSeed + 11.)), h4 = fract(h3 * 13.7), px = fract(w.x * 2.), fw = clamp(fwidth(w.y) * 9., 0., 1.);
        float blind = smoothstep(-.02, .02, w.y - mix(.72, .34, h4) * step(.45, h3) - .8 * step(h3, .45)), slat = mix(.8 + .2 * step(.5, fract(w.y * 22.)), .9, fw), room = (.30 + .85 * smoothstep(.2, .8, w.y)) * (1. - .62 * step(w.y, .33 + .09 * scHash(vec3(floor(w.x * 9.), c)))) * (.72 + .28 * smoothstep(0., .3, abs(px - .5)));
        on *= mix(1., mix(room, .5 * slat, blind) * (h3 > .86 ? .22 : 1.), 1. - far); }
      lamp = mix(mix(vec3(1., .55, .22), vec3(1., .72, .42), fract(h2 * 7.)), vec3(.72, .86, 1.), step(.84, h2)) * on * (.55 + .7 * dot(scT.rgb, vec3(.6))); }
    totalEmissiveRadiance += lamp * gl * uSNight * 1.5; } }`);
  });
  return m;
}

/** Vertex code that places an instance: iA = xyz + scale, iB = yaw, phase, tint, stretch. Expects `transformed` in tree space. */
export const PLANT_PARS = `attribute vec4 iA; attribute vec4 iB; attribute vec3 aLeaf; attribute vec4 aTint; varying vec3 vLeaf; varying vec4 vTint; varying float vFade;
uniform float uSTime; uniform vec2 uSWind; uniform vec3 uSCam; uniform vec4 uSLod; uniform vec2 uSDir;
// Every plant of a species shares one mesh. Half of them are mirrored, and slow waves push the crown in and out, so that neighbours differ
float scMirror(float ph){ return fract(ph * 7.31) > .5 ? -1. : 1.; }
vec3 scShape(vec3 p, float ph){ p.x *= scMirror(ph); p.xz *= 1. + .17 * sin(p.x * .8 + p.y * .55 + ph * 41.) * sin(p.z * .7 + ph * 17.); p.y *= 1. + .05 * sin(p.z * .9 - p.x * .7 + ph * 29.); return p; }
vec3 scRot(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
vec3 scSway(vec3 p, vec3 root, float w, float ph){
  float gust = .55 + .45 * sin(uSTime * .37 + (root.x * uSWind.x + root.z * uSWind.y) * .012); float pw = length(uSWind) * gust;
  float a = sin(uSTime * 1.3 + ph * 6.28) * .5 + sin(uSTime * 2.17 + ph * 17.) * .3 + .6;
  float big = pw * p.y * p.y * .00022 * a; float leaf = w * pw * .028 * sin(uSTime * 5.1 + dot(p, vec3(1.7, 2.3, 1.1)) + ph * 9.);
  p.xz += uSWind / max(length(uSWind), .01) * big + leaf * vec2(.8, .6); p.y += leaf * .6; return p; }`;
const PLANT_POS = `transformed = scShape(position, iB.y) * vec3(iA.w, iA.w * iB.w, iA.w); transformed = scRot(transformed, iB.x) ; transformed = scSway(transformed, iA.xyz, aLeaf.z, iB.y) + iA.xyz; vLeaf = vec3(uv, aLeaf.x); vTint = vec4(aTint.rgb * (.82 + .36 * iB.z) * mix(vec3(.93, 1., .95), vec3(1.12, 1.02, .82), iB.y), aTint.a);`;

export const LEAF_LIGHT = `
  // Leaves: rounded normals wrapped toward the sun, plus light that shines through them
  normal = normalize(mix(normal, (viewMatrix * vec4(uSSun, 0.)).xyz, .26 * scLeafy)); nonPerturbedNormal = normal;`;
/** Leaves pass light: a view-dependent glow when looking toward the sun. Uses the light three has just set up. */
export const THROUGH = `
  reflectedLight.directSpecular *= .25;
#if NUM_DIR_LIGHTS > 0
  { vec3 L = directionalLights[0].direction; float back = pow(saturate(dot(-normalize(vViewPosition) , -L) * -1.), 3.); float side = saturate(dot(normal, -L) * .6 + .4); float sh = scLeafy * (.10 * side + .06 + .42 * back) * saturate(uSSun.y * 6. + .1); reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.05, 1.1, .55) * RECIPROCAL_PI * sh * scShade; }
#endif`;

/** Trees, shrubs, ferns: alpha-tested leaf cards from an array texture. */
export function plantMaterial(leaf: THREE.DataArrayTexture, U: SceneryUniforms, o: { fade: boolean; key: string; posCode?: string }): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 }), size = leaf.image.width, POS = o.posCode ?? PLANT_POS;
  const fadeV = `vFade = ${o.fade ? '1. - smoothstep(uSLod.y - uSLod.w, uSLod.y, distance(iA.xz, uSCam.xz))' : '1.'};`;
  const ALPHA = `vec4 scT = texture(uLeafA, vLeaf); scT.a = max(scT.a * .5 + texture(uLeafA, vLeaf, 1.2).a * .5, .0); { vec2 dx = dFdx(vLeaf.xy) * ${size}.0, dy = dFdy(vLeaf.xy) * ${size}.0; float mip = max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy)))); scT.a *= 1. + min(mip, 5.) * .085; }
  if (vFade < 1. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) >= vFade) discard;`;
  patch(mat, 'sc-plant' + o.key, s => {
    Object.assign(s.uniforms, U, { uLeafA: { value: leaf } });
    s.vertexShader = rep(s.vertexShader, '#include <common>', '#include <common>\n' + PLANT_PARS);
    s.vertexShader = rep(s.vertexShader, '#include <beginnormal_vertex>', 'vec3 objectNormal = scRot(normal * vec3(scMirror(iB.y), 1., 1.), iB.x);');
    s.vertexShader = rep(s.vertexShader, '#include <begin_vertex>', 'vec3 transformed;' + POS + fadeV);
    s.fragmentShader = rep(s.fragmentShader, '#include <common>', '#include <common>\nuniform sampler2DArray uLeafA; uniform vec3 uSSun; uniform float uSWet; varying vec3 vLeaf; varying vec4 vTint; varying float vFade;');
    s.fragmentShader = rep(s.fragmentShader, '#include <map_fragment>', ALPHA + ` diffuseColor.rgb = scT.rgb * vTint.rgb * (1. - .28 * smoothstep(.02, .5, uSWet)); diffuseColor.a = scT.a; float scLeafy = step(1.5, vLeaf.z); float scShade = vTint.a; diffuseColor.rgb *= mix(.55, 1., scShade);`);
    s.fragmentShader = rep(s.fragmentShader, '#include <normal_fragment_begin>', `vec3 normal = normalize(vNormal); if (scLeafy < .5 && !gl_FrontFacing) normal = -normal; vec3 nonPerturbedNormal = normal;` + LEAF_LIGHT);
    s.fragmentShader = rep(s.fragmentShader, '#include <lights_fragment_maps>', '#include <lights_fragment_maps>'); noSpecEnv(s);
    s.fragmentShader = rep(s.fragmentShader, '#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + THROUGH);
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  patch(depth, 'sc-plantd' + o.key, s => {
    Object.assign(s.uniforms, U, { uLeafA: { value: leaf } });
    s.vertexShader = rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec2 uv;\n'.replace('attribute vec2 uv;\n', '') + PLANT_PARS);
    s.vertexShader = rep(s.vertexShader, '#include <begin_vertex>', 'vec3 transformed;' + POS + 'vFade = 1.;');
    s.fragmentShader = rep(s.fragmentShader, '#include <common>', '#include <common>\nuniform sampler2DArray uLeafA; varying vec3 vLeaf; varying vec4 vTint; varying float vFade;');
    s.fragmentShader = rep(s.fragmentShader, '#include <alphatest_fragment>', 'if (texture(uLeafA, vLeaf).a < .55) discard;');
  });
  return { mat, depth };
}
/** Environment reflections are wasted on leaves and grass: keep the diffuse part only. */
export function noSpecEnv(s: Shader) {
  s.fragmentShader = rep(s.fragmentShader, '#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )', 'defined( SC_NEVER )'));
}
