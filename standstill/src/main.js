import { makeScreen } from './screen.js';
import { indexedPNG } from './save.js';
import { makeSound } from './sound.js';
import { makeEnv, sky } from './light.js';
import { menu } from './scenes/menu.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const names = Object.keys(menu);
const q = new URLSearchParams(location.hash.slice(1));

const S = {
  scene: names.includes(q.get('scene')) ? q.get('scene') : names[0],
  seed: q.has('seed') ? Number(q.get('seed')) >>> 0 : null,
  hour: q.has('hour') ? clampHour(Number(q.get('hour'))) : calm ? 17.8 : 5.1,
  wet: 0, rain: 0,
  run: !q.has('hour') && !calm, hold: calm, xray: false, x: 0,
  time: 20, fade: 0, fadeTo: 0, flash: 0, nextFlash: 8, pick: -1, over: -1, loupe: null,
};
S.wet = (q.has('weather') ? q.get('weather') === '1' : menu[S.scene].wet) ? 1 : 0;
function clampHour(h) { return Number.isFinite(h) ? ((h % 24) + 24) % 24 : 17.8; }

const screen = makeScreen($('picture'));
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let art = null, job = 0, waiting = false, spare = null, live = new Uint8ClampedArray(1024);
const shown = new Uint8ClampedArray(1024), numbers = new Uint8ClampedArray(1024);

// ---------- painting ----------

// Choose a size so that one painted pixel is a whole number of screen pixels.
function fit() {
  const box = $('stage').getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const dw = Math.max(200, box.width * dpr), dh = Math.max(200, box.height * dpr);
  const s = Math.max(1, Math.round(Math.sqrt((dw * dh) / 235000)));
  return { w: Math.ceil(dw / s), h: Math.ceil(dh / s), css: s / dpr };
}
function paint() {
  const f = fit(), m = menu[S.scene];
  S.fadeTo = 0; job++;
  $('wait').hidden = false; $('wait').textContent = `Painting ${(f.w * f.h).toLocaleString('en')} pixels, once`;
  worker.postMessage({ type: 'paint', id: job, scene: S.scene, w: f.w, h: f.h, seed: S.seed ?? m.seed });
  for (const b of $('scenes').children) b.setAttribute('aria-pressed', b.dataset.scene === S.scene);
  $('weather').textContent = m.weather;
  closeLoupe(); S.pick = S.over = -1;
}
worker.onmessage = ({ data: m }) => {
  if (m.type === 'painted') {
    waiting = false;
    if (m.id !== job) return;
    art = m; S.fade = 0; S.fadeTo = 1;
    screen.setPicture(m.w, m.h, m.index);
    place();
    for (let i = 0; i < 256; i++) {
      // Flat colours for "Paint by numbers": one hue per material, a different
      // shade for each number.
      const e = m.info[i] || { group: '', light: 0 }, base = HUES[e.group] ?? 210, vivid = ['sun', 'moon', 'window'].includes(e.group);
      const [r, gg, b] = vivid ? hsl(48, 0.95, 0.62) : hsl((base + ((i * 7) % 5) * 7 - 14 + 360) % 360, 0.42 + ((i * 3) % 4) * 0.07, 0.24 + e.light * 0.42 + ((i * 5) % 7) * 0.024);
      numbers.set([r, gg, b, 255], i * 4);
    }
    $('ideas').textContent = m.ideas.toLocaleString('en');
    $('wait').hidden = true;
  } else if (m.type === 'shaded') {
    waiting = false;
    if (m.id !== job) return;
    spare = live.buffer; live = m.pal; draw();
  }
};
function place() { const f = fit(), c = $('picture'); c.style.width = `${art.w * f.css}px`; c.style.height = `${art.h * f.css}px`; }
function hsl(h, s, l) { const f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; }

// The hue each material wears in "Paint by numbers".
const HUES = { sky: 214, cloud: 196, star: 230, moon: 50, sun: 48, milky: 260, rock: 18, forest: 128, grass: 92, bank: 140, wood: 150, leaf: 112, bark: 28, mirror: 204, ripple: 188, falls: 176, foam: 172, fly: 70, glow: 34, smoke: 280, bird: 330, wall: 16, roof: 4, rain: 250, snowfall: 250, snow: 200, ice: 184, aurora: 158, beam: 46, sand: 40, neon: 318, lamp: 36, road: 236, board: 300, people: 350, auto: 54, metal: 222, tower: 26, gold: 44, concrete: 270, train: 288, car: 50, cloth: 340, cloth2: 356, wire: 240, glass: 200, splash: 262, lighthouse: 356 };

// ---------- the clock ----------

