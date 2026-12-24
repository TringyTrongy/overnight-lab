// Keys, thumbs, gamepads and steering wheels, all turned into the same three numbers.
import { most } from './auto.js';

const down = new Set(), touch = new Map(); let on = {}, turn = 0, pad = null, learn = null, rest = null;
const KEYS = { ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r', ArrowUp: 'g', w: 'g', W: 'g', ArrowDown: 's', s: 's', S: 's' };
const saved = (id) => { try { return JSON.parse(localStorage.getItem(`wheel ${id}`)); } catch { return null; } };
export const hands = {
  kind: matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys',
  start(h) {
    on = h;
    addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey) return; const k = KEYS[e.key]; if (k) { down.add(k); hands.kind = 'keys'; if (document.body.dataset.mode === 'drive') e.preventDefault(); else if (k === 'g') on.up(); } if (e.key === ' ' && document.body.dataset.mode === 'drive') { e.preventDefault(); if (!e.repeat) on.horn(); } if (e.key === 'Escape') on.stop(); if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) on.enter(); });
    addEventListener('keyup', (e) => down.delete(KEYS[e.key])); addEventListener('blur', () => { down.clear(); touch.clear(); });
    const pads = document.getElementById('thumbs'); pads.onpointerdown = (e) => { hands.kind = 'touch'; pads.setPointerCapture(e.pointerId); touch.set(e.pointerId, { x0: e.clientX, x: e.clientX, left: e.clientX < innerWidth * 0.55 }); }; pads.onpointermove = (e) => { const t = touch.get(e.pointerId); if (t) t.x = e.clientX; }; pads.onpointerup = pads.onpointercancel = (e) => touch.delete(e.pointerId);
    addEventListener('gamepadconnected', (e) => { pad = e.gamepad.index; const g = e.gamepad; if (g.mapping === 'standard') { hands.kind = 'pad'; on.tell('Gamepad found.', 'Left stick steers, triggers for gas and brake.', 4); return; } hands.kind = 'wheel'; const old = saved(g.id); if (old) { learn = old; on.tell('Wheel found.', '', 3); } else { learn = { step: 'gas' }; rest = [...g.axes]; on.tell('Wheel found.', 'Press the accelerator all the way, once.', 60); } });
    addEventListener('gamepaddisconnected', () => { pad = null; learn = null; hands.kind = 'keys'; });
  },
  ask() { if (!learn?.step) return false; on.tell(learn.step === 'gas' ? 'Wheel found.' : 'Got it.', learn.step === 'gas' ? 'Press the accelerator all the way, once.' : 'Now the brake.', 60); return true; },
  shake(k) { const g = pad !== null && navigator.getGamepads?.()[pad]; g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 160 * k + 60, strongMagnitude: k, weakMagnitude: k * 0.6 }).catch?.(() => 0); },
  read(dt, a) {
    const g = pad !== null ? navigator.getGamepads?.()[pad] : null;
    if (g && g.mapping === 'standard') { const x = g.axes[0], b = g.buttons, go = b[7]?.value || (b[0]?.pressed ? 1 : 0), stop = b[6]?.value || (b[1]?.pressed ? 1 : 0); if (Math.abs(x) > 0.12 || go > 0.05 || stop > 0.05) hands.kind = 'pad'; if (b[2]?.pressed && !hands.beep) on.horn(); hands.beep = b[2]?.pressed; if (hands.kind === 'pad') return { turn: Math.sign(x) * Math.max(0, (Math.abs(x) - 0.12) / 0.88) ** 1.4 * most(a.v, 1.6), go, stop }; }
    if (g && learn) { // pedals sit on different axes on every wheel, so ask once and remember
      if (learn.step) { const k = g.axes.findIndex((v, i) => i > 0 && i !== learn.gas?.i && Math.abs(v - rest[i]) > 0.8); if (k > 0) { learn[learn.step] = { i: k, from: rest[k] || -Math.sign(g.axes[k]), to: Math.sign(g.axes[k] - rest[k]) || 1 }; if (learn.step === 'gas') { learn.step = 'brake'; rest = g.axes.map((v, i) => (i === k ? v : rest[i])); on.tell('Got it.', 'Now the brake.', 60); } else { delete learn.step; try { localStorage.setItem(`wheel ${g.id}`, JSON.stringify(learn)); } catch {} on.tell('All set.', 'Off you go.', 2.5); } } return { turn: g.axes[0], go: 0, stop: 0 }; }
      const pedal = (p) => Math.max(0, Math.min(1, (g.axes[p.i] - p.from) / (p.to - p.from || 1))); if (g.buttons.some((b) => b.pressed) && !hands.beep) on.horn(); hands.beep = g.buttons.some((b) => b.pressed); if (hands.kind === 'wheel') return { turn: Math.max(-1, Math.min(1, g.axes[0] * 2.4)), go: pedal(learn.gas), stop: pedal(learn.brake) };
    }
    if (touch.size || hands.kind === 'touch') { let want = 0, stop = 0; for (const t of touch.values()) { if (t.left) want = Math.max(-1, Math.min(1, (t.x - t.x0) / Math.min(90, innerWidth * 0.2))); else stop = 1; } turn += (want - turn) * Math.min(1, dt * 14); return { turn: turn * most(a.v), go: stop ? 0 : 1, stop }; }
    const want = (down.has('r') ? 1 : 0) - (down.has('l') ? 1 : 0), quick = want === 0 || Math.sign(want) !== Math.sign(turn) ? 6.5 : 2.9; turn += Math.max(-quick * dt, Math.min(quick * dt, want - turn)); return { turn: turn * most(a.v), go: down.has('g') ? 1 : 0, stop: down.has('s') ? 1 : 0 };
  },
};
