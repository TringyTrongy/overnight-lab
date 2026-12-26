import { describe, expect, it } from 'vitest';
import { InputManager } from '../src/input/index';
import { makeControls } from '../src/core/types';
import { identify, KEYBOARD_MAP, parseId } from '../src/input/devices';
import { axisTravel, hatOctant, readMap } from '../src/input/sources';
import { KeyboardDriver, steerAuthority, DEFAULT_CAR } from '../src/input/keyboard';
import { mockPad, press, T248, t248, wakeWheel, World } from './input-mocks';

const DT = 1 / 60;
const make = (w: World, platform: any = 'windows') => new InputManager(w.env({ platform }));
const frames = (m: InputManager, n: number, speed = 0) => { for (let i = 0; i < n; i++) m.poll(DT, speed); };
const std = (i = 0) => mockPad('Xbox 360 Controller (XInput STANDARD GAMEPAD)', i, 4, 17, 'standard');

describe('devices', () => {
  it('reads ids as Chrome and Firefox write them', () => {
    expect(parseId(T248)).toMatchObject({ vendor: 0x44f, product: 0xb696, name: 'T248 Racing Wheel' });
    expect(parseId('046d-c24f-G29 Driving Force Racing Wheel')).toMatchObject({ vendor: 0x46d, product: 0xc24f, name: 'G29 Driving Force Racing Wheel' });
  });
  it('gives each known wheel its pedals, on Windows by usage number and on Linux packed together', () => {
    const at = (id: string, p: any) => { const m = identify(id, '', 10, 25, p).map; return ['throttle', 'brake', 'clutch'].map(a => (m as any)[a][0].i); };
    expect(at(T248, 'windows')).toEqual([5, 1, 6]);
    expect(at('G29 (Vendor: 046d Product: c24f)', 'windows')).toEqual([2, 5, 1]);
    expect(at('G29 (Vendor: 046d Product: c24f)', 'linux')).toEqual([2, 3, 1]);
    expect(at('G920 (Vendor: 046d Product: c262)', 'windows')).toEqual([1, 2, 5]);
    expect(at('TMX (Vendor: 044f Product: b67f)', 'linux')).toEqual([2, 1, 3]);
    for (const [p, rot] of [['b696', 900], ['b66e', 1080], ['b677', 1080], ['b67f', 900], ['b692', 1080]] as const) expect(identify(`x (Vendor: 044f Product: ${p})`, '', 10, 25, 'windows')).toMatchObject({ kind: 'wheel', rotation: rot });
  });
  it('knows pedals, shifters and unknown wheels by name', () => {
    expect(identify('Acme pedals (Vendor: 1234 Product: 0001)', '', 3, 0, 'windows').kind).toBe('pedals');
    expect(identify('TH8A shifter (Vendor: 044f Product: b660)', '', 0, 8, 'windows').kind).toBe('shifter');
    expect(identify('Acme Racing Wheel (Vendor: 1234 Product: 0002)', '', 6, 20, 'windows')).toMatchObject({ kind: 'wheel', confidence: 'guess' });
    expect(identify('Flight stick (Vendor: 1234 Product: 0003)', '', 4, 6, 'windows').kind).toBe('unknown');
  });
  it('decodes a hat packed in an axis', () => {
    expect([-1, -5 / 7, -3 / 7, 1 / 7, 5 / 7, 1].map(hatOctant)).toEqual([0, 1, 2, 4, 6, 7]);
    expect([9 / 7, 23 / 7, NaN].map(hatOctant)).toEqual([-1, -1, -1]);
  });
});

