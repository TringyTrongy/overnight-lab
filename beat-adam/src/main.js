import * as THREE from 'three';
import { world, loss, accuracy, predict, SPAN, P } from './net.js';
import { Mountain, G, SIZE, U, GOAL, heightToLoss, lossToHeight } from './mountain.js';
import { Skier, Track } from './skier.js';
import { setSound, soundOn, hiss, chime } from './sound.js';

const $ = q => document.querySelector(q), base = new URL('.', import.meta.url), params = new URLSearchParams(location.search);
const STEPS = 420, LIMIT = 45; let RATE = 5;  // RATE: training steps a second for every rival, set per mountain so the race is close
const CREW = { you: { name: 'You', c: '#ff6a13', d: '#7a2a00' }, adam: { name: 'Adam', c: '#17181c', d: '#000000', pants: '#3a3d47' }, momentum: { name: 'Momentum', c: '#1b62d6', d: '#0b2f6e' }, sgd: { name: 'SGD', c: '#17874b', d: '#0a4526' } };
const FOG = .0205, FOGC = new THREE.Color('#e3eaf4'), SKY = new THREE.Color('#9dbfe9');
const today = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

let renderer; try { renderer = new THREE.WebGLRenderer({ canvas: $('#view'), antialias: true, powerPreference: 'high-performance' }); } catch (e) { $('#go').textContent = 'This browser has no WebGL 2'; throw e; }
renderer.toneMapping = THREE.NeutralToneMapping; const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, .3, 2600); scene.fog = new THREE.FogExp2(FOGC, FOG); scene.background = FOGC.clone();
const sun = new THREE.DirectionalLight('#ffe7c4', 2.6); sun.position.set(-.62, .5, .42); scene.add(sun, new THREE.HemisphereLight('#e6efff', '#8fa3cc', 1.9));

const snowN = 700, snowP = new Float32Array(snowN * 3).map(() => Math.random() * 40), snowG = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(snowP, 3)), flakes = new THREE.Points(snowG, new THREE.PointsMaterial({ color: '#ffffff', size: .13, transparent: true, opacity: .9 })); flakes.frustumCulled = false; scene.add(flakes);
const SP = 420, spray = { p: new Float32Array(SP * 3).fill(-999), v: new Float32Array(SP * 3), life: new Float32Array(SP), k: 0 }, sprayG = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spray.p, 3)), sprayM = new THREE.Points(sprayG, new THREE.PointsMaterial({ color: '#ffffff', size: .15, transparent: true, opacity: .85, depthWrite: false })); sprayM.frustumCulled = false; scene.add(sprayM);

let seed, W, M, race, mode = 'load', t = 0, clock = 0, me, crew = {}, orbit = 0, keys = { l: 0, r: 0, d: 0, u: 0 }, shake = 0, tier = 0, slow = 0; const tmpW = new Float64Array(P);
const workers = Array.from({ length: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) }, () => new Worker(new URL('worker.js', base), { type: 'module' }));

