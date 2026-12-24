import { makeScreen } from './screen.js';
import { webPage } from './export.js';

const $ = (id) => document.getElementById(id), FPS = 16, SECONDS = 3, COUNT = FPS * SECONDS, AREA = 320 * 240;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const screen = makeScreen($('picture'));
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

let clip = null; // { w, h, count, index, film, loop, frames, order, sample }
let view = 'moving', t = 0, playing = !calm, hot = -1, job = 0, busy = false;
const pal = new Uint8ClampedArray(1024), plain = document.createElement('canvas'), pg = plain.getContext('2d');

// ---------- showing a clip ----------

function show(c) {
  clip = c; t = 0; hot = -1;
  // sort the rows of the film so it reads as cloth and not as noise
  const key = (i) => { let r = 0, g = 0, b = 0; for (let k = 0; k < c.count; k++) { const o = (k * 256 + i) * 3; r += c.film[o]; g += c.film[o + 1]; b += c.film[o + 2]; } const l = (r * 0.3 + g * 0.59 + b * 0.11) / c.count, hue = Math.atan2(1.732 * (g - b), 2 * r - g - b); return Math.floor((hue + Math.PI) / (Math.PI / 3)) * 1000 * (Math.max(r, g, b) - Math.min(r, g, b) > 26 * c.count ? 1 : 0) + l; };
  c.order = Array.from({ length: 256 }, (_, i) => [key(i), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  c.rowOf = new Int16Array(256); c.order.forEach((i, r) => { c.rowOf[i] = r; });
  c.counts = new Uint32Array(256); for (const i of c.index) c.counts[i]++;
  screen.setPicture(c.w, c.h, c.index); fit(); drawStrip(); facts();
  $('strip').setAttribute('aria-valuemax', c.count - 1);
  document.querySelector('[value=original]').disabled = false;
  for (const b of document.querySelectorAll('[data-sample]')) b.setAttribute('aria-pressed', b.dataset.sample === c.sample);
}
function fit() {
  const s = $('stage'), cs = getComputedStyle(s), room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20, narrow = innerWidth <= 860;
  const w = clip?.w || 320, h = clip?.h || 240, tallest = narrow ? innerHeight * 0.56 : Math.max(240, innerHeight - $('film').offsetHeight - $('strip-note').offsetHeight - 110);
  const css = Math.min(room, (tallest * w) / h);
  // whole-number scaling where it fits, so the dots stay crisp
  const dpr = window.devicePixelRatio || 1, k = Math.floor((css * dpr) / w), wide = k >= 2 ? (k * w) / dpr : css;
  for (const el of [$('picture'), $('cam')]) { el.style.width = `${wide}px`; el.style.height = `${(wide * h) / w}px`; }
}
addEventListener('resize', fit);

function drawStrip() {
  const c = $('strip'), g = c.getContext('2d'); c.width = clip.count; c.height = 256;
  const im = g.createImageData(clip.count, 256);
  for (let r = 0; r < 256; r++) for (let k = 0; k < clip.count; k++) { const o = (k * 256 + clip.order[r]) * 3, q = (r * clip.count + k) * 4, dim = hot >= 0 && Math.abs(clip.rowOf[hot] - r) > 1 ? 0.3 : 1; im.data[q] = clip.film[o] * dim; im.data[q + 1] = clip.film[o + 1] * dim; im.data[q + 2] = clip.film[o + 2] * dim; im.data[q + 3] = 255; }
  g.putImageData(im, 0, 0);
}
const num = (n) => Math.round(n).toLocaleString('en');
function facts() {
  if (hot >= 0) { $('facts').textContent = `Colour ${hot} is used by ${num(clip.counts[hot])} pixels.`; return; }
  const p = clip.w * clip.h, f = clip.count * 768, raw = p * 3 * clip.count;
  $('facts').textContent = `One ${clip.w} by ${clip.h} picture: ${num(p / 1000)} kB. 256 colours changing ${clip.count} times: ${num(f / 1000)} kB. The raw frames were ${(raw / 1e6).toFixed(1)} MB.`;
}

const flat = (i) => { const h = (i * 137.5) % 360, s = 0.4 + ((i * 7) % 5) * 0.06, l = 0.2 + (i / 255) * 0.58, f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; };
let last = 0, seen = '';
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!clip) return;
  if (playing && !scrub) t += dt * FPS;
  const N = clip.count, at = clip.loop ? ((t % N) + N) % N : Math.abs(((((t + N - 1) % (2 * N - 2)) + 2 * N - 2) % (2 * N - 2)) - (N - 1));
  const state = [job, at.toFixed(3), view, hot, clip.w].join(); if (state === seen) return; seen = state;
  $('head').style.left = `${(at / (clip.loop ? N : N - 1)) * 100}%`; $('strip').setAttribute('aria-valuenow', Math.floor(at));
  if (view === 'original' && clip.frames) return original(Math.min(N - 1, Math.round(at) % N));
  const a = Math.floor(at) % N, b = clip.loop ? (a + 1) % N : Math.min(N - 1, a + 1), f = at - Math.floor(at);
  for (let i = 0; i < 256; i++) {
    const n = view === 'numbers' ? flat(clip.rowOf[i]) : null;
    for (let k = 0; k < 3; k++) { const x = clip.film[(a * 256 + i) * 3 + k]; let v = n ? n[k] : x + (clip.film[(b * 256 + i) * 3 + k] - x) * f; if (hot >= 0) v = i === hot ? 255 - (255 - v) * 0.3 : v * 0.25; pal[i * 4 + k] = v; }
    pal[i * 4 + 3] = 255;
  }
  overlay(false); screen.setPalette(pal);
}
requestAnimationFrame(frame);

