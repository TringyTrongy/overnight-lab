// What each controller is and how it is wired by default. Where each fact comes from is in docs/input.md.
import type { ActionId, InputDevice } from './index';
import type { ActionMap, HatDir, Source } from './sources';

export type Platform = 'windows' | 'linux' | 'mac' | 'other';
export type DeviceKind = Exclude<InputDevice['kind'], 'keyboard'>;
export interface DeviceInfo {
  key: string; name: string; kind: DeviceKind; vendor: number; product: number; standard: boolean;
  style: 'xbox' | 'ps' | 'raw';
  /** Lock-to-lock rotation of the hardware, degrees. 0 when it is not a wheel. */
  rotation: number;
  map: ActionMap;
  names?: Readonly<Record<number, string>>;
  /** known: where this model's pedals sit is documented (its lesser buttons may still be off). family: carried over from a sister model. guess: made up from the axis count, please calibrate. */
  confidence: 'known' | 'family' | 'guess';
}

const btn = (i: number): Source => ({ t: 'btn', i });
/** Wheels report a released pedal as +1 and a floored one as -1. */
const pedal = (i: number): Source => ({ t: 'axis', i, lo: 1, hi: -1 });
const half = (i: number, sign: -1 | 1): Source => ({ t: 'axis', i, lo: 0, hi: sign });
const hat = (i: number, dir: HatDir): Source => ({ t: 'hat', i, dir });

export function parseId(id: string): { vendor: number; product: number; name: string } {
  const chrome = /vendor:\s*([0-9a-f]{4})\s*product:\s*([0-9a-f]{4})/i.exec(id);
  const firefox = /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-(.*)$/i.exec(id);
  const m = chrome ?? firefox;
  const name = (firefox && !chrome ? firefox[3] : id).replace(/\s*\((?:[^()]*\b(?:vendor|gamepad)\b[^()]*)\)\s*/ig, ' ').replace(/\s+/g, ' ').trim();
  return { vendor: m ? parseInt(m[1], 16) : 0, product: m ? parseInt(m[2], 16) : 0, name: name || 'Controller' };
}

const STANDARD_PAD: ActionMap = {
  steer: [{ t: 'axis', i: 0, lo: -1, hi: 1, c: 0 }], throttle: [btn(7)], brake: [btn(6)], clutch: [btn(4)], handbrake: [btn(0)],
  shiftUp: [btn(5)], shiftDown: [btn(2)], camera: [btn(3)], lookBack: [btn(1)], lookLeft: [half(2, -1)], lookRight: [half(2, 1)],
  pause: [btn(9)], reset: [btn(8)], headlights: [btn(12)], pitLimiter: [btn(13)], pit: [btn(15)], wipers: [btn(14)], recenterVr: [btn(11)],
  uiUp: [btn(12), half(1, -1)], uiDown: [btn(13), half(1, 1)], uiLeft: [btn(14), half(0, -1)], uiRight: [btn(15), half(0, 1)],
  uiSelect: [btn(0)], uiBack: [btn(1)], uiPrevTab: [btn(4)], uiNextTab: [btn(5)],
};

/** HID usage ids (generic desktop page) of a wheel's axes. The browser turns these into axis numbers, see `axisIndex`. */
const X = 0x30, Y = 0x31, Z = 0x32, RZ = 0x35, SLIDER = 0x36, HAT = 0x39;
interface WheelLayout { rotation: number; usages: readonly number[]; throttle: number; brake: number; clutch: number; buttons: Partial<Record<ActionId, readonly number[]>>; names: Readonly<Record<number, string>>; confidence: DeviceInfo['confidence'] }

/** Chromium on Windows and macOS numbers an axis by its usage (X is 0, hat is 9), leaving holes. On Linux the axes present are packed together in usage order. */
export const axisIndex = (usage: number, present: readonly number[], p: Platform): number => (p === 'linux' ? present.filter(u => u < usage).length : usage - 0x30);

