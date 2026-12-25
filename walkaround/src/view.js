import * as THREE from 'three';
import { HALF, CELLS } from './dust.js';
export const INKS = [['#ff6b3d', '#2a0f3d'], ['#ffd13b', '#b0125b'], ['#19b5a5', '#05263b'], ['#f6a5c6', '#930b26'], ['#3557f0', '#fff2c2']];
const lin = h => new THREE.Color(h), smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export class View {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); THREE.ColorManagement.enabled = false; r.outputColorSpace = THREE.LinearSRGBColorSpace; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(30, 1, .1, 400); this.scene.background = new THREE.Color();
    this.u = { px: { value: 1 }, flat_: { value: 0 }, ink: { value: new THREE.Color() }, paper: { value: new THREE.Color() }, move: { value: 1 }, size: { value: 1.5 / CELLS }, t: { value: 0 } };
    const vary = 'attribute vec3 from; attribute vec4 rnd; attribute vec2 on; uniform float px, move, size, t; varying float vD; varying float vS;', where = 'float q=smoothstep(rnd.x*.45,rnd.x*.45+.55,move); vec3 p=mix(from,position,q); float w=sin(q*3.14159); p+=w*(rnd.yzw-.5)*vec3(1.6,1.1,1.6); float a=w*1.6; p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz; vS=mix(on.x,on.y,q);';
    const mk = (vs, fs, o) => new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vary + vs, fragmentShader: fs, ...o });
    this.g = new THREE.BufferGeometry();
    this.dust = new THREE.Points(this.g, mk(`void main(){ ${where} vec4 m=modelViewMatrix*vec4(p,1.); vD=(length(cameraPosition)+m.z)/1.55; gl_Position=projectionMatrix*m; gl_PointSize=max(vS*size*px*projectionMatrix[1][1]/-m.z,vS*1.2); if(vS<.01) gl_Position=vec4(2.); }`,
      'uniform vec3 ink, paper; uniform float flat_; varying float vD; void main(){ vec2 c=gl_PointCoord*2.-1.; float r=dot(c,c); if(r>1.) discard; float z=sqrt(1.-r); float l=clamp(dot(vec3(c.x,-c.y,z),normalize(vec3(-.45,.75,.55))),0.,1.); vec3 lit=mix(ink*.62,mix(ink,vec3(1.),.42),l*l); lit=mix(lit,paper,clamp(.24-vD*.24,0.,.5)); gl_FragColor=vec4(mix(lit,ink,flat_),1.); }'));
    this.dust.frustumCulled = false; this.scene.add(this.dust); this.n = 0; this.K = 1; this.room = { x: 0, y: 0, w: 1, h: 1 }; this.base = 0;
  }
  load(points, K) {
    const n = points.length / 3, m = Math.max(n, this.n), old = this.g.attributes.position?.array, pos = new Float32Array(m * 3), from = new Float32Array(m * 3), rnd = new Float32Array(m * 4), on = new Float32Array(m * 2), order = Uint32Array.from({ length: m }, (_, i) => i); for (let i = m - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]]; }
    for (let i = 0; i < m; i++) { const j = order[i]; for (let c = 0; c < 3; c++) { const src = j < n ? points[j * 3 + c] : null, was = old && i < this.n ? old[i * 3 + c] : null; pos[i * 3 + c] = src ?? was; from[i * 3 + c] = was ?? src; } on[i * 2] = old && i < this.n && this.live[i] ? 1 : 0; on[i * 2 + 1] = j < n ? 1 : 0; for (let c = 0; c < 4; c++) rnd[i * 4 + c] = Math.random(); }
    this.live = Array.from({ length: m }, (_, i) => on[i * 2 + 1]); const keep = []; this.g.dispose(); const S = (k, a, s) => this.g.setAttribute(k, new THREE.BufferAttribute(a, s)); S('position', pos, 3); S('from', from, 3); S('rnd', rnd, 4); S('on', on, 2); this.n = m; this.K = K; this.u.move.value = old ? 0 : 1; this.count = n;
  }
  size(tier = 0) { const e = this.r.domElement, w = e.clientWidth, h = e.clientHeight; if (!w || !h) return; this.w = w; this.h = h; this.r.setPixelRatio(Math.min(devicePixelRatio, 2) * [1, .75, .5][tier]); this.r.setSize(w, h, false); this.cam.aspect = w / h; }
  // how far this spot is from the nearest reading place, in radians, and which word that is
  near(yaw, pitch) { const st = Math.PI / this.K, k = Math.round(yaw / st), d = Math.hypot(yaw - k * st, pitch); return { d, k: ((k % this.K) + this.K) % this.K, back: Math.floor(k / this.K) % 2 !== 0 }; }
  draw(yaw, pitch) {
    // close to a reading place the lens goes long, until there is no perspective left and the cloud folds flat
    const { d } = this.near(yaw, pitch), open = smooth(.015, .42, d), fov = .9 + 33 * open, half = Math.tan(fov * Math.PI / 360), R = this.room, fw = R.w / this.w, fh = R.h / this.h, need = Math.max(1.06 / this.cam.aspect / fw, (HALF + .06) / fh) * (1 + .42 * open), D = need / half; this.cam.fov = fov; this.cam.near = Math.max(.05, D - 3); this.cam.far = D + 6; const ox = (R.x + R.w / 2) - this.w / 2, oy = (R.y + R.h / 2) - this.h / 2; this.cam.setViewOffset(this.w, this.h, -ox, -oy, this.w, this.h);
    this.cam.position.set(-Math.sin(yaw) * Math.cos(pitch) * D, Math.sin(pitch) * D, Math.cos(yaw) * Math.cos(pitch) * D); this.cam.lookAt(0, 0, 0); this.cam.updateProjectionMatrix();
    const st = Math.PI / this.K, q = yaw / st, i = Math.floor(q), f = smooth(.2, .8, q - i), at = k => INKS[(((k % this.K) + this.K) % this.K + this.base) % INKS.length], a = at(i), b = at(i + 1); this.u.paper.value.copy(lin(a[0])).lerp(lin(b[0]), f); this.u.ink.value.copy(lin(a[1])).lerp(lin(b[1]), f); this.scene.background.copy(this.u.paper.value); this.u.flat_.value = 1 - smooth(.01, .2, d); this.u.px.value = this.r.domElement.height; this.r.render(this.scene, this.cam);
  }
}