describe('wheel', () => {
  it('treats pedals as released until the wheel has sent its first report', () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w), c = makeControls();
    frames(m, 5); m.writeControls(c); expect(c).toMatchObject({ steer: 0, throttle: 0, brake: 0, clutch: 0 });
    wakeWheel(p); frames(m, 2); m.writeControls(c); expect(c).toMatchObject({ throttle: 0, brake: 0, clutch: 0 });
    p.axes[5] = -1; p.axes[1] = 0; frames(m, 1); m.writeControls(c); expect(c.throttle).toBe(1); expect(c.brake).toBeGreaterThan(0.3); expect(c.brake).toBeLessThan(0.5);
  });
  it('never wakes the axis of a pedal that is not there', () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w); wakeWheel(p); p.axes[6] = 0; frames(m, 100); expect(m.value('clutch')).toBe(0);
  });
  it('turns over a pedal that rests at the other end', () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w), c = makeControls(); frames(m, 2);
    p.axes[0] = 0.01; p.axes[1] = p.axes[5] = p.axes[6] = -1; frames(m, 2); m.writeControls(c); expect(c.throttle).toBe(0); expect(c.brake).toBe(0);
    p.axes[5] = 1; frames(m, 1); m.writeControls(c); expect(c.throttle).toBe(1);
  });
  it('maps the turn of the wheel to the chosen range, positive to the right', () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w); wakeWheel(p); m.setOptions({ steeringRange: 540 }); frames(m, 2);
    p.axes[0] = 135 / 450; frames(m, 1); expect(m.value('steer')).toBeCloseTo(0.5, 3); expect(m.lastUsed).toBe('wheel');
    p.axes[0] = -300 / 450; frames(m, 1); expect(m.value('steer')).toBe(-1);
  });
  it('reads the hat, repeats menu moves, and shifts once per pull', () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w), c = makeControls(); wakeWheel(p); frames(m, 2);
    p.axes[9] = 1 / 7; let n = 0; for (let i = 0; i < 60; i++) { m.poll(DT, 0); if (m.pressed('uiDown')) n++; } expect(n).toBeGreaterThan(5); expect(n).toBeLessThan(10); expect(m.pressed('uiUp')).toBe(false);
    p.axes[9] = 9 / 7; press(p, 1); n = 0; for (let i = 0; i < 20; i++) { m.poll(DT, 0); m.writeControls(c); if (c.shiftUp) n++; c.shiftUp = false; } expect(n).toBe(1);
  });
  it('uses an H-pattern lever, with neutral between gates', () => {
    const w = new World(), s = mockPad('TH8A shifter (Vendor: 044f Product: b660)', 1, 0, 8); w.pads = [null, s]; const m = make(w), c = makeControls(); frames(m, 2);
    m.writeControls(c); expect(c.gearSelect).toBeNull(); press(s, 1); frames(m, 1); m.writeControls(c); expect(c.gearSelect).toBe(2);
    press(s, 1, 0); frames(m, 1); m.writeControls(c); expect(c.gearSelect).toBe(0); press(s, 7); frames(m, 1); m.writeControls(c); expect(c.gearSelect).toBe(-1);
    w.pads = []; frames(m, 1); m.writeControls(c); expect(c.gearSelect).toBeNull();
  });
  it('lets a separate pedal set and a wheel work together, and survives unplugging', () => {
    const w = new World(), p = t248(), q = mockPad('Acme pedals (Vendor: 1234 Product: 0001)', 1, 3, 0); w.pads = [p, q]; const m = make(w), c = makeControls(); wakeWheel(p); q.axes = [1, 1, 1]; frames(m, 2);
    q.axes[0] = -1; p.axes[0] = 0.2; frames(m, 2); m.writeControls(c); expect(c.throttle).toBe(1); expect(c.steer).toBeGreaterThan(0.2); expect(m.devices.length).toBe(3);
    w.pads = [null, q]; frames(m, 60); m.writeControls(c); expect(c.steer).toBe(0); expect(c.throttle).toBe(1); expect(m.devices.map(d => d.kind)).toEqual(['keyboard', 'pedals']);
    w.pads = [p, q]; frames(m, 2); expect(m.devices.length).toBe(3);
  });
  it('ignores broken numbers', () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w), c = makeControls(); wakeWheel(p); frames(m, 2); p.axes[0] = NaN; p.axes[5] = Infinity; press(p, 2, NaN); m.poll(NaN, NaN, NaN); m.writeControls(c);
    for (const v of [c.steer, c.throttle, c.brake]) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('pad', () => {
  it('works out of the box with analogue triggers', () => {
    const w = new World(), p = std(); w.pads = [p]; const m = make(w), c = makeControls(); frames(m, 2); press(p, 7, 0.5); frames(m, 1); m.writeControls(c); expect(c.throttle).toBeCloseTo(0.495, 1); expect(m.lastUsed).toBe('gamepad'); expect(m.labelFor('throttle')).toBe('RT');
  });
  it('ignores stick drift, and gives less lock the faster the car goes', () => {
    const w = new World(), p = std(); w.pads = [p]; const m = make(w); p.axes[0] = 0.07; frames(m, 30); expect(m.value('steer')).toBeCloseTo(0, 6);
    p.axes[0] = 1; frames(m, 120, 3); const slow = m.value('steer'); frames(m, 240, 60); const fast = m.value('steer'); expect(slow).toBeGreaterThan(0.9); expect(fast).toBeGreaterThan(0.2); expect(fast).toBeLessThan(0.55);
  });
  it('labels PlayStation buttons', () => { const w = new World(); w.pads = [mockPad('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 0, 4, 18, 'standard')]; const m = make(w); press(w.pads[0]!, 0); frames(m, 2); press(w.pads[0]!, 0, 0); frames(m, 1); press(w.pads[0]!, 0); frames(m, 1); expect(m.labelFor('uiSelect')).toBe('Cross'); });
  it('lets a pad take over from the keyboard and back', () => {
    const w = new World(), p = std(); w.pads = [p]; const m = make(w); frames(m, 2); w.key('keydown', 'ArrowLeft'); frames(m, 30); expect(m.value('steer')).toBeLessThan(-0.9); w.key('keyup', 'ArrowLeft'); p.axes[0] = 0.9; frames(m, 60); expect(m.value('steer')).toBeGreaterThan(0.5); expect(m.lastUsed).toBe('gamepad');
    p.axes[0] = 0; frames(m, 60); w.key('keydown', 'KeyD'); frames(m, 30); expect(m.value('steer')).toBeGreaterThan(0.9); expect(m.lastUsed).toBe('keyboard');
  });
});

describe('keyboard', () => {
  const wish = (o: object) => ({ left: false, right: false, throttle: false, brake: false, clutch: false, handbrake: false, ...o });
  it('gives the same result at any frame rate', () => {
    const run = (hz: number) => { const k = new KeyboardDriver(), out: number[] = []; const go = (s: number, o: object) => { for (let i = 0; i < Math.round(s * hz); i++) k.step(1 / hz, 30, wish(o), DEFAULT_CAR, 0.85); out.push(k.steer, k.throttle, k.brake); }; go(0.1, { left: true, throttle: true }); go(0.2, { right: true, brake: true }); go(0.05, {}); go(0.3, { right: true, throttle: true, brake: true }); go(0.1, {}); return out; };
    const a = run(20), b = run(60), c = run(500); a.forEach((x, i) => { expect(x).toBeCloseTo(b[i], 6); expect(x).toBeCloseTo(c[i], 6); });
  });
  it('limits lock with speed, less with the help turned down', () => {
    let last = 2; for (const v of [0, 10, 20, 40, 80]) { const a = steerAuthority(v, DEFAULT_CAR, 1); expect(a).toBeLessThanOrEqual(last); expect(a).toBeGreaterThan(0.12); last = a; }
    expect(steerAuthority(50, DEFAULT_CAR, 0)).toBe(1); expect(steerAuthority(50, DEFAULT_CAR, 0.5)).toBeGreaterThan(steerAuthority(50, DEFAULT_CAR, 1));
  });
  it('allows more lock to catch a slide and leans into it when keys are let go', () => {
    const k = new KeyboardDriver(); for (let i = 0; i < 120; i++) k.step(DT, 40, wish({ left: true }), DEFAULT_CAR, 1, -0.35); expect(k.steer).toBeLessThan(-0.9); for (let i = 0; i < 120; i++) k.step(DT, 40, wish({}), DEFAULT_CAR, 1, 0.3); expect(k.steer).toBeGreaterThan(0.1);
  });
  it('is progressive: a tap is a dab, a hold is full', () => { const k = new KeyboardDriver(); k.step(0.03, 40, wish({ brake: true }), DEFAULT_CAR, 1); expect(k.brake).toBeLessThan(0.3); k.step(0.12, 40, wish({ brake: true }), DEFAULT_CAR, 1); expect(k.brake).toBeLessThan(0.8); k.step(0.5, 40, wish({ brake: true }), DEFAULT_CAR, 1); expect(k.brake).toBe(1); });
  it('catches a tap shorter than a frame', () => { const w = new World(), m = make(w); w.key('keydown', 'KeyE'); w.key('keyup', 'KeyE'); frames(m, 1); expect(m.pressed('shiftUp')).toBe(true); frames(m, 1); expect(m.pressed('shiftUp')).toBe(false); });
  it('lets go of everything when the page loses focus', () => {
    const w = new World(), m = make(w), c = makeControls(); w.key('keydown', 'ArrowUp'); w.key('keydown', 'ArrowLeft'); frames(m, 60); w.win.fire('blur'); frames(m, 1); m.writeControls(c); expect(c.throttle).toBe(0); expect(c.steer).toBe(0); w.win.fire('focus'); frames(m, 10); m.writeControls(c); expect(c.throttle).toBe(0);
  });
  it('keeps a pad working in a headset, where the window has no focus', () => { const w = new World(), p = std(); w.pads = [p]; const m = make(w); m.setImmersive(true); w.win.fire('blur'); press(p, 7); frames(m, 3); expect(m.value('throttle')).toBe(1); w.doc.hidden = true; w.doc.fire('visibilitychange'); frames(m, 1); expect(m.value('throttle')).toBe(0); });
  it('leaves typing alone', () => {
    const w = new World(), m = make(w); expect(w.key('keydown', 'KeyW', { target: { tagName: 'INPUT', type: 'text' } }).prevented).toBe(false); frames(m, 10); expect(m.value('throttle')).toBe(0);
    expect(w.key('keydown', 'Space', { target: { tagName: 'BUTTON' } }).prevented).toBe(false); expect(w.key('keydown', 'ArrowUp').prevented).toBe(true); w.key('keydown', 'KeyR', { ctrlKey: true }); frames(m, 1); expect(m.held('reset')).toBe(false);
  });
  it('has no key on two driving actions', () => { const w = new World(), m = make(w); for (const a of Object.keys(KEYBOARD_MAP) as any[]) expect(m.conflictsFor(a), a).toEqual([]); });
});

describe('bindings', () => {
  it('captures keys, buttons, pedals and hats, and reports conflicts', async () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w); wakeWheel(p); frames(m, 2);
    let r = m.startCapture('camera'); w.key('keydown', 'KeyE'); const got = await r; expect(got).toMatchObject({ device: 'Keyboard', label: 'E', conflicts: ['shiftUp'] }); frames(m, 1); expect(m.pressed('camera')).toBe(false); w.key('keyup', 'KeyE'); frames(m, 1); w.key('keydown', 'KeyE'); frames(m, 1); expect(m.pressed('camera')).toBe(true); w.key('keyup', 'KeyE');
    r = m.startCapture('wipers'); press(p, 20); frames(m, 1); expect(await r).toMatchObject({ device: 'Thrustmaster T248', label: 'Button 21' });
    r = m.startCapture('handbrake'); p.axes[6] = -0.6; frames(m, 1); expect((await r)!.label).toBe('Axis 7'); p.axes[6] = 1; frames(m, 2); expect(m.value('handbrake')).toBe(0); p.axes[6] = -1; frames(m, 1); expect(m.value('handbrake')).toBe(1); p.axes[6] = 1;
    r = m.startCapture('headlights'); p.axes[9] = -1; frames(m, 1); expect((await r)!.label).toBe('D-pad up');
  });
  it('is not fooled by an axis waking up, and can be cancelled', async () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w); let r = m.startCapture('throttle'); wakeWheel(p); frames(m, 3); expect(m.capturing).toBe('throttle'); w.key('keydown', 'Escape'); expect(await r).toBeNull();
    r = m.startCapture('steer'); w.key('keydown', 'KeyT'); expect(m.capturing).toBe('steer'); p.axes[0] = 0.8; frames(m, 1); expect((await r)!.device).toBe('Thrustmaster T248'); r = m.startCapture('pit'); frames(m, 60 * 13); expect(await r).toBeNull();
  });
  it('removes, clears and resets', () => { const w = new World(), m = make(w); expect(m.bindingsFor('throttle').length).toBe(2); m.removeBinding('throttle', 0); expect(m.bindingsFor('throttle')).toEqual([{ device: 'Keyboard', label: 'W' }]); m.clearBinding('throttle'); expect(m.bindingsFor('throttle')).toEqual([]); m.resetBindings(); expect(m.bindingsFor('throttle').length).toBe(2); });
  it('saves profiles per device and restores them, whatever is in the data', () => {
    const w = new World(), p = t248(); w.pads = [p]; const m = make(w); wakeWheel(p); frames(m, 2); m.setOptions({ steeringRange: 720, ffbGain: 9, rumble: NaN }); m.clearBinding('wipers'); m.setDeviceRotation(m.devices[1].id, 700); const s = JSON.parse(JSON.stringify(m.save()));
    const m2 = make(w); m2.load(s); frames(m2, 2); expect(m2.options.steeringRange).toBe(720); expect(m2.options.ffbGain).toBe(1); expect(m2.options.rumble).toBe(0.7); expect(m2.bindingsFor('wipers')).toEqual([]); expect(m2.deviceInfo(m2.devices[1].id)!.rotation).toBe(700);
    for (const junk of [null, 5, 'x', [], { options: { steeringRange: 'a', keyboardAssist: Infinity } , keys: { throttle: [{ t: 'key', code: '<b>' }, 7], nope: [] }, profiles: { '__proto__': {}, 'std': { map: { steer: [{ t: 'axis', i: 999, lo: 0, hi: 0 }] } }, zz: 1 }, ffb: { wheels: { x: 1 } } }]) { const q = make(w); q.load(junk); frames(q, 2); expect(q.options.steeringRange).toBe(540); expect(Number.isFinite(q.value('steer'))).toBe(true); }
    expect(readMap({ throttle: [{ t: 'axis', i: 1, lo: 1, hi: -1 }] }, false)!.throttle![0]).toEqual({ t: 'axis', i: 1, lo: 1, hi: -1 });
  });
  it('removes its listeners', () => { const w = new World(), m = make(w); expect(w.win.count).toBeGreaterThan(3); m.dispose(); expect(w.win.count + w.doc.count + w.hidBus.count).toBe(0); });
});

