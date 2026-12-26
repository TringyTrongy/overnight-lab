import type { InputEnv } from '../src/input/index';
import type { HidCollection, HidDevice, HidItem } from '../src/input/ffb/hid';

class Bus { map = new Map<string, Set<(e: any) => void>>(); hidden = false;
  addEventListener(t: string, f: (e: any) => void): void { (this.map.get(t) ?? this.map.set(t, new Set()).get(t)!).add(f); }
  removeEventListener(t: string, f: (e: any) => void): void { this.map.get(t)?.delete(f); }
  fire(t: string, e: any = {}): void { for (const f of [...(this.map.get(t) ?? [])]) f(e); }
  get count(): number { let n = 0; for (const s of this.map.values()) n += s.size; return n; } }

export interface MockPad { id: string; index: number; mapping: string; connected: boolean; axes: number[]; buttons: { pressed: boolean; value: number; touched: boolean }[]; vibrationActuator?: unknown }
export const mockPad = (id: string, index: number, axes: number, buttons: number, mapping = ''): MockPad => ({ id, index, mapping, connected: true, axes: Array(axes).fill(0), buttons: Array.from({ length: buttons }, () => ({ pressed: false, value: 0, touched: false })) });
export const press = (p: MockPad, i: number, v = 1): void => { p.buttons[i] = { pressed: v > 0.5, value: v, touched: v > 0 }; };
export const T248 = 'T248 Racing Wheel (Vendor: 044f Product: b696)';
/** A T248 as Chrome on Windows numbers it, before its first report: every axis reads exactly 0. */
export const t248 = (index = 0): MockPad => mockPad(T248, index, 10, 26);
export const wakeWheel = (p: MockPad): void => { p.axes[0] = 0.0001; p.axes[1] = p.axes[5] = p.axes[6] = 1; p.axes[9] = 9 / 7; };

export class World {
  win = new Bus(); doc = new Bus(); pads: (MockPad | null)[] = []; t = 1000; timers = new Map<number, { ms: number; f: () => void; next: number }>(); hidDevices: MockHid[] = []; picked: MockHid[] = []; hidBus = new Bus(); private n = 1;
  env(o: Partial<InputEnv> = {}): InputEnv {
    return { window: this.win, document: this.doc as any, platform: 'windows', getGamepads: () => this.pads as any, now: () => this.t,
      hid: { getDevices: async () => this.hidDevices, requestDevice: async () => this.picked, addEventListener: (t: any, f: any) => this.hidBus.addEventListener(t, f), removeEventListener: (t: any, f: any) => this.hidBus.removeEventListener(t, f) } as any,
      every: (ms, f) => { const id = this.n++; this.timers.set(id, { ms, f, next: this.t + ms }); return id; }, cancel: id => { this.timers.delete(id as number); }, ...o };
  }
  /** Moves the clock, running timers when due and letting promises settle between them. */
  async run(ms: number, each?: () => void): Promise<void> { const end = this.t + ms; while (this.t < end) { this.t += 1; for (const x of [...this.timers.values()]) if (this.t >= x.next) { x.next = this.t + x.ms; x.f(); } each?.(); await Promise.resolve(); await Promise.resolve(); } for (let i = 0; i < 8; i++) await Promise.resolve(); }
  key(type: 'keydown' | 'keyup', code: string, extra: object = {}): { prevented: boolean } { const r = { prevented: false }; this.win.fire(type, { code, repeat: false, target: { tagName: 'BODY' }, preventDefault: () => { r.prevented = true; }, ...extra }); return r; }
}

export class MockHid implements HidDevice {
  opened = false; productName = 'Mock wheel'; sent: { id: number; data: number[]; feature: boolean; t: number }[] = []; refuse = false; hold = false; inFlight = 0; maxInFlight = 0; private waiting: (() => void)[] = []; block = 3;
  readonly vendorId: number; readonly productId: number; readonly collections: readonly HidCollection[]; clock: () => number = () => 0;
  constructor(v: number, p: number, c: readonly HidCollection[]) { this.vendorId = v; this.productId = p; this.collections = c; }
  async open(): Promise<void> { this.opened = true; } async close(): Promise<void> { this.opened = false; }
  sendReport(id: number, d: BufferSource): Promise<void> {
    if (this.refuse) return Promise.reject(new Error('Failed to write the report.'));
    this.sent.push({ id, data: [...new Uint8Array(d as unknown as ArrayBufferLike)], feature: false, t: this.clock() }); this.inFlight++; this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    return this.hold ? new Promise(r => this.waiting.push(() => { this.inFlight--; r(); })) : Promise.resolve().then(() => { this.inFlight--; });
  }
  release(): void { this.hold = false; for (const w of this.waiting.splice(0)) w(); }
  async sendFeatureReport(id: number, d: BufferSource): Promise<void> { this.sent.push({ id, data: [...new Uint8Array(d as unknown as ArrayBufferLike)], feature: true, t: this.clock() }); }
  async receiveFeatureReport(id: number): Promise<DataView> { return new DataView(new Uint8Array([id, this.block++, 1, 0xff, 0x00]).buffer); }
}

