import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const LIN = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }
const MAX = 9000, BITS = 5000;

export class Stage {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.small = Math.min(innerWidth, innerHeight) < 600;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(30, 1, 1, 600);
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; this.scene.environmentIntensity = .42;
    this.key = new THREE.DirectionalLight('#fff4e2', 2.6); this.key.position.set(26, 62, 40); this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(this.small ? 1024 : 2048); this.key.shadow.radius = 5; this.key.shadow.bias = -.0006; this.key.shadow.normalBias = .35;
    Object.assign(this.key.shadow.camera, { left: -34, right: 34, top: 40, bottom: -30, near: 5, far: 170 });
    this.rim = new THREE.DirectionalLight('#ffffff', 1.3); this.rim.position.set(-40, 26, -46);
    this.scene.add(this.key, this.rim, new THREE.HemisphereLight('#ffffff', '#8890a0', .55));
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: .07, enablePan: false, minPolarAngle: .35, maxPolarAngle: 1.62, autoRotateSpeed: .9 });

    this.u = { occ: { value: null }, dims: { value: new THREE.Vector3(1, 1, 1) }, org: { value: new THREE.Vector3() }, tint: { value: new THREE.Color() } };
    const occGLSL = `uniform sampler3D occ; uniform vec3 dims, org; float solid(vec3 p){ vec3 q=(p-org)/dims; return (any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))?0.:texture(occ,q).r; }`;
    const mat = this.mat = new THREE.MeshStandardMaterial({ roughness: .5, metalness: 0 });
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow; varying vec3 vW, vN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow=glow; vW=(instanceMatrix*vec4(position,1.)).xyz; vN=normalize(normal);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler3D; ${occGLSL} varying float vGlow; varying vec3 vW, vN;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 nn=normalize(vN); float o=solid(vW+nn*.9)*.34+solid(vW+nn*1.9)*.3+solid(vW+nn*3.6)*.22+solid(vW+nn*3.+vec3(0,2.4,0))*.16;
          float ao=clamp(1.-o*1.15,.12,1.); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),vGlow*.55);`)
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=ao; reflectedLight.directDiffuse*=mix(ao,1.,.45); reflectedLight.indirectSpecular*=ao*ao;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.95,.85)*vGlow*vGlow*.5;');
    };
    this.cells = this.inst(new RoundedBoxGeometry(1, 1, 1, 1, .13), mat, MAX); this.cells.castShadow = this.cells.receiveShadow = true;
    const bitMat = mat.clone(); bitMat.onBeforeCompile = () => {};
    this.bits = this.inst(new RoundedBoxGeometry(1, 1, 1, 1, .13), bitMat, BITS); this.bits.castShadow = true;
    this.debris = []; this.group = new THREE.Group(); this.group.add(this.cells); this.scene.add(this.group, this.bits);

    // the dish the specimen sits on
    this.dish = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ roughness: .82, envMapIntensity: .55 })); this.dish.receiveShadow = true;
    this.dish.material.onBeforeCompile = s => { Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler3D; ${occGLSL} varying vec3 vW;`)
        .replace('#include <color_fragment>', `#include <color_fragment>\nfloat o=0.; for(int i=0;i<5;i++){ float h=1.2+float(i)*float(i)*.75; o+=(solid(vW+vec3(0,h,0))+solid(vW+vec3(h*.6,h,0))+solid(vW+vec3(-h*.6,h,0))+solid(vW+vec3(0,h,h*.6))+solid(vW+vec3(0,h,-h*.6)))*.2/(1.+float(i)*.7); } diffuseColor.rgb*=1.-clamp(o*.42,0.,.8);`); };
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(260, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: .28 })); this.floor.receiveShadow = true; this.floor.position.y = -2.2;
    this.scene.add(this.dish, this.floor);
    this.ray = new THREE.Raycaster(); this.epoch = 0; this.clock = performance.now();
    this.trail = document.getElementById('trail');
  }
  inst(geo, mat, n) {
    const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    m.glow = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('glow', m.glow); return m;
  }
  load(sp, dims, target) {
    this.dims = dims; const [X, Y, Z] = dims, N = X * Y * Z; this.N = N;
    this.rgba = new Uint8Array(N * 5); this.size = new Float32Array(N); this.vel = new Float32Array(N); this.dead = new Int32Array(N).fill(-1);
    this.org = new THREE.Vector3(-X / 2, -1, -Z / 2); this.u.org.value.copy(this.org); this.u.dims.value.set(X, Y, Z);
    this.u.occ.value?.dispose(); this.occ = new Uint8Array(N); const t = new THREE.Data3DTexture(this.occ, X, Y, Z); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; this.u.occ.value = t;
    let top = 0, rad = 0; for (let i = 0; i < N; i++) if (target[i * 4 + 3] > 127) { const y = (i / X | 0) % Y; top = Math.max(top, y); rad = Math.max(rad, Math.hypot(i % X - (X - 1) / 2, (i / (X * Y) | 0) - (Z - 1) / 2)); }
    this.top = top; this.radius = rad; const R = rad + 4;
    this.dish.geometry.dispose(); this.dish.geometry = new THREE.LatheGeometry([[0, -2.2], [R - .6, -2.2], [R, -1.7], [R, .55], [R - .35, .9], [R - .9, .9], [R - 1.25, .55], [R - 1.25, 0], [0, 0]].map(p => new THREE.Vector2(...p)), 96);
    this.scene.background = new THREE.Color(sp.bg); this.dish.material.color.set(sp.dish); this.floor.material.color.set(sp.shade);
    this.key.color.set(sp.light || '#fff4e2'); this.yaw = sp.yaw; this.debris = []; this.frameCamera(true);
  }
  frameCamera(reset) {
    if (!this.dims) return; const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight, wide = w > h * 1.1, a = w / h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.small ? 2 : 1.75) * [1, .8, .62, .4][this.tier]); this.renderer.setSize(w, h, false); this.camera.aspect = a;
    // fit the creature into the space the words and buttons leave free
    const box = q => { const e = document.querySelector(q), r = e?.getBoundingClientRect(); return r?.height ? r : null; }, clean = document.body.classList.contains('clean');
    const intro = box('#intro'), kinds = box('#species'), tools = box('#tools'), lab = box('#lab'), foot = box('#vitals'), y0 = wide ? h * .08 : Math.max(h * .1, intro?.bottom || 0) + 6, y1 = wide ? h * .86 : (lab || kinds || tools || foot || { top: h }).top - 6;
    const span = Math.max(h * .22, y1 - y0) / h, W = wide ? .5 : .97, half = Math.tan(this.camera.fov * Math.PI / 360), rad = this.radius + 4.6, tall = this.top / 2 + 3 + rad * .3;
    const d = Math.max(tall / (half * span), rad / (half * a * W)) + rad * .5; this.controls.minDistance = d * .45; this.controls.maxDistance = d * 1.7;
    const c = this.controls.target.set(0, this.top * .47 - 1, 0), dx = wide ? -w * (clean && !intro ? 0 : .13) : 0;
    this.camera.setViewOffset(w, h, dx, h / 2 - (y0 + Math.max(h * .22, y1 - y0) / 2), w, h);
    if (reset) this.camera.position.set(Math.sin(this.yaw) * d * .93, c.y + d * .34, Math.cos(this.yaw) * d * .93); this.camera.updateProjectionMatrix();
  }
  accept(buf, epoch) {
    const s = new Uint8Array(buf); this.rgba.set(s);
    for (let i = 0; i < this.N; i++) { if (this.dead[i] > epoch) this.rgba[i * 5 + 3] = 0; this.occ[i] = this.rgba[i * 5 + 3]; }
    this.u.occ.value.needsUpdate = true;
  }
  at(i, v) { const [X, Y] = this.dims; return v.set(i % X, (i / X | 0) % Y, i / (X * Y) | 0).addScalar(.5).add(this.org); }
  setRay(x, y) { const e = this.renderer.domElement, r = e.getBoundingClientRect(); this.ray.setFromCamera({ x: (x - r.left) / r.width * 2 - 1, y: 1 - (y - r.top) / r.height * 2 }, this.camera); return this.ray.ray; }
  pick(x, y) {  // march the ray through the grid to the first solid cell
    if (!this.dims) return -1; const { origin: o, direction: d } = this.setRay(x, y), [X, Y, Z] = this.dims, p = o.clone().sub(this.org);
    let t0 = 0, t1 = 1e9; for (const [k, m] of [['x', X], ['y', Y], ['z', Z]]) { const a = -p[k] / d[k], b = (m - p[k]) / d[k]; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    for (let t = t0 + .01; t < t1; t += .2) { const i = Math.floor(p.x + d.x * t) + X * (Math.floor(p.y + d.y * t) + Y * Math.floor(p.z + d.z * t)); if (this.rgba[i * 5 + 3] > 120) return i; }
    return -1;
  }
  bite(i, R) { const [X, Y] = this.dims, cx = i % X, cy = (i / X | 0) % Y, cz = i / (X * Y) | 0; return this.cut((x, y, z) => (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 < R * R, 'bite', this.at(i, new THREE.Vector3())); }
  slice(ax, ay, bx, by) {  // the swipe and the eye define a plane; the smaller side falls away
    const a = this.setRay(ax, ay).direction.clone(), b = this.setRay(bx, by).direction.clone(), o = this.camera.position, n = a.cross(b).normalize(), v = new THREE.Vector3(); if (!n.lengthSq()) return [];
    let pos = 0, neg = 0; for (let i = 0; i < this.N; i++) if (this.rgba[i * 5 + 3] > 120) this.at(i, v).sub(o).dot(n) > 0 ? pos++ : neg++;
    if (!pos || !neg) return []; const s = pos <= neg ? 1 : -1; n.multiplyScalar(s);
    return this.cut((x, y, z) => v.set(x + .5, y + .5, z + .5).add(this.org).sub(o).dot(n) > 0, 'slice', n);
  }
  cut(inside, kind, ref) {
    const out = [], v = new THREE.Vector3(), [X, Y] = this.dims, cen = new THREE.Vector3(); this.epoch++; let solid = 0;
    for (let i = 0; i < this.N; i++) { if (!inside(i % X, (i / X | 0) % Y, i / (X * Y) | 0)) continue; out.push(i); this.dead[i] = this.epoch; if (this.rgba[i * 5 + 3] > 120) { cen.add(this.at(i, v)); solid++; } }
    if (solid) {
      cen.divideScalar(solid); const spin = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), kind === 'slice' ? ref : cen).normalize().multiplyScalar(kind === 'slice' ? 1.1 : 0), keep = Math.max(1, solid / 2400);
      for (let k = 0; k < out.length; k++) { const i = out[k]; if (this.rgba[i * 5 + 3] <= 120 || (keep > 1 && Math.random() > 1 / keep)) continue;
        this.at(i, v); const vel = kind === 'slice' ? new THREE.Vector3(ref.x * 9, Math.max(2, ref.y * 9 + 3), ref.z * 9).add(new THREE.Vector3().crossVectors(spin, v.clone().sub(cen)))
          : v.clone().sub(ref).multiplyScalar(2.2).add(new THREE.Vector3(v.x * .55, 9 + Math.random() * 9, v.z * .55)).addScalar((Math.random() - .5) * 5);
        this.debris.push({ p: v.clone(), v: vel, r: new THREE.Vector3(), w: kind === 'slice' ? spin.clone() : new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(12), life: 1.7 + Math.random() * 1.3, c: [LIN[this.rgba[i * 5]], LIN[this.rgba[i * 5 + 1]], LIN[this.rgba[i * 5 + 2]]] }); }
      if (this.debris.length > BITS) this.debris.splice(0, this.debris.length - BITS);
    }
    for (const i of out) { this.rgba[i * 5 + 3] = 0; this.size[i] = 0; this.vel[i] = 0; this.occ[i] = 0; } this.u.occ.value.needsUpdate = true;
    out.solid = solid; return out;
  }
  render(now) {
    this.pace(now - this.clock); const dt = Math.min(.05, (now - this.clock) / 1000); this.clock = now; this.controls.update(dt); if (!this.dims) return;
    const [X, Y, Z] = this.dims, N = this.N, S = this.size, V = this.vel, A = this.rgba, M = this.cells.instanceMatrix.array, K = this.cells.instanceColor.array, G = this.cells.glow.array, XY = X * Y; let n = 0;
    const k = 1 - Math.exp(-dt * 60 * .22);
    for (let i = 0; i < N; i++) {
      const goal = A[i * 5 + 3] / 255; if (!goal && S[i] < .02) { S[i] = V[i] = 0; continue; }
      V[i] = V[i] * .62 + (goal - S[i]) * k; S[i] = Math.max(0, Math.min(1.12, S[i] + V[i])); const s = S[i]; if (s < .04) continue;
      if (s > .97 && S[i - 1] > .97 && S[i + 1] > .97 && S[i - X] > .97 && S[i + X] > .97 && S[i - XY] > .97 && S[i + XY] > .97) continue;
      if (n >= MAX) break; const o = n * 16; M[o] = M[o + 5] = M[o + 10] = s; M[o + 15] = 1; M[o + 1] = M[o + 2] = M[o + 3] = M[o + 4] = M[o + 6] = M[o + 7] = M[o + 8] = M[o + 9] = M[o + 11] = 0;
      M[o + 12] = i % X + .5 + this.org.x; M[o + 13] = (i / X | 0) % Y + .5 + this.org.y; M[o + 14] = (i / XY | 0) + .5 + this.org.z;
      const q = i * 5, h = A[q + 4] / 255; K[n * 3] = LIN[A[q]]; K[n * 3 + 1] = LIN[A[q + 1]]; K[n * 3 + 2] = LIN[A[q + 2]]; G[n] = this.glowGain * Math.min(1, h * 1.2); n++;
    }
    this.flush(this.cells, n);
    const D = this.debris, B = this.bits, m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(); let m = 0; const R = this.radius + 2.7;
    for (let i = D.length; i--;) { const d = D[i]; d.life -= dt; if (d.life <= 0) { D[i] = D[D.length - 1]; D.pop(); continue; }
      d.v.y -= 46 * dt; d.p.addScaledVector(d.v, dt); d.r.addScaledVector(d.w, dt); const fl = Math.hypot(d.p.x, d.p.z) < R ? .5 : -1.7;
      if (d.p.y < fl) { d.p.y = fl; if (d.v.y < -5) { d.v.y *= -.32 - Math.random() * .2; d.v.x += (Math.random() - .5) * 9; d.v.z += (Math.random() - .5) * 9; d.w.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(14); } else { d.v.y = 0; d.v.x *= .86; d.v.z *= .86; d.w.multiplyScalar(.8); } }
      const s = Math.min(1, d.life * 2.2); m4.compose(d.p, q4.setFromEuler(e.set(d.r.x, d.r.y, d.r.z)), sc.setScalar(s * .96)); m4.toArray(B.instanceMatrix.array, m * 16); B.instanceColor.array.set(d.c, m * 3); m++; }
    this.flush(B, m); this.renderer.render(this.scene, this.camera);
  }
  // quality steps down by itself when the device can't keep up
  tier = 0; slow = 0; setTier(t) { this.tier = t; const s = this.key.shadow, m = [this.small ? 1024 : 2048, 1024, 1024, 512][t]; if (s.mapSize.x !== m) { s.mapSize.setScalar(m); s.map?.dispose(); s.map = null; } this.renderer.shadowMap.autoUpdate = t < 2; this.frameCamera(false); }
  pace(ms) { if (document.hidden || ms > 1000) return; this.slow = ms > 30 ? this.slow + 1 : Math.max(0, this.slow - 2); if (this.slow > 24 && this.tier < 3) { this.slow = 0; this.setTier(this.tier + 1); } this.odd = !this.odd; if (this.tier > 1) this.renderer.shadowMap.needsUpdate = this.odd; }
  glowGain = 1;
  flush(mesh, n) { mesh.count = n; for (const [a, w] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3], [mesh.glow, 1]]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * w); a.needsUpdate = n > 0; } }
}
