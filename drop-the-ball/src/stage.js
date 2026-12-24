// The run, drawn in 3D. One unit is ten centimetres.
import { WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, InstancedMesh, PlaneGeometry, CylinderGeometry, SphereGeometry, BoxGeometry, LatheGeometry, CircleGeometry, TorusGeometry, ExtrudeGeometry, Shape, MeshStandardMaterial, MeshBasicMaterial, DirectionalLight, HemisphereLight, Vector2, Vector3, Matrix4, Object3D, BackSide, CanvasTexture, SRGBColorSpace, RepeatWrapping, PMREMGenerator, PCFShadowMap, NeutralToneMapping } from '../vendor/three.js';
import { BALL, THICK, where } from './physics.js';
import { WALL, NIGHT, color, STROBE } from './looks.js';

const S = 10, Z = 0.62, DEEP = 0.62, FOV = 26; // bars stand this far off the wall, this deep

function peg() { // a square of pegboard with one hole
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
  const g = x.createRadialGradient(64, 62, 1, 64, 64, 8); g.addColorStop(0, '#7a64c8'); g.addColorStop(0.8, '#9382d4'); g.addColorStop(1, '#fff'); x.fillStyle = g; x.beginPath(); x.arc(64, 64, 8, 0, 7); x.fill();
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; return t;
}
function plank(long, thick, deep) { // a bar with soft edges
  const w = long / 2, h = thick / 2, r = h * 0.55, s = new Shape(); s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
  const e = 0.025, g = new ExtrudeGeometry(s, { depth: deep - e * 2, bevelEnabled: true, bevelSize: e, bevelThickness: e, bevelOffset: -e, bevelSegments: 2, curveSegments: 4 }); g.translate(0, 0, -deep / 2 + e); return g;
}

