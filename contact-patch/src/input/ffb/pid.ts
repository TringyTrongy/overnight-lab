// USB HID "physical interface device" force feedback (usage page 0x0F), as laid down in the USB-IF document PID 1.01.
// Nothing about byte positions is assumed: every report is laid out from the device's own descriptor.
import type { ForceDriver, HidCollection, HidDevice, HidItem, HidReport } from './hid';
import { LatestWriter } from './hid';
import { clamp, fin } from '../util';

const P = 0x000f0000, GD_X = 0x00010030, ORDINAL_1 = 0x000a0001;
export const Pid = {
  SetEffect: P | 0x21, BlockIndex: P | 0x22, ParamOffset: P | 0x23, EffectType: P | 0x25, Constant: P | 0x26, Damper: P | 0x41, Duration: P | 0x50, SamplePeriod: P | 0x51, Gain: P | 0x52, Trigger: P | 0x53, TriggerRepeat: P | 0x54, AxesEnable: P | 0x55, DirectionEnable: P | 0x56, Direction: P | 0x57,
  SetCondition: P | 0x5f, Offset: P | 0x60, PosCoef: P | 0x61, NegCoef: P | 0x62, PosSat: P | 0x63, NegSat: P | 0x64, DeadBand: P | 0x65, Magnitude: P | 0x70, SetConstant: P | 0x73, Operation: P | 0x77, Start: P | 0x79, Stop: P | 0x7b, LoopCount: P | 0x7c, DeviceGainReport: P | 0x7d, DeviceGain: P | 0x7e,
  BlockLoad: P | 0x89, LoadSuccess: P | 0x8c, BlockFree: P | 0x90, DeviceControl: P | 0x95, EnableActuators: P | 0x97, StopAll: P | 0x99, Reset: P | 0x9a, CreateEffect: P | 0xab,
} as const;

interface Field { usages: number[]; bit: number; size: number; count: number; min: number; max: number; array: boolean }
/** One report's bit layout, with writers that address fields by meaning. The report id is not part of the bytes. */
export class ReportLayout {
  readonly id: number; readonly bytes: number; readonly fields: Field[] = []; readonly feature: boolean;
  constructor(r: HidReport, feature: boolean) {
    this.id = r.reportId ?? 0; this.feature = feature; let bit = 0;
    for (const i of r.items ?? []) {
      const size = i.reportSize ?? 0, count = i.reportCount ?? 0;
      if (!i.isConstant && size > 0 && size <= 32) {
        const min = fin(i.logicalMinimum), full = 2 ** size - 1; let max = fin(i.logicalMaximum, full);
        // A common slip in descriptors: an unsigned maximum such as 65535 written in too few bytes and read back as -1.
        if (max < min) max = min < 0 ? 2 ** (size - 1) - 1 : full;
        this.fields.push({ usages: usagesOf(i), bit, size, count, min, max, array: !!i.isArray });
      }
      bit += size * count;
    }
    this.bytes = Math.ceil(bit / 8);
  }
  buffer(): Uint8Array { return new Uint8Array(this.bytes); }
  /** Position of a plain value field. */
  private find(usage: number, minSize = 0): { f: Field; k: number } | null { for (const f of this.fields) { if (f.array || f.size < minSize) continue; const k = f.usages.indexOf(usage); if (k >= 0 && k < f.count) return { f, k }; } return null; }
  range(usage: number): { min: number; max: number } | null { const h = this.find(usage); return h && { min: h.f.min, max: h.f.max }; }
  /** Writes a number in the field's own units, held inside its limits. */
  put(b: Uint8Array, usage: number, value: number, minSize = 0): boolean { const h = this.find(usage, minSize); if (!h) return false; putBits(b, h.f.bit + h.k * h.f.size, h.f.size, clamp(Math.round(fin(value)), h.f.min, h.f.max)); return true; }
  /** Writes a share of the field's span. Signed fields take -1..1 around zero, others 0..1. */
  putShare(b: Uint8Array, usage: number, x: number, minSize = 0): boolean { const h = this.find(usage, minSize); if (!h) return false; const { min, max } = h.f, v = fin(x); return this.put(b, usage, min < 0 ? (v < 0 ? -v * min : v * max) : min + clamp(v, 0, 1) * (max - min), minSize); }
  /** Picks a choice such as "start" or "constant force", which devices describe either as a numbered list or as one bit each. */
  choose(b: Uint8Array, usage: number): boolean {
    for (const f of this.fields) { const k = f.usages.indexOf(usage); if (k < 0) continue; if (f.array) { putBits(b, f.bit, f.size, f.min + k); return true; } if (k < f.count) { putBits(b, f.bit + k * f.size, f.size, 1); return true; } }
    return false;
  }
  has(usage: number): boolean { return this.fields.some(f => f.usages.includes(usage)); }
  get(b: DataView, usage: number): number | null { const h = this.find(usage); if (!h) return null; const at = b.byteLength > this.bytes && b.getUint8(0) === this.id ? 8 : 0; let v = 0; for (let i = 0; i < h.f.size; i++) { const p = at + h.f.bit + h.k * h.f.size + i; if (p >> 3 < b.byteLength && (b.getUint8(p >> 3) >> (p & 7)) & 1) v += 2 ** i; } return v; }
  chosen(b: DataView): number | null { const at = b.byteLength > this.bytes && b.getUint8(0) === this.id ? 1 : 0; for (const f of this.fields) if (f.array && f.size === 8) { const v = b.getUint8(at + (f.bit >> 3)); return f.usages[v - f.min] ?? null; } return null; }
}
function usagesOf(i: HidItem): number[] {
  if (i.isRange && i.usageMinimum !== undefined && i.usageMaximum !== undefined) { const o: number[] = []; for (let u = i.usageMinimum; u <= i.usageMaximum && o.length < 256; u++) o.push(u); return o; }
  const o = [...(i.usages ?? [])];
  // Fewer usages than fields: the last one repeats.
  if (!i.isArray && o.length) while (o.length < Math.min(i.reportCount ?? 0, 64)) o.push(o[o.length - 1]);
  return o;
}
function putBits(b: Uint8Array, at: number, size: number, value: number): void {
  let v = value < 0 ? value + 2 ** size : value;
  for (let i = 0; i < size; i++) { const p = at + i; if (p >> 3 >= b.length) return; const m = 1 << (p & 7); if (v % 2 >= 1) b[p >> 3] |= m; else b[p >> 3] &= ~m; v = Math.floor(v / 2); }
}

