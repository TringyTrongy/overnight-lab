// Listening bench for src/audio, and the browser self-test used by tools/audio-browser.mjs.
import { AudioEngine } from '../src/audio';
import { Rig, SAMPLE_CARS } from '../src/audio/offline';
import { OUTPUTS } from '../src/audio/protocol';
import { Snap, Surface, defaultEnvironment, type SimEvent } from '../src/core/types';
import type { CameraMode } from '../src/render/types';

const S = Snap, N = SAMPLE_CARS.length, snaps = new Float32Array(N * S.SIZE), env = { ...defaultEnvironment(), windX: 0, windZ: 0 }, ui = document.getElementById('ui')!, log = document.getElementById('log')!;
const p = { car: 3, rpm: .5, throttle: .6, speed: 40, slip: .3, surface: Surface.Asphalt as number, camera: 'chase' as CameraMode, auto: false, others: false }; let events: SimEvent[] = [], t = 0, v = 5, gear = 1, x = 0;
const L = { pos: { x: 0, y: 2, z: 0 }, forward: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
function step(dt: number) {
  const c = SAMPLE_CARS[p.car], e = c.engine, g = c.gearbox, k0 = p.car * S.SIZE; let rpm = Math.max(e.idle, p.rpm * e.limiter), thr = p.throttle, lim = p.rpm > .995; t += dt;
  if (p.auto) { const T = t % 16; thr = T < 12 ? 1 : 0; if (T < dt) { v = 5; gear = 1; } const K = g.ratios[gear - 1] * g.final * 60 / (2 * Math.PI) / .32; rpm = Math.max(e.idle, v * K); lim = rpm >= e.limiter; if (thr && rpm > e.limiter * .985 && gear < g.ratios.length) { gear++; events.push({ type: 'shift', car: p.car, gear }); } if (!thr && rpm < e.limiter * .5 && gear > 1) { gear--; events.push({ type: 'shift', car: p.car, gear }); } if (lim) v = e.limiter / K; v = Math.max(4, v + (thr ? 16 * g.ratios[gear - 1] / g.ratios[0] : -11) * dt); rpm = Math.min(rpm, e.limiter); } else v = p.speed;
  x += v * dt;
  for (let i = 0; i < N; i++) {
    const k = i * S.SIZE, me = i === p.car, u = SAMPLE_CARS[i].engine; snaps[k + S.QW] = 1; snaps[k] = me ? x : p.others ? x + 60 * Math.sin(t * .35 + i * 1.7) : 1e5; snaps[k + 1] = .5; snaps[k + 2] = me ? 0 : (i % 2 ? 4 : -4); snaps[k + S.VX] = me ? v : v + 21 * Math.cos(t * .35 + i * 1.7); snaps[k + S.RPM] = me ? rpm : u.limiter * (.75 + .2 * Math.sin(t * .8 + i)); snaps[k + S.THROTTLE] = me ? thr : 1; snaps[k + S.GEAR] = gear; snaps[k + S.LIMITER] = me && lim ? 1 : 0; snaps[k + S.BOOST] = thr; snaps[k + S.S] = x % 5000;
    for (let w = 0; w < 4; w++) { const q = k + S.WHEELS + w * S.WHEEL_STRIDE; snaps[q + S.W_SLIP] = me ? p.slip : .5; snaps[q + S.W_SLIDE] = me ? Math.max(0, p.slip - .7) * 7 : .3; snaps[q + S.W_LOAD] = 2800; snaps[q + S.W_SURFACE] = me ? p.surface : 0; snaps[q + S.W_OMEGA] = v / .32; }
  }
  void k0; const tv = p.camera === 'tv'; L.pos.x = tv ? Math.round(x / 300) * 300 : x - (p.camera === 'cockpit' ? 0 : 6); L.pos.z = tv ? 12 : 0; L.vel.x = tv ? 0 : v; L.forward.x = tv ? 0 : 1; L.forward.z = tv ? -1 : 0;
}
const frame = (a: AudioEngine, dt: number, paused = false) => { step(dt); a.update({ listener: L, camera: p.camera, focus: p.car, snaps, carCount: N, events, env, dt, paused }); events = []; };

// ── bench
const audio = new AudioEngine(); audio.setCars(SAMPLE_CARS); let paused = false;
type Tags = { div: HTMLDivElement; span: HTMLSpanElement; button: HTMLButtonElement; select: HTMLSelectElement; option: HTMLOptionElement; input: HTMLInputElement; output: HTMLOutputElement; fieldset: HTMLFieldSetElement; legend: HTMLLegendElement };
const el = <K extends keyof Tags>(tag: K, o: object = {}, ...kids: (Node | string)[]): Tags[K] => { const e = document.createElement(tag) as Tags[K]; Object.assign(e, o); e.append(...kids); return e; };
const set = (legend: string, ...kids: Node[]) => { const f = el('fieldset', {}, el('legend', {}, legend), ...kids); ui.append(f); return f; };
const slider = (name: string, lo: number, hi: number, val: number, f: (v: number) => void) => { const o = el('output', {}, String(val)), i = el('input', { type: 'range', min: String(lo), max: String(hi), step: 'any', value: String(val), ariaLabel: name }); i.oninput = () => { o.value = Number(i.value).toFixed(2); f(Number(i.value)); }; return [el('span', {}, name), i, o]; };
const button = (name: string, f: () => void) => el('button', { onclick: f }, name), row = (...k: Node[]) => el('div', { className: 'row' }, ...k), pick = (name: string, opts: string[], at: number, f: (i: number) => void) => { const s = el('select', { ariaLabel: name }, ...opts.map(o => el('option', {}, o))); s.selectedIndex = at; s.onchange = () => f(s.selectedIndex); return s; };
const cams: CameraMode[] = ['chase', 'cockpit', 'hood', 'bumper', 'wheel', 'tv', 'heli'];
set('Car', row(button('Start', () => { void audio.init(); }), pick('Car', SAMPLE_CARS.map(c => c.id), p.car, i => { p.car = i; v = 5; gear = 1; }), pick('Camera', cams, 0, i => { p.camera = cams[i]; }), button('Run through the gears', () => { p.auto = !p.auto; t = 0; v = 5; gear = 1; }), button('Other cars', () => { p.others = !p.others; }), button('Pause', () => { paused = !paused; })), ...slider('Revs', 0, 1, p.rpm, v => { p.rpm = v; }), ...slider('Throttle', 0, 1, p.throttle, v => { p.throttle = v; }), ...slider('Speed, m/s', 0, 90, p.speed, v => { p.speed = v; }));
set('Tyres and weather', ...slider('Slip', 0, 2.5, p.slip, v => { p.slip = v; }), ...slider('Wet road', 0, 1, 0, v => { env.wetness = v; }), ...slider('Rain', 0, 1, 0, v => { env.rain = v; }), row(pick('Surface', Object.keys(Surface), 0, i => { p.surface = i; })));
const hit = (wall: 'armco' | 'tyres' | 'concrete' | 'fence' | undefined) => () => { events.push({ type: 'hit', car: p.car, other: wall ? null : 0, impulse: 9000, x: L.pos.x, y: 0, z: 2, nx: 0, nz: 1, wall }); };
set('Events', row(button('Armco', hit('armco')), button('Tyre wall', hit('tyres')), button('Concrete', hit('concrete')), button('Fence', hit('fence')), button('Car contact', hit(undefined)), button('Bottoming', () => { events.push({ type: 'bottom', car: p.car, strength: .7, x: 0, y: 0, z: 0 }); }), button('Light', () => { events.push({ type: 'lights', count: 1 }); }), button('Go', () => { events.push({ type: 'go' }); }), button('Pit lane in', () => { events.push({ type: 'pit', car: p.car, phase: 'enter' }); }), button('Pit lane out', () => { events.push({ type: 'pit', car: p.car, phase: 'exit' }); })));
set('Interface', row(...(['move', 'select', 'back', 'error', 'confirm', 'buy'] as const).map(k => button(k, () => audio.ui(k)))));
let last = performance.now(); const tick = () => { const n = performance.now(), dt = Math.min(.1, (n - last) / 1000); last = n; frame(audio, Math.max(dt, .001), paused); log.textContent = `sound: ${audio.state}   compressor ${audio.meter.compressor.toFixed(1)} dB   limiter ${audio.meter.limiter.toFixed(1)} dB`; requestAnimationFrame(tick); }; tick();

/** Renders `sec` seconds through the real AudioEngine and worklet in an OfflineAudioContext, and times it. */
async function offline(sec: number, others: boolean, quality: 'low' | 'high', silent = false) {
  const fs = 48000, ctx = new OfflineAudioContext(2, Math.round(sec * fs), fs), a = new AudioEngine({ context: ctx, quality }); a.setCars(SAMPLE_CARS); const ok = await a.init(); if (!ok) throw new Error('engine did not start'); const auto = p.auto; p.auto = false; p.others = others; t = 0;
  if (!silent) { frame(a, 1 / 60); for (let s = 1 / 20; s < sec; s += 1 / 20) void ctx.suspend(s).then(async () => { frame(a, 1 / 20); await new Promise(r => setTimeout(r, 0)); void ctx.resume(); }); }
  await new Promise(r => setTimeout(r, 60)); const w = performance.now(), b = await ctx.startRendering(), ms = performance.now() - w; p.auto = auto; p.others = false; const l = b.getChannelData(0); let e = 0, m = 0, bad = 0; for (const q of l) { e += q * q; if (Math.abs(q) > m) m = Math.abs(q); if (!Number.isFinite(q)) bad++; } a.dispose();
  return { rms: Math.sqrt(e / l.length), peak: m, bad, percentOfRealTime: ms / sec / 10 };
}
/** The mixer on the page's own thread, best of many short stretches, % of real time: what the same code costs in this browser. */
function cost(others: boolean) {
  const r = new Rig(others ? [...SAMPLE_CARS.slice(3, 4), ...SAMPLE_CARS.slice(0, 6)] : [SAMPLE_CARS[3]]), o = Array.from({ length: OUTPUTS }, (_, i) => (i === 0 || i === OUTPUTS - 1 ? [new Float32Array(128), new Float32Array(128)] : [new Float32Array(128)])); r.cars.forEach((c, i) => r.car(i, { rpm: c.engine.limiter * .8, throttle: 1, speed: 50, x: i * 9, slip: 1, slide: 3, surface: 0, gear: 4 })); r.run(.3);
  let best = 1e9; for (let k = 0; k < 60; k++) { r.frame(1 / 60); const a = performance.now(); for (let i = 0; i < 100; i++) r.mixer.render(o); best = Math.min(best, performance.now() - a); } return best / (100 * 128 / 48000 * 1000) * 100;
}
Object.assign(window, { lab: { offline, cost, audio, live: async () => { const ok = await audio.init(); p.others = true; await new Promise(r => setTimeout(r, 1500)); const c = audio.ctx as AudioContext, a = c.currentTime; await new Promise(r => setTimeout(r, 1000)); const o = { ok, state: audio.state, context: c.state, ran: c.currentTime - a, limiter: audio.meter.limiter, compressor: audio.meter.compressor }; await audio.suspend(); const s = c.state; await audio.resume(); return { ...o, afterSuspend: s, afterResume: c.state }; } }, __ready: true });
