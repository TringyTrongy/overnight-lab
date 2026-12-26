// All input devices live, bindings, calibration, the force signal and the device report. `?demo` plays a made-up T248 for screenshots.
import '@fontsource-variable/saira/wdth.css';
import { ACTIONS, browserEnv, InputManager, type InputEnv, type InputOptions, type FfbInput } from '../src/input/index';
import { makeControls } from '../src/core/types';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const demo = new URLSearchParams(location.search).has('demo');
const env: InputEnv = browserEnv();
if (demo) {
  const pad = { id: 'T248 Racing Wheel (Vendor: 044f Product: b696)', index: 0, mapping: '', connected: true, axes: Array(10).fill(0), buttons: Array.from({ length: 26 }, () => ({ pressed: false, value: 0 })) };
  env.platform = 'windows';
  env.getGamepads = () => { const t = performance.now() / 1000; pad.axes[0] = Math.sin(t) * 0.35 + 0.0001; pad.axes[1] = 1 - Math.max(0, Math.sin(t * 0.9 + 2)) * 1.6; pad.axes[5] = -Math.sin(t * 0.7); pad.axes[6] = 1; pad.axes[9] = 9 / 7; pad.buttons[1] = { pressed: t % 1 < 0.2, value: t % 1 < 0.2 ? 1 : 0 }; return [pad as unknown as Gamepad]; };
}
const input = new InputManager(env), KEY = 'contact-patch-input-lab', c = makeControls();
if (!demo) try { input.load(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { input.load(null); }
const store = () => { if (!demo) try { localStorage.setItem(KEY, JSON.stringify(input.save())); } catch { /* private window: nothing is kept */ } };
Object.assign(window, { input });

const f: FfbInput = { steerTorque: 0, speed: 0, roadShake: 0, kerb: 0, slipFront: 0, impact: 0, engineRpm: 3000, paused: false };
const bar = (name: string, id: string, mid = false) => `<div class="bar"><span>${esc(name)}</span><i${mid ? ' class="mid"' : ''}><b id="${id}"></b></i><span class="num" id="${id}n"></span></div>`;
function setBar(id: string, v: number, mid: boolean): void { const b = $(id); if (!b) return; const x = Math.max(-1, Math.min(1, v)); b.style.left = mid ? `${50 + Math.min(0, x) * 50}%` : '0'; b.style.width = `${mid ? Math.abs(x) * 50 : Math.max(0, x) * 100}%`; $(id + 'n').textContent = v.toFixed(3); }
const CAR = ['steer', 'throttle', 'brake', 'clutch', 'handbrake'] as const;
$('car').innerHTML = CAR.map(k => bar(k[0].toUpperCase() + k.slice(1), 'c-' + k, k === 'steer')).join('') + '<p class="num" id="misc"></p>';
$('force').innerHTML = bar('Force sent', 'f-out', true) + bar('Clipping', 'f-clip');

let shape = '';
function devices(): void {
  const s = input.devices.map(d => `${d.id}/${d.axes.length}/${d.buttons.length}`).join('|');
  if (s !== shape) {
    shape = s;
    $('devices').innerHTML = input.devices.map((d, n) => { const i = input.deviceInfo(d.id); return `<div class="dev"><strong>${esc(d.name)}</strong> <small>${d.kind}${i ? `, ${i.calibrated ? 'calibrated' : i.confidence === 'known' ? 'pedal layout known' : i.confidence === 'family' ? 'layout taken from a sister model' : 'layout guessed, please calibrate'}${i.rotation ? `, ${i.rotation} degrees` : ''}` : ''}, <span id="d${n}f"></span></small>${d.axes.map((_, k) => bar(`Axis ${k + 1}`, `d${n}a${k}`, true)).join('')}<div class="btns">${d.buttons.map((_, k) => `<span class="num" id="d${n}b${k}">${k + 1}</span>`).join('')}</div></div>`; }).join('');
    $('pick').innerHTML = input.devices.slice(1).map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join(''); binds();
  }
  input.devices.forEach((d, n) => { d.axes.forEach((v, k) => setBar(`d${n}a${k}`, v, true)); d.buttons.forEach((v, k) => $(`d${n}b${k}`)?.classList.toggle('on', v > 0.5)); $(`d${n}f`).textContent = d.ffb === 'none' ? 'no feedback' : d.ffb; });
}
function binds(): void {
  $('binds').innerHTML = ACTIONS.map(a => { const cl = input.conflictsFor(a.id); return `<tr><td>${esc(a.label)}</td><td>${input.bindingsFor(a.id).map(b => esc(`${b.label}`)).join(', ') || 'none'}${cl.length ? ` <small>(also ${cl.map(x => esc(x.label)).join(', ')})</small>` : ''}</td><td style="text-align:right;white-space:nowrap"><button data-add="${a.id}" aria-label="Add a binding for ${esc(a.label)}">Add</button> <button data-clear="${a.id}" aria-label="Clear ${esc(a.label)}">Clear</button></td></tr>`; }).join('');
}
$('binds').onclick = async e => {
  const b = e.target as HTMLElement, add = b.dataset.add as any, clear = b.dataset.clear as any;
  if (clear) { input.clearBinding(clear); binds(); store(); }
  if (add) { $('cap').textContent = 'Waiting for a key, a button or an axis. Esc cancels.'; const r = await input.startCapture(add); $('cap').textContent = r ? `Added ${r.label} on ${r.device}.${r.conflicts.length ? ' It is also used for something else.' : ''}` : 'Nothing was added.'; binds(); store(); }
};
const SLIDERS: [keyof InputOptions, string, number, number, number][] = [['ffbGain', 'Strength', 0, 1, 0.01], ['ffbMinForce', 'Minimum force', 0, 0.2, 0.01], ['ffbDamping', 'Damping', 0, 1, 0.01], ['ffbRoad', 'Road and kerbs', 0, 1, 0.01], ['rumble', 'Pad vibration', 0, 1, 0.01], ['steeringRange', 'Steering range', 180, 1080, 10], ['steerLinearity', 'Steering curve', 0.5, 3, 0.05], ['brakeGamma', 'Brake curve', 0.5, 3, 0.05], ['keyboardAssist', 'Keyboard help', 0, 1, 0.01]];
$('opts').innerHTML = SLIDERS.map(([k, n, a, b, s]) => `<label><span>${n}</span><input type="range" data-k="${k}" min="${a}" max="${b}" step="${s}" value="${input.options[k]}"><span class="num">${input.options[k]}</span></label>`).join('');
$('opts').oninput = e => { const t = e.target as HTMLInputElement; input.setOptions({ [t.dataset.k!]: Number(t.value) }); (t.nextElementSibling as HTMLElement).textContent = t.value; store(); };
const on = $<HTMLInputElement>('on'); on.checked = input.options.ffbEnabled; on.onchange = () => { input.setOptions({ ffbEnabled: on.checked }); store(); };
const diag = async () => { $<HTMLTextAreaElement>('text').value = await input.diagnostics(); };
$('connect').onclick = async () => { await input.ffb.connectWheel(); store(); void diag(); }; $('test').onclick = () => input.ffb.test(); $('stop').onclick = () => { $<HTMLInputElement>('torque').value = '0'; f.kerb = f.slipFront = f.roadShake = 0; input.ffb.stop(); };
$('diag').onclick = diag; $('copy').onclick = async () => { await diag(); try { await navigator.clipboard.writeText($<HTMLTextAreaElement>('text').value); $('copy').textContent = 'Copied'; } catch { $<HTMLTextAreaElement>('text').select(); } };
document.querySelectorAll<HTMLElement>('[data-fx]').forEach(b => { b.onclick = () => { const k = b.dataset.fx as 'kerb'; f[k] = f[k] > 0.5 ? 0 : k === ('slipFront' as string) ? 1.6 : 1; b.style.background = f[k] ? '#4a5257' : ''; }; });
let hit = 0; $('hit').onclick = () => { hit = 1; }; $('shift').onclick = () => input.ffb.pulse('shift', 1);
$('cal').onclick = () => input.calibrate.start($<HTMLSelectElement>('pick').value); $('next').onclick = () => { input.calibrate.next(); if (!input.calibrate.step) { shape = ''; store(); } }; $('cancel').onclick = () => input.calibrate.cancel();

const N = 450, sent = new Float32Array(N), asked = new Float32Array(N); let head = 0; const cv = $<HTMLCanvasElement>('trace'), g = cv.getContext('2d')!;
function trace(): void {
  g.clearRect(0, 0, 900, 300); g.strokeStyle = '#2a2f32'; g.lineWidth = 1; for (const y of [30, 90, 150, 210, 270]) { g.beginPath(); g.moveTo(0, y); g.lineTo(900, y); g.stroke(); }
  for (const [a, col, w] of [[asked, '#6b7478', 2], [sent, '#e6e8e6', 3]] as const) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (let i = 0; i < N; i++) { const y = 150 - a[(head + i) % N] * 120; i ? g.lineTo(i * 2, y) : g.moveTo(0, y); } g.stroke(); }
  g.fillStyle = '#949c9f'; g.font = "26px 'Saira Variable'"; g.textAlign = 'left'; g.fillText('right', 8, 26); g.fillText('left', 8, 294); g.textAlign = 'right'; g.fillText('grey: torque asked, white: force sent', 890, 26);
}
let last = performance.now();
function loop(t: number): void {
  const dt = Math.min(0.1, (t - last) / 1000); last = t; const sp = Number($<HTMLInputElement>('speed').value); f.speed = sp; f.steerTorque = Number($<HTMLInputElement>('torque').value) + (demo ? Math.sin(t / 400) * 9 : 0); f.impact = hit; hit = 0;
  input.poll(dt, sp); input.writeControls(c); input.ffb.update(f, dt); devices();
  for (const k of CAR) setBar('c-' + k, c[k], k === 'steer'); const l = input.look();
  $('misc').textContent = `Driving with ${input.lastUsed}. Gear lever ${c.gearSelect ?? 'not used'}. Look ${(l.yaw * 57.3).toFixed(0)}°. Shift ${c.shiftUp ? 'up' : c.shiftDown ? 'down' : 'none'}.`; c.shiftUp = c.shiftDown = false;
  $('speedv').textContent = `${Math.round(sp * 3.6)}`; $('torquev').textContent = $<HTMLInputElement>('torque').value; $('status').textContent = input.ffb.status; $('msg').textContent = input.ffb.message; $('prompt').textContent = input.calibrate.step ?? 'Pick a device and choose Start.';
  setBar('f-out', input.ffb.force, true); setBar('f-clip', input.ffb.clip, false); $('f-clip').style.background = input.ffb.clip > 0.6 ? 'var(--hot)' : input.ffb.clip > 0.2 ? 'var(--warm)' : 'var(--ok)';
  asked[head] = Math.max(-1, Math.min(1, f.steerTorque / 28)); sent[head] = input.ffb.force; head = (head + 1) % N; trace(); requestAnimationFrame(loop);
}
void diag(); requestAnimationFrame(t => { last = t; loop(t); Object.assign(window, { __ready: true }); });