// the original is drawn on its own canvas laid over the picture
plain.id = 'plain'; Object.assign(plain.style, { gridArea: '1 / 1', imageRendering: 'pixelated', display: 'none' }); $('frame').insertBefore(plain, $('cam'));
const overlay = (on) => { plain.style.display = on ? 'block' : 'none'; plain.style.width = $('picture').style.width; plain.style.height = $('picture').style.height; };
function original(k) {
  const { w, h, frames } = clip, n = w * h * 3; if (plain.width !== w || plain.height !== h) { plain.width = w; plain.height = h; }
  const im = pg.createImageData(w, h); for (let i = 0, o = k * n; i < w * h; i++, o += 3) { im.data[i * 4] = frames[o]; im.data[i * 4 + 1] = frames[o + 1]; im.data[i * 4 + 2] = frames[o + 2]; im.data[i * 4 + 3] = 255; }
  pg.putImageData(im, 0, 0); overlay(true);
}

for (const r of document.querySelectorAll('[name=view]')) r.onchange = () => {
  view = r.value;
  if (view === 'original' && !clip.frames) { working('Drawing the original frames', 0.3); worker.postMessage({ type: 'sample', id: job, name: clip.sample, w: clip.w, h: clip.h, count: clip.count }); }
};
const setView = (v) => { view = v; document.querySelector(`[value=${v}]`).checked = true; };

// ---------- the film strip is also the scrubber ----------

let scrub = false;
const strip = $('strip');
const point = (e) => { const b = strip.getBoundingClientRect(); return [Math.min(0.9999, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(255, Math.max(0, Math.floor(((e.clientY - b.top) / b.height) * 256)))]; };
const light = (i) => { if (i === hot || !clip) return; hot = i; drawStrip(); facts(); };
strip.addEventListener('pointerdown', (e) => { if (!clip) return; scrub = true; strip.setPointerCapture(e.pointerId); t = point(e)[0] * (clip.loop ? clip.count : clip.count - 1); });
strip.addEventListener('pointermove', (e) => { if (!clip) return; const [x, y] = point(e); if (scrub) t = x * (clip.loop ? clip.count : clip.count - 1); if (e.pointerType === 'mouse' && !scrub) light(clip.order[y]); });
for (const k of ['pointerup', 'pointercancel']) strip.addEventListener(k, () => { scrub = false; });
strip.addEventListener('pointerleave', () => light(-1));
strip.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { playing = false; t = Math.round(t) + d; e.preventDefault(); } if (e.key === ' ') { playing = !playing; e.preventDefault(); } });
$('picture').addEventListener('click', () => { playing = !playing; }); plain.addEventListener('click', () => { playing = !playing; });

// ---------- samples ----------

