// The car's shaders. Everything opaque that is not paint shares ONE material whose colour, roughness, metalness,
// pattern and lamp channel come from vertices, so a whole car needs only a handful of draw calls.
import * as THREE from 'three';

type U = Record<string, { value: any }>;
/** Uniforms of one car, shared by all of its materials. */
export interface CarUniforms { uDamage: { value: number }; uHalf: { value: THREE.Vector3 }; uCy: { value: number }; uDirt: { value: number }; uEm: { value: Float32Array }; uRain: { value: number }; uTime: { value: number }; uSpeed: { value: number }; uWet: { value: number }; uCabin: { value: number }; uWipe: { value: THREE.Vector4[] }; uWipeK: { value: THREE.Vector4 }; uWipeT: { value: THREE.Vector4 } }
export const makeUniforms = (): CarUniforms => ({ uDamage: { value: 0 }, uHalf: { value: new THREE.Vector3(2.2, 0.6, 0.9) }, uCy: { value: 0 }, uDirt: { value: 0 }, uEm: { value: new Float32Array(8) }, uRain: { value: 0 }, uTime: { value: 0 }, uSpeed: { value: 0 }, uWet: { value: 0 }, uCabin: { value: 0 }, uWipe: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uWipeK: { value: new THREE.Vector4() }, uWipeT: { value: new THREE.Vector4(0, 1, 0, 1) } });

const NOISE = /* glsl */`
float cpH(vec3 p){ p = fract(p * vec3(.1031,.11369,.13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
vec3 cpH3(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float cpN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(cpH(i),cpH(i+vec3(1,0,0)),f.x),mix(cpH(i+vec3(0,1,0)),cpH(i+vec3(1,1,0)),f.x),f.y),mix(mix(cpH(i+vec3(0,0,1)),cpH(i+vec3(1,0,1)),f.x),mix(cpH(i+vec3(0,1,1)),cpH(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;
const DEFORM = /* glsl */`
uniform float uDamage; uniform vec3 uHalf; uniform float uCy;
${NOISE}
float cpWeight(vec3 p){ vec3 q = abs(p - vec3(0., uCy, 0.)) / uHalf; return clamp(smoothstep(.52, 1., q.x) + .3 * smoothstep(.82, 1., q.z), 0., 1.); }
vec3 cpDeform(vec3 p){ if (uDamage < .02) return p; float w = cpWeight(p) * uDamage; vec3 q = p * 3.1;
  float a = abs(cpN(q) - .5) * 2., b = abs(cpN(q * 2.3 + 7.) - .5) * 2.;
  vec3 dir = vec3(-sign(p.x), -.25 + .5 * cpN(q + 31.), -.7 * sign(p.z) * smoothstep(.25, .8, abs(p.z) / uHalf.z));
  return p + dir * w * (.05 + .13 * a + .06 * b); }
`;
const VARY = /* glsl */`varying vec3 vObj; varying vec3 vObjN;`;
const DROPS = /* glsl */`
uniform float uRain, uTime, uSpeed;
// Rain drops on a surface: returns a bend for the normal (xy) and coverage (z). uv in metres, flow pulls drops along -v or back with speed.
vec3 cpDrops(vec2 uv, float flow, float rain){
  vec3 o = vec3(0.);
  for (int l = 0; l < 2; l++) { float s = l == 0 ? 46. : 85.; vec2 q = uv * s; float col = floor(q.x); float rn = cpH(vec3(col, float(l) * 7., 3.));
    float run = l == 0 ? step(.62, rn) : 0.; q.y += run * uTime * (1.2 + 3. * rn) * flow; vec2 c = floor(q), f = fract(q) - .5; vec3 h = cpH3(vec3(c, float(l) * 13. + 1.));
    float life = fract(h.z + uTime * (.08 + .1 * h.x)); float r = (.1 + .3 * h.y) * smoothstep(0., .12, life) * (1. - smoothstep(.75, 1., life)) * step(1. - rain * .85, h.x + .12); vec2 d = f - (h.xy - .5) * .45; d.y *= mix(1., .55, run);
    float m = length(d); if (m < r) { o.xy += d / max(r, .02) * (l == 0 ? 1. : .7); o.z = max(o.z, smoothstep(r, r * .75, m)); } }
  return o; }
