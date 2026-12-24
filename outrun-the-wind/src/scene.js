// The dry lake, the cart, the balloon and the dust that shows which way the air goes.
// The cart always sits at x = 0 and everything else slides past it. One unit is a metre.
import * as T from '../vendor/three.js';
import { CART } from './cart.js';

export const SKY = '#1d43e0', PALE = '#cfdcff', SALT = '#eef0fb', INK = '#0c1440', FLAME = '#ff4a1c', SUN = '#ffd02e';
const HUB = { x: -1.75, y: 3.2 }, WHEEL = 0.36, AWAY = 80;

const noise = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const flat = (color, more) => new T.MeshLambertMaterial({ color, flatShading: true, ...more });

const TILE = 41.4; // metres of lake bed on one picture of it
/** Dried mud cracks into plates. This draws a patch that repeats without a seam. */
function plates(size = 1024, n = 18) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), image = g.createImageData(size, size), out = image.data, px = [], tone = [];
  for (let i = 0; i < n * n; i++) { px.push([0.12 + 0.76 * noise(i * 2.3), 0.12 + 0.76 * noise(i * 3.1 + 9)]); tone.push(noise(i * 1.7 + 4)); }
  const cell = (i, j) => ((j + n) % n) * n + ((i + n) % n);
  for (let y = 0, k = 0; y < size; y++) for (let x = 0; x < size; x++, k += 4) {
    const u = (x / size) * n, v = (y / size) * n, I = Math.floor(u), J = Math.floor(v);
    let one = 9, two = 9, who = 0;
    for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) { const q = cell(i, j), d = Math.hypot(i + px[q][0] - u, j + px[q][1] - v); if (d < one) { two = one; one = d; who = q; } else if (d < two) two = d; }
    const crack = Math.min(1, Math.max(0, (two - one) / 0.075)), l = crack * (0.92 + 0.08 * tone[who]) + (1 - crack) * 0.62;
    out[k] = 226 * l; out[k + 1] = 232 * (l * 0.9 + 0.1); out[k + 2] = 252 * (l * 0.55 + 0.45); out[k + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  return c;
}

function ground(sharp) {
  const map = new T.CanvasTexture(plates()); map.colorSpace = T.SRGBColorSpace; map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(14000 / TILE, 14000 / TILE); map.anisotropy = sharp;
  const m = new T.MeshLambertMaterial({ map });
  m.onBeforeCompile = (s) => { // far off, the lake bed fades into the sky
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 spot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nspot = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 spot;').replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, vec3(0.62, 0.72, 1.0), smoothstep(40.0, 1400.0, length(spot - cameraPosition)));\n#include <opaque_fragment>');
  };
  const mesh = new T.Mesh(new T.PlaneGeometry(14000, 14000, 70, 70), m);
  mesh.rotation.x = -Math.PI / 2; mesh.receiveShadow = true;
  return { mesh, slide: (x) => { map.offset.x = (x / TILE) % 1; } };
}

/** A range of low hills that repeats, so it can slide by for ever. */
function hills(z, high, step, color, seed) {
  const count = 90, span = count * step, v = [], top = (i) => high * (0.25 + 0.75 * noise((i % count) + seed) * (0.55 + 0.45 * Math.sin(((i % count) / count) * Math.PI * 6 + seed)));
  for (let i = -count; i < count * 2; i++) { const a = i * step, b = a + step; const k = (n) => top((n + count * 3)); v.push(a, 0, z, b, 0, z, b, k(i + 1), z, a, 0, z, b, k(i + 1), z, a, k(i), z); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ color, side: T.DoubleSide }));
  mesh.frustumCulled = false;
  return { mesh, place: (x) => { mesh.position.x = -(((x % span) + span) % span) - span / 2 + span / 2; } };
}

function rod(a, b, r, material) {
  const A = new T.Vector3(...a), B = new T.Vector3(...b), m = new T.Mesh(new T.CylinderGeometry(r, r, A.distanceTo(B), 8), material);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), B.sub(A).normalize());
  return m;
}