function load(s) {
  seed = s; mode = 'load'; setClass('intro'); $('#go').disabled = true; $('#go').textContent = 'Building the mountain'; const grid = new Float32Array(G * G); let done = 0, next = 0; const chunk = 5, mine = s;
  return new Promise(ok => { const give = w => { if (next < G) { w.postMessage({ type: 'rows', seed: s, G, from: next, to: Math.min(G, next + chunk) }); next += chunk; } };
    for (const w of workers) { w.onmessage = ({ data: m }) => { if (m.seed !== mine) return;
      if (m.type === 'rows') { grid.set(m.out, m.from * G); done += m.out.length / G; $('#go').textContent = `Building the mountain, ${Math.round(done / G * 100)}%`; give(w); if (done === G) { W = world(s); if (M) { scene.remove(M.group); M.dispose(); } M = new Mountain(s, grid); scene.add(M.build()); workers[0].postMessage({ type: 'race', seed: s, steps: STEPS, goal: GOAL, flags: M.flags.filter((_, i) => i % 3 === 0).map(p => [p[0] / U, p[1] / U]) }); } }
      else { race = m; prepare(); $('#go').disabled = false; $('#go').textContent = 'Start the race'; ok(); } }; give(w); } });
}
function prepare() {
  for (const k in crew) { scene.remove(crew[k].sk.group, crew[k].tr.mesh); crew[k].tag.remove(); } crew = {};
  const [sx, sz] = race.start.map(v => v * U), yaw = Math.atan2(race.down[0], race.down[1]);
  { const a = race.paths.adam.findIndex(q => q[2] < GOAL), me0 = trial(sx, sz, yaw); RATE = a > 0 ? Math.max(2.5, Math.min(12, a / Math.max(8, Math.min(26, me0 * .97)))) : 5; }
  M.clear(sx, sz, 24);
  for (const k in CREW) { const c = CREW[k], sk = new Skier(c.c, c.d, c.pants), tr = new Track(c.c, k === 'you' ? .09 : .1), tag = document.createElement('b'); tag.textContent = c.name; tag.style.setProperty('--c', c.c); $('#tags').append(tag); scene.add(sk.group, tr.mesh);
    crew[k] = { sk, tr, tag, x: sx, z: sz, yaw, done: null, k }; if (k !== 'you') { const p = race.paths[k], f = p.findIndex(q => q[2] < GOAL); crew[k].path = p; crew[k].end = f < 0 ? null : f / RATE; } }
  me = Object.assign(crew.you, { v: 0, y: M.height(sx, sz), vy: 0, air: false, steer: 0, best: 9 }); t = 0; orbit = 0; mode = 'ready'; fog(1); for (const k in crew) { crew[k].tr.w = k === 'you' ? .09 : .1; }
  pose(0); chase(1, true); meter(); picture();
}
const setClass = c => { document.body.className = c; };
function fog(f) { const c = SKY.clone().lerp(FOGC, f); scene.fog.density = FOG * f * f + .00012; scene.background.copy(c); scene.fog.color.copy(c); if (M) { M.mat.uniforms.uFog.value = scene.fog.density; M.mat.uniforms.uFogC.value.copy(c); M.mat.uniforms.uMap.value = 1 - f; } flakes.visible = f > .5; }

function start() { if (mode !== 'ready' && mode !== 'done') return; if (mode === 'done') prepare(); $('#result').hidden = true; setClass('race'); mode = 'race'; t = -2.2; $('#view').focus(); }