async function sample(name) {
  const mine = ++job; say('');
  try {
    const buf = await (await fetch(new URL(`../samples/${name}.bin`, import.meta.url))).arrayBuffer(); if (mine !== job) return;
    const [w, h, count] = new Uint16Array(buf, 0, 3), n = w * h; $('trim').hidden = true; setView('moving');
    show({ w, h, count, loop: true, sample: name, index: new Uint8Array(buf, 6, n), film: new Uint8Array(buf, 6 + n) });
  } catch { say("The sample didn't load. Check your connection, or use your own video.", true); }
}
for (const b of document.querySelectorAll('[data-sample]')) b.onclick = () => sample(b.dataset.sample);

// ---------- squeezing ----------

function say(text, bad) { $('note').textContent = text; $('note').className = bad ? 'bad' : ''; }
function working(text, done) { $('busy').hidden = !text; $('busy-text').textContent = text || ''; $('busy-bar').value = done || 0; }
function lock(v) { busy = v; for (const id of ['shoot', 'page', 'movie', 'file', 'start']) $(id).disabled = v; for (const b of document.querySelectorAll('[data-sample]')) b.disabled = v; }
const STEPS = { paths: 'Following every pixel', guess: 'Choosing 256 paths', settle: 'Choosing 256 paths', paint: 'Painting the one picture' };
let pending = null;
worker.onmessage = ({ data: m }) => {
  if (m.id !== job) return;
  if (m.type === 'progress') working(STEPS[m.step], m.done);
  if (m.type === 'original') { clip.frames = m.frames; seen = ''; working(); }
  if (m.type === 'done') { working(); lock(false); setView('moving'); show({ ...pending, index: m.index, film: m.film, frames: m.frames }); say('Done. That is one still picture now.'); $('stage').scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }); }
};
worker.onerror = () => { working(); lock(false); say('The squeeze stopped with an error. Try a shorter or smaller video.', true); };
function crush(frames, w, h, count, extra) { pending = { w, h, count, loop: false, ...extra }; job++; working('Following every pixel', 0.05); worker.postMessage({ type: 'squeeze', id: job, frames, w, h, count }, [frames.buffer]); }

// Shrink to about 76,800 pixels, keeping the shape.
const grab = document.createElement('canvas'), gg = grab.getContext('2d', { willReadFrequently: true });
function sizeFor(vw, vh) { const k = Math.min(1, Math.sqrt(AREA / (vw * vh))); return [Math.max(16, Math.round((vw * k) / 2) * 2), Math.max(16, Math.round((vh * k) / 2) * 2)]; }
function take(video, w, h, frames, k, mirror) {
  gg.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? w : 0, 0); gg.drawImage(video, 0, 0, w, h);
  const d = gg.getImageData(0, 0, w, h).data; for (let i = 0, o = k * w * h * 3; i < d.length; i += 4) { frames[o++] = d[i]; frames[o++] = d[i + 1]; frames[o++] = d[i + 2]; }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

$('shoot').onclick = async () => {
  if (busy) return;
  if (!navigator.mediaDevices?.getUserMedia) return say("This browser can't reach a camera. Choose a video instead.", true);
  let stream; const cam = $('cam'); lock(true); say('');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
    cam.srcObject = stream; await cam.play(); $('trim').hidden = true;
    const [w, h] = sizeFor(cam.videoWidth, cam.videoHeight), frames = new Uint8Array(w * h * 3 * COUNT); grab.width = w; grab.height = h;
    clip = null; cam.hidden = false; const old = { w, h }; cam.style.aspectRatio = `${w} / ${h}`; const cw = $('picture').getBoundingClientRect().width; $('picture').style.height = cam.style.height = `${(cw * old.h) / old.w}px`;
    $('stage').scrollIntoView({ block: 'nearest' });
    for (const n of ['3', '2', '1']) { $('big').textContent = n; await wait(800); }
    $('big').className = 'rec'; $('big').textContent = 'Recording. Keep the camera still.';
    const t0 = performance.now(); for (let k = 0; k < COUNT; k++) { const due = t0 + (k * 1000) / FPS - performance.now(); if (due > 0) await wait(due); take(cam, w, h, frames, k, true); }
    crush(frames, w, h, COUNT, { source: 'camera' });
  } catch (e) {
    lock(false); working();
    say(e.name === 'NotAllowedError' ? 'The camera is blocked for this page. Allow it in your browser, or choose a video.' : e.name === 'NotFoundError' ? "There's no camera here. Choose a video instead." : "The camera didn't start. Close other apps that use it, or choose a video.", true);
    if (!clip) sample('globe');
  } finally { stream?.getTracks().forEach((x) => x.stop()); cam.srcObject = null; cam.hidden = true; $('big').className = ''; $('big').textContent = ''; }
};

const vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; vid.preload = 'auto';
const seek = (s) => new Promise((ok, no) => { const timer = setTimeout(() => no(new Error('seek')), 8000); vid.onseeked = () => { clearTimeout(timer); ok(); }; vid.currentTime = s; });
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f || busy) return;
  if (vid.src) URL.revokeObjectURL(vid.src);
  say(''); lock(true); working('Opening the video', 0.02);
  try {
    await new Promise((ok, no) => { vid.onloadeddata = ok; vid.onerror = no; vid.src = URL.createObjectURL(f); setTimeout(no, 15000); });
    if (!Number.isFinite(vid.duration)) { vid.currentTime = 1e7; await wait(400); }
    const spare = Math.max(0, vid.duration - SECONDS); $('trim').hidden = spare < 0.3; $('start').max = spare; $('start').value = 0; $('trim-out').textContent = '0.0 s';
    await fromVideo(0);
  } catch { lock(false); working(); say("This browser can't read that video. An MP4 usually works.", true); }
};
async function fromVideo(start) {
  const [w, h] = sizeFor(vid.videoWidth, vid.videoHeight), span = Math.min(SECONDS, vid.duration || SECONDS), count = Math.max(8, Math.min(COUNT, Math.floor(span * FPS))), frames = new Uint8Array(w * h * 3 * count);
  grab.width = w; grab.height = h; lock(true);
  for (let k = 0; k < count; k++) { await seek(start + (k / count) * span + 0.001); take(vid, w, h, frames, k, false); working('Reading the video', (k / count) * 0.15); }
  crush(frames, w, h, count, { source: 'file' });
}
$('start').addEventListener('input', () => { $('trim-out').textContent = `${Number($('start').value).toFixed(1)} s`; });
$('start').addEventListener('change', () => { if (!busy) fromVideo(Number($('start').value)).catch(() => { lock(false); working(); say("That part of the video didn't open. Try another start.", true); }); });

// ---------- saving ----------

function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }
$('page').onclick = () => { if (!clip) return; const html = webPage({ ...clip, fps: FPS }); download(new Blob([html], { type: 'text/html' }), 'hold-still.html'); say(`Saved a ${num(html.length / 1000)} kB web page. Open it anywhere, even offline.`); };
$('movie').onclick = async () => {
  if (!clip || busy) return;
  const c = $('picture'), type = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((x) => window.MediaRecorder?.isTypeSupported(x));
  if (!type || !c.captureStream) return say("This browser can't record video. Save the web page instead.", true);
  // record a doubled-up copy so the dots survive compression
  const big = document.createElement('canvas'), k = Math.max(2, Math.ceil(960 / clip.w)); big.width = clip.w * k; big.height = clip.h * k; const g = big.getContext('2d'); g.imageSmoothingEnabled = false;
  setView('moving'); light(-1); playing = true; t = 0; lock(true);
  const rec = new MediaRecorder(big.captureStream(30), { mimeType: type, videoBitsPerSecond: 14e6 }), parts = [], secs = ((clip.loop ? clip.count : 2 * clip.count - 2) / FPS) * (clip.loop ? 2 : 1);
  rec.ondataavailable = (e) => parts.push(e.data); rec.start(); const t0 = performance.now();
  await new Promise((ok) => (function copy() { g.drawImage(c, 0, 0, big.width, big.height); const s = (performance.now() - t0) / 1000; working('Recording the clip', s / secs); if (s < secs) requestAnimationFrame(copy); else ok(); })());
  await new Promise((ok) => { rec.onstop = ok; rec.stop(); });
  working(); lock(false); const ext = type.includes('mp4') ? 'mp4' : 'webm'; download(new Blob(parts, { type }), `hold-still.${ext}`); say(`Saved a ${secs.toFixed(0)}-second ${ext.toUpperCase()} video.`);
};

fit(); sample('globe');
