import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
const S = 32, LEN = 6.4;
export class Loom {
  constructor(canvas, n) {
    this.n = n; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); r.setClearColor('#ffffff'); r.outputColorSpace = THREE.LinearSRGBColorSpace; THREE.ColorManagement.enabled = false;
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(32, 1, .1, 100); this.con = new OrbitControls(this.cam, canvas); Object.assign(this.con, { enableDamping: true, enablePan: false, minDistance: 5, maxDistance: 34 });
    const V = n * (S + 1); this.goal = new Float32Array(V * 5); this.now = new Float32Array(V * 5); this.pos = new Float32Array(V * 3); this.col = new Float32Array(V * 3); const along = new Float32Array(V), idx = new Uint32Array(n * S * 2); let q = 0;
    for (let k = 0; k < n; k++) for (let i = 0; i <= S; i++) { const v = k * (S + 1) + i; along[v] = i / S; if (i < S) { idx[q++] = v; idx[q++] = v + 1; } }
    const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('along', new THREE.BufferAttribute(along, 1)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.u = { t: { value: 1 }, ink: { value: .3 }, size: { value: 5 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, vertexShader: 'attribute vec3 color; attribute float along; varying vec3 c; varying float a; void main(){ c=clamp(color,0.,1.); a=along; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform float t, ink; varying vec3 c; varying float a; void main(){ float on=smoothstep(t+.02,t-.02,a); gl_FragColor=vec4(c, ink*mix(.13,.55+.45*a,on)); }' });
    this.lines = new THREE.LineSegments(g, m); this.lines.frustumCulled = false; this.scene.add(this.lines);
    const bg = this.bg = new THREE.BufferGeometry(); this.bp = new Float32Array(n * 3); this.bc = new Float32Array(n * 3); bg.setAttribute('position', new THREE.BufferAttribute(this.bp, 3).setUsage(THREE.DynamicDrawUsage)); bg.setAttribute('color', new THREE.BufferAttribute(this.bc, 3).setUsage(THREE.DynamicDrawUsage));
    this.beads = new THREE.Points(bg, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: 'attribute vec3 color; varying vec3 c; uniform float size; void main(){ c=clamp(color,0.,1.); vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=size*13.2/-p.z; gl_Position=projectionMatrix*p; }', fragmentShader: 'varying vec3 c; void main(){ vec2 q=gl_PointCoord-.5; if(dot(q,q)>.25) discard; gl_FragColor=vec4(c,1.); }' })); this.beads.frustumCulled = false; this.scene.add(this.beads);
    const fr = v => new THREE.BufferGeometry().setFromPoints([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y]) => new THREE.Vector3(x * 1.75, y * 1.75, 0))); const mk = (c, o) => new THREE.Line(fr(), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o }));
    this.frame = mk('#1b1b1f', 1); const a = mk('#1b1b1f', .22), b = mk('#1b1b1f', .22); a.position.z = -LEN / 2; b.position.z = LEN / 2; const rails = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, y]) => [new THREE.Vector3(x * 1.75, y * 1.75, -LEN / 2), new THREE.Vector3(x * 1.75, y * 1.75, LEN / 2)])), new THREE.LineBasicMaterial({ color: '#1b1b1f', transparent: true, opacity: .12 }));
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide })); this.scene.add(a, b, rails, this.sheet, this.frame); this.sway = true; this.has = false; this.yaw = -.7; this.clock = 0;
    this.con.addEventListener('start', () => { this.sway = false; });
  }
  take(p) { this.goal.set(p); if (!this.has) { this.now.set(p); this.has = true; } }
  size(tier = 0) { const e = this.r.domElement, w = e.clientWidth, h = e.clientHeight; if (!w || !h) return; this.pr = Math.min(devicePixelRatio, 2) * [1, .7, .5][tier]; this.r.setPixelRatio(this.pr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.dist = 13.2 * Math.max(1, 1.05 / this.cam.aspect); this.cam.setViewOffset(w, h, 0, h * (this.cam.aspect < 1.05 ? .07 : .045), w, h); this.u.ink.value = this.pr > 1.4 ? .42 : .3; this.cam.updateProjectionMatrix(); this.aim(); }
  aim() { const y = this.yaw; this.cam.position.set(Math.sin(y) * this.dist, this.dist * .16, Math.cos(y) * this.dist); this.con.target.set(0, 0, 0); this.cam.lookAt(0, 0, 0); }
  draw(dt, t) {
    if (this.sway) { this.clock += dt; this.yaw += (-.92 + .62 * t + Math.sin(this.clock * .3) * .08 - this.yaw) * (1 - Math.exp(-dt * 1.6)); this.aim(); } else this.con.update(dt);
    const A = this.now, G = this.goal, P = this.pos, C = this.col, k = 1 - Math.exp(-dt * 5), V = this.n * (S + 1), BP = this.bp, BC = this.bc, z = (t - .5) * LEN, q = Math.min(S - 1e-4, t * S), i0 = q | 0, f = q - i0;
    for (let i = 0; i < V * 5; i++) A[i] += (G[i] - A[i]) * k;
    for (let v = 0, a = 0, p = 0; v < V; v++, a += 5, p += 3) { P[p] = A[a]; P[p + 1] = A[a + 1]; P[p + 2] = ((v % (S + 1)) / S - .5) * LEN; C[p] = A[a + 2] * .5 + .5; C[p + 1] = A[a + 3] * .5 + .5; C[p + 2] = A[a + 4] * .5 + .5; }
    for (let j = 0; j < this.n; j++) { const a = (j * (S + 1) + i0) * 5, b = a + 5, p = j * 3; BP[p] = A[a] + (A[b] - A[a]) * f; BP[p + 1] = A[a + 1] + (A[b + 1] - A[a + 1]) * f; BP[p + 2] = z + .01; for (let c = 0; c < 3; c++) BC[p + c] = (A[a + 2 + c] + (A[b + 2 + c] - A[a + 2 + c]) * f) * .5 + .5; }
    for (const g of [this.g, this.bg]) { g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; } this.u.t.value = t; this.u.size.value = 4.5 * this.pr * this.r.domElement.clientHeight / 700 * 13.2 / this.dist * (this.cam.aspect < 1 ? 1.2 : 1); this.frame.position.z = this.sheet.position.z = z; this.lines.visible = this.beads.visible = this.has; this.r.render(this.scene, this.cam);
  }
}