`;
const AO = /* glsl */`
{ float cpAo = vColor.a; reflectedLight.indirectDiffuse *= cpAo; reflectedLight.indirectSpecular *= mix(cpAo, 1., .12);
#ifdef USE_CLEARCOAT
 clearcoatSpecularIndirect *= smoothstep(.0, .75, cpAo);
#endif
}`;

function patch(m: THREE.Material, key: string, un: U, vert: [string, string][], frag: [string, string][], vPars: string, fPars: string) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, un);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + vPars); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + fPars);
    for (const [a, b] of vert) s.vertexShader = s.vertexShader.replace(a, b); for (const [a, b] of frag) s.fragmentShader = s.fragmentShader.replace(a, b);
  };
  m.customProgramCacheKey = () => key;
}

/** Livery chart layout: where each side of the car sits in the atlas (all in 0..1 of the texture). */
export interface Charts { x0: number; len: number; y0: number; h: number; w: number; hs: number; wt: number; hf: number }
const PAINT_F = /* glsl */`
uniform mat3 normalMatrix;
uniform sampler2D uLivery; uniform vec4 uCh0, uCh1; uniform float uFlake, uDirt, uWet; uniform vec3 uFlat; uniform float uTopK;
${VARY}
vec3 cpPaint(vec3 p, vec3 n){
  #ifdef CP_FLAT
    return uFlat;
  #else
  // uCh0 = x0, len, y0, h ; uCh1 = width, hs, wt, hf (atlas heights)
  float fx = clamp((p.x - uCh0.x) / uCh0.y, .001, .999), fy = clamp((p.y - uCh0.z) / uCh0.w, .004, .996), fz = clamp(p.z / uCh1.x + .5, .002, .998);
  vec2 us = n.z > 0. ? vec2(fx, uCh1.y * (1. - fy) + uCh1.y) : vec2(1. - fx, uCh1.y * (1. - fy));
  vec2 ut = vec2(fx, uCh1.y * 2. + uCh1.z * fz);
  vec2 uf = n.x > 0. ? vec2(.5 * (1. - fz), 1. - uCh1.w * fy) : vec2(.5 + .5 * fz, 1. - uCh1.w * fy);
  vec3 cs = texture2D(uLivery, vec2(us.x, 1. - us.y)).rgb, ct = texture2D(uLivery, vec2(ut.x, 1. - ut.y)).rgb, cf = texture2D(uLivery, vec2(uf.x, 1. - uf.y)).rgb;
  // blended by weights and never by branches: a compiler may move a fetch into a branch, and its mip level goes wrong along the join (dark dotted lines)
  vec3 a = abs(n); float px = .02 + fwidth(n.y) , t = smoothstep(-px, px, n.y - a.z * uTopK) * smoothstep(-px, px, n.y - a.x * .62), e = smoothstep(-px, px, a.x - a.z * 1.15); return mix(mix(cs, cf, e), ct, t);
  #endif
}
${NOISE}${DROPS}
`;
export interface PaintOpts { livery: THREE.Texture | null; charts: Charts; flake: number; metal: number; rough: number; flat?: THREE.Color; topK?: number; un: CarUniforms; far?: boolean }
export class PaintMaterial extends THREE.MeshPhysicalMaterial {
  readonly u: U;
  constructor(o: PaintOpts) {
    super({ color: 0xffffff, vertexColors: true, roughness: o.rough, metalness: o.metal, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1 });
    const c = o.charts, flat = !o.livery;
    this.u = { uLivery: { value: o.livery }, uCh0: { value: new THREE.Vector4(c.x0, c.len, c.y0, c.h) }, uCh1: { value: new THREE.Vector4(c.w, c.hs, c.wt, c.hf) }, uFlake: { value: o.flake }, uTopK: { value: o.topK ?? 0.8 }, uFlat: { value: o.flat ?? new THREE.Color(0x888888) }, ...o.un };
    this.defines = { ...this.defines, ...(flat ? { CP_FLAT: '' } : {}) };
    patch(this, 'cp-paint' + (flat ? 'f' : ''), this.u,
      [['#include <begin_vertex>', 'vObj = position; vObjN = normal; vec3 transformed = cpDeform(position);']],
      [['#include <color_fragment>', /* glsl */`
        vec3 cpN0 = normalize(vObjN); vec3 cpP = cpPaint(vObj, cpN0); diffuseColor.rgb *= cpP * vColor.rgb;
        float cpW = cpWeight(vObj) * uDamage, cpScr = 0.;
        if (uDamage > .02) { // scrapes run along the car in bundles of fine lines; the paint is only gone where it was hit hardest
          float fine = cpN(vec3(vObj.x * 5., vObj.y * 210. + 6. * cpN(vObj * 2.), vObj.z * 60.)), broad = cpN(vec3(vObj.x * 2.2, vObj.y * 17., vObj.z * 6.)), spot = cpN(vObj * 6.5 + 3.); cpScr = smoothstep(1.32 - cpW * .62, 1.5 - cpW * .62, fine * .62 + broad * .62 + spot * .3) * .8; float bare = smoothstep(1.3 - cpW * .42, 1.36 - cpW * .42, spot * .75 + broad * .45 + fine * .12); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .205, .21), cpScr); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.06, .058, .056), bare * .9); cpScr = max(cpScr, bare); }
        float cpD = uDirt * smoothstep(.55, -.1, (vObj.y - uCh0.z) / uCh0.w) * (.35 + .9 * cpN(vObj * vec3(5., 9., 5.))); cpD = clamp(cpD, 0., .9); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .095, .07), cpD);`],
        ['#include <normal_fragment_maps>', /* glsl */`
        #include <normal_fragment_maps>
        vec3 cpFace = normal;
        if (uDamage > .02) { // how the dents turn this spot, worked out per pixel: crumpled metal, not flat triangles
          vec3 px0 = dFdx(vObj), py0 = dFdy(vObj), D = cpDeformF(vObj), a = cross(px0, py0), b = cross(dFdx(D), dFdy(D)); float la = length(a), lb = length(b); if (la > 1e-12 && lb > 1e-12) { vec3 dn = b / lb - a / la; dn *= min(1., .75 / max(length(dn), 1e-4)); normal = normalize(normal + normalMatrix * dn * sign(dot(normalMatrix * a, normal))); } cpFace = normal; }
        { float px = length(fwidth(vObj)); float k = uFlake * (1. - smoothstep(.0006, .0035, px)); if (k > .003) { vec3 r = cpH3(floor(vObj * 1150.)) - .5; normal = normalize(normal + normalMatrix * r * k); } }`],
        ['#include <clearcoat_normal_fragment_begin>', /* glsl */`
        vec3 clearcoatNormal = cpFace;
        if (uRain > .02) { float cpFoot = length(fwidth(vObj)), cpSeen = 1. - smoothstep(.0035, .0105, cpFoot); if (cpSeen > 0.) { vec3 d = cpDrops(abs(cpN0.y) > .6 ? vObj.zx : vec2(vObj.x + vObj.z, vObj.y), abs(cpN0.y) > .6 ? -1. : 1., uRain); clearcoatNormal = normalize(clearcoatNormal + normalMatrix * vec3(d.x, d.y, d.x) * .28 * d.z * cpSeen); } } // drops smaller than a pixel would only be black pepper`],
        ['#include <lights_physical_fragment>', /* glsl */`
        roughnessFactor = mix(roughnessFactor, .75, max(cpScr, cpD)); metalnessFactor *= 1. - max(cpScr, cpD);
        #include <lights_physical_fragment>
        material.clearcoat *= 1. - max(cpScr * .8, cpD); material.clearcoatRoughness = mix(material.clearcoatRoughness, .5, cpD) + .09 * uRain;`],
        ['#include <aomap_fragment>', AO]],
      VARY + DEFORM, PAINT_F.replace(NOISE, '') + DEFORM.replace(NOISE, '').replace('vec3 cpDeform', 'vec3 cpDeformF'));
    // the fragment shader needs the noise before everything else
    const base = this.onBeforeCompile; this.onBeforeCompile = (s, r) => { base.call(this, s, r); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE); };
  }
}

