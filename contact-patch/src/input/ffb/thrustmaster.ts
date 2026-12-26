// Thrustmaster's own force protocol, spoken by the T300 family including the T248.
// The message layout comes from public notes and the open source Linux driver, see docs/force-feedback.md. The code here is written from those facts.
import type { ForceDriver, HidCollection, HidDevice } from './hid';
import { LatestWriter } from './hid';
import { clamp, fin } from '../util';
import { EFFECT_MS, RESTART_MS } from './pid';

export interface TmModel { name: string; /** Bytes after the report id. */ length: number; minRange: number; maxRange: number; /** Sends the extra wake-up messages the Linux driver sends to this model. */ setup: boolean }
const full = (name: string, minRange: number, maxRange: number, setup = true): TmModel => ({ name, length: 63, minRange, maxRange, setup });
export const TM_VENDOR = 0x044f;
export const TM_MODELS: Readonly<Record<number, TmModel>> = {
  0xb696: full('T248', 140, 900), 0xb66e: full('T300RS', 40, 1080, false), 0xb66f: full('T300RS (F1 mode)', 40, 1080, false), 0xb66d: { ...full('T300RS (PS4 mode)', 40, 1080, false), length: 31 },
  0xb669: full('TX', 140, 900), 0xb692: full('TS-XW', 140, 1080), 0xb689: full('TS-PC Racer', 140, 1080),
};
/** Every force message travels in this report. */
export const TM_REPORT = 0x60;
/** Largest level the wheel takes for a constant force. */
export const TM_FULL = 16381;

const msg = (m: TmModel, ...bytes: number[]): Uint8Array => { const b = new Uint8Array(m.length); b.set(bytes); return b; };
const lo = (v: number): number => v & 0xff, hi = (v: number): number => (v >> 8) & 0xff;
const level = (x: number): number => Math.round(clamp(fin(x), -1, 1) * TM_FULL);
export const tmMessages = {
  open: (m: TmModel) => (m.setup ? [msg(m, 0x01, 0x04), msg(m, 0x01, 0x05)] : [msg(m, 0x01, 0x05)]),
  close: (m: TmModel) => (m.setup ? [msg(m, 0x01, 0x05), msg(m, 0x01, 0x00)] : [msg(m, 0x01, 0x00)]),
  gain: (m: TmModel, g: number) => msg(m, 0x02, Math.round(clamp(fin(g), 0, 1) * 255)),
  autocentreOff: (m: TmModel) => [msg(m, 0x08, 0x04, 0x01, 0x00), msg(m, 0x08, 0x03, 0x00, 0x00)],
  /** 60 units to the degree. */
  range: (m: TmModel, deg: number) => { const v = Math.round(clamp(fin(deg, 900), m.minRange, m.maxRange)) * 60; return msg(m, 0x08, 0x11, lo(v), hi(v)); },
  /** New constant force: level, four envelope values left at 0, then timing. Slots count from 1. */
  upload: (m: TmModel, slot: number, x: number, ms: number) => { const v = level(x); return msg(m, 0, slot, 0x6a, lo(v), hi(v), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x4f, lo(ms), hi(ms), 0, 0, 0, 0, 0, 0xff, 0xff); },
  setLevel: (m: TmModel, slot: number, x: number) => { const v = level(x); return msg(m, 0, slot, 0x0a, lo(v), hi(v)); },
  play: (m: TmModel, slot: number) => msg(m, 0, slot, 0x89, 0x41, 0x01, 0x00),
  stop: (m: TmModel, slot: number) => msg(m, 0, slot, 0x89, 0x00),
};
/** Wake-up messages of the T248, TX, TS-XW and TS-PC. What they mean is not known; the Linux driver sends exactly these. First number is the report id. */
export const TM_SETUP: readonly (readonly number[])[] = [[0x42, 0x01], [0x0a, 0x04, 0x90, 0x03], [0x0a, 0x04, 0x00, 0x0c], [0x0a, 0x04, 0x12, 0x10], [0x0a, 0x04, 0x00, 0x06], [0x0a, 0x04, 0x00, 0x0e], [0x0a, 0x04, 0x00, 0x0e, 0x01]];

export const declaresOutput = (cs: readonly HidCollection[], id: number): boolean => cs.some(c => c.outputReports?.some(r => r.reportId === id) || (c.children ? declaresOutput(c.children, id) : false));
export const hasAnyOutput = (cs: readonly HidCollection[]): boolean => cs.some(c => !!c.outputReports?.length || (c.children ? hasAnyOutput(c.children) : false));

const SLOT = 1;
export class ThrustmasterDriver implements ForceDriver {
  readonly name: string;
  /** The Linux driver paces itself at 8 ms because the wheel only takes so many messages a second. */
  readonly interval = 8;
  private readonly dev: HidDevice; private readonly m: TmModel; private readonly w: LatestWriter; private readonly now: () => number; private readonly rotation: number;
  private live = false; private started = 0; private last = 0;
  constructor(dev: HidDevice, model: TmModel, rotation: number, now: () => number) { this.dev = dev; this.m = model; this.rotation = rotation; this.w = new LatestWriter(dev); this.now = now; this.name = `Thrustmaster ${model.name}`; }
  get failures(): number { return this.w.failures; }
  private send(b: Uint8Array): Promise<void> { return this.dev.sendReport(TM_REPORT, b as BufferSource); }
  async start(): Promise<void> {
    if (this.m.setup) for (const [id, ...bytes] of TM_SETUP) try { await this.dev.sendReport(id, msg(this.m, ...bytes) as BufferSource); } catch { /* optional: the wheel may already be awake */ }
    for (const b of tmMessages.open(this.m)) await this.send(b);
    // Zero force is in place before anything can play.
    await this.send(tmMessages.upload(this.m, SLOT, 0, EFFECT_MS));
    await this.send(tmMessages.gain(this.m, 1));
    for (const b of tmMessages.autocentreOff(this.m)) await this.send(b);
    if (this.rotation > 0) await this.send(tmMessages.range(this.m, this.rotation));
    await this.send(tmMessages.play(this.m, SLOT));
    this.live = true; this.started = this.now();
  }
  setForce(x: number): void {
    const t = this.now(); this.last = clamp(fin(x), -1, 1);
    // Stopping an effect also forgets it, so coming back means uploading it again.
    if (!this.live) { this.live = true; this.started = t; this.w.now(TM_REPORT, tmMessages.upload(this.m, SLOT, 0, EFFECT_MS)); this.w.now(TM_REPORT, tmMessages.play(this.m, SLOT)); }
    else if (t - this.started > RESTART_MS) { this.started = t; this.w.now(TM_REPORT, tmMessages.play(this.m, SLOT)); }
    this.w.write(TM_REPORT, this.make);
  }
  private readonly make = (): Uint8Array => tmMessages.setLevel(this.m, SLOT, this.last);
  stop(): void { this.live = false; this.last = 0; this.w.now(TM_REPORT, tmMessages.setLevel(this.m, SLOT, 0)); this.w.now(TM_REPORT, tmMessages.stop(this.m, SLOT)); }
  async close(): Promise<void> { this.stop(); try { for (const b of tmMessages.close(this.m)) await this.send(b); } catch { /* it may already be unplugged */ } try { await this.dev.close(); } catch { /* same */ } }
}