export function stage(canvas) {
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; gl.toneMapping = NeutralToneMapping;
  const scene = new Scene(), cam = new PerspectiveCamera(FOV, 1, 0.5, 900), day = new Color(WALL), night = new Color(NIGHT), tint = new Color();

  // something for the brass to reflect: a bright shop with two long windows
  { const box = new Scene(); box.add(new Mesh(new BoxGeometry(30, 30, 30), new MeshBasicMaterial({ color: '#a793e6', side: BackSide }))); for (const [x, y, z, w, h, c] of [[-8, 9, 9, 7, 9, '#ffffff'], [9, 5, 10, 4, 12, '#fff1d0'], [0, -13, 6, 26, 5, '#4a358f']]) { const m = new Mesh(new BoxGeometry(w, h, 0.5), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(c === '#4a358f' ? 1 : 5) })); m.position.set(x, y, z); m.lookAt(0, 0, 0); box.add(m); } const p = new PMREMGenerator(gl); scene.environment = p.fromScene(box, 0.03).texture; scene.environmentIntensity = 0.55; p.dispose(); }

  const sun = new DirectionalLight('#fff4de', 2.7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target); scene.add(new HemisphereLight('#efe8ff', '#8d74dd', 1.25));

  const holes = peg(), wall = new Mesh(new PlaneGeometry(1, 1), new MeshStandardMaterial({ map: holes, roughness: 0.92 })); wall.receiveShadow = true; scene.add(wall);
  const brass = new MeshStandardMaterial({ color: '#ffc02e', metalness: 0.5, roughness: 0.22, envMapIntensity: 1.5 }), ball = new Mesh(new SphereGeometry(BALL * S, 40, 28), brass); ball.castShadow = true; scene.add(ball);
  const pin = new MeshStandardMaterial({ color: '#f4efff', roughness: 0.4, metalness: 0.1 }), pins = new InstancedMesh(new CylinderGeometry(0.035, 0.035, Z + DEEP * 0.45, 10).rotateX(Math.PI / 2), pin, 260); pins.castShadow = true; pins.frustumCulled = false; scene.add(pins);
  const dots = new InstancedMesh(new SphereGeometry(0.036, 8, 6), new MeshBasicMaterial({ color: '#ffffff' }), 6000); dots.frustumCulled = false; dots.count = 0; scene.add(dots);
  const rings = Array.from({ length: 8 }, () => { const m = new Mesh(new TorusGeometry(1, 0.045, 6, 40), new MeshBasicMaterial({ transparent: true, depthWrite: false })); m.visible = false; scene.add(m); return m; });
  // the jaws that hold the ball, and the cup that catches it
  const jaws = new Group(); for (const k of [-1, 1]) { const m = new Mesh(new BoxGeometry(0.09, 0.3, 0.4), pin); m.position.x = k * 0.24; m.castShadow = true; const a = new Mesh(new BoxGeometry(0.09, 0.09, Z + 0.1), pin); a.position.set(k * 0.24, 0.1, -Z / 2); a.castShadow = true; jaws.add(m, a); } scene.add(jaws);
  const bowl = new Mesh(new LatheGeometry([[0.02, 0], [0.4, 0.02], [0.52, 0.12], [0.62, 0.6], [0.66, 0.86], [0.7, 0.88], [0.7, 0.84], [0.66, 0.6], [0.56, 0.08], [0.42, -0.04], [0.02, -0.05]].map(([x, y]) => new Vector2(x, y)), 48), new MeshStandardMaterial({ color: '#ff5a4d', roughness: 0.35, side: 2 })); bowl.castShadow = bowl.receiveShadow = true; scene.add(bowl);
  const shelf = new Mesh(new BoxGeometry(1.7, 0.1, 1.4), pin); shelf.castShadow = shelf.receiveShadow = true; scene.add(shelf);

  let run = null, bars = [], fall = null; const planks = new Map(), M = new Matrix4(), O = new Object3D(), v = new Vector3(), right = new Vector3(), up = new Vector3();
  const look = new Vector3(0.17, 0.27, 1).normalize();

  return {
    size(w, h, dpr) { gl.setPixelRatio(dpr); gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); },
    build(next) {
      for (const b of bars) { scene.remove(b.mesh); b.mesh.material.dispose(); } run = next; let k = 0;
      bars = run.bars.map((b) => {
        const soft = b.note === null, key = b.long.toFixed(5) + soft; if (!planks.has(key)) planks.set(key, plank(b.long * S, THICK * S, soft ? DEEP * 0.8 : DEEP));
        const c = new Color(color(b.note)), mesh = new Mesh(planks.get(key), new MeshStandardMaterial(soft ? { color: c, roughness: 1 } : { color: c, roughness: 0.3, metalness: 0.25, emissive: c, emissiveIntensity: 0 }));
        mesh.position.set(b.x * S, b.y * S, Z); mesh.rotation.z = -b.tilt; mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
        const pegs = []; for (const side of [-1, 1]) { const a = side * b.long * 0.276; if (k < 260) { pegs.push([k++, b.x * S + b.ny * a * S - b.nx * 0.1, b.y * S - b.nx * a * S - b.ny * 0.1]); } } // bars rest where they stay still while ringing
        return { mesh, pegs, glow: 0, b };
      });
      pins.count = k; bowl.position.set(run.cup.x * S, run.cup.y * S - 0.86, Z); shelf.position.set(run.cup.x * S, run.cup.y * S - 0.97, 0.7); jaws.position.set(run.start.x * S, run.start.y * S, Z); dots.count = 0; fall = null;
    },
    follow(next, fat = 1) { fall = next; if (!fall) { dots.count = 0; return; } const n = Math.min(6000, Math.floor(fall.time / fall.beat)); for (let i = 0; i < n; i++) { const p = where(fall, i * fall.beat); dots.setMatrixAt(i, M.makeScale(fat, fat, fat).setPosition(p.x * S, p.y * S, Z)); } dots.instanceMatrix.needsUpdate = true; dots.count = 0; },
    // t: seconds since the drop, or -1 while the ball is held. grown: seconds since the bars started to appear
    draw({ t, grown, view, dark, held }) {
      tint.copy(day).lerp(night, dark); wall.material.color.copy(tint); scene.background = tint; sun.intensity = 2.7 + dark * 0.5;
      const far = (view.high * S) / 2 / Math.tan((FOV * Math.PI) / 360); right.set(1, 0, 0).cross(look).set(look.z, 0, -look.x).normalize(); up.crossVectors(look, right).normalize();
      v.set(view.x * S, view.y * S, Z).addScaledVector(up, (view.shift || 0) * view.high * S).addScaledVector(right, -(view.side || 0) * view.high * cam.aspect * S); cam.position.copy(v).addScaledVector(look, far); cam.up.set(0, 1, 0); cam.lookAt(v); cam.near = far * 0.3; cam.far = far * 3; cam.updateProjectionMatrix();
      const span = view.high * S * Math.max(1, cam.aspect) * 2.4; wall.scale.set(span, span, 1); wall.position.set(v.x, v.y, 0); holes.repeat.set(span, span); holes.offset.set((v.x - span / 2) % 1, (v.y - span / 2) % 1);
      const half = view.high * S * Math.max(0.62, cam.aspect * 0.62), sc = sun.shadow.camera; sun.target.position.copy(v); sun.position.set(v.x - far * 0.42, v.y + far * 0.62, far * 0.95); if (Math.abs(sc.right - half) > half * 0.02) { sc.left = sc.bottom = -half; sc.right = sc.top = half; sc.near = 0.1; sc.far = far * 3; sc.updateProjectionMatrix(); }
      bars.forEach((o, i) => {
        const age = grown - i * (0.9 / Math.max(12, bars.length)), g = age <= 0 ? 0 : age >= 0.42 ? 1 : 1 + 2.2 * (age / 0.42 - 1) ** 3 + 1.2 * (age / 0.42 - 1) ** 2, soft = o.b.note === null;
        o.mesh.visible = g > 0.01; o.mesh.scale.setScalar(Math.max(0.01, g)); let glow = 0; if (fall && t >= 0) for (const h of fall.of[i] || []) if (h <= t) glow = Math.max(glow, Math.exp((h - t) * 5) * (t - h < 3 ? 1 : 0));
        if (!soft) { o.mesh.material.emissiveIntensity = glow * 1.5; } o.mesh.position.z = Z; o.mesh.position.x = o.b.x * S - o.b.nx * 0.05 * glow * Math.cos(glow * 40); o.mesh.position.y = o.b.y * S - o.b.ny * 0.05 * glow * Math.cos(glow * 40);
        for (const [k, x, y] of o.pegs) { O.position.set(x, y, (Z + DEEP * 0.45) / 2); O.scale.set(g, g, Math.max(0.01, g)); O.updateMatrix(); pins.setMatrixAt(k, O.matrix); }
      }); pins.instanceMatrix.needsUpdate = true;
      const p = !fall || t < 0 ? run.start : t >= fall.time && fall.end === 'cup' ? { x: run.cup.x + (where(fall, fall.time).x - run.cup.x) * Math.max(0, 1 - (t - fall.time) * 4), y: Math.max(run.cup.y - 0.066, run.cup.y - (t - fall.time) * 1.6) } : where(fall, Math.min(t, fall.time));
      ball.position.set(p.x * S, p.y * S, Z); ball.visible = grown > 0.2 || grown < 0; dots.count = fall && t >= 0 ? Math.min(6000, Math.floor(Math.min(t, fall.time) / fall.beat)) : 0;
      const open = held ? 0 : Math.min(1, Math.max(0, t) * 9); jaws.visible = ball.visible; bowl.visible = shelf.visible = grown > 0; jaws.children.forEach((m, i) => { m.position.x = (i < 2 ? -1 : 1) * (0.235 + open * 0.13); });
      for (const m of rings) m.visible = false; if (fall && t >= 0) { let k = 0; for (let i = fall.hits.length - 1; i >= 0 && k < 8; i--) { const h = fall.hits[i], a = t - h.t; if (a < 0) continue; if (a > 0.7) break; if (run.bars[h.bar].note === null) continue; const m = rings[k++], u = a / 0.7; m.visible = true; m.position.set(h.x * S, h.y * S - 0.1, Z); m.scale.set(0.25 + 1.15 * Math.sqrt(u), 0.25 + 1.15 * Math.sqrt(u), 1); m.material.color.set('#ffffff'); m.material.opacity = (1 - u) ** 2 * 0.75; } }
      gl.render(scene, cam);
    },
  };
}