const DAY = 95; // seconds for a full day
let last = performance.now(), tick = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now - last < 30) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!S.hold) {
    S.time += dt;
    if (S.run && !dragging) {
      // Linger over dawn and dusk, hurry through noon and midnight.
      const h = S.hour, dwell = Math.exp(-Math.pow((h - 6.4) / 1.3, 2)) + Math.exp(-Math.pow((h - 18.4) / 1.5, 2));
      S.hour = (h + (dt * 24) / DAY * (1.35 - 0.95 * dwell)) % 24;
    }
    S.flash *= Math.pow(0.02, dt);
    if (S.rain > 0.6 && !calm && menu[S.scene].storm && (S.nextFlash -= dt) < 0) { S.flash = 0.8; S.nextFlash = 9 + Math.random() * 16; sound?.thunder(); }
  }
  S.rain += (S.wet - S.rain) * Math.min(1, dt * 1.6); if (Math.abs(S.wet - S.rain) < 0.004) S.rain = S.wet;
  S.x += ((S.xray ? 1 : 0) - S.x) * Math.min(1, dt * 7);
  S.fade += (S.fadeTo - S.fade) * Math.min(1, dt * 3.2);
  if (tick++ % 8 === 0) chrome();
  if (!art || waiting) return;
  waiting = true;
  worker.postMessage({ type: 'shade', id: job, env: { hour: S.hour, rain: S.rain, time: S.time, flash: S.flash }, buf: spare }, spare ? [spare] : []);
  spare = null;
}

// Everything you see on the picture is a change to these 1024 bytes.
function draw() {
  const only = S.over >= 0 ? S.over : S.pick;
  for (let i = 0; i < 256; i++) for (let c = 0; c < 4; c++) {
    const k = i * 4 + c;
    let v = live[k] + (numbers[k] - live[k]) * S.x;
    if (only >= 0 && c < 3) v = i === only ? 255 - (255 - v) * 0.35 : v * 0.28;
    shown[k] = c === 3 ? 255 : v * S.fade;
  }
  screen.setPalette(shown);
  drawTray(); if (S.loupe) drawLoupe();
}

// ---------- the interface borrows its colours from the sky ----------