function ride(me, keys, dt, real = true) {
  const s = keys.r - keys.l; me.steer += (s - me.steer) * Math.min(1, dt * 9); me.yaw -= me.steer * dt * (me.air ? .7 : 2.5) / (1 + me.v / 30);
  const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), [gx, gz] = M.slope(me.x, me.z), along = gx * fx + gz * fz, side = gx * fz - gz * fx;
  if (!me.air) { let a = -9.8 * 1.25 * along / Math.sqrt(1 + along * along) - .35 - me.v * me.v * .0062 - Math.abs(me.steer) * me.v * .16; if (keys.d) a -= 11; if (me.v < 9 && !keys.d) a += 7; me.v = Math.max(0, me.v + a * dt); me.yaw -= side * dt * .55 * Math.min(1, 8 / (me.v + 2)); }
  const ox = me.x, oz = me.z; me.x += fx * me.v * dt; me.z += fz * me.v * dt; const E = SIZE * .485; if (Math.abs(me.x) > E || Math.abs(me.z) > E) { me.x = Math.max(-E, Math.min(E, me.x)); me.z = Math.max(-E, Math.min(E, me.z)); me.v *= .92; me.yaw += dt * 2.5; }
  const g = M.height(me.x, me.z), hit = !me.air && M.treeAt(me.x, me.z); if (hit) { const d = Math.hypot(me.x - hit[0], me.z - hit[2]) || 1; me.x = hit[0] + (ox - hit[0]) * 1.25; me.z = hit[2] + (oz - hit[2]) * 1.25; if (me.v > 3) { if (real) { shake = .5; puff(30, 4); } } me.v *= .3; me.yaw += (Math.sin(me.yaw) * (hit[2] - oz) - Math.cos(me.yaw) * (hit[0] - ox) > 0 ? 1 : -1) * .45; }
  const climb = (g - me.y) / Math.max(dt, 1e-3); if (me.air) { me.vy -= 9.8 * 1.6 * dt; me.y += me.vy * dt; if (me.y <= g) { me.air = false; me.y = g; if (real) { shake = Math.min(.35, -me.vy * .02); puff(22, 3); } } } else if (climb < me.vy - 7 && me.v > 9) { me.air = true; me.y += me.vy * dt; } else { me.vy = Math.max(-30, Math.min(14, climb)); me.y = g; }
  if (!real) return; if (!me.air && me.v > 5 && Math.abs(me.steer) > .4) puff(2, 1.6, -me.steer); if (!me.air) me.tr.add(me.x, me.z, M);
}
// a plain straight-for-the-flags run, used to pace the rivals and to drive the demo
function aim(s, k) { let b = 1e9, q = null; for (const p of M.flags) { const d = (p[0] - s.x) ** 2 + (p[1] - s.z) ** 2; if (d < b) { b = d; q = p; } } if (!q) return; let w = Math.atan2(q[0] - s.x, q[1] - s.z) - s.yaw; w = Math.atan2(Math.sin(w), Math.cos(w)); k.l = w > .08 ? 1 : 0; k.r = w < -.08 ? 1 : 0; }
function trial(x, z, yaw) { const s = { x, z, yaw, v: 0, y: M.height(x, z), vy: 0, air: false, steer: 0 }, k = { l: 0, r: 0, d: 0 }; for (let i = 0; i < LIMIT * 60; i++) { if (i % 6 === 0) aim(s, k); ride(s, k, 1 / 60, false); if (M.height(s.x, s.z) < lossToHeight(GOAL)) return i / 60; } return LIMIT; }
function puff(n, f, dir = 0) { const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw); for (; n--;) { const i = spray.k++ % SP, r = () => Math.random() - .5; spray.p.set([me.x + r() * .6 - fx * .5, me.y + .1, me.z + r() * .6 - fz * .5], i * 3); spray.v.set([r() * f + fz * dir * 3 + fx * me.v * .4, 1 + Math.random() * f, r() * f - fx * dir * 3 + fz * me.v * .4], i * 3); spray.life[i] = .7; } }
function pose(dt) {
  const T = Math.max(0, t); for (const k in crew) { const c = crew[k]; if (k !== 'you') { const q = Math.min(c.path.length - 1.001, (c.end !== null ? Math.min(T, c.end + .5) : T) * RATE), i = q | 0, f = q - i, a = c.path[i], b = c.path[i + 1], x = (a[0] + (b[0] - a[0]) * f) * U, z = (a[1] + (b[1] - a[1]) * f) * U, d = Math.hypot(b[0] - a[0], b[1] - a[1]) * U; if (d > .12) { let w = Math.atan2(b[0] - a[0], b[1] - a[1]) - c.yaw; w = Math.atan2(Math.sin(w), Math.cos(w)); c.yaw += w * Math.min(1, dt * 7); c.lean = w; } c.x = x; c.z = z; c.L = b[2]; if (mode === 'race' && T > 0) c.tr.add(x, z, M); }
    const y = k === 'you' ? me.y : M.height(c.x, c.z), [gx, gz] = k === 'you' && me.air ? [0, 0] : M.slope(c.x, c.z); const o = mode === 'ready' || T < .8 ? ({ you: 0, adam: -1.9, momentum: 1.9, sgd: 3.8 })[k] * Math.max(0, 1 - T / .8) : 0; c.px = c.x + Math.cos(c.yaw) * o; c.pz = c.z - Math.sin(c.yaw) * o; c.py = o ? M.height(c.px, c.pz) : y;
    c.sk.place(c.px, c.py, c.pz, c.yaw, gx, gz, k === 'you' ? me.steer * .42 : Math.max(-.5, Math.min(.5, -(c.lean || 0))), k === 'you' ? Math.min(1, me.v / 24) : .5); }
}
const cp = new THREE.Vector3(), look = new THREE.Vector3();
function chase(dt, snap) {
  const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), wide = innerWidth > innerHeight, intro = mode === 'ready' || t < 0, back = intro ? 8.5 : 6.6 + me.v * .05, want = new THREE.Vector3(me.x - fx * back, 0, me.z - fz * back); want.y = Math.max(M.height(want.x, want.z) + 1.7, me.y + (intro ? 3.5 : 2.9));
  const k = snap ? 1 : 1 - Math.exp(-dt * 5.5); cp.lerp(want, k); cp.y = Math.max(cp.y, M.height(cp.x, cp.z) + 1.2); look.lerp(new THREE.Vector3(me.x + fx * 7, me.y + .9 + Math.max(-4, me.vy * .12), me.z + fz * 7), snap ? 1 : 1 - Math.exp(-dt * 9)); shake *= Math.exp(-dt * 6);
  cam.position.copy(cp).add(new THREE.Vector3((Math.random() - .5) * shake, (Math.random() - .5) * shake, 0)); cam.lookAt(look); cam.fov = (wide ? 56 : 68) + Math.min(16, me.v * .5); const w = innerWidth, h = innerHeight; if (mode === 'ready') wide ? cam.setViewOffset(w, h, -w * .21, 0, w, h) : cam.setViewOffset(w, h, 0, h * .29, w, h); else cam.clearViewOffset(); cam.near = .3; cam.updateProjectionMatrix();
}
function above(dt) {  // the fog lifts and the whole map comes into view
  orbit += dt; const k = 1 - Math.pow(1 - Math.min(1, orbit / 3.4), 3), a = .5 + orbit * .035, wide = innerWidth > innerHeight, R = 690 * Math.max(1, 1.2 / cam.aspect), to = new THREE.Vector3(Math.sin(a) * R, R * .82, Math.cos(a) * R); fog(1 - k); cam.position.lerpVectors(cp, to, k); const c = look.clone().lerp(new THREE.Vector3(0, 10, 0), k); cam.lookAt(c); cam.fov = 40 + 18 * (1 - k); cam.near = .3 + 40 * k; const w = innerWidth, h = innerHeight; wide ? cam.setViewOffset(w, h, -w * .19 * k, 0, w, h) : cam.setViewOffset(w, h, 0, h * .235 * k, w, h); cam.updateProjectionMatrix();
  for (const q in crew) { const s = crew[q].sk.group; s.scale.setScalar(1 + k * 5); } if (!above.w && orbit > .3) { above.w = 1; for (const q in crew) crew[q].tr.widen(q === 'you' ? 2.1 : 1.6, .8, M); M.group.children.forEach(o => { if (o.count === M.poles.length) o.scale.setScalar(1); }); }
}
function finish() {
  mode = 'done'; above.w = 0; orbit = 0; setClass('done'); const all = Object.values(crew).map(c => ({ k: c.k, name: CREW[c.k].name, c: CREW[c.k].c, s: c.k === 'you' ? me.done : c.end })); for (const c of all) if (c.s !== null && c.s > LIMIT) c.s = null; all.sort((a, b) => (a.s ?? 1e9) - (b.s ?? 1e9));
  for (const k in crew) if (k !== 'you') { const c = crew[k], n = Math.min(c.path.length, c.end === null ? 1e9 : c.end * RATE + 2); for (let i = Math.max(0, t * RATE | 0); i < n; i++) c.tr.add(c.path[i][0] * U, c.path[i][1] * U, M); }
  const mine = me.done, adam = crew.adam.end, gap = mine !== null && adam !== null ? Math.abs(mine - adam).toFixed(1) : null, place = all.findIndex(q => q.k === 'you') + 1;
  $('#verdict').textContent = mine === null ? 'You never found the way down' : adam === null || mine < adam ? place === 1 ? 'You beat Adam' : 'You beat Adam, but not everyone' : `${all[0].name} got there first`;
  $('#board').innerHTML = all.map(q => `<li class="${q.k}" style="--c:${q.c}"><i></i><span>${q.name}</span><span>${q.s === null ? 'did not finish' : q.s.toFixed(1) + ' s'}</span></li>`).join('');
  const acc = Math.round(accuracy(W.at(me.x / U, me.z / U, tmpW), W.data) * 100); $('#note').textContent = mine === null ? `The network you stopped at sorts ${acc}% of the dots correctly. Now you can see where the valleys were.` : gap && mine < adam ? `${gap} seconds ahead, through the same fog. The network under your skis sorts ${acc}% of the dots correctly.` : `${gap ? gap + ' seconds behind. ' : ''}Look for a shorter line now the fog has lifted, then try again.`;
  finish.text = (mine === null ? 'I got lost on a neural network.' : mine < (adam ?? 1e9) ? `I beat Adam down a neural network by ${gap ?? 'a mile'}${gap ? ' seconds' : ''}.` : `Adam beat me down a neural network by ${gap} seconds.`) + ` Same mountain: ${location.origin}${location.pathname}?m=${seed}`;
  setTimeout(() => { if (mode === 'done') $('#result').hidden = false; }, params.has('fast') ? 0 : 2200);
}
const meterEls = {}; function meter() { const m = $('#meter'), top = lossToHeight(loss(W.at(...race.start, tmpW), W.data)), low = lossToHeight(GOAL), pos = L => Math.max(0, Math.min(1, (top * 1.08 - lossToHeight(L)) / (top * 1.08 - low))) * 100; if (!meterEls.you) for (const k of ['sgd', 'momentum', 'adam', 'you']) { const i = meterEls[k] = document.createElement('i'); i.style.setProperty('--c', CREW[k].c); if (k === 'you') i.innerHTML = '<b>You</b>'; m.append(i); } m.querySelector('.goal').style.top = '100%'; for (const k in meterEls) meterEls[k].style.top = pos(k === 'you' ? heightToLoss(M.height(me.x, me.z)) : crew[k].L ?? 9) + '%'; }
const pc = $('#net canvas').getContext('2d'), pic = pc.createImageData(48, 48), off = new OffscreenCanvas(48, 48), oc = off.getContext('2d');
function picture() { const w = W.at(me.x / U, me.z / U, tmpW), d = pic.data; for (let j = 0; j < 48; j++) for (let i = 0; i < 48; i++) { const p = 1 / (1 + Math.exp(-predict(w, (i / 47 * 2 - 1) * 2.5, (j / 47 * 2 - 1) * 2.5))), k = (j * 48 + i) * 4; d[k] = 255 + (168 - 255) * p; d[k + 1] = 196 + (196 - 196) * p + 8; d[k + 2] = 150 + (240 - 150) * p; d[k + 3] = 255; } oc.putImageData(pic, 0, 0); pc.canvas.width = pc.canvas.height = 312; pc.drawImage(off, 0, 0, 312, 312); const D = W.data; for (let q = 0; q < D.n; q++) { const good = (predict(w, D.X[q * 2], D.X[q * 2 + 1]) > 0) === (D.Y[q] === 1); pc.fillStyle = D.Y[q] ? '#1b62d6' : '#e2500a'; pc.beginPath(); pc.arc((D.X[q * 2] / 2.5 + 1) * 156, (D.X[q * 2 + 1] / 2.5 + 1) * 156, 6.5, 0, 7); pc.fill(); if (!good) { pc.strokeStyle = '#fff'; pc.lineWidth = 3; pc.stroke(); } } $('#acc').textContent = Math.round(accuracy(w, D) * 100) + '%'; $('#err').textContent = 'error ' + loss(w, D).toFixed(2); }
function tags() { const v = new THREE.Vector3(), used = []; for (const k in crew) { const c = crew[k], far = mode === 'done', s = far ? 6 : 1; v.set(c.px, c.py + 2.7 * s, c.pz); const d = v.distanceTo(cam.position); v.project(cam); const show = v.z < 1 && (far ? orbit > 2 : d < 60 && (k !== 'you' || mode !== 'race')); c.tag.style.display = show ? '' : 'none'; if (!show) continue; let x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight; for (const u of used) if (Math.abs(u[0] - x) < 78 && Math.abs(u[1] - y) < 27) y = u[1] - 28; used.push([x, y]); c.tag.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; } }