const TM_BUTTONS: WheelLayout['buttons'] = { shiftDown: [0], shiftUp: [1], uiSelect: [5], uiBack: [4], camera: [2], lookBack: [3], reset: [6], pause: [7], uiNextTab: [1], uiPrevTab: [0], pitLimiter: [8], headlights: [9], recenterVr: [10] };
const TM_NAMES = { 0: 'Left paddle', 1: 'Right paddle' };
const tm = (rotation: number, confidence: DeviceInfo['confidence']): WheelLayout => ({ rotation, usages: [X, Y, RZ, SLIDER], throttle: RZ, brake: Y, clutch: SLIDER, buttons: TM_BUTTONS, names: TM_NAMES, confidence });
const LG_NAMES = { 0: 'Cross', 1: 'Square', 2: 'Circle', 3: 'Triangle', 4: 'Right paddle', 5: 'Left paddle', 6: 'R2', 7: 'L2', 8: 'Share', 9: 'Options', 10: 'R3', 11: 'L3', 12: 'Gear 1', 13: 'Gear 2', 14: 'Gear 3', 15: 'Gear 4', 16: 'Gear 5', 17: 'Gear 6', 18: 'Gear R', 19: 'Plus', 20: 'Minus', 21: 'Dial right', 22: 'Dial left', 23: 'Dial press', 24: 'PS' };
const LG_GEARS: WheelLayout['buttons'] = { gear1: [12], gear2: [13], gear3: [14], gear4: [15], gear5: [16], gear6: [17], gearR: [18] };
const G29: WheelLayout = { rotation: 900, usages: [X, Y, Z, RZ], throttle: Z, brake: RZ, clutch: Y, names: LG_NAMES, confidence: 'known',
  buttons: { shiftUp: [4], shiftDown: [5], ...LG_GEARS, uiSelect: [0, 23], uiBack: [2], camera: [3], lookBack: [1], reset: [8], pause: [9], uiNextTab: [4], uiPrevTab: [5], pitLimiter: [6], headlights: [7], recenterVr: [10], biasUp: [21], biasDown: [22], tcUp: [19], tcDown: [20] } };
const G920: WheelLayout = { rotation: 900, usages: [X, Y, Z, RZ], throttle: Y, brake: Z, clutch: RZ, confidence: 'known',
  names: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'Right paddle', 5: 'Left paddle', 6: 'Menu', 7: 'View', 8: 'RSB', 9: 'LSB' },
  buttons: { shiftUp: [4], shiftDown: [5], ...LG_GEARS, uiSelect: [0], uiBack: [1], camera: [3], lookBack: [2], pause: [6], reset: [7], uiNextTab: [4], uiPrevTab: [5], pitLimiter: [8], headlights: [9] } };