const enc = (v) => Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2) * 255;
function chrome() {
  const e = makeEnv({ hour: S.hour, rain: S.rain }), z = e.zen.map(enc), h = e.hor.map(enc), a = e.amb.map(enc);
  const paper = z.map((v, i) => [9, 9, 16][i] + v * 0.19), ink = h.map((v) => 214 + v * 0.16), dim = a.map((v, i) => 118 + v * 0.38 + [0, 0, 8][i]);
  const st = document.documentElement.style, css = (c) => `rgb(${c.map(Math.round).join(' ')})`;
  st.setProperty('--paper', css(paper)); st.setProperty('--ink', css(ink)); st.setProperty('--dim', css(dim));
  if (!dragging) $('hour').value = S.hour;
  const m = Math.floor(S.hour * 60), t = `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  $('clock').textContent = t; $('hour').setAttribute('aria-valuetext', t);
  const only = S.over >= 0 ? S.over : S.pick;
  $('count').textContent = only >= 0 && art
    ? `Colour ${only}, ${words[art.info[only]?.group] || art.info[only]?.group}: ${(art.info[only]?.count || 0).toLocaleString('en')} pixels`
    : !screen.stats.pictures ? '' : `Picture sent ${screen.stats.pictures === 1 ? 'once' : `${screen.stats.pictures} times, one per scene`}. ${screen.stats.colours.toLocaleString('en')} colours sent since.`;
  sound?.mix({ hour: S.hour, rain: S.rain, voice: menu[S.scene].voice });
}
const words = { sky: 'sky', cloud: 'cloud', star: 'stars', moon: 'moon', sun: 'one of the suns', rock: 'rock', forest: 'forest', grass: 'grass', bank: 'near bank', wood: 'trees', leaf: 'leaves', bark: 'bark', mirror: 'reflection', ripple: 'ripples', falls: 'white water', fly: 'fireflies', glow: 'lamplight', smoke: 'smoke', bird: 'a bird, one wingbeat', window: 'lit window', wall: 'wall', roof: 'roof', rain: 'rain', snowfall: 'falling snow', snow: 'snow', aurora: 'aurora', beam: 'lighthouse beam', foam: 'surf', sand: 'sand', neon: 'neon', street: 'street', train: 'a passing train', car: 'headlights', cloth: 'cloth', ice: 'ice', void: 'dark', lamp: 'lamplight', road: 'wet road', people: 'people', auto: 'auto-rickshaw', metal: 'metal', board: 'sign board', tower: 'temple tower', gold: 'temple finials', concrete: 'metro viaduct', wire: 'wires', glass: 'windscreen', cloth2: 'awning', splash: 'raindrops landing', lighthouse: 'lighthouse', milky: 'Milky Way' };

(function ribbon() {
  const c = $('ribbon'), g = c.getContext('2d'), im = g.createImageData(c.width, c.height), o = [0, 0, 0];
  for (let x = 0; x < c.width; x++) {
    const e = makeEnv({ hour: (x / c.width) * 24 });
    for (let y = 0; y < c.height; y++) { sky(e, 1 - y / (c.height - 1), 0.9 * (e.sx || 0), o); im.data.set([enc(o[0]), enc(o[1]), enc(o[2]), 255], (y * c.width + x) * 4); }
  }
  g.putImageData(im, 0, 0);
})();

// ---------- the tray ----------

const tray = $('palette'), tg = tray.getContext('2d');
function cols() { return tray.clientHeight * 6 > tray.clientWidth ? 32 : 64; }
function drawTray() {
  const dpr = window.devicePixelRatio || 1, W = Math.round(tray.clientWidth * dpr), H = Math.round(tray.clientHeight * dpr), n = cols(), r = 256 / n;
  if (tray.width !== W || tray.height !== H) { tray.width = W; tray.height = H; }
  tg.clearRect(0, 0, W, H);
  const mark = S.over >= 0 ? S.over : S.pick >= 0 ? S.pick : S.loupe ? S.loupe.i : -1;
  for (let i = 0; i < 256; i++) {
    const x0 = Math.round((i % n) * W / n), x1 = Math.round(((i % n) + 1) * W / n), y0 = Math.round(Math.floor(i / n) * H / r), y1 = Math.round((Math.floor(i / n) + 1) * H / r), k = i * 4;
    const src = mark >= 0 && !S.loupe ? live : shown;
    tg.fillStyle = `rgb(${src[k]},${src[k + 1]},${src[k + 2]})`;
    tg.fillRect(x0, y0, x1 - x0 - Math.ceil(dpr), y1 - y0 - Math.ceil(dpr));
    if (i === mark) { tg.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink'); tg.lineWidth = 2 * dpr; tg.strokeRect(x0, y0, x1 - x0 - dpr, y1 - y0 - dpr); }
  }
}
const cellAt = (e) => { const b = tray.getBoundingClientRect(), n = cols(); const x = Math.floor(((e.clientX - b.left) / b.width) * n), y = Math.floor(((e.clientY - b.top) / b.height) * (256 / n)); return x < 0 || y < 0 || x >= n || y >= 256 / n ? -1 : y * n + x; };
tray.addEventListener('pointermove', (e) => { S.over = cellAt(e); });
tray.addEventListener('pointerdown', (e) => { const c = cellAt(e); S.pick = e.pointerType === 'mouse' && S.pick === c ? -1 : c; S.over = c; });
tray.addEventListener('pointerleave', () => { S.over = -1; });
tray.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') { S.over = -1; S.pick = -1; } });
tray.addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols(), ArrowUp: -cols() }[e.key];
  if (d) { S.pick = S.pick < 0 ? 0 : (S.pick + d + 256) % 256; e.preventDefault(); }
});

// ---------- the loupe: the actual numbers ----------

const lens = $('loupe').querySelector('canvas'), lg = lens.getContext('2d'), LW = 11, LH = 7, C = 26;
$('picture').addEventListener('click', (e) => {
  if (!art) return;
  if (S.loupe) return closeLoupe();
  const b = $('picture').getBoundingClientRect(), st = $('stage').getBoundingClientRect();
  const x = Math.floor(((e.clientX - b.left) / b.width) * art.w), y = Math.floor(((e.clientY - b.top) / b.height) * art.h);
  S.loupe = { x, y, i: art.index[y * art.w + x] };
  const el = $('loupe'); el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight + 30, px = e.clientX - st.left, py = e.clientY - st.top;
  el.style.left = `${Math.max(8, Math.min(st.width - w - 8, px - w / 2))}px`;
  el.style.top = `${py - h - 14 > 8 ? py - h - 14 : Math.min(st.height - h - 8, py + 18)}px`;
  drawLoupe();
});
function closeLoupe() { S.loupe = null; $('loupe').hidden = true; }
const sharp = Math.max(1, Math.ceil(window.devicePixelRatio || 1));
lens.width = LW * C * sharp; lens.height = LH * C * sharp; lens.style.width = `${LW * C}px`; lens.style.height = `${LH * C}px`;
function drawLoupe() {
  const { x, y, i } = S.loupe;
  lg.setTransform(sharp, 0, 0, sharp, 0, 0); lg.font = '11px Departure, monospace'; lg.textAlign = 'center'; lg.textBaseline = 'middle';
  for (let j = 0; j < LH; j++) for (let k = 0; k < LW; k++) {
    const px = x + k - (LW >> 1), py = y + j - (LH >> 1), v = px < 0 || py < 0 || px >= art.w || py >= art.h ? -1 : art.index[py * art.w + px];
    const r = v < 0 ? 0 : shown[v * 4], g = v < 0 ? 0 : shown[v * 4 + 1], b = v < 0 ? 0 : shown[v * 4 + 2];
    lg.fillStyle = `rgb(${r},${g},${b})`; lg.fillRect(k * C, j * C, C, C);
    if (v < 0) continue;
    lg.fillStyle = r * 0.3 + g * 0.6 + b * 0.1 > 105 ? 'rgb(0 0 0 / .72)' : 'rgb(255 255 255 / .8)'; lg.fillText(v, k * C + C / 2, j * C + C / 2 + 1);
  }
  lg.strokeStyle = '#fff'; lg.lineWidth = 2; lg.strokeRect((LW >> 1) * C + 1, (LH >> 1) * C + 1, C - 2, C - 2);
  $('loupe-text').textContent = `Number ${i}: ${words[art.info[i].group] || art.info[i].group}. The colours change, the numbers don't.`;
}