export function tick(dt) {
  if (!M || mode === 'load') return; if (mode === 'race') { t += dt; if (t > 0) { const n = Math.max(1, Math.ceil(dt / .012)); for (let i = 0; i < n; i++) ride(me, keys, dt / n); const L = heightToLoss(M.height(me.x, me.z)); if (L < GOAL && me.done === null) { me.done = t; me.glide = t + .9; chime(crew.adam.end === null || t < crew.adam.end); } if (me.done !== null ? t > me.glide : t > LIMIT) finish(); } $('#clock').textContent = t < 0 ? Math.ceil(-t / .75) || 1 : (me.done ?? t).toFixed(1); }
  hiss(mode === 'race' && t > 0 ? me.v : 0, me.air ? 0 : Math.abs(me.steer)); pose(dt); mode === 'done' ? above(dt) : chase(dt); if ((clock += dt) > .07 && mode !== 'done') { clock = 0; meter(); picture(); } tags();
  for (let i = 0; i < SP; i++) if (spray.life[i] > 0) { spray.life[i] -= dt; spray.v[i * 3 + 1] -= 9 * dt; for (let c = 0; c < 3; c++) spray.p[i * 3 + c] += spray.v[i * 3 + c] * dt; if (spray.life[i] <= 0) spray.p[i * 3 + 1] = -999; } sprayG.attributes.position.needsUpdate = true;
  if (flakes.visible) { for (let i = 0; i < snowN; i++) { snowP[i * 3] += dt * 1.5; snowP[i * 3 + 1] -= dt * 2.6; for (let c = 0; c < 3; c++) { const o = cam.position.getComponent(c); let q = snowP[i * 3 + c]; q = ((q - o + 20) % 40 + 40) % 40 + o - 20; snowP[i * 3 + c] = q; } } snowG.attributes.position.needsUpdate = true; }
}
const draw = () => renderer.render(scene, cam); let last = performance.now();
function loop(now) { if (window.game.freeze) return; requestAnimationFrame(loop); const ms = now - last; last = now; if (!document.hidden && ms < 400) { slow = ms > 29 ? slow + 1 : Math.max(0, slow - 2); if (slow > 30 && tier < 3) { tier++; slow = 0; size(); } } bot(); tick(Math.min(.05, ms / 1000)); draw(); }
function size() { renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * [1, .75, .55, .4][tier]); renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); } addEventListener('resize', size); size();