describe('calibration', () => {
  it('learns an unknown wheel with odd axes, asking again when nothing moved', () => {
    const w = new World(), p = mockPad('Acme Racing Wheel (Vendor: 1234 Product: 0002)', 0, 6, 20); w.pads = [p]; const m = make(w), c = makeControls(), id = () => m.devices[1].id;
    p.axes = [0.5, -1, 0.02, 0, 1, -1]; frames(m, 2); m.calibrate.start(id()); expect(m.calibrate.step).toContain('Centre the wheel'); m.calibrate.next();
    m.calibrate.next(); expect(m.calibrate.step).toContain('did not see the wheel move');
    p.axes[2] = -0.99; frames(m, 2); m.calibrate.next(); expect(m.calibrate.step).toContain('right'); p.axes[2] = 0.98; frames(m, 2); m.calibrate.next(); p.axes[2] = 0; frames(m, 1);
    expect(m.calibrate.step).toContain('throttle'); p.axes[4] = -0.9; frames(m, 2); p.axes[4] = 1; frames(m, 2); m.calibrate.next();
    expect(m.calibrate.step).toContain('brake'); p.axes[1] = 0.8; frames(m, 2); m.writeControls(c); expect(c.brake).toBe(0); p.axes[1] = -1; frames(m, 2); m.calibrate.next(); expect(m.calibrate.step).toContain('clutch'); m.calibrate.next(); expect(m.calibrate.step).toBeNull();
    p.axes[1] = 0.8; p.axes[4] = 0.05; p.axes[2] = 0.3; frames(m, 3); m.writeControls(c); expect(c.brake).toBe(1); expect(c.throttle).toBeCloseTo(0.5, 1); expect(c.steer).toBeCloseTo(0.3 * 900 / 540, 1); expect(m.deviceInfo(id())!.calibrated).toBe(true);
    const m2 = make(w); m2.load(JSON.parse(JSON.stringify(m.save()))); frames(m2, 2); expect(m2.value('brake')).toBe(1);
    m.resetBindings(); frames(m, 1); expect(m.value('brake')).toBe(1);
  });
  it('changes nothing when cancelled', () => { const w = new World(), p = t248(); w.pads = [p]; const m = make(w); wakeWheel(p); frames(m, 2); const before = m.bindingsFor('brake'); m.calibrate.start(m.devices[1].id); m.calibrate.next(); m.calibrate.cancel(); expect(m.calibrate.step).toBeNull(); expect(m.bindingsFor('brake')).toEqual(before); expect(axisTravel(1, { lo: 1, hi: -1 })).toBe(0); });
});
