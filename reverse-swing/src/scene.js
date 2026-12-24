// Behind the stumps at night, looking down the pitch at the bowler. x is the off side, z comes towards you.
import * as T from '../vendor/three.js';
import { STUMPS, HAND, bowl } from './ball.js';

export const GOLD = '#ffc53d', ICE = '#8fe6ff', CREAM = '#fff1da', LEATHER = '#8e1420', DEEP = '#3d060f', DARK = '#23030a';
const Z = (s) => s - STUMPS, EYE = { y: 1.62, z: 3.4 };
const plain = (color, more) => new T.MeshBasicMaterial({ color, ...more });

function box(w, h, d, x, y, z, m) { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b; }

/** White leather, with a stitched seam round the middle; an old one is scuffed on one side. */
function cover(old) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = old ? '#efe0c6' : '#fffaf0'; g.fillRect(0, 0, 512, 256);
  if (old) { g.fillStyle = '#a98a63'; g.fillRect(0, 128, 512, 128); for (let i = 0; i < 900; i++) { const a = Math.sin(i * 91.7) * 43758.5, b = Math.sin(i * 17.3) * 9631.7; g.fillStyle = i % 3 ? '#7d6243' : '#c9ac83'; g.fillRect((a - Math.floor(a)) * 512, 134 + (b - Math.floor(b)) * 122, 3 + (i % 5), 2 + (i % 3)); } }
  g.fillStyle = '#1f7a4d'; g.fillRect(0, 118, 512, 20); g.fillStyle = '#fffaf0'; for (let i = 0; i < 64; i++) for (const y of [120, 126, 132]) g.fillRect(i * 8 + 1, y, 4, 3);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}

/** The sight screen behind the bowler carries the whole story: speed upwards, sideways movement across. */
function screen() {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 720; const g = c.getContext('2d'), map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  const m = new T.Mesh(new T.PlaneGeometry(1, 0.6), plain('#ffffff', { map })), X = (cm) => 600 + cm * 5.3, Y = (k) => 610 - ((k - 80) / 85) * 480;
  let curve = [], key = '';
  return { mesh: m, draw(seam, ball, kmh, done) {
    const now = [seam, ball].join();
    if (now !== key) { key = now; curve = []; for (let k = 80; k <= 165; k += 2.5) curve.push([k, bowl(k, seam, ball).swing * 100]); }
    g.fillStyle = CREAM; g.fillRect(0, 0, 1200, 720); g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(142,20,32,.28)'; g.lineWidth = 3; g.fillStyle = LEATHER;
    for (const k of [80, 100, 120, 140, 160]) { g.beginPath(); g.moveTo(150, Y(k)); g.lineTo(1050, Y(k)); g.stroke(); g.font = '700 46px Hind'; g.textAlign = 'left'; g.fillText(k, 40, Y(k) + 5); }
    g.setLineDash([12, 12]); g.beginPath(); g.moveTo(600, 100); g.lineTo(600, 620); g.stroke(); g.setLineDash([]);
    g.font = '700 42px Hind'; g.textAlign = 'left'; g.fillText('km/h', 40, 52); g.textAlign = 'center'; g.fillText('into the batter', 335, 670); g.fillText('away', 880, 670); g.fillText('Where it ends up', 600, 52);
    g.lineWidth = 15; g.lineCap = g.lineJoin = 'round';
    for (let i = 1; i < curve.length; i++) { const a = curve[i - 1], b = curve[i]; g.strokeStyle = (a[1] + b[1]) * (seam < 0 ? -1 : 1) < 0 ? '#1583ad' : '#c98500'; g.beginPath(); g.moveTo(X(a[1]), Y(a[0])); g.lineTo(X(b[1]), Y(b[0])); g.stroke(); }
    for (const d of done) { g.fillStyle = 'rgba(61,6,15,.35)'; g.beginPath(); g.arc(X(d.swing * 100), Y(d.kmh), 13, 0, 7); g.fill(); }
    const at = bowl(kmh, seam, ball).swing * 100; g.fillStyle = DEEP; g.beginPath(); g.arc(X(at), Y(kmh), 24, 0, 7); g.fill(); g.fillStyle = CREAM; g.beginPath(); g.arc(X(at), Y(kmh), 11, 0, 7); g.fill();
    map.needsUpdate = true;
  } };
}