function wheel(material, dark) {
  const g = new T.Group(), tyre = new T.Mesh(new T.TorusGeometry(WHEEL - 0.04, 0.045, 8, 28), dark);
  g.add(tyre);
  for (let k = 0; k < 3; k++) { const s = new T.Mesh(new T.BoxGeometry((WHEEL - 0.05) * 2, 0.045, 0.03), material); s.rotation.z = (k * Math.PI) / 3; g.add(s); }
  return g;
}

/** Two twisted blades. Their angle follows the lever, as the real pilot's did. */
function propeller() {
  const N = 12, white = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), g = new T.BufferGeometry(), pos = new Float32Array(2 * (N + 1) * 2 * 3), color = [], index = [];
  const a = new T.Color('#ffffff'), b = new T.Color(FLAME);
  for (let s = 0; s < 2; s++) for (let i = 0; i <= N; i++) {
    const c = i > N - 3 ? b : a; color.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < N) { const k = (s * (N + 1) + i) * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(color, 3)); g.setIndex(index);
  const mesh = new T.Mesh(g, white); mesh.castShadow = true; mesh.frustumCulled = false;
  let was = null;
  return { mesh, pitch(G) {
    if (was !== null && Math.abs(G - was) < 0.002) return;
    was = G; let k = 0;
    for (const side of [1, -1]) for (let i = 0; i <= N; i++) {
      const r = 0.2 + (CART.radius - 0.2) * (i / N), turn = Math.atan(G / (CART.spin * r)), wide = CART.chord * (i === 0 ? 0.45 : 1.15 - 0.55 * (i / N)) / 2;
      for (const e of [1, -1]) { pos[k++] = e * wide * Math.sin(turn); pos[k++] = side * r; pos[k++] = side * e * wide * Math.cos(turn); }
    }
    g.attributes.position.needsUpdate = true; g.computeVertexNormals();
  } };
}

