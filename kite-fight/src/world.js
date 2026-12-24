import * as T from '../vendor/three.js';
import { facing, nose, gap } from './kites.js';

const mix = (a, b, k) => a + (b - a) * k, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
let seed = 41; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)];
// Four skies, and the evening slides from one to the next.
const SKY = [
  { top: '#2f86b5', mid: '#a9d3cf', low: '#ffe3a3', fog: '#f0d3a2', sun: '#fff4cf', up: '#ffe9cf', down: '#c08a62', light: 2.5, direct: 2.4, paper: 1.12, high: 0.3 },
  { top: '#4b78b4', mid: '#f7c08f', low: '#ffd98a', fog: '#efbd8c', sun: '#ffedb8', up: '#ffd9b8', down: '#b0745e', light: 2.35, direct: 2.6, paper: 1.12, high: 0.17 },
  { top: '#3d3f86', mid: '#ee7a5e', low: '#ffc05a', fog: '#dd8a68', sun: '#ffd98a', up: '#ffb9a0', down: '#8d4c5c', light: 2.1, direct: 2.6, paper: 1.1, high: 0.07 },
  { top: '#070b26', mid: '#232659', low: '#6d3d6c', fog: '#2c2752', sun: '#d95a6a', up: '#6f79c8', down: '#33244f', light: 1.55, direct: 0.1, paper: 0.96, high: -0.12 },
].map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'string' ? new T.Color(v) : v])));