const P = 0x000f0000;
const item = (usages: number[], reportSize: number, reportCount: number, logicalMinimum: number, logicalMaximum: number, x: Partial<HidItem> = {}): HidItem => ({ usages, reportSize, reportCount, logicalMinimum, logicalMaximum, ...x });
const pad = (bits: number): HidItem => ({ isConstant: true, usages: [], reportSize: bits, reportCount: 1, logicalMinimum: 0, logicalMaximum: 0 });
/** A PID wheel laid out in the style of the example in the PID 1.01 document, with signed 16-bit magnitudes as real wheels have. */
export function pidCollections(): HidCollection[] {
  const setEffect = [item([P | 0x22], 8, 1, 1, 40), item([P | 0x26, P | 0x27, P | 0x40, P | 0x41], 8, 1, 1, 4, { isArray: true }), item([P | 0x50, P | 0x54], 16, 2, 0, 32767), item([P | 0x51], 16, 1, 0, 32767), item([P | 0x52, P | 0x53], 8, 2, 0, 255), item([0x00010030, 0x00010031], 1, 2, 0, 1), item([P | 0x56], 1, 1, 0, 1), pad(5), item([0x000a0001, 0x000a0002], 8, 2, 0, 255), item([0x000a0001, 0x000a0002], 16, 2, 0, 32767)];
  const constant = [item([P | 0x22], 8, 1, 1, 40), item([P | 0x70], 16, 1, -10000, 10000)];
  const condition = [item([P | 0x22], 8, 1, 1, 40), item([P | 0x23], 4, 1, 0, 1), item([0x000a0001, 0x000a0002], 2, 2, 0, 1), item([P | 0x60, P | 0x61, P | 0x62], 16, 3, -10000, 10000), item([P | 0x63, P | 0x64, P | 0x65], 16, 3, 0, 10000)];
  const op = [item([P | 0x22], 8, 1, 1, 40), item([P | 0x79, P | 0x7a, P | 0x7b], 8, 1, 1, 3, { isArray: true }), item([P | 0x7c], 8, 1, 0, 255)];
  const control = [item([P | 0x97, P | 0x98, P | 0x99, P | 0x9a, P | 0x9b, P | 0x9c], 8, 1, 1, 6, { isArray: true })];
  const gain = [item([P | 0x7e], 8, 1, 0, 255)];
  const create = [item([P | 0x26, P | 0x27, P | 0x40, P | 0x41], 8, 1, 1, 4, { isArray: true }), item([0x0001003b], 10, 1, 0, 511), pad(6)];
  const load = [item([P | 0x22], 8, 1, 1, 40), item([P | 0x8c, P | 0x8d, P | 0x8e], 8, 1, 1, 3, { isArray: true }), item([P | 0xac], 16, 1, 0, 65535)];
  const out = [[0x21, 1, setEffect], [0x5f, 3, condition], [0x73, 5, constant], [0x77, 10, op], [0x95, 12, control], [0x7d, 13, gain]] as const, feat = [[0xab, 5, create], [0x89, 6, load]] as const;
  return [{ usagePage: 1, usage: 4, type: 1, inputReports: [], outputReports: out.map(([, reportId, items]) => ({ reportId, items })), featureReports: feat.map(([, reportId, items]) => ({ reportId, items })),
    children: [...out.map(([usage, reportId, items]) => ({ usagePage: 0x0f, usage, type: 2, children: [], inputReports: [], outputReports: [{ reportId, items }], featureReports: [] })), ...feat.map(([usage, reportId, items]) => ({ usagePage: 0x0f, usage, type: 2, children: [], inputReports: [], outputReports: [], featureReports: [{ reportId, items }] }))] }];
}
export const tmCollections = (): HidCollection[] => [{ usagePage: 1, usage: 4, type: 1, children: [], inputReports: [], featureReports: [], outputReports: [{ reportId: 0x0a, items: [item([0xff00000a], 8, 63, 0, 255)] }] }];