export interface PidReports { setEffect: ReportLayout; setConstant: ReportLayout; operation: ReportLayout; setCondition?: ReportLayout; control?: ReportLayout; gain?: ReportLayout; create?: ReportLayout; load?: ReportLayout; free?: ReportLayout }

/** Finds the force feedback reports of a device, or null when it does not speak this standard. */
export function findPid(collections: readonly HidCollection[]): PidReports | null {
  const got = new Map<number, ReportLayout>();
  const want = new Set<number>([Pid.SetEffect, Pid.SetConstant, Pid.Operation, Pid.SetCondition, Pid.DeviceControl, Pid.DeviceGainReport, Pid.CreateEffect, Pid.BlockLoad, Pid.BlockFree]);
  for (const top of collections) {
    const walk = (c: HidCollection) => {
      const u = ((c.usagePage ?? 0) << 16) | (c.usage ?? 0);
      if (want.has(u) && !got.has(u)) {
        const o = c.outputReports?.[0], f = c.featureReports?.[0], r = o ?? f, feature = !o;
        // The outermost collection lists the complete report with everything before and between; the inner one may leave out other parts.
        if (r) { const whole = (feature ? top.featureReports : top.outputReports)?.find(x => x.reportId === r.reportId); got.set(u, new ReportLayout(whole ?? r, feature)); }
      }
      c.children?.forEach(walk);
    };
    walk(top);
  }
  const setEffect = got.get(Pid.SetEffect), setConstant = got.get(Pid.SetConstant), operation = got.get(Pid.Operation);
  if (!setEffect || !setConstant || !operation) return null;
  return { setEffect, setConstant, operation, setCondition: got.get(Pid.SetCondition), control: got.get(Pid.DeviceControl), gain: got.get(Pid.DeviceGainReport), create: got.get(Pid.CreateEffect), load: got.get(Pid.BlockLoad), free: got.get(Pid.BlockFree) };
}

/** Effects run this long on their own and are restarted well before, so a browser that dies cannot leave the wheel pulling. */
export const EFFECT_MS = 1000, RESTART_MS = 400;

export function effectMessage(r: PidReports, index: number, type: number, ms: number): Uint8Array {
  const l = r.setEffect, b = l.buffer();
  l.put(b, Pid.BlockIndex, index); l.choose(b, type); l.put(b, Pid.Duration, ms); l.put(b, Pid.TriggerRepeat, 0); l.put(b, Pid.SamplePeriod, 0); l.putShare(b, Pid.Gain, 1); l.put(b, Pid.Trigger, 0);
  // Steering axis on. The enable bits and the direction bytes can share one usage, so they are told apart by width.
  for (const f of l.fields) if (!f.array && f.size === 1) { const k = f.usages.indexOf(GD_X); if (k >= 0) { putBits(b, f.bit + k, 1, 1); break; } }
  l.choose(b, Pid.DirectionEnable);
  if (!l.putShare(b, ORDINAL_1, 0.25, 8)) l.putShare(b, GD_X, 0.25, 8); // a quarter turn from "north" is along the steering axis
  return b;
}
export function constantMessage(r: PidReports, index: number, x: number): Uint8Array { const l = r.setConstant, b = l.buffer(); l.put(b, Pid.BlockIndex, index); l.putShare(b, Pid.Magnitude, clamp(fin(x), -1, 1)); return b; }
export function operationMessage(r: PidReports, index: number, op: number): Uint8Array { const l = r.operation, b = l.buffer(); l.put(b, Pid.BlockIndex, index); l.choose(b, op); l.put(b, Pid.LoopCount, op === Pid.Start ? 1 : 0); return b; }
export function damperMessage(r: PidReports, index: number, strength: number): Uint8Array | null {
  const l = r.setCondition; if (!l) return null; const b = l.buffer(), s = clamp(fin(strength), 0, 1);
  l.put(b, Pid.BlockIndex, index); l.put(b, Pid.ParamOffset, 0); l.put(b, Pid.Offset, 0); l.putShare(b, Pid.PosCoef, s); l.putShare(b, Pid.NegCoef, s); l.putShare(b, Pid.PosSat, 0.5); l.putShare(b, Pid.NegSat, 0.5); l.put(b, Pid.DeadBand, 0);
  return b;
}