/** A strip of cloth on a mast: the one thing on board that can't be argued with. */
function streamer() {
  const N = 16, L = 0.17, p = [], g = new T.BufferGeometry(), pos = new Float32Array((N + 1) * 2 * 3), index = [];
  for (let i = 0; i <= N; i++) { p.push({ x: 3.5, y: 2.9 - i * L, z: 0, px: 3.5, py: 2.9 - i * L, pz: 0 }); if (i < N) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setIndex(index);
  const mesh = new T.Mesh(g, new T.MeshLambertMaterial({ color: FLAME, side: T.DoubleSide, emissive: FLAME, emissiveIntensity: 0.35 })); mesh.frustumCulled = false; mesh.castShadow = true;
  let time = 0;
  return { mesh, blow(air, dt) { // air: how fast it comes at you from the front
    dt = Math.min(dt, 1 / 30); time += dt;
    for (let half = 0; half < 2; half++) {
      const h = dt / 2, push = -air * Math.abs(air) * 0.9 - air * 1.5;
      for (let i = 1; i <= N; i++) {
        const q = p[i], vx = (q.x - q.px) * 0.97, vy = (q.y - q.py) * 0.97, vz = (q.z - q.pz) * 0.95, flap = Math.min(9, Math.abs(air)) * 5;
        q.px = q.x; q.py = q.y; q.pz = q.z;
        q.x += vx + push * h * h * 6; q.y += vy + (-9.8 * 1.4 + flap * 0.6 * Math.sin(time * 11 - i * 0.8)) * h * h; q.z += vz + flap * Math.sin(time * 14 - i * 0.7) * h * h * 2.2;
      }
      for (let n = 0; n < 10; n++) for (let i = 1; i <= N; i++) {
        const a = p[i - 1], b = p[i], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-6, k = (d - L) / d, w = i === 1 ? 1 : 0.5;
        b.x -= dx * k * w; b.y -= dy * k * w; b.z -= dz * k * w;
        if (i > 1) { a.x += dx * k * 0.5; a.y += dy * k * 0.5; a.z += dz * k * 0.5; }
      }
    }
    for (let i = 0; i <= N; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(N, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, w = 0.11;
      // the strip's width lies across its length, in the plane you look at
      const nx = -(b.y - a.y) / l * w, ny = (b.x - a.x) / l * w;
      pos.set([p[i].x + nx, p[i].y + ny, p[i].z, p[i].x - nx, p[i].y - ny, p[i].z], i * 6);
    }
    g.attributes.position.needsUpdate = true; g.computeVertexNormals();
  } };
}

function balloon() {
  const g = new T.Group(), profile = [[1.5, -11], [2.3, -10], [5.2, -5.6], [7.9, -1], [8.9, 2.6], [8.5, 5.6], [6.8, 8.2], [3.9, 10], [0.01, 10.8]].map((q) => new T.Vector2(...q)), sides = 24;
  const env = new T.LatheGeometry(profile, sides).toNonIndexed(), n = env.attributes.position, c = [], colors = [new T.Color(FLAME), new T.Color('#ffffff'), new T.Color(SUN)];
  for (let i = 0; i < n.count; i += 3) {
    const x = (n.getX(i) + n.getX(i + 1) + n.getX(i + 2)) / 3, z = (n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2)) / 3, y = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
    const k = Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 1) * sides) % sides, col = y < -6 ? colors[2] : colors[k % 4 < 2 ? 0 : 1];
    for (let j = 0; j < 3; j++) c.push(col.r, col.g, col.b);
  }
  env.setAttribute('color', new T.Float32BufferAttribute(c, 3)); env.computeVertexNormals();
  const skin = new T.Mesh(env, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide })); skin.position.y = 27; g.add(skin);
  const dark = flat(INK), basket = new T.Mesh(new T.BoxGeometry(1.8, 1.4, 1.8), flat('#7a4a2a')); basket.position.y = 12.3; g.add(basket);
  for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) g.add(rod([x, 13, z], [x * 1.6, 16.2, z * 1.6], 0.05, dark));
  for (const part of g.children) part.position.y -= 4.5;
  const shade = new T.Mesh(new T.CircleGeometry(8.6, 40), new T.MeshBasicMaterial({ color: '#5b74cf', transparent: true, opacity: 0.55, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2; shade.position.set(20, 0.03, -14); shade.scale.set(1.5, 0.95, 1); g.add(shade);
  return g;
}

export function scene(canvas) {
  const gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  gl.setClearColor(0, 0); gl.shadowMap.enabled = true; 
  const world = new T.Scene(), eye = new T.PerspectiveCamera(38, 1, 1, 9000);
  world.add(new T.HemisphereLight('#dfe8ff', '#b9c6f5', 2.0));
  const sun = new T.DirectionalLight('#fff3dc', 2.3); sun.position.set(-13, 15, 16); sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 60 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  world.add(sun);

  const salt = ground(gl.capabilities.getMaxAnisotropy()); world.add(salt.mesh);
  const ranges = [hills(-1900, 210, 95, '#7f9bf5', 3), hills(-1500, 105, 60, '#5675e6', 17), hills(1900, 210, 95, '#7f9bf5', 5), hills(1500, 105, 60, '#5675e6', 29)];
  for (const r of ranges) world.add(r.mesh);
  // hills ahead and behind, too far away to get any closer
  for (const [x, seed] of [[5200, 41], [-5200, 53]]) { const far = hills(0, 520, 210, '#7f9bf5', seed); far.mesh.rotation.y = Math.PI / 2; far.mesh.position.x = x; world.add(far.mesh); }

  // the cart
  const cart = new T.Group(), white = flat('#ffffff'), orange = flat(FLAME), dark = flat(INK);
  const pod = new T.Mesh(new T.LatheGeometry([[0.01, -2.5], [0.2, -2.2], [0.42, -1.2], [0.5, -0.2], [0.46, 0.8], [0.3, 1.9], [0.12, 2.7], [0.01, 3.05]].map((q) => new T.Vector2(...q)), 14), orange);
  pod.rotation.z = -Math.PI / 2; pod.scale.set(0.95, 1, 0.8); pod.position.set(0.35, 0.72, 0); cart.add(pod);
  const head = new T.Mesh(new T.SphereGeometry(0.2, 14, 10), white); head.position.set(0.35, 1.3, 0); cart.add(head);
  const visor = new T.Mesh(new T.SphereGeometry(0.17, 12, 8), dark); visor.position.set(0.44, 1.31, 0); cart.add(visor);
  const rear = [-1.75, WHEEL, 0];
  cart.add(rod([rear[0], WHEEL, -1.7], [rear[0], WHEEL, 1.7], 0.05, dark));
  for (const s of [1, -1]) cart.add(rod([0.1, 0.72, s * 0.3], [rear[0], WHEEL + 0.02, s * 1.6], 0.05, orange), rod([-1.0, 0.8, s * 0.3], [HUB.x + 0.1, HUB.y, 0], 0.055, white), rod([rear[0], WHEEL, s * 1.35], [HUB.x + 0.1, HUB.y, 0], 0.045, white));
  cart.add(rod([HUB.x + 0.55, HUB.y, 0], [HUB.x - 0.35, HUB.y, 0], 0.09, dark), rod([1.0, 1.0, 0], [HUB.x + 0.5, HUB.y, 0], 0.045, white));
  const wheels = [[rear[0], 1.72], [rear[0], -1.72], [3.0, 0]].map(([x, z]) => { const w = wheel(white, dark); w.position.set(x, WHEEL, z); cart.add(w); return w; });
  cart.add(rod([2.6, 0.7, 0], [3.0, WHEEL, 0.09], 0.04, orange), rod([2.6, 0.7, 0], [3.0, WHEEL, -0.09], 0.04, orange));
  cart.add(rod([3.1, 0.6, 0], [3.5, 2.95, 0], 0.028, dark));
  // the chain that joins the wheels to the propeller
  const beads = new T.InstancedMesh(new T.SphereGeometry(0.042, 6, 5), new T.MeshBasicMaterial({ color: SUN }), 34), CH = 0.13, up = HUB.y - WHEEL; cart.add(beads);
  const nose = new T.Mesh(new T.SphereGeometry(0.16, 12, 8), orange); nose.position.set(HUB.x - 0.4, HUB.y, 0); nose.scale.x = 1.5; cart.add(nose);
  const blades = propeller(); blades.mesh.position.set(HUB.x - 0.4, HUB.y, 0); cart.add(blades.mesh);
  cart.traverse((m) => { if (m.isMesh && m !== beads) m.castShadow = true; });
  const cloth = streamer(); cart.add(cloth.mesh); world.add(cart);

  const rival = balloon(); rival.position.z = -AWAY; world.add(rival);

  // a post every hundred metres, and a gate at the end
  const posts = new T.InstancedMesh(new T.BoxGeometry(0.12, 1.3, 0.12), orange, 24), caps = new T.InstancedMesh(new T.BoxGeometry(0.9, 0.5, 0.05), white, 24); world.add(posts, caps);
  posts.frustumCulled = caps.frustumCulled = false;
  const gate = new T.Group(), check = document.createElement('canvas'); check.width = 256; check.height = 32;
  { const c = check.getContext('2d'); for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#fff' : INK; c.fillRect(i * 8, j * 8, 8, 8); } }
  const cloth2 = new T.CanvasTexture(check); cloth2.colorSpace = T.SRGBColorSpace;
  const banner = new T.Mesh(new T.PlaneGeometry(20, 2.5), new T.MeshBasicMaterial({ map: cloth2, side: T.DoubleSide })); banner.rotation.y = Math.PI / 2; banner.position.y = 9; gate.add(banner, rod([0, 0, -10], [0, 10.4, -10], 0.12, dark), rod([0, 0, 10], [0, 10.4, 10], 0.12, dark)); world.add(gate);

  // dust, carried by the wind
  const MANY = 420, box = [90, 11, 46], dust = [], specks = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: '#2b50e6', transparent: true, opacity: 0.62 }), MANY);
  specks.frustumCulled = false; world.add(specks);
  for (let i = 0; i < MANY; i++) dust.push([(noise(i) - 0.5) * box[0], 0.15 + noise(i + 500) ** 1.7 * box[1], -38 + noise(i + 900) * box[2], 0.6 + noise(i + 1300) * 0.8]);

  const m = new T.Matrix4(), q0 = new T.Quaternion(), v3 = new T.Vector3(), s3 = new T.Vector3();
  let yaw = null, spin = 0, roll = 0, W = 1, H = 1, tall = false;
  return {
    size(w, h, ratio) { W = w; H = h; tall = h > w * 1.05; gl.setPixelRatio(Math.min(ratio, 2)); gl.setSize(w, h, false); eye.aspect = w / h; eye.updateProjectionMatrix(); },
    /** s: where everything is; turn: how far the visitor has dragged the view round. */
    draw(s, dt, turn = 0, blind = false) {
      const air = s.V - s.W;
      salt.slide(s.x);
      ranges.forEach((r) => r.place(s.x));
      blades.pitch(s.G); spin += Math.min(s.V * CART.spin * s.pace, 17) * dt; blades.mesh.rotation.x = spin; nose.rotation.x = spin;
      roll += Math.min((s.V / WHEEL) * s.pace, 26) * dt; for (const w of wheels) w.rotation.z = -roll;
      const loop = 2 * up; for (let i = 0; i < beads.count; i++) { const k = ((i / beads.count) * loop + roll * 0.1) % loop, side = k < up; m.makeTranslation(HUB.x + 0.12, WHEEL + (side ? k : loop - k), side ? CH : -CH); beads.setMatrixAt(i, m); }
      beads.instanceMatrix.needsUpdate = true;
      cloth.blow(air, dt);
      cart.position.y = 0.012 * Math.sin(s.x * 1.7) * Math.min(1, s.V / 4); cart.rotation.z = 0.004 * Math.sin(s.x * 1.1);
      const gap = s.b - s.x; rival.position.x = gap; rival.position.y = 0.5 * Math.sin(s.t * 0.05); rival.rotation.y = s.t * 0.004;
      const first = Math.floor(s.x / 100) - 6;
      for (let i = 0; i < 24; i++) { const at = (first + i) * 100, show = at >= 0 && at < s.goal ? 1 : 0; m.compose(v3.set(at - s.x, 0.65, -7), q0, s3.set(show, show, show)); posts.setMatrixAt(i, m); m.compose(v3.set(at - s.x + 0.45, 1.15, -7), q0, s3.set(show, show, show)); caps.setMatrixAt(i, m); }
      posts.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;
      gate.position.x = s.goal - s.x;
      // each speck is drawn as long as the way it goes in a moment, so still air is dots
      const long = Math.min(5, Math.abs(air) * 0.55);
      dust.forEach((d, i) => {
        const behind = d[0] < HUB.x && Math.hypot(d[1] - HUB.y, d[2]) < CART.radius && d[0] > -26 ? s.wake * 2 : 0;
        d[0] -= (air + behind) * dt * Math.min(s.pace, 3) * d[3] ** 0.2;
        if (d[0] < -box[0] / 2) d[0] += box[0]; else if (d[0] > box[0] / 2) d[0] -= box[0];
        const thin = 0.016 + 0.014 * d[3]; m.compose(v3.set(d[0], d[1], d[2]), q0, s3.set(Math.max(0.09, long * d[3]), thin, thin)); specks.setMatrixAt(i, m);
      });
      specks.instanceMatrix.needsUpdate = true;
      // look past the cart towards the balloon, wherever it is
      const want = Math.max(0.62, Math.min(2.5, Math.atan2(AWAY, gap * (tall ? 1 : 0.6)))); yaw = yaw === null ? want : yaw + (want - yaw) * (1 - Math.exp(-dt * 1.3));
      const a = yaw + turn, far = tall ? 17 : 13.5, aim = tall ? 1.5 : 2.4;
      eye.position.set(-Math.cos(a) * far, tall ? 3.4 : 2.7, Math.sin(a) * far);
      eye.lookAt(Math.cos(a) * 3, aim + (tall ? 0.6 : 0.9), -Math.sin(a) * 3);
      eye.setViewOffset(W, H, 0, tall ? -H * 0.1 : -H * 0.03, W, H); // the horizon sits low, to leave room for the sky
      if (!blind) gl.render(world, eye);
    },
  };
}