// ---------- controls ----------

let dragging = false, sound = null;
for (const k of names) {
  const b = document.createElement('button'); b.textContent = menu[k].title; b.dataset.scene = k;
  b.onclick = () => { if (S.scene === k) return; S.scene = k; S.seed = null; S.wet = menu[k].wet ? 1 : 0; S.rain = S.wet; press('weather', !!S.wet); paint(); };
  $('scenes').append(b);
}
if (names.length < 2) $('scenes').hidden = true;
const toggle = (id, fn) => { $(id).onclick = () => { const v = $(id).getAttribute('aria-pressed') !== 'true'; $(id).setAttribute('aria-pressed', v); fn(v); }; };
const press = (id, v) => $(id).setAttribute('aria-pressed', v);
toggle('weather', (v) => { S.wet = v ? 1 : 0; S.nextFlash = 5; if (S.hold) setHold(false); });
toggle('xray', (v) => { S.xray = v; });
toggle('run', (v) => { S.run = v; if (v) setHold(false); });
toggle('sound', (v) => { sound ||= makeSound(); sound.on(v); });
function setHold(v) { S.hold = v; press('hold', v); $('hold').textContent = v ? 'Start the colours' : 'Stop the colours'; }
$('hold').onclick = () => setHold(!S.hold);
$('another').onclick = () => { S.seed = (Math.random() * 1e6) | 0; paint(); };
$('hour').addEventListener('input', () => { dragging = true; S.hour = Number($('hour').value) % 24; S.run = false; press('run', false); });
$('hour').addEventListener('change', () => { dragging = false; });
$('about').onclick = () => $('sheet').showModal();
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) $('sheet').close(); });
$('save').onclick = async () => {
  if (!art) return;
  const blob = await indexedPNG(art.w, art.h, art.index, shown), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `standstill-${S.scene}-${$('clock').textContent.replace(':', '')}.png`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  say(`Saved an 8-bit PNG, ${art.w} by ${art.h}`);
};
$('link').onclick = async () => {
  const h = new URLSearchParams({ scene: S.scene, seed: S.seed ?? menu[S.scene].seed, hour: S.hour.toFixed(1) }); h.set('weather', S.wet);
  const url = `${location.origin}${location.pathname}#${h}`;
  try { await navigator.clipboard.writeText(url); say('Copied a link to this world at this hour'); } catch { history.replaceState(null, '', `#${h}`); say('The link is in the address bar'); }
};
let toastTimer;
function say(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600); }
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input, dialog *') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') { closeLoupe(); S.pick = -1; document.body.classList.remove('bare'); }
  if (e.key === 'h') { document.body.classList.toggle('bare'); }
  if (e.key === ' ' && !e.target.matches?.('button')) { e.preventDefault(); setHold(!S.hold); }
});
let size = '', resizeTimer;
new ResizeObserver(() => {
  const f = fit(), k = `${Math.round(f.w / 24)}x${Math.round(f.h / 24)}`;
  if (art) place();
  if (k === size) return; size = k;
  clearTimeout(resizeTimer); resizeTimer = setTimeout(paint, art ? 350 : 0);
}).observe($('stage'));

press('run', S.run); press('weather', !!S.wet); if (S.hold) setHold(true);
S.rain = S.wet;
requestAnimationFrame(frame);