export class PidDriver implements ForceDriver {
  readonly name = 'USB force feedback standard (PID)'; readonly interval = 4;
  private readonly dev: HidDevice; private readonly r: PidReports; private readonly w: LatestWriter; private readonly now: () => number;
  private index = 1; private damper = 0; private live = false; private started = 0; private last = 0; private readonly damping: number;
  constructor(dev: HidDevice, r: PidReports, damping: number, now: () => number) { this.dev = dev; this.r = r; this.w = new LatestWriter(dev); this.damping = damping; this.now = now; }
  get failures(): number { return this.w.failures; }
  private async send(l: ReportLayout, b: Uint8Array): Promise<void> { await (l.feature ? this.dev.sendFeatureReport(l.id, b as BufferSource) : this.dev.sendReport(l.id, b as BufferSource)); }
  private async control(usage: number): Promise<void> { const l = this.r.control; if (!l || !l.has(usage)) return; const b = l.buffer(); l.choose(b, usage); await this.send(l, b); }
  /** Asks the device for a slot. Devices without that report use fixed slots, counted from 1. */
  private async allocate(type: number, fallback: number): Promise<number> {
    const { create, load } = this.r; if (!create || !load) return fallback;
    const b = create.buffer(); if (!create.choose(b, type)) throw new Error('The wheel does not offer this kind of force.');
    await this.send(create, b);
    const v = await this.dev.receiveFeatureReport(load.id), status = load.chosen(v), n = load.get(v, Pid.BlockIndex);
    if ((status !== null && status !== Pid.LoadSuccess) || !n) throw new Error('The wheel has no free slot for a force effect.');
    return n;
  }
  async start(): Promise<void> {
    const m = this.r.setConstant.range(Pid.Magnitude);
    if (!m || m.min >= 0) throw new Error('The wheel describes its forces without a direction, which is not supported.');
    if (!this.r.setEffect.has(Pid.Constant)) throw new Error('The wheel does not offer a constant force.');
    await this.control(Pid.Reset); await this.control(Pid.EnableActuators);
    this.index = await this.allocate(Pid.Constant, 1);
    if (this.r.gain) { const b = this.r.gain.buffer(); this.r.gain.putShare(b, Pid.DeviceGain, 1); await this.send(this.r.gain, b); }
    await this.send(this.r.setEffect, effectMessage(this.r, this.index, Pid.Constant, EFFECT_MS));
    await this.send(this.r.setConstant, constantMessage(this.r, this.index, 0));
    await this.send(this.r.operation, operationMessage(this.r, this.index, Pid.Start));
    this.live = true; this.started = this.now();
    // The damper is a comfort: a wheel that refuses it still gets the main force.
    if (this.damping > 0 && this.r.setCondition && this.r.setEffect.has(Pid.Damper)) try {
      const i = await this.allocate(Pid.Damper, 2);
      await this.send(this.r.setEffect, effectMessage(this.r, i, Pid.Damper, EFFECT_MS));
      await this.send(this.r.setCondition, damperMessage(this.r, i, this.damping * 0.3)!); this.damper = i;
      await this.send(this.r.operation, operationMessage(this.r, i, Pid.Start));
    } catch { this.damper = 0; }
  }
  setForce(x: number): void {
    const t = this.now(); this.last = clamp(fin(x), -1, 1);
    if (!this.live || t - this.started > RESTART_MS) {
      this.live = true; this.started = t;
      this.w.now(this.r.operation.id, operationMessage(this.r, this.index, Pid.Start));
      if (this.damper) this.w.now(this.r.operation.id, operationMessage(this.r, this.damper, Pid.Start));
    }
    this.w.write(this.r.setConstant.id, this.make);
  }
  private readonly make = (): Uint8Array => constantMessage(this.r, this.index, this.last);
  stop(): void {
    this.live = false; this.last = 0;
    this.w.now(this.r.setConstant.id, constantMessage(this.r, this.index, 0));
    this.w.now(this.r.operation.id, operationMessage(this.r, this.index, Pid.Stop));
    if (this.damper) this.w.now(this.r.operation.id, operationMessage(this.r, this.damper, Pid.Stop));
  }
  async close(): Promise<void> { this.stop(); try { await this.control(Pid.StopAll); } catch { /* it may already be unplugged */ } try { await this.dev.close(); } catch { /* same */ } }
}