const K = { ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r', ArrowDown: 'd', s: 'd', S: 'd' };
addEventListener('keydown', e => { if ($('#how').open) return; if (K[e.key]) { keys[K[e.key]] = 1; if (mode === 'race') e.preventDefault(); } else if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button,a')) { e.preventDefault(); start(); } }); addEventListener('keyup', e => { if (K[e.key]) keys[K[e.key]] = 0; }); addEventListener('blur', () => { keys = { l: 0, r: 0, d: 0, u: 0 }; });
const fingers = new Map(), hands = () => { keys.l = keys.r = 0; for (const x of fingers.values()) keys[x < innerWidth / 2 ? 'l' : 'r'] = 1; if (keys.l && keys.r) { keys.l = keys.r = 0; keys.d = 1; } else keys.d = 0; };
const v = $('#view'); v.addEventListener('pointerdown', e => { if (mode === 'race') { fingers.set(e.pointerId, e.clientX); hands(); } }); v.addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, e.clientX); hands(); } }); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (fingers.delete(e.pointerId)) hands(); }); v.addEventListener('contextmenu', e => e.preventDefault());
$('#go').onclick = start; $('#again').onclick = start; $('#fresh').onclick = () => { $('#result').hidden = true; const s = 1 + Math.floor(Math.random() * 99998); history.replaceState(null, '', '?m=' + s); load(s); };
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText(finish.text); $('#copy').textContent = 'Copied'; } catch { $('#copy').textContent = 'Could not copy'; } setTimeout(() => { $('#copy').textContent = 'Copy result'; }, 1600); };
$('#sound').onclick = () => { setSound(!soundOn()); $('#sound').textContent = soundOn() ? 'Sound on' : 'Sound off'; $('#sound').setAttribute('aria-pressed', soundOn()); };
$('#why').onclick = () => { $('#how').showModal(); $('#how').scrollTop = 0; }; $('#how').onclick = e => { if (e.target === $('#how')) $('#how').close(); };

let botOn = params.has('bot'); function bot() {  // skis itself for tests and recordings: heads for the nearest flags
  if (botOn && mode === 'race') aim(me, keys);
}
window.game = { tick, draw, start, bot: v => { botOn = v; bot(); }, step: dt => { bot(); tick(dt); }, get mode() { return mode; }, get me() { return me; }, get race() { return race; }, get crew() { return crew; }, get t() { return t; }, setTier: n => { tier = n; size(); }, load };
load(+params.get('m') || today()); requestAnimationFrame(loop);
