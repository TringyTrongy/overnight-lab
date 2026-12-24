import * as THREE from 'three';
const box = (w, h, d, x, y, z, c, rx = 0, rz = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: .32 })); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); return m; };
export class Skier {  // faces +z
  constructor(color, dark, pants = '#24324f') {
    this.group = new THREE.Group(); const b = this.body = new THREE.Group(); this.group.add(b);
    for (const s of [-1, 1]) { this.group.add(box(.13, .05, 2.1, s * .24, .06, .15, dark), box(.13, .05, .35, s * .24, .14, 1.32, dark, -.5)); b.add(box(.2, .62, .24, s * .22, .42, .05, pants, .28), box(.21, .55, .26, s * .22, .86, -.02, pants, -.5), box(.17, .24, .36, s * .23, .17, .06, '#0e1626'), box(.16, .55, .17, s * .42, 1.32, .16, color, -.75, s * .22), box(.035, 1.25, .035, s * .55, .95, .1, '#8d99ad', .62)); }
    b.add(box(.56, .68, .36, 0, 1.38, -.02, color, .42), box(.5, .16, .34, 0, 1.08, -.14, dark, .42)); const head = new THREE.Mesh(new THREE.SphereGeometry(.2, 12, 10), new THREE.MeshLambertMaterial({ color: dark })); head.position.set(0, 1.86, .2); b.add(head, box(.3, .12, .1, 0, 1.87, .37, '#9fd4ff'));
    const sh = new THREE.Mesh(new THREE.CircleGeometry(.95, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#22345f', transparent: true, opacity: .32, depthWrite: false })); sh.position.y = .05; sh.scale.set(.75, 1, 1.15); this.shadow = sh; this.group.add(sh);
  }
  place(x, y, z, yaw, nx, nz, lean = 0, tuck = 0) { const g = this.group; g.position.set(x, y, z); const up = new THREE.Vector3(-nx, 1, -nz).normalize(), f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)); f.addScaledVector(up, -f.dot(up)).normalize(); const r = new THREE.Vector3().crossVectors(up, f); g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, up, f)); this.body.rotation.z = lean; this.body.scale.y = 1 - tuck * .18; }
}
export class Track {  // a ribbon laid on the snow
  constructor(color, width = .5) { this.max = 1400; this.n = 0; this.w = width; const g = this.geo = new THREE.BufferGeometry(); this.p = new Float32Array(this.max * 6); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage)); const ix = []; for (let i = 0; i < this.max - 1; i++) ix.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); g.setIndex(ix); g.setDrawRange(0, 0); this.pts = []; this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })); this.mesh.frustumCulled = false; }
  add(x, z, M) { const l = this.pts.at(-1); if (l && (l[0] - x) ** 2 + (l[1] - z) ** 2 < .5 || this.n >= this.max) return; this.pts.push([x, z]); this.lay(this.n, M); if (this.n) this.lay(this.n - 1, M); this.n++; this.geo.setDrawRange(0, Math.max(0, (this.n - 1) * 6)); this.geo.attributes.position.needsUpdate = true; }
  lay(i, M) { const a = this.pts[Math.max(0, i - 1)], b = this.pts[Math.min(this.pts.length - 1, i + 1)], q = this.pts[i]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx *= this.w / l; dz *= this.w / l; const x = q[0], z = q[1]; this.p.set([x - dz, M.height(x - dz, z + dx) + this.up, z + dx, x + dz, M.height(x + dz, z - dx) + this.up, z - dx], i * 6); }
  up = .07;
  widen(w, up, M) { this.w = w; this.up = up; for (let i = 0; i < this.n; i++) this.lay(i, M); this.geo.attributes.position.needsUpdate = true; }
}
