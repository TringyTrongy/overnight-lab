// Mock InputApi: a keyboard, a pad and a wheel you can "press" from tests with press(action).
import type { ActionId, InputApi, InputDevice } from '../src/input/index';
const KEYS: Partial<Record<ActionId, string>> = { steerLeft: 'A', steerRight: 'D', throttle: 'W', brake: 'S', clutch: 'Shift', handbrake: 'Space', shiftUp: 'E', shiftDown: 'Q', camera: 'C', lookBack: 'B', pause: 'Esc', reset: 'R', pit: 'P', pitLimiter: 'L', headlights: 'H', wipers: 'J', uiUp: '↑', uiDown: '↓', uiLeft: '←', uiRight: '→', uiSelect: 'Enter', uiBack: 'Esc', uiNextTab: 'Page down', uiPrevTab: 'Page up' };
const PAD: Partial<Record<ActionId, string>> = { steer: 'Left stick', throttle: 'RT', brake: 'LT', handbrake: 'A', shiftUp: 'X', shiftDown: 'Square', camera: 'View', lookBack: 'R3', pause: 'Menu', pit: 'D-pad down', uiUp: 'D-pad up', uiDown: 'D-pad down', uiLeft: 'D-pad left', uiRight: 'D-pad right', uiSelect: 'A', uiBack: 'B', uiNextTab: 'RB', uiPrevTab: 'LB' };
const WHEEL: Partial<Record<ActionId, string>> = { steer: 'Wheel', throttle: 'Right pedal', brake: 'Middle pedal', clutch: 'Left pedal', shiftUp: 'Right paddle', shiftDown: 'Left paddle', pause: 'Options', uiUp: 'Hat up', uiDown: 'Hat down', uiLeft: 'Hat left', uiRight: 'Hat right', uiSelect: 'Cross', uiBack: 'Circle', uiNextTab: 'R1', uiPrevTab: 'L1' };
export interface MockInput extends InputApi { press(a: ActionId): void; hold(a: ActionId, on: boolean): void; use(kind: 'keyboard' | 'gamepad' | 'wheel'): void; capture(label: string | null): void }
export function createMockInput(): MockInput {
  const down = new Set<ActionId>(), queued = new Set<ActionId>(); let now = new Set<ActionId>(), t = 0;
  let last: 'keyboard' | 'gamepad' | 'wheel' = 'keyboard', capt: ((v: { device: string; label: string } | null) => void) | null = null, captAction: ActionId | null = null;
  let kb = { ...KEYS }; let step: string | null = null; const steps = ['Turn the wheel all the way left, then all the way right', 'Let go of the wheel so it rests in the centre', 'Press the throttle fully, then release it', 'Press the brake fully, then release it', 'Press the clutch fully, then release it']; let si = 0;
  const devices: InputDevice[] = [
    { id: 'kb', name: 'Keyboard', kind: 'keyboard', index: -1, axes: [], buttons: [], ffb: 'none', connected: true },
    { id: 'pad0', name: 'Wireless controller', kind: 'gamepad', index: 0, axes: [0, 0, 0, 0], buttons: Array(17).fill(0), ffb: 'rumble', connected: true },
    { id: 'whl0', name: 'T248 racing wheel', kind: 'wheel', index: 1, axes: [0, -1, -1, -1], buttons: Array(13).fill(0), ffb: 'force', connected: true },
  ];
  let status: InputApi['ffb']['status'] = 'off', message = 'Force feedback is off.';
  const label = (a: ActionId) => (last === 'keyboard' ? kb : last === 'gamepad' ? PAD : WHEEL)[a] ?? '';
  const api: MockInput = {
    devices, lastUsed: 'keyboard',
    poll(dt) { t += dt; now = new Set(queued); queued.clear(); const w = devices[2]; w.axes[0] = Math.sin(t * 0.8) * 0.6; w.axes[1] = Math.max(-1, Math.sin(t * 1.3)); w.axes[2] = Math.max(-1, -Math.sin(t * 1.3) * 1.4 - 0.4); w.buttons[4] = Math.sin(t * 2) > 0.8 ? 1 : 0; devices[1].axes[0] = Math.sin(t) * 0.5; },
    writeControls(c) { c.steer = 0; }, pressed: a => now.has(a), held: a => down.has(a),
    value: a => a === 'steer' ? devices[2].axes[0] : a === 'throttle' ? (devices[2].axes[1] + 1) / 2 : a === 'brake' ? (devices[2].axes[2] + 1) / 2 : 0,
    look: () => ({ yaw: 0, pitch: 0, back: false }), labelFor: label,
    bindingsFor: a => [[ 'Keyboard', kb[a] ], ['Wireless controller', PAD[a]], ['T248 racing wheel', WHEEL[a]]].filter(x => x[1]).map(x => ({ device: x[0]!, label: x[1]! })),
    startCapture(a) { captAction = a; return new Promise(r => { capt = v => { capt = null; if (v) kb[a] = v.label; r(v); }; }); }, cancelCapture() { capt?.(null); }, clearBinding(a) { kb = { ...kb }; delete kb[a]; }, resetBindings() { kb = { ...KEYS }; },
    calibrate: { start() { si = 0; step = steps[0]; }, get step() { return step; }, next() { step = steps[++si] ?? null; }, cancel() { step = null; } },
    options: { steeringRange: 540, steerLinearity: 1, steerDeadzone: 0, pedalDeadzone: 0.02, brakeGamma: 1.4, keyboardAssist: 0.6, ffbEnabled: false, ffbGain: 0.7, ffbMinForce: 0.04, ffbDamping: 0.15, ffbRoad: 0.5, rumble: 0.7 },
    setOptions(p) { Object.assign(api.options, p); },
    ffb: { update() {}, stop() { status = 'off'; message = 'Force feedback is off.'; }, get status() { return status; }, get message() { return message; }, async connectWheel() { status = 'connecting'; message = 'Waiting for the browser to hand over the wheel.'; await new Promise(r => setTimeout(r, 300)); status = 'error'; message = 'The browser found the wheel but it did not answer. Unplug it, plug it back in and try again.'; return false; }, test() {} },
    load() {}, save: () => ({}), dispose() {},
    press(a) { queued.add(a); }, hold(a, on) { if (on) down.add(a); else down.delete(a); }, use(k) { last = k; (api as { lastUsed: string }).lastUsed = k; }, capture(l) { capt?.(l && captAction ? { device: 'Keyboard', label: l } : null); },
  };
  return api;
}