function trail(ball) {
  const pts = ball.path.filter((p) => p.s < STUMPS + 1.2), n = pts.length, pos = new Float32Array(n * 6), col = new Float32Array(n * 8), index = [], a = new T.Color(GOLD), b = new T.Color(ICE), c = new T.Color();
  pts.forEach((p, i) => {
    const w = 0.021; pos.set([p.x - w, p.y, Z(p.s), p.x + w, p.y, Z(p.s)], i * 6); c.copy(a).lerp(b, p.k);
    const fade = Math.min(1, i / 6) * Math.min(1, (STUMPS + 1.2 - p.s) / 1.4); col.set([c.r, c.g, c.b, fade, c.r, c.g, c.b, fade], i * 8);
    if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 4)); g.setIndex(index); g.setDrawRange(0, 0);
  const m = new T.Mesh(g, plain('#ffffff', { vertexColors: true, transparent: true, side: T.DoubleSide, depthWrite: false })); m.frustumCulled = false;
  return { mesh: m, upTo: (t) => { let k = 0; while (k < n && pts[k].t <= t) k++; g.setDrawRange(0, Math.max(0, (k - 1) * 6)); }, dim: (o) => { m.material.opacity = o; }, drop() { g.dispose(); m.material.dispose(); } };
}

export function scene(canvas) {
  const gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const world = new T.Scene(), eye = new T.PerspectiveCamera(40, 1, 0.1, 400); world.background = new T.Color(DARK); world.fog = new T.Fog(DARK, 40, 190);
  // grass in mown rings, darker and lighter leather reds
  const grass = document.createElement('canvas'); grass.width = grass.height = 1024;
  { const g = grass.getContext('2d'); g.fillStyle = '#4a0913'; g.fillRect(0, 0, 1024, 1024); for (let i = 0; i < 26; i++) { g.fillStyle = i % 2 ? '#560c18' : '#470812'; g.fillRect(0, i * 40, 1024, 40); } }
  const turf = new T.CanvasTexture(grass); turf.colorSpace = T.SRGBColorSpace; turf.anisotropy = 8;
  const field = new T.Mesh(new T.CircleGeometry(75, 60), plain('#ffffff', { map: turf })); field.rotation.x = -Math.PI / 2; field.position.set(0, 0, Z(9)); world.add(field);
  const strip = new T.Mesh(new T.PlaneGeometry(3.05, 22.5), plain('#a83440')); strip.rotation.x = -Math.PI / 2; strip.position.set(0, 0.004, Z(9.2)); world.add(strip);
  const chalk = plain(CREAM), line = (w, d, x, z) => { const m = new T.Mesh(new T.PlaneGeometry(w, d), chalk); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.009, z); world.add(m); };
  for (const [z, k] of [[0, 1], [Z(-1.2), -1]]) { line(2.64, 0.05, 0, z); line(3.66, 0.05, 0, z - k * 1.22); line(0.05, 2.4, 1.32, z - k * 0.1); line(0.05, 2.4, -1.32, z - k * 0.1); }
  const gold = plain(GOLD), pale = plain('#e0a52a');
  for (const z of [0, Z(-1.2)]) { for (const x of [-0.095, 0, 0.095]) { const s = new T.Mesh(new T.CylinderGeometry(0.019, 0.019, 0.71, 12), x ? pale : gold); s.position.set(x, 0.355, z); world.add(s); } world.add(box(0.105, 0.022, 0.022, -0.048, 0.721, z, gold), box(0.105, 0.022, 0.022, 0.048, 0.721, z, gold)); }
  // the stands: a ring of phones held up in the dark
  const stand = document.createElement('canvas'); stand.width = 2048; stand.height = 128;
  { const g = stand.getContext('2d'); g.fillStyle = '#2e040c'; g.fillRect(0, 0, 2048, 128); for (let i = 0; i < 2600; i++) { const a = Math.sin(i * 12.99) * 43758.5, b = Math.sin(i * 78.23) * 12345.6, x = (a - Math.floor(a)) * 2048, y = 10 + (b - Math.floor(b)) * 112; g.fillStyle = i % 9 === 0 ? GOLD : i % 5 === 0 ? '#e8a6a6' : '#6d1420'; g.globalAlpha = i % 9 === 0 ? 0.9 : 0.6; g.fillRect(x, y, 2, 3); } }
  const seats = new T.CanvasTexture(stand); seats.colorSpace = T.SRGBColorSpace; seats.wrapS = T.RepeatWrapping; seats.repeat.x = 3;
  const ring = new T.Mesh(new T.CylinderGeometry(96, 78, 17, 80, 1, true), plain('#ffffff', { map: seats, side: T.BackSide, fog: false })); ring.position.set(0, 9.5, Z(9)); world.add(ring);
  const pylons = []; for (const a of [-0.13, 0.72]) { const g = new T.Group(); for (let i = 0; i < 12; i++) { const l = new T.Mesh(new T.CircleGeometry(0.85, 14), plain(CREAM, { fog: false })); l.position.set(((i % 4) - 1.5) * 2, Math.floor(i / 4) * 2, 0.1); g.add(l); } g.add(box(9.4, 7.4, 0.1, 0, 2, 0, plain('#5a0d1a', { fog: false })), box(0.7, 30, 0.7, 0, -16, 0, plain('#5a0d1a', { fog: false }))); g.scale.setScalar(0.8); pylons.push(g); g.position.set(Math.sin(a) * 100, 23, Z(9) - Math.cos(a) * 100); world.add(g); }
  const board = screen(); world.add(board.mesh); const rim = new T.Mesh(new T.PlaneGeometry(1.025, 0.625), plain('#e0a52a', { fog: false })); rim.position.z = -0.2; board.mesh.add(rim); board.mesh.material.fog = false;
  for (const x of [-0.3, 0.3]) { const leg = new T.Mesh(new T.PlaneGeometry(0.02, 0.3), plain('#5a0d1a', { fog: false })); leg.position.set(x, -0.42, -0.4); board.mesh.add(leg); }
  const skins = { new: cover(false), old: cover(true) }, ball = new T.Mesh(new T.SphereGeometry(0.0358, 28, 18), plain('#ffffff', { map: skins.new })), glow = new T.Mesh(new T.CircleGeometry(0.075, 28), plain(CREAM, { transparent: true, opacity: 0.25, depthWrite: false })), shade = new T.Mesh(new T.CircleGeometry(0.05, 20), plain('#5c0f1a', { transparent: true, opacity: 0.8 })); shade.rotation.x = -Math.PI / 2; world.add(ball, glow, shade);
  const mark = new T.Mesh(new T.CircleGeometry(0.09, 24), plain(CREAM, { transparent: true, opacity: 0 })); mark.rotation.x = -Math.PI / 2; mark.position.y = 0.012; world.add(mark);
  const trails = [];
  let W = 1, H = 1, tall = false;
  return {
    size(w, h, ratio) {
      W = w; H = h; gl.setPixelRatio(Math.min(ratio, 2)); gl.setSize(w, h, false); eye.aspect = w / h;
      tall = w < 760; eye.fov = tall ? Math.min(60, 47 * Math.max(1, (w / h) * 1.05)) : 40; eye.updateProjectionMatrix();
      const far = 62, half = Math.tan((eye.fov * Math.PI) / 360) * (far + EYE.z), px = (2 * half) / h; // one pixel, out there
      for (const g of pylons) g.visible = !tall;
      const sky = h * (0.5 - 0.0245 / (2 * Math.tan((eye.fov * Math.PI) / 360))); // from the top of the picture to the far edge of the grass
      const wide = tall ? Math.min(w * 0.66, (sky - 78) / 0.6) * px : Math.min(half * eye.aspect * 0.98, 30);
      board.mesh.scale.set(wide, wide, 1); board.mesh.position.set(tall ? 0 : half * eye.aspect * 0.42, wide * 0.3 + 0.3, -far);
    },
    board: board.draw,
    add(b) { const t = trail(b); trails.push(t); world.add(t.mesh); while (trails.length > 7) { const o = trails.shift(); world.remove(o.mesh); o.drop(); } trails.forEach((o, i) => o.dim(i === trails.length - 1 ? 1 : 0.5)); return t; },
    clear() { for (const t of trails.splice(0)) { world.remove(t.mesh); t.drop(); } },
    draw(b, t, spin, old) {
      const p = b ? at(b.path, t) : { x: 0, y: HAND, s: 0 };
      ball.material.map = skins[old ? 'old' : 'new'];
      ball.position.set(p.x, p.y, Z(p.s)); ball.visible = shade.visible = glow.visible = !b || p.s < STUMPS + 2.5; glow.position.copy(ball.position); glow.position.z -= 0.05; shade.position.set(p.x, 0.015, Z(p.s));
      ball.rotation.order = 'YXZ'; ball.rotation.set(spin, ((b ? -b.seam : 0) * Math.PI) / 180, Math.PI / 2);
      if (b && t > b.landed.t) { mark.position.x = b.landed.x; mark.position.z = Z(b.landed.s); mark.material.opacity = Math.max(0.25, 0.9 - (t - b.landed.t) * 2); } else mark.material.opacity = 0;
      eye.position.set(0, EYE.y, EYE.z); eye.lookAt(0, tall ? 1.35 : 1.25, -10); gl.render(world, eye);
    },
  };
}
export function at(path, t) { const i = Math.min(path.length - 2, Math.max(0, Math.floor(t / 0.004))); let k = i; while (k > 0 && path[k].t > t) k--; while (k < path.length - 2 && path[k + 1].t < t) k++; const a = path[k], b = path[k + 1], f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))); return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, s: a.s + (b.s - a.s) * f, k: a.k }; }