/** The Linux driver for the T300 rewrites its axes, so there the pedals sit elsewhere. */
const T300_LINUX: WheelLayout = { ...tm(1080, 'known'), usages: [X, Y, Z, RZ], throttle: Z, brake: RZ, clutch: Y };
const wheels: Record<string, { name: string; layout: WheelLayout; linux?: WheelLayout }> = {
  '044f:b696': { name: 'Thrustmaster T248', layout: { ...tm(900, 'known'), usages: [X, Y, Z, 0x33, 0x34, RZ, SLIDER, 0x37] } },
  '044f:b66e': { name: 'Thrustmaster T300RS', layout: tm(1080, 'family'), linux: T300_LINUX },
  '044f:b66d': { name: 'Thrustmaster T300RS (PS4 mode)', layout: tm(1080, 'family') },
  '044f:b66f': { name: 'Thrustmaster T300RS (F1 mode)', layout: tm(1080, 'known') },
  '044f:b677': { name: 'Thrustmaster T150', layout: tm(1080, 'known') },
  '044f:b67f': { name: 'Thrustmaster TMX', layout: tm(900, 'known') },
  '044f:b664': { name: 'Thrustmaster TX', layout: tm(900, 'family') },
  '044f:b669': { name: 'Thrustmaster TX', layout: tm(900, 'family'), linux: { ...T300_LINUX, rotation: 900 } },
  '044f:b692': { name: 'Thrustmaster TS-XW', layout: tm(1080, 'family'), linux: T300_LINUX },
  '044f:b689': { name: 'Thrustmaster TS-PC Racer', layout: tm(1080, 'family'), linux: T300_LINUX },
  '044f:b65e': { name: 'Thrustmaster T500 RS', layout: tm(1080, 'family') },
  '044f:b65d': { name: 'Thrustmaster wheel (start-up mode)', layout: tm(900, 'guess') },
  '046d:c24f': { name: 'Logitech G29', layout: G29 },
  '046d:c260': { name: 'Logitech G29 (PS4 mode)', layout: { ...G29, confidence: 'family' } },
  '046d:c266': { name: 'Logitech G923', layout: { ...G29, confidence: 'family' } },
  '046d:c267': { name: 'Logitech G923 (PS mode)', layout: { ...G29, confidence: 'family' } },
  '046d:c262': { name: 'Logitech G920', layout: G920 },
  '046d:c26e': { name: 'Logitech G923 for Xbox and PC', layout: G920 },
};

function wheelMap(l: WheelLayout, p: Platform): ActionMap {
  const at = (u: number) => axisIndex(u, l.usages, p);
  const m: ActionMap = { steer: [{ t: 'axis', i: at(X), lo: -1, hi: 1, c: 0 }], throttle: [pedal(at(l.throttle))], brake: [pedal(at(l.brake))], clutch: [pedal(at(l.clutch))] };
  for (const k in l.buttons) m[k as ActionId] = l.buttons[k as ActionId]!.map(btn);
  // Linux reports the hat as two ordinary axes after the others, everyone else as one packed axis.
  const n = l.usages.length, dirs: readonly (readonly [ActionId, HatDir, number, -1 | 1])[] = [['uiUp', 'up', 1, -1], ['uiDown', 'down', 1, 1], ['uiLeft', 'left', 0, -1], ['uiRight', 'right', 0, 1]];
  for (const [a, d, off, sign] of dirs) m[a] = [p === 'linux' ? half(n + off, sign) : hat(HAT - 0x30, d)];
  const look = (d: 'left' | 'right') => (p === 'linux' ? half(n, d === 'left' ? -1 : 1) : hat(9, d));
  m.lookLeft = [look('left')]; m.lookRight = [look('right')];
  return m;
}

/** A wheel nobody has described: the first axis steers, the next two that exist are pedals. Good enough to reach the calibration screen. */
const genericWheel = (axes: number, p: Platform): ActionMap => wheelMap(axes >= 6 && p !== 'linux' ? tm(900, 'guess') : { ...tm(900, 'guess'), usages: [X, Y, Z, RZ], throttle: Y, brake: Z, clutch: RZ }, p);
const genericPad: ActionMap = { ...STANDARD_PAD, lookLeft: [], lookRight: [] };

const isWheelName = (n: string) => /wheel|racing|volante|\bG2[579]\b|\bG92[03]\b|\bT(80|128|150|248|300|500|598|818)|\bTMX\b|\bTS-(PC|XW)|fanatec|moza|simagic|simucube|cammus|asetek|vnm/i.test(n) && !/pedal|shifter|handbrake|flight|hotas/i.test(n);

