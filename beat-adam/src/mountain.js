import * as THREE from 'three';
import { SPAN } from './net.js';

export const G = 160, SIZE = 560, U = SIZE / 2 / SPAN, GOAL = .05;   // G: measured points per side. U: metres per map unit
const FINE = 340, HM = 120, POW = .42, TOP = 7 ** POW;
// height is error to the power 0.42: still "higher is worse", but the last bit of the descent stays visible
export const lossToHeight = L => HM * Math.min(1.35, Math.max(0, L) ** POW / TOP);
export const heightToLoss = h => (Math.max(0, h) / HM * TOP) ** (1 / POW);

export class Mountain {
  constructor(seed, grid) {
    this.seed = seed; const H = grid.map(lossToHeight), F = this.F = FINE, h = this.h = new Float32Array(F * F);
    const at = (i, j) => H[Math.max(0, Math.min(G - 1, j)) * G + Math.max(0, Math.min(G - 1, i))], cub = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) { const x = i / (F - 1) * (G - 1), y = j / (F - 1) * (G - 1), a = Math.floor(x), b = Math.floor(y), r = []; for (let k = -1; k < 3; k++) r.push(cub(at(a - 1, b + k), at(a, b + k), at(a + 1, b + k), at(a + 2, b + k), x - a)); h[j * F + i] = cub(...r, y - b); }
    this.flags = this.contour(lossToHeight(GOAL)); this.trees = this.plant();
  }
  height(x, z) { const F = this.F, u = Math.max(0, Math.min(F - 1.001, (x / SIZE + .5) * (F - 1))), v = Math.max(0, Math.min(F - 1.001, (z / SIZE + .5) * (F - 1))), i = u | 0, j = v | 0, a = u - i, b = v - j, h = this.h, k = j * F + i; return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + F] * (1 - a) + h[k + F + 1] * a) * b; }
  slope(x, z, e = 1.6) { return [(this.height(x + e, z) - this.height(x - e, z)) / (2 * e), (this.height(x, z + e) - this.height(x, z - e)) / (2 * e)]; }
  contour(level) {  // points along one height, for the flags
    const F = this.F, s = SIZE / (F - 1), out = []; for (let j = 1; j < F - 2; j++) for (let i = 1; i < F - 2; i++) { const a = this.h[j * F + i] - level; for (const [di, dj] of [[1, 0], [0, 1]]) { const b = this.h[(j + dj) * F + i + di] - level; if (a * b < 0) { const t = a / (a - b); out.push([(i + di * t) * s - SIZE / 2, (j + dj * t) * s - SIZE / 2]); } } } return out;
  }
  plant() {
    let a = this.seed * 7919 | 0; const r = () => { a = Math.imul(a ^ a >>> 15, 0x2c1b3c6d) + 0x6D2B79F5 | 0; return ((a ^ a >>> 13) >>> 0) / 4294967296; }, out = [], low = lossToHeight(.16);
    for (let n = 0; n < 16000 && out.length < 1700; n++) { const x = (r() - .5) * SIZE * .97, z = (r() - .5) * SIZE * .97, y = this.height(x, z), [gx, gz] = this.slope(x, z), s = Math.hypot(gx, gz), clump = Math.sin(x * .043 + this.seed) + Math.sin(z * .051 - x * .021) + Math.sin((x + z) * .083); if (y < low || s > .8 || clump < .1 + r() * 1.1) continue; out.push([x, y, z, .75 + r() * .7, r()]); } return out;
  }
  build() {
    const g = this.group = new THREE.Group(), F = this.F, n = F * F, s = SIZE / (F - 1), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), lit = new Float32Array(n * 2), h = this.h, sun = new THREE.Vector3(-.62, .5, .42).normalize(); this.sun = sun;
    // soft hollows: how far a point sits below its surroundings, at a few scales
    const blur = r => { const t = new Float32Array(n), o = new Float32Array(n), W = r * 2 + 1; for (let j = 0; j < F; j++) { let q = 0; for (let i = -r; i <= r; i++) q += h[j * F + Math.max(0, Math.min(F - 1, i))]; for (let i = 0; i < F; i++) { t[j * F + i] = q / W; q += h[j * F + Math.min(F - 1, i + r + 1)] - h[j * F + Math.max(0, i - r)]; } } for (let i = 0; i < F; i++) { let q = 0; for (let j = -r; j <= r; j++) q += t[Math.max(0, Math.min(F - 1, j)) * F + i]; for (let j = 0; j < F; j++) { o[j * F + i] = q / W; q += t[Math.min(F - 1, j + r + 1) * F + i] - t[Math.max(0, j - r) * F + i]; } } return o; };
    const b1 = blur(4), b2 = blur(14);
    for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) { const k = j * F + i, x = i * s - SIZE / 2, z = j * s - SIZE / 2, gx = (h[j * F + Math.min(F - 1, i + 1)] - h[j * F + Math.max(0, i - 1)]) / (2 * s), gz = (h[Math.min(F - 1, j + 1) * F + i] - h[Math.max(0, j - 1) * F + i]) / (2 * s), l = Math.hypot(gx, 1, gz);
      pos.set([x, h[k], z], k * 3); nor.set([-gx / l, 1 / l, -gz / l], k * 3); let sh = 1; for (let q = 1; q < 26; q++) { const d = q * q * .28 + q * 1.6, top = h[k] + .6 + sun.y / Math.hypot(sun.x, sun.z) * d, X = x + sun.x / Math.hypot(sun.x, sun.z) * d, Z = z + sun.z / Math.hypot(sun.x, sun.z) * d; if (Math.abs(X) > SIZE / 2 || Math.abs(Z) > SIZE / 2) break; sh = Math.min(sh, .5 + (top - this.height(X, Z)) / (d * .09 + .5)); if (sh <= 0) { sh = 0; break; } }
      lit[k * 2] = Math.max(0, sh); lit[k * 2 + 1] = Math.max(.35, Math.min(1.15, 1 + (h[k] - b1[k]) * .07 + (h[k] - b2[k]) * .022)); }
    const idx = new Uint32Array((F - 1) ** 2 * 6); let c = 0; for (let j = 0; j < F - 1; j++) for (let i = 0; i < F - 1; i++) { const k = j * F + i; idx[c++] = k; idx[c++] = k + F; idx[c++] = k + 1; idx[c++] = k + 1; idx[c++] = k + F; idx[c++] = k + F + 1; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('lit', new THREE.BufferAttribute(lit, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.ShaderMaterial({ uniforms: { uFog: { value: .02 }, uFogC: { value: new THREE.Color('#e3eaf4') }, uSun: { value: sun }, uMap: { value: 0 }, uGoal: { value: lossToHeight(GOAL) }, uHM: { value: HM } },
      vertexShader: 'attribute vec2 lit; varying vec3 vP, vN; varying vec2 vL; varying float vD; void main(){ vP=position; vN=normal; vL=lit; vec4 m=modelViewMatrix*vec4(position,1.); vD=length(m.xyz); gl_Position=projectionMatrix*m; }',
      fragmentShader: `precision highp float; varying vec3 vP, vN; varying vec2 vL; varying float vD; uniform float uFog, uMap, uGoal, uHM; uniform vec3 uFogC, uSun;
        float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float ns(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
        void main(){ vec3 n=normalize(vN); float near=exp(-vD*.018), d=mix(ns(vP.xz*.2),ns(vP.xz*1.7)*.6+ns(vP.xz*5.3)*.4,near), w=ns(vP.xz*vec2(.22,.5)+ns(vP.xz*.12)*3.);
          vec2 q=vP.xz*vec2(.35,.9)+ns(vP.xz*.09)*4.; float drift=ns(q)-ns(q+vec2(.35,.25));  // wind-blown ridges
          n=normalize(vec3(n.x*1.9,n.y,n.z*1.9)+vec3(ns(vP.xz*2.3)-.5,0.,ns(vP.zx*2.3+9.)-.5)*.26*near+vec3(drift,0.,drift*.6)*.75*exp(-vD*.007));
          float sun=max(0.,dot(n,uSun))*vL.x, sky=.5+.5*n.y;
          vec3 snow=mix(vec3(.46,.58,.86),vec3(.56,.68,.93),w)*sky*vL.y+vec3(1.,.88,.70)*sun*.80; 
          snow+=step(.985,h2(floor(vP.xz*9.)))*near*sun*.5;
          float steep=smoothstep(.70,.60,normalize(vN).y+(d-.5)*.16*near+(ns(vP.xz*.16)-.5)*.16+(ns(vP.xz*.05)-.5)*.1); vec3 rock=mix(vec3(.23,.27,.38),vec3(.42,.44,.52),d)*(sky*.7*vL.y+sun*.9);
          vec3 c=mix(snow,rock,steep*.92);
          float k=vP.y/uHM*22., fw=fwidth(k)*1.1, line=1.-smoothstep(fw*.5,fw*1.5,abs(fract(k-.5)-.5)); c=mix(c,c*vec3(.55,.66,.92),line*uMap*.55);
          float gw=fwidth(vP.y); float band=1.-smoothstep(.0,1.,abs(vP.y-uGoal)/max(gw*2.2,.18)); c=mix(c,vec3(1.,.41,.07),band*mix(.75,1.,uMap)); c=mix(c,c*vec3(1.,.88,.74),step(vP.y,uGoal)*.55);
          float f=1.-exp(-pow(vD*uFog,1.6)); gl_FragColor=vec4(mix(c,uFogC,f),1.); 
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    g.add(this.mesh = new THREE.Mesh(geo, this.mat));
    // cut sides, so the finished map reads as a slab lifted out of something bigger
    const sp = [], si = [], base = -26; for (const [f] of [[t => [t, 0]], [t => [F - 1, t]], [t => [F - 1 - t, F - 1]], [t => [0, F - 1 - t]]]) { const o = sp.length / 3; for (let t = 0; t < F; t++) { const [i, j] = f(t), x = i * s - SIZE / 2, z = j * s - SIZE / 2; sp.push(x, h[j * F + i], z, x, base, z); if (t) { const q = o + t * 2; si.push(q - 2, q, q - 1, q, q + 1, q - 1); } } }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setIndex(si); sg.computeVertexNormals(); g.add(this.skirt = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ color: '#3b558f', side: THREE.DoubleSide })));
    // trees: three stacked cones with snow on top
    const cone = (r, H, y, col, tip) => { const k = new THREE.ConeGeometry(r, H, 7, 1, false).toNonIndexed(); k.translate(0, y, 0); const p = k.attributes.position, cc = new Float32Array(p.count * 3), a = new THREE.Color(col), b = new THREE.Color('#f3f7ff'); for (let i = 0; i < p.count; i++) (p.getY(i) > y + H * .2 && tip ? b : a).toArray(cc, i * 3); k.setAttribute('color', new THREE.BufferAttribute(cc, 3)); return k; };
    const parts = [cone(.28, 1.6, .5, '#4c3a35'), cone(1.75, 2.8, 2.2, '#1d4a4a', 1), cone(1.35, 2.5, 3.8, '#235654', 1), cone(.9, 2.2, 5.3, '#2a625d', 1)], merged = new THREE.BufferGeometry(); for (const a of ['position', 'normal', 'color']) { const arr = parts.map(p => p.attributes[a].array), o = new Float32Array(arr.reduce((t, x) => t + x.length, 0)); let q = 0; for (const x of arr) { o.set(x, q); q += x.length; } merged.setAttribute(a, new THREE.BufferAttribute(o, 3)); }
    const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); treeMat.onBeforeCompile = q => { q.vertexShader = q.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed *= smoothstep(4.5, 10., length((modelViewMatrix * instanceMatrix * vec4(0., 2.5, 0., 1.)).xyz));'); };  // trees shrink away instead of blocking the view
    const tm = this.treeMesh = new THREE.InstancedMesh(merged, treeMat, this.trees.length), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0); this.trees.forEach(([x, y, z, k, a], i) => tm.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y - .5, z), q4.setFromAxisAngle(up, a * 6), new THREE.Vector3(k, k * (1 + a * .35), k)))); tm.frustumCulled = false; g.add(tm);
    // orange finish flags along the contour
    const poles = []; for (const p of this.flags) if (Math.abs(p[0]) < SIZE * .49 && Math.abs(p[1]) < SIZE * .49 && poles.every(q => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 > 49)) poles.push(p);
    const flag = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, .95, .07).translate(.78, 2.5, 0), new THREE.MeshBasicMaterial({ color: '#ff6a13' }), poles.length), pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(.06, .06, 3.2, 5).translate(0, 1.4, 0), new THREE.MeshBasicMaterial({ color: '#c2410c' }), poles.length); poles.forEach(([x, z], i) => { m4.makeRotationY(i * 1.3).setPosition(x, this.height(x, z), z); flag.setMatrixAt(i, m4); pole.setMatrixAt(i, m4); }); flag.frustumCulled = pole.frustumCulled = false; g.add(flag, pole); this.poles = poles;
    this.cells = new Map(); for (const t of this.trees) { const k = (t[0] / 8 | 0) + ',' + (t[2] / 8 | 0); (this.cells.get(k) || this.cells.set(k, []).get(k)).push(t); } return g;
  }
  clear(x, z, R) {  // no trees around the start
    const m = new THREE.Matrix4().makeScale(0, 0, 0); this.trees.forEach((t, i) => { if ((t[0] - x) ** 2 + (t[2] - z) ** 2 < R * R) { this.treeMesh.setMatrixAt(i, m); const c = this.cells.get((t[0] / 8 | 0) + ',' + (t[2] / 8 | 0)), k = c?.indexOf(t); if (k >= 0) c.splice(k, 1); } }); this.treeMesh.instanceMatrix.needsUpdate = true;
  }
  treeAt(x, z) { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const t of this.cells.get((x / 8 + a | 0) + ',' + (z / 8 + b | 0)) || []) if ((t[0] - x) ** 2 + (t[2] - z) ** 2 < 1.1) return t; return null; }
  dispose() { this.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); }
}