const LAMPS = /* glsl */`
const vec3 cpLamp[8] = vec3[8](vec3(0.), vec3(1., .95, .87), vec3(1., .035, .02), vec3(1., .018, .01), vec3(1., .97, .94), vec3(.9, .96, 1.), vec3(.95, .97, 1.), vec3(1., .42, .04));
vec3 cpHot(float t){ return vec3(1., .05 + .2 * t * t, .004 + .03 * t * t * t) * pow(t, 2.) * 2.4; }
`;
/** Colour, roughness, metalness and pattern of the trim, from vertices. */
const TRIM_F = /* glsl */`
uniform float uEm[8]; uniform float uWet, uDirt;
varying vec4 vMat; ${VARY}
${LAMPS}
vec2 cpProj(){ vec3 a = abs(vObjN); return a.y > max(a.x, a.z) ? vObj.xz : a.z > a.x ? vObj.xy : vObj.zy; }
vec3 cpScreen = vec3(0.); float cpGlow = 1.;
void cpPattern(inout vec3 c, inout float r, inout float mt){
  int p = int(vMat.z + .5); if (p == 0) return; vec2 q = cpProj(); float px = length(fwidth(q));
  if (p == 1) { vec2 g = q * 210.; float f = 1. - smoothstep(.25, .9, px * 210.); vec2 c0 = floor(g); float tw = mod(c0.x + c0.y, 4.) < 2. ? 1. : 0.; vec2 l = fract(g) - .5; float sh = tw > .5 ? 1. - l.x * l.x * 2.4 : 1. - l.y * l.y * 2.4; c *= mix(1., (tw > .5 ? 1.7 : .55) * sh, f); r = mix(r, tw > .5 ? r * .8 : r * 1.3, f); }
  else if (p == 2) { vec2 g = q * vec2(62., 72.); g.x += .5 * mod(floor(g.y), 2.); vec2 l = abs(fract(g) - .5); float w = max(l.x, l.y * .7 + l.x * .5); float e = clamp(px * 70., .02, .6); float web = smoothstep(.33 - e, .33 + e, w); c = mix(vec3(.0015), c * 1.6, mix(web, .45, smoothstep(.4, .9, px * 70.))); r = mix(.95, r, web); }
  else if (p == 3) { vec2 g = q * 420.; float f = 1. - smoothstep(.12, .5, px * 420.); float w = .5 + .5 * sin(g.x * 3.1416) * sin(g.y * 3.1416); c *= mix(1., .7 + .6 * w, f); }
  else if (p == 4) { float f = 1. - smoothstep(.002, .006, px); vec2 g = q * 150.; float h = length(fract(g) - .5); c *= mix(1., .55 + .5 * smoothstep(.12, .2, h), f * .8); c *= .9 + .2 * cpN(vObj * 260.) * f; }
  else if (p == 5) { float w = abs(fract(q.y * 42.) - .5) * 2.; c *= mix(.12, 1.5, smoothstep(.35, .55, w)); }
  else if (p == 6) { vec2 g = q * 95.; vec2 l = fract(g) - .5; float f = 1. - smoothstep(.3, 1., px * 95.); cpGlow = mix(1., .45 + 1.5 * smoothstep(.5, .1, length(l)), f); c *= mix(1., .8 + .4 * smoothstep(.45, .2, length(l)), f); }
  else if (p == 8) { float a = atan(vObj.y, vObj.x) * 50. / 6.28318; float f = 1. - smoothstep(.1, .5, fwidth(a)); float l = abs(fract(a + abs(vObj.z) * 9.) - .5) * 2.; c *= mix(1., smoothstep(.06, .16, l), f * step(.01, abs(abs(vObj.z) - .02))); }
  else if (p == 9) { float a = atan(vObj.y, vObj.x) * 24. / 6.28318, rr = length(vObj.xy) * 62.; vec2 g = vec2(a + .5 * mod(floor(rr), 2.), rr); float f = 1. - smoothstep(.15, .6, fwidth(rr)); c *= mix(1., smoothstep(.16, .24, length((fract(g) - .5) * vec2(1., .8))), f); }
  else if (p == 11) { vec2 g = vec2(vObj.z, vObj.y) * vec2(70., 70.); float l = min(abs(fract(g.x) - .5), abs(fract(g.y * .5) - .5)); float b = step(.82, cpH(vec3(floor(g.x * .5), floor(g.y), 3.))); cpScreen = vec3(.02, .05, .06) * smoothstep(.05, .0, l) + vec3(.03, .09, .1) * b * .5 + vec3(.006, .009, .012); }
  else if (p == 7) { r *= .8 + .5 * cpN(vec3(q.x * 900., q.y * 30., 1.)); }
}
`;
const V_MAT = 'attribute vec4 aMat; varying vec4 vMat;\n' + VARY;
export class TrimMaterial extends THREE.MeshStandardMaterial {
  constructor(un: CarUniforms, o: { interior?: boolean; side?: THREE.Side } = {}) {
    super({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1, side: o.side ?? THREE.FrontSide });
    patch(this, 'cp-trim' + (o.interior ? 'i' : ''), un as unknown as U,
      [['#include <begin_vertex>', `vObj = position; vObjN = normal; vMat = vec4(aMat.xy / 255., aMat.zw); vec3 transformed = ${o.interior ? 'position' : 'cpDeform(position)'};`]],
      [['#include <color_fragment>', 'vec3 cpC = vColor.rgb; float cpR = vMat.x, cpM = vMat.y; cpPattern(cpC, cpR, cpM); diffuseColor.rgb *= cpC;'],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor = max(cpR * mix(1., .72, uWet), .05);'], ['#include <metalnessmap_fragment>', 'float metalnessFactor = cpM;'],
        ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += cpScreen; { int e = int(vMat.w + .5); if (e > 0 && e < 8) totalEmissiveRadiance += cpLamp[e] * uEm[e] * cpGlow; }'],
        ['#include <aomap_fragment>', (o.interior ? `
        #ifdef USE_ENVMAP
          reflectedLight.indirectDiffuse += .4 * getIBLIrradiance(normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz)) * BRDF_Lambert(material.diffuseColor); // light that bounces about the cabin
        #endif
        // The lining sees the dark cabin, not the road below it: light comes in at the windows and dies away toward the roof
        float cpIn = mix(.30, 1., smoothstep(-.95, .35, vObjN.y)) * mix(1., .62, smoothstep(.12, .62, vObj.y) * step(vObjN.y, .35)); reflectedLight.indirectDiffuse *= cpIn; reflectedLight.indirectSpecular *= cpIn * cpIn;
        totalEmissiveRadiance += material.diffuseColor * vec3(.72, .86, 1.) * uCabin * vColor.a * cpIn; // the glow of the screens at night` : '') + AO]],
      V_MAT + DEFORM, NOISE + TRIM_F + 'uniform float uCabin;');
  }
}
/** Rotating wheels, instanced. instanceColor carries (brake heat, spin blur, dirt). */
export class WheelMaterial extends THREE.MeshStandardMaterial {
  constructor(un: CarUniforms, tyreMap: THREE.Texture | null) {
    super({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1, map: tyreMap });
    patch(this, 'cp-wheel' + (tyreMap ? 't' : ''), un as unknown as U,
      [['#include <color_vertex>', 'vColor = color; vInst = instanceColor;'], ['#include <begin_vertex>', 'vObj = position; vObjN = normal; vMat = vec4(aMat.xy / 255., aMat.zw); vec3 transformed = position;']],
      [['#include <map_fragment>', `int cpE = int(vMat.w + .5); if (cpE == 9 && vInst.y > .02 && cpH(floor(gl_FragCoord.xyz)) < vInst.y) discard;
        float cpInk = 0.;
        #ifdef USE_MAP
          cpInk = texture2D(map, vMapUv).r * step(.001, vMapUv.y);
        #endif`],
        ['#include <color_fragment>', 'vec3 cpC = vColor.rgb; float cpR = vMat.x, cpM = vMat.y; cpPattern(cpC, cpR, cpM); diffuseColor.rgb *= mix(cpC, vec3(.62), cpInk * .85); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .095, .07), clamp(vInst.z, 0., .8) * (cpM > .5 ? .5 : .8)); if (cpE == 10) { float r = length(vObj.xy); diffuseColor.rgb *= .85 + .25 * sin(r * 2600.) * (1. - smoothstep(.0004, .002, fwidth(r))); }'],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor = max(cpR * mix(1., .6, uWet), .05);'], ['#include <metalnessmap_fragment>', 'float metalnessFactor = cpM * (1. - vInst.z * .6);'],
        ['#include <emissivemap_fragment>', 'if (cpE == 10) totalEmissiveRadiance += cpHot(vInst.x);'], ['#include <aomap_fragment>', AO]],
      V_MAT + 'varying vec3 vInst;', NOISE + TRIM_F + 'varying vec3 vInst;');
  }
}
/** Windows and lamp covers. Vertex colour = tint, aMat.x = how opaque it is. Reflections are not dimmed by transparency. */
export class GlassMaterial extends THREE.MeshPhysicalMaterial {
  constructor(un: CarUniforms, inside: boolean) {
    super({ color: 0xffffff, vertexColors: true, roughness: 0.03, metalness: 0, transparent: true, depthWrite: false, premultipliedAlpha: true, side: inside ? THREE.BackSide : THREE.FrontSide, ior: 1.5, envMapIntensity: inside ? 0.35 : 1 });
    patch(this, 'cp-glass' + (inside ? 'i' : ''), un as unknown as U,
      [['#include <begin_vertex>', 'vObj = position; vObjN = normal; vMat = vec4(aMat.xy / 255., aMat.zw); vec3 transformed = cpDeform(position);'],
        ['#include <project_vertex>', '#include <project_vertex>\nif (aMat.w > 7.5) { vec4 cpQ = mvPosition; cpQ.xyz *= 1. - .007 / max(length(cpQ.xyz), .05); gl_Position = projectionMatrix * cpQ; } // shut lines lie just above the paint']],
      [['#include <color_fragment>', `${inside ? 'if (vMat.w > 7.5) discard;' : ''} diffuseColor.rgb *= vColor.rgb; float cpA = vMat.x${inside ? ' * .35' : ''}; vec3 cpDrop = vec3(0.);
        if (uRain > .02 && vMat.y < .5 && vMat.w < 7.5) cpDrop = cpDrops(vec2(vObj.z + vObj.x * .4, vObj.y), uSpeed > 25. ? -1.4 : 1., uRain * cpWiped());
        float cpCrack = 0.; if (uDamage > .55 && vMat.y < .5 && vMat.w < 7.5) { vec3 q = vObj * 7.; float a = abs(cpN(q) - .5), b = abs(cpN(q * 1.7 + 9.) - .5); cpCrack = smoothstep(.02, .0, min(a, b)) * smoothstep(.55, .9, uDamage) * smoothstep(.35, .75, cpN(vObj * 2.3 + 4.)); }`],
        ['#include <normal_fragment_maps>', 'normal = normalize(normal + normalMatrix * vec3(0., cpDrop.y, cpDrop.x) * .75 * cpDrop.z);'],
        ['#include <opaque_fragment>', `{ float a = clamp(cpA + cpDrop.z * .16 + cpCrack * .5, 0., 1.); vec3 body = totalDiffuse * mix(1., 2.2, cpDrop.z) + vec3(.35) * cpCrack * dot(reflectedLight.indirectDiffuse, vec3(1.));
          float fr = pow(1. - abs(dot(normal, normalize(vViewPosition))), 5.); a = max(a, fr * ${inside ? '.25' : '.85'}); outgoingLight = body * a + totalSpecular * vColor.a; diffuseColor.a = a;
          if (vMat.w > 7.5) { float c = vMat.y - .5, px = max(fwidth(vMat.y), 1e-4), cov = clamp((min(c + px * .5, .125) - max(c - px * .5, -.125)) / px, 0., 1.); outgoingLight = vec3(0.); diffuseColor.a = cov * .9; } }
        #include <opaque_fragment>`], ['#include <premultiplied_alpha_fragment>', '']],
      V_MAT + DEFORM, NOISE + VARY + 'varying vec4 vMat;' + DROPS + `uniform mat3 normalMatrix; uniform float uDamage; uniform vec4 uWipe[2], uWipeK, uWipeT; // blades: z of the pivot, radii from and to, on; K: y of the pivot, sine of the rake, first and last angle; T: time in the cycle, length of the cycle, stroke time, side
    // 0 just behind a blade, 1 where none has passed for a while
    float cpWiped(){ float k = 1.; if (vObjN.x < .15 || uWipeT.z <= 0.) return k; for (int i = 0; i < 2; i++) { if (uWipe[i].w < .5) continue; vec2 q = vec2(uWipe[i].x - vObj.z * uWipeT.w, (vObj.y - uWipeK.x) / uWipeK.y); float r = length(q), u = (atan(q.y, q.x) - uWipeK.z) / (uWipeK.w - uWipeK.z);
      if (r < uWipe[i].y || r > uWipe[i].z || u < 0. || u > 1.) continue; float t1 = acos(1. - 2. * u) / 6.28318 * uWipeT.z, s = min(mod(uWipeT.x - t1, uWipeT.y), mod(uWipeT.x - uWipeT.z + t1, uWipeT.y)); k = min(k, smoothstep(.02, 1.8, s)); } return k; }
    `);
  }
}
/** One translucent shell for ghosts and rivals from other laps. */
export const ghostMaterial = (color: THREE.Color) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, uniforms: { uC: { value: color }, uK: { value: 1 } },
  vertexShader: `varying vec3 vN, vV; void main(){ vec4 q = vec4(position, 1.); vec3 n = normal;
  #ifdef USE_INSTANCING
    q = instanceMatrix * q; n = mat3(instanceMatrix) * n;
  #endif
  vec4 p = modelViewMatrix * q; vN = normalMatrix * n; vV = -p.xyz; gl_Position = projectionMatrix * p; }`,
  fragmentShader: `uniform vec3 uC; uniform float uK; varying vec3 vN, vV; void main(){ float f = 1. - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uC * (.8 + 1.6 * f * f), (.22 + .6 * f * f) * uK);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }`,
});
/** Depth only, drawn before the ghost so that only its outermost surface shows. */
export const ghostDepth = () => new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
/** Small camera-facing glows on the lamps, one draw per car. aL = channel, size (m), reach. */
export const flareMaterial = (un: CarUniforms) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uEm: un.uEm as any, uDamage: un.uDamage as any, uHalf: un.uHalf as any, uCy: un.uCy as any, uPx: { value: 700 }, uK: { value: 1 } },
  vertexShader: `attribute vec3 aL; uniform float uEm[8]; uniform float uPx; varying vec3 vC; ${LAMPS.split('\nvec3 cpHot')[0]}${DEFORM}
  void main(){ vec4 p = modelViewMatrix * vec4(cpDeform(position), 1.); vec3 n = normalize(normalMatrix * normal); float f = max(dot(n, normalize(-p.xyz)), 0.); int c = int(aL.x + .5); float e = uEm[c] * pow(f, aL.z);
    vC = cpLamp[c] * min(e * .12, 1.6); gl_Position = projectionMatrix * p; gl_Position.z -= .0006 * gl_Position.w; gl_PointSize = e < .02 ? 0. : clamp(aL.y * (.55 + .18 * log(1. + e)) * uPx / -p.z, 2., 260.); if (e < .02) gl_Position = vec4(2., 2., 2., 1.); }`,
  fragmentShader: `varying vec3 vC; uniform float uK; void main(){ vec2 d = gl_PointCoord - .5; float r = length(d) * 2.; float g = max(0., 1. - r); float s = .45 * pow(g, 3.5) + .6 * exp(-r * r * 50.) + .12 * exp(-abs(d.y) * 90.) * g; gl_FragColor = vec4(vC * s * uK, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }`,
});
/** Spinning spokes seen as a smear. instanceColor.g = amount. */
export const blurDiscMaterial = () => {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, vertexColors: true, roughness: 0.4, metalness: 0.7, side: THREE.DoubleSide, forceSinglePass: true } as any);
  m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <color_vertex>', 'vColor = vec4(color.rgb, color.a * instanceColor.g);'); }; m.customProgramCacheKey = () => 'cp-blur'; return m;
};