let luck = 7; const chance = () => (luck = (luck * 16807) % 2147483647) / 2147483647;
export const PAPERS = [['#ffc400', '#e6126f', 'eye'], ['#e6126f', '#fff3dc', 'half'], ['#1c9a57', '#ffc400', 'bars'], ['#2540c9', '#ffffff', 'moon'], ['#f05a1a', '#2a1a4a', 'star'], ['#8a2bbf', '#ffd34d', 'eye'], ['#0fa3a3', '#fff3dc', 'half'], ['#d9122e', '#ffffff', 'bars']];
const outline = (g) => { g.beginPath(); g.moveTo(256, 34); g.quadraticCurveTo(352, 128, 486, 222); g.quadraticCurveTo(384, 330, 256, 440); g.quadraticCurveTo(128, 330, 26, 222); g.quadraticCurveTo(160, 128, 256, 34); g.closePath(); };
function paper([a, b, kind]) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = b; g.beginPath(); g.moveTo(256, 420); g.lineTo(312, 500); g.lineTo(200, 500); g.closePath(); g.fill();
  outline(g); g.save(); g.fillStyle = a; g.fill(); g.clip(); g.fillStyle = b;
  if (kind === 'half') { g.fillRect(0, 222, 512, 300); g.fillStyle = a; g.beginPath(); g.arc(256, 222, 62, 0, Math.PI); g.fill(); g.fillStyle = b; g.beginPath(); g.arc(256, 222, 62, Math.PI, 0); g.fill(); }
  if (kind === 'eye') { for (const x of [152, 360]) { g.beginPath(); g.arc(x, 222, 44, 0, 7); g.fill(); g.fillStyle = a; g.beginPath(); g.arc(x, 222, 18, 0, 7); g.fill(); g.fillStyle = b; } g.beginPath(); g.moveTo(256, 34); g.lineTo(330, 118); g.lineTo(182, 118); g.fill(); g.fillRect(0, 352, 512, 120); }
  if (kind === 'bars') for (let i = 0; i < 4; i++) g.fillRect(0, 92 + i * 96, 512, 44);
  if (kind === 'moon') { g.beginPath(); g.arc(256, 214, 92, 0, 7); g.fill(); g.fillStyle = a; g.beginPath(); g.arc(290, 190, 76, 0, 7); g.fill(); }
  if (kind === 'star') { g.beginPath(); for (let i = 0; i < 16; i++) { const r = i % 2 ? 44 : 118, t = (i / 16) * Math.PI * 2 - Math.PI / 2; g.lineTo(256 + Math.cos(t) * r, 222 + Math.sin(t) * r); } g.fill(); }
  const s = g.createLinearGradient(0, 0, 512, 0); s.addColorStop(0, 'rgba(40,0,40,.3)'); s.addColorStop(0.32, 'rgba(255,255,255,.12)'); s.addColorStop(0.5, 'rgba(40,0,40,.1)'); s.addColorStop(0.7, 'rgba(255,255,255,.14)'); s.addColorStop(1, 'rgba(40,0,40,.3)'); g.fillStyle = s; g.fillRect(0, 0, 512, 512); g.restore();
  g.strokeStyle = 'rgba(70,34,16,.85)'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(256, 34); g.lineTo(256, 480); g.moveTo(26, 222); g.quadraticCurveTo(256, 96, 486, 222); g.stroke(); g.lineWidth = 4; outline(g); g.stroke();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function world(canvas) {
  const gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }), scene = new T.Scene(), cam = new T.PerspectiveCamera(56, 1, 1, 1600), fog = (scene.fog = new T.FogExp2('#fff', 0.0033)); gl.outputColorSpace = T.SRGBColorSpace;
  const hemi = new T.HemisphereLight('#fff', '#888', 2), sun = new T.DirectionalLight('#fff', 2); scene.add(hemi, sun, sun.target); const tone = { value: null };
  const u = { top: { value: new T.Color() }, mid: { value: new T.Color() }, low: { value: new T.Color() }, sun: { value: new T.Color() }, dir: { value: new T.Vector3(0, 0.2, -1) }, night: { value: 0 }, haze: { value: fog.color } };
  const sky = new T.Mesh(new T.SphereGeometry(1200, 40, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: u, vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec3 p; uniform vec3 top, mid, low, sun, dir, haze; uniform float night;
    float h(vec2 v){ return fract(sin(dot(v, vec2(12.9, 78.2))) * 43758.5); }
    void main(){ vec3 d = normalize(p); float y = max(0., d.y); vec3 c = mix(low, mid, smoothstep(0., .26, y)); c = mix(c, top, smoothstep(.16, .8, y)); float s = max(0., dot(d, normalize(dir))); c += sun * (pow(s, 7.) * .28 + pow(s, 60.) * .35); c = mix(c, sun * 1.25, smoothstep(.99885, .9991, s) * step(-.06, dir.y));
    vec2 g = vec2(atan(d.x, -d.z) * 60., d.y * 70.); vec2 q = floor(g); float r = h(q); c += night * step(.965, r) * smoothstep(.14, .0, length(fract(g) - .5)) * (r - .955) * 22. * smoothstep(.08, .4, y);
    c = mix(haze, c, smoothstep(-.004, .024, d.y));
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
    }` })); sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

  // An old town of flat roofs, with everyone up on them.
  const box = new T.BoxGeometry(1, 1, 1), m4 = new T.Matrix4(), q0 = new T.Quaternion(), v = new T.Vector3(), z3 = new T.Vector3(), col = new T.Color(); const paint = (o = {}) => new T.MeshLambertMaterial(o);
  const lots = { wall: [], top: [], hut: [], tank: [], body: [], head: [], pane: [], cloth: [] }, add = (k, x, y, z, a, b, c, tint) => lots[k].push([x, y, z, a, b, c, tint]);
  const WALLS = ['#e9b48c', '#f0cfa8', '#d98f7a', '#e7dcc5', '#8fc0b8', '#e6a9a0', '#c9d3b4', '#f2e2c4', '#7fa6c4', '#dba765', '#c77b66'], CLOTHES = ['#e6126f', '#ffc400', '#2540c9', '#1c9a57', '#f05a1a', '#ffffff', '#8a2bbf', '#d9122e', '#0fa3a3'], STEP = 11;
  const person = (x, y, z, s = 1.15, tint = pick(CLOTHES)) => { add('body', x, y + 0.62 * s, z, 0.46 * s, 1.24 * s, 0.34 * s, tint); add('head', x, y + 1.44 * s, z, 0.36 * s, 0.38 * s, 0.36 * s, '#7a4a32'); };
  for (let i = -26; i <= 26; i++) for (let j = -46; j <= 15; j++) {
    const x = i * STEP, z = j * STEP, home = Math.abs(j) <= 2 && Math.abs(i) <= 5, far = Math.hypot(x, z) > 190, lane = !home && (i % 7 === 3 || j % 9 === 4); if (lane && rnd() < 0.85) continue; if (far && rnd() < 0.12) continue;
    const roof = home && ((i === 0 && j === 0) || (Math.abs(i) === 2 && (i < 0 ? j === 0 : j === 1)) || (Math.abs(i) === 4 && (i < 0 ? j === 1 : j === 0))), h = roof ? 12 : home ? 9.4 + rnd() * 3.6 : 6 + rnd() * rnd() * 14 + (rnd() < 0.04 ? 9 : 0), w = STEP - 0.4 - rnd() * 1.4, d = STEP - 0.4 - rnd() * 1.4, tint = pick(WALLS); add('wall', x, h / 2, z, w, h, d, tint); add('top', x, h - 0.02, z, w - 0.9, 0.1, d - 0.9, pick(['#d9bd96', '#f0dcb8', '#c9a784', '#dcc9b0', '#c98f72', '#a9c2b4', '#e2b59a']));
    if (roof) { person(x, h, z, 1.75, i === 0 ? '#ffc400' : pick(CLOTHES)); person(x - 1.5, h, z + 0.9, 1.2); }
    if (!roof && !far && rnd() < 0.2) { const t = pick(CLOTHES), cx = x + (rnd() - 0.5) * 2, cz = z + (rnd() - 0.5) * 2; for (let k = 0; k < 6; k++) add('cloth', cx - 2.5 + k, h + 2.6 + (k % 2) * 0.05, cz, 1, 0.08, 4.6, k % 2 ? '#fff3dc' : t); for (const [a, b] of [[-2.9, -2.2], [2.9, -2.2], [-2.9, 2.2], [2.9, 2.2]]) add('hut', cx + a, h + 1.3, cz + b, 0.12, 2.6, 0.12, '#6b4a3a'); }
    if (!far && rnd() < 0.16) for (const a of [-1, 1]) { add('hut', x + 3.4, h + 0.9, z + a * 0.8, 1.1, 1.8, 1.1, '#20222a'); add('pane', x + 3.4, h + 1.1, z + a * 0.8 + 0.58, 0.7, 0.7, 0.05, '#5a5f70'); }
    if (!far && rnd() < 0.3) for (let k = 0; k < 4; k++) { add('hut', x - 4 + k * 1.1, h + 0.3, z - 4.2, 0.6, 0.6, 0.6, '#b0552e'); add('head', x - 4 + k * 1.1, h + 1, z - 4.2, 0.8, 0.9, 0.8, '#3d8a45'); }
    if (!home && rnd() < 0.42) add('hut', x + (rnd() - 0.5) * 4, h + 1.2, z - 2 - rnd() * 2, 3.2, 2.4, 3, tint); if (rnd() < 0.3) add('tank', x + 3 - rnd() * 6, h + 0.8, z - 3.4, 1.5, 1.6, 1.5, rnd() < 0.6 ? '#23252c' : '#4a78a8');
    if (!far) { const n = rnd() < 0.62 ? 1 + Math.floor(rnd() * 5) : 0; for (let k = 0; k < n; k++) person(x + (rnd() - 0.5) * 7.5, h, z + (rnd() - 0.5) * 7.5); if (rnd() < 0.24 && !home) { const cz = z + 2.5; for (let k = 0; k < 5; k++) add('cloth', x - 3.6 + k * 1.8, h + 1.45, cz, 1.3, 1.1, 0.05, pick(CLOTHES)); } }
    for (let k = 0, n = Math.floor(h / 3.2); k < n; k++) for (let c = -1; c <= 1; c++) if (rnd() < 0.7) add('pane', x + c * 2.9, 1.9 + k * 3.1, z + d / 2 + 0.05, 1.15, 1.6, 0.06, rnd() < 0.62 ? '#ffb84d' : '#5a3b45');
  }
  const shapes = { wall: box, top: box, hut: box, cloth: box, pane: box, body: box, head: new T.IcosahedronGeometry(0.62, 1), tank: new T.CylinderGeometry(0.5, 0.5, 1, 10) }, mats = Object.fromEntries(Object.keys(lots).map((k) => [k, k === 'pane' ? new T.MeshBasicMaterial() : paint()]));
  for (const [k, l] of Object.entries(lots)) { const m = new T.InstancedMesh(shapes[k], mats[k], l.length); l.forEach(([x, y, z, a, b, c, tint], i) => { m.setMatrixAt(i, m4.compose(v.set(x, y, z), q0, z3.set(a, b, c))); m.setColorAt(i, col.set(tint)); }); m.frustumCulled = false; scene.add(m); }
  const land = new T.Mesh(new T.PlaneGeometry(2400, 2400), paint({ color: '#a98263' })); land.rotation.x = -Math.PI / 2; land.position.set(0, 0, -300); scene.add(land);
  const stone = paint({ color: '#caa28a' }), solid = (g, x, y, z, s = 1) => { const m = new T.Mesh(g, stone); m.position.set(x, y, z); m.scale.setScalar(s); scene.add(m); return m; };
  const dome = (r) => new T.LatheGeometry([[r * 0.86, 0], [r, r * 0.25], [r * 0.97, r * 0.6], [r * 0.7, r * 1.05], [r * 0.28, r * 1.36], [0.35, r * 1.55], [0.2, r * 2], [0, r * 2.05]].map(([x, y]) => new T.Vector2(x, y)), 24);
  for (const [x, z, s] of [[-95, -300, 1.25], [150, -390, 1]]) { solid(new T.BoxGeometry(46, 24, 30), x, 12, z, s); solid(dome(12), x, 24 * s, z, s); for (const k of [-1, 1]) { solid(dome(6), x + k * 17 * s, 23 * s, z + 4, s); solid(new T.CylinderGeometry(1.7, 2.4, 62, 10), x + k * 30 * s, 31 * s, z + 8, s); solid(dome(2.8), x + k * 30 * s, 61 * s, z + 8, s); solid(new T.CylinderGeometry(3.1, 3.1, 1.2, 10), x + k * 30 * s, 44 * s, z + 8, s); } }
  for (const [x, z, s] of [[60, -260, 1], [-190, -360, 1.4], [-20, -430, 1.1]]) solid(new T.LatheGeometry([[7.5, 0], [7.5, 16], [7.2, 24], [6, 33], [4, 41], [1.8, 46], [2.6, 47], [2.6, 49], [0.5, 51], [0.3, 57], [0, 57]].map(([a, b]) => new T.Vector2(a, b)), 12), x, 0, z, s);

  // Kites: a flat diamond of paper whose cross stick bows back when the string is pulled.
  const sheet = () => { const g = new T.PlaneGeometry(2, 2, 14, 1); g.userData.x = Float32Array.from({ length: g.attributes.position.count }, (_, i) => g.attributes.position.getX(i)); return g; }, SIZE = 2.35;
  const papers = PAPERS.map(paper), look = new Map(), X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(); const spare = [];
  const string = () => { const n = 34, g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 6), 3).setUsage(T.DynamicDrawUsage)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 8), 4).setUsage(T.DynamicDrawUsage)); const ix = []; for (let i = 0; i < n - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(ix); const m = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, side: T.DoubleSide, depthWrite: false, fog: false })); m.frustumCulled = false; m.renderOrder = 3; scene.add(m); return { m, n }; };
  const dress = (k) => { let o = look.get(k); if (o) return o; o = spare.pop(); if (!o) { const g = sheet(), mesh = new T.Mesh(g, new T.MeshBasicMaterial({ transparent: true, side: T.DoubleSide, fog: false, alphaTest: 0.02 })); mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mesh); o = { mesh, line: string(), bow: 0.3 }; } o.mesh.material.map = papers[k.paper]; o.mesh.material.needsUpdate = true; o.mesh.visible = o.line.m.visible = true; look.set(k, o); return o; };
  const strip = (k) => { const o = look.get(k); if (o) { o.mesh.visible = o.line.m.visible = false; look.delete(k); spare.push(o); } };

  // A sky full of other people's kites, and later their lanterns.
  const CROWD = 130, farKites = new T.InstancedMesh(new T.CircleGeometry(1.7, 4), new T.MeshBasicMaterial({ side: T.DoubleSide }), CROWD), spots = Array.from({ length: CROWD }, (_, i) => { farKites.setColorAt(i, col.set(pick(CLOTHES))); const z = -30 - rnd() * 330; return [(rnd() - 0.5) * (170 - z * 1.1), 26 + rnd() * 74 - z * 0.12, z, rnd() * 9, 0.7 + rnd() * 0.8, 0.8 + rnd() * 0.5]; }); farKites.frustumCulled = false; scene.add(farKites);
  const LAMPS = 90, lamps = new T.InstancedMesh(new T.CylinderGeometry(0.85, 0.6, 1.9, 8), new T.MeshBasicMaterial({ color: '#ffb052' }), LAMPS), lit = Array.from({ length: LAMPS }, () => [(rnd() - 0.5) * 420, rnd() * 160, -20 - rnd() * 330, rnd() * 9, 1.6 + rnd() * 1.6]); lamps.frustumCulled = false; scene.add(lamps);
  const dot = (inner, outer) => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, inner); r.addColorStop(1, outer); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); };
  const glowG = new T.BufferGeometry(); glowG.setAttribute('position', new T.BufferAttribute(new Float32Array(LAMPS * 3), 3)); const glow = new T.Points(glowG, new T.PointsMaterial({ size: 15, map: dot('rgba(255,170,70,.55)', 'rgba(255,120,40,0)'), transparent: true, depthWrite: false, blending: T.AdditiveBlending })); glow.frustumCulled = false; scene.add(glow);
  const spark = new T.Sprite(new T.SpriteMaterial({ map: dot('rgba(255,255,255,1)', 'rgba(255,90,40,0)'), transparent: true, depthWrite: false, depthTest: false, fog: false })); spark.renderOrder = 6; scene.add(spark);
  const BITS = 120, bitG = new T.BufferGeometry(), bits = Array.from({ length: BITS }, () => ({ p: [0, -99, 0], v: [0, 0, 0], a: 0 })); bitG.setAttribute('position', new T.BufferAttribute(new Float32Array(BITS * 3), 3)); const dust = new T.Points(bitG, new T.PointsMaterial({ size: 0.42, color: '#fff6e0', transparent: true, depthWrite: false, fog: false })); dust.frustumCulled = false; scene.add(dust); let bi = 0; const puff = (p, n, s) => { for (let i = 0; i < n; i++) { const b = bits[bi++ % BITS]; b.p = [...p]; b.v = [0, 0, 0].map(() => (chance() - 0.5) * s); b.v[2] += 3; b.a = 0.7; } };

  const eye = new T.Vector3(), aim = new T.Vector3(), at = new T.Vector3(), side = new T.Vector3(), tan = new T.Vector3(), P = Array.from({ length: 34 }, () => new T.Vector3()); let W = 1, H = 1, fresh = true, was = [0, 0, 0], shove = 0;
  function thread(k, o, bends, tint, worn) {
    const { m, n } = o.line, pos = m.geometry.attributes.position, clr = m.geometry.attributes.color, end = k.cut ? k.at : k.at, from = k.cut ? k.at : k.roof, loose = k.mode === 'loose' ? 0.035 : 0.012, hang = k.cut ? Math.min(k.cut.m, 26) : 0;
    for (let i = 0; i < n; i++) { const s = i / (n - 1), p = P[i]; if (k.cut) { const d = s * hang; p.set(end[0] + Math.sin(d * 0.35 + k.cut.t * 3) * d * 0.05, end[1] - d * 0.86, end[2] - d * 0.5); } else { p.set(mix(from[0], end[0], s), mix(from[1] + 1.6, end[1], s) - 4 * s * (1 - s) * loose * k.line, mix(from[2], end[2], s)); for (const b of bends) { const e = s < b.s ? s / b.s : (1 - s) / (1 - b.s); p.x += b.way[0] * e; p.y += b.way[1] * e; p.z += b.way[2] * e; } } }
    for (let i = 0; i < n; i++) { tan.subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]); side.subVectors(P[i], cam.position); const far = side.length(); side.cross(tan).normalize().multiplyScalar(far * tint.w * (0.62 / H)); pos.setXYZ(i * 2, P[i].x + side.x, P[i].y + side.y, P[i].z + side.z); pos.setXYZ(i * 2 + 1, P[i].x - side.x, P[i].y - side.y, P[i].z - side.z); let hot = 0; for (const b of worn) hot = Math.max(hot, b.w * Math.exp(-(((i / (n - 1) - b.s) / 0.045) ** 2))); for (const e of [0, 1]) clr.setXYZW(i * 2 + e, mix(tint.r, 1, hot), mix(tint.g, 0.1, hot), mix(tint.b, 0.02, hot), k.cut ? (1 - i / n) * tint.a : tint.a); }
    pos.needsUpdate = clr.needsUpdate = true;
  }
  return {
    gl, cam, puff, strip, jump() { fresh = true; }, shake(x) { shove = x; },
    size(w, h, d) { W = w; H = h; gl.setPixelRatio(d); gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); },
    where(p) { v.set(...p).project(cam); const behind = v.z > 1; return [behind ? -v.x : v.x, behind ? -v.y : v.y]; },
    draw(s, dt, view = {}) {
      const p = clamp(s.dusk) * 3, a = SKY[Math.min(2, Math.floor(p))], b = SKY[Math.min(3, Math.floor(p) + 1)], f = smooth(p - Math.min(2, Math.floor(p))), mixc = (to, k) => to.copy(a[k]).lerp(b[k], f), num = (k) => mix(a[k], b[k], f), dark = smooth(p - 2);
      mixc(u.top.value, 'top'); mixc(u.mid.value, 'mid'); mixc(u.low.value, 'low'); mixc(u.sun.value, 'sun'); mixc(fog.color, 'fog'); mixc(hemi.color, 'up'); mixc(hemi.groundColor, 'down'); hemi.intensity = num('light'); sun.intensity = num('direct'); mixc(sun.color, 'sun'); u.dir.value.set(0.34, num('high'), -1); u.night.value = dark; sun.position.set(136, 400 * Math.max(0.05, num('high')), -400); mats.pane.color.setScalar(mix(0.3, 1.25, smooth(p - 1.5)));
      const you = s.you, D = clamp(21 / (Math.tan((cam.fov * Math.PI) / 360) * cam.aspect), view.near || 27, 40), k = fresh ? 1 : 1 - Math.exp(-dt * (view.quick || 3.4)); at.set(you.at[0], you.at[1], you.at[2]); if (s.eyes) at.lerp(v.set(...s.eyes), 0.35);
      eye.set(at.x * 0.92, at.y - 7 + (view.up || 0), at.z + D); aim.set(at.x * 0.96, at.y - 2.6 - (cam.aspect < 1 ? 4 : 0) + (view.low || 0), at.z); if (view.side) { eye.x += view.side; aim.x += view.side; } eye.y = Math.max(eye.y, 27);
      if (fresh) { cam.position.copy(eye); was = [aim.x, aim.y, aim.z]; fresh = false; } cam.position.lerp(eye, k); was = was.map((x, i) => mix(x, [aim.x, aim.y, aim.z][i], k)); shove *= Math.exp(-dt * 5); cam.lookAt(was[0] + Math.sin(s.t * 47) * shove, was[1] + Math.cos(s.t * 53) * shove, was[2]); cam.updateMatrixWorld(); sky.position.copy(cam.position); sun.target.position.set(0, 0, 0);
      const live = new Set(s.kites); for (const o of [...look.keys()]) if (!live.has(o)) strip(o); let hot = null;
      for (const kt of s.kites) {
        const o = dress(kt), fc = facing(kt), up = nose(kt, fc), tight = kt.cut ? 0.05 : kt.mode === 'loose' ? 0.1 : 0.42; o.bow += (tight - o.bow) * Math.min(1, dt * 10); Y.set(...up); Z.set(...fc.d); side.set(...kt.at).negate().add(cam.position).normalize(); Z.lerp(side, 0.55).normalize(); if (kt.cut) { Z.y += 0.9 + Math.sin(kt.cut.t * 1.9) * 0.4; Z.x += Math.cos(kt.cut.t * 1.9) * 0.6; Z.normalize(); } X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X).normalize();
        const g = o.mesh.geometry, gp = g.attributes.position; for (let i = 0; i < gp.count; i++) { const x = g.userData.x[i]; gp.setX(i, x * (1 - o.bow * 0.12)); gp.setZ(i, x * x * o.bow - 0.1); } gp.needsUpdate = true;
        o.mesh.matrix.makeBasis(X.multiplyScalar(SIZE), Y.multiplyScalar(SIZE), Z.multiplyScalar(SIZE)).setPosition(...kt.at); o.mesh.material.color.setScalar(num('paper')); if (kt.fade !== undefined) o.mesh.material.opacity = kt.fade; else o.mesh.material.opacity = 1;
        const bends = [], worn = []; for (const pr of s.pairs) if (pr.on && (pr.a === kt || pr.b === kt)) { const first = pr.a === kt, z = first ? pr.g.s : pr.g.t, amt = (first ? pr.bend : -pr.bent) * Math.sign(pr.g.apart); bends.push({ s: z, way: pr.g.way.map((x) => x * amt) }); worn.push({ s: z, w: clamp((first ? pr.wa : pr.wb) * 1.1) }); if (pr.a === you || pr.b === you) hot = { pr, s: z, k: kt }; }
        const mine = kt === you; thread(kt, o, bends, { r: 1, g: mine ? 0.98 : 0.9, b: mine ? 0.9 : 0.82, a: mine ? 0.95 : 0.6, w: mine ? 2.3 : 1.5 }, worn);
      }
      spark.visible = !!hot; if (hot) { const i = hot.s, kk = hot.k; spark.position.set(mix(kk.roof[0], kk.at[0], i), mix(kk.roof[1] + 1.6, kk.at[1], i), mix(kk.roof[2], kk.at[2], i)); spark.scale.setScalar(2.4 + chance() * 1.6 + 2 * Math.max(hot.pr.wa, hot.pr.wb)); if (chance() < dt * 40) puff([spark.position.x, spark.position.y, spark.position.z], 1, 7); s.spot = spark.position; }
      const bp = bitG.attributes.position; bits.forEach((b2, i) => { b2.a -= dt; if (b2.a > 0) { for (let j = 0; j < 3; j++) b2.p[j] += b2.v[j] * dt; b2.v[1] -= 6 * dt; } bp.setXYZ(i, ...(b2.a > 0 ? b2.p : [0, -99, 0])); }); bp.needsUpdate = true;
      const eul = new T.Euler(); spots.forEach(([x, y, z, ph, sc, sp], i) => { const t = s.t * sp + ph; q0.setFromEuler(eul.set(0, 0, Math.sin(t * 0.7) * 0.9)); farKites.setMatrixAt(i, m4.compose(v.set(x + Math.sin(t * 0.5) * 9 + Math.sin(t * 1.3) * 2, y + Math.cos(t * 0.6) * 5, z), q0, z3.set(sc * 1.05, sc * 0.95 * (1 - dark * 0.999), 1))); }); farKites.instanceMatrix.needsUpdate = true; q0.identity(); farKites.visible = dark < 0.98;
      lamps.visible = glow.visible = dark > 0.01; if (lamps.visible) { const gp = glowG.attributes.position; lit.forEach(([x, y, z, ph, sp], i) => { const h = ((y + s.t * sp) % 175) + 8, X2 = x + Math.sin(s.t * 0.25 + ph) * 8, b2 = smooth(dark * 2 - (i / LAMPS)); m4.compose(v.set(X2, h, z), q0, z3.setScalar(Math.max(0.001, b2))); lamps.setMatrixAt(i, m4); gp.setXYZ(i, X2, b2 > 0.05 ? h : -999, z); }); lamps.instanceMatrix.needsUpdate = gp.needsUpdate = true; glow.material.opacity = dark; }
      gl.render(scene, cam);
    },
  };
}