export function identify(id: string, mapping: string, axes: number, buttons: number, p: Platform): DeviceInfo {
  const { vendor, product, name } = parseId(id);
  const key = vendor ? `${vendor.toString(16).padStart(4, '0')}:${product.toString(16).padStart(4, '0')}` : `name:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`;
  const base = { key, vendor, product, name, standard: false, style: 'raw' as const, rotation: 0 };
  const w = wheels[key];
  // Checked before the mapping: some browsers squeeze a wheel into the standard layout, and its name still says what it is.
  if (w && mapping !== 'standard') { const l = (p === 'linux' && w.linux) || w.layout; return { ...base, name: w.name, kind: 'wheel', rotation: l.rotation, map: wheelMap(l, p), names: l.names, confidence: l.confidence }; }
  if (mapping === 'standard') {
    const wheel = !!w || isWheelName(name);
    const ps = vendor === 0x054c || /dualshock|dualsense|playstation|wireless controller/i.test(name);
    return { ...base, name: w?.name ?? name, key: wheel ? `${key}/std` : 'std', kind: wheel ? 'wheel' : 'gamepad', rotation: wheel ? w?.layout.rotation ?? 900 : 0, standard: true, style: ps ? 'ps' : 'xbox', map: STANDARD_PAD, confidence: wheel ? 'guess' : 'known' };
  }
  if (/pedal/i.test(name)) return { ...base, kind: 'pedals', confidence: 'guess', map: axes >= 3 ? { throttle: [pedal(0)], brake: [pedal(1)], clutch: [pedal(2)] } : { throttle: [pedal(0)], brake: [pedal(1)] } };
  if (/hand\s?brake|tss/i.test(name)) return { ...base, kind: 'unknown', confidence: 'guess', map: { handbrake: [{ t: 'axis', i: 0, lo: -1, hi: 1 }] } };
  if (/shifter|TH8/i.test(name) || key === '044f:b660') return { ...base, kind: 'shifter', confidence: 'guess', map: { gear1: [btn(0)], gear2: [btn(1)], gear3: [btn(2)], gear4: [btn(3)], gear5: [btn(4)], gear6: [btn(5)], gear7: [btn(6)], gearR: [btn(7)] } };
  if (isWheelName(name)) return { ...base, kind: 'wheel', rotation: 900, names: undefined, confidence: 'guess', map: genericWheel(axes, p) };
  if (axes >= 2 && buttons >= 8 && /pad|controller|joystick|xbox|dual/i.test(name)) return { ...base, kind: 'gamepad', style: /xbox/i.test(name) ? 'xbox' : 'raw', confidence: 'guess', map: genericPad };
  return { ...base, kind: 'unknown', confidence: 'guess', map: {} };
}

export const KEYBOARD_MAP: ActionMap = (() => {
  const k = (...codes: string[]): Source[] => codes.map(code => ({ t: 'key', code }));
  return {
    steerLeft: k('ArrowLeft', 'KeyA'), steerRight: k('ArrowRight', 'KeyD'), throttle: k('ArrowUp', 'KeyW'), brake: k('ArrowDown', 'KeyS'), clutch: k('ShiftLeft'), handbrake: k('Space'),
    shiftUp: k('KeyE'), shiftDown: k('KeyQ'), camera: k('KeyC'), lookBack: k('KeyB'), lookLeft: k('Comma'), lookRight: k('Period'),
    pause: k('Escape', 'KeyP'), reset: k('KeyR'), pit: k('KeyO'), pitLimiter: k('KeyL'), headlights: k('KeyH'), wipers: k('KeyJ'),
    biasUp: k('BracketRight'), biasDown: k('BracketLeft'), tcUp: k('Digit2'), tcDown: k('Digit1'), absUp: k('Digit4'), absDown: k('Digit3'), recenterVr: k('KeyV'),
    uiUp: k('ArrowUp', 'KeyW'), uiDown: k('ArrowDown', 'KeyS'), uiLeft: k('ArrowLeft', 'KeyA'), uiRight: k('ArrowRight', 'KeyD'), uiSelect: k('Enter', 'NumpadEnter', 'Space'), uiBack: k('Escape', 'Backspace'), uiNextTab: k('KeyE', 'PageDown'), uiPrevTab: k('KeyQ', 'PageUp'),
  };
})();
