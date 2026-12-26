// The parts of WebHID used here. TypeScript's DOM library does not carry them yet. Field names follow the WICG WebHID draft.
export interface HidItem { isArray?: boolean; isConstant?: boolean; isRange?: boolean; isAbsolute?: boolean; usages?: readonly number[]; usageMinimum?: number; usageMaximum?: number; reportSize?: number; reportCount?: number; logicalMinimum?: number; logicalMaximum?: number; physicalMinimum?: number; physicalMaximum?: number; unitExponent?: number }
export interface HidReport { reportId?: number; items?: readonly HidItem[] }
export interface HidCollection { usagePage?: number; usage?: number; type?: number; children?: readonly HidCollection[]; inputReports?: readonly HidReport[]; outputReports?: readonly HidReport[]; featureReports?: readonly HidReport[] }
export interface HidDevice {
  readonly opened: boolean; readonly vendorId: number; readonly productId: number; readonly productName: string; readonly collections: readonly HidCollection[];
  open(): Promise<void>; close(): Promise<void>;
  sendReport(id: number, data: BufferSource): Promise<void>; sendFeatureReport(id: number, data: BufferSource): Promise<void>; receiveFeatureReport(id: number): Promise<DataView>;
}
export interface HidFilter { vendorId?: number; productId?: number; usagePage?: number; usage?: number }
export interface HidApi {
  getDevices(): Promise<HidDevice[]>; requestDevice(o: { filters: HidFilter[] }): Promise<HidDevice[]>;
  addEventListener(t: 'connect' | 'disconnect', f: (e: { device: HidDevice }) => void): void; removeEventListener(t: 'connect' | 'disconnect', f: (e: { device: HidDevice }) => void): void;
}

/** A kind of force feedback hardware. Forces are -1 full left .. 1 full right. */
export interface ForceDriver {
  readonly name: string;
  /** Shortest useful time between force updates, ms. */
  readonly interval: number;
  start(): Promise<void>;
  /** Never waits and never queues: if the last write is still under way, only the newest value is kept. */
  setForce(x: number): void;
  /** Force to zero and effects stopped, written at once so it still works while the page is going away. */
  stop(): void;
  close(): Promise<void>;
  readonly failures: number;
}

/** Newer values that may pile up behind one write before it counts as lost: a quarter to half a second. The wheel would go on pulling with the old one. */
const STUCK = 60;
/** Writes one stream of reports with at most one waiting. */
export class LatestWriter {
  failures = 0; sent = 0; lastError = '';
  private busy = false; private waits = 0; private next: (() => Uint8Array) | null = null; private nextId = 0;
  private readonly dev: HidDevice;
  constructor(dev: HidDevice) { this.dev = dev; }
  write(id: number, make: () => Uint8Array): void {
    if (this.busy) { this.nextId = id; this.next = make; if (++this.waits > STUCK) { this.failures = Math.max(this.failures, 5); this.lastError = 'A write was never answered.'; } return; }
    this.go(id, make());
  }
  /** Straight to the device, dropping whatever was waiting. */
  now(id: number, data: Uint8Array): void { this.next = null; try { this.dev.sendReport(id, data as BufferSource).then(this.ok, this.bad); } catch (e) { this.bad(e); } }
  private go(id: number, data: Uint8Array): void {
    this.busy = true; this.waits = 0;
    let p: Promise<void>; try { p = this.dev.sendReport(id, data as BufferSource); } catch (e) { p = Promise.reject(e); }
    p.then(this.ok, this.bad).then(() => { this.busy = false; const n = this.next; if (n) { this.next = null; this.go(this.nextId, n()); } });
  }
  private readonly ok = (): void => { this.failures = 0; this.sent++; };
  private readonly bad = (e: unknown): void => { this.failures++; this.lastError = e instanceof Error ? e.message : String(e); };
}

/** Everything a developer needs to know about a device, as text that can be pasted into a message. Holds no serial number. */
export function describeHid(d: HidDevice): string {
  const h = (n: number | undefined, w = 2) => (n === undefined ? '?' : '0x' + n.toString(16).padStart(w, '0'));
  const out = [`${d.productName} (${h(d.vendorId, 4)}:${h(d.productId, 4)}) ${d.opened ? 'open' : 'closed'}`];
  const report = (kind: string, r: HidReport, pad: string) => {
    let bits = 0; const lines: string[] = [];
    for (const i of r.items ?? []) {
      const n = (i.reportSize ?? 0) * (i.reportCount ?? 0);
      const use = i.isConstant ? 'padding' : i.isRange ? `${h(i.usageMinimum, 8)}..${h(i.usageMaximum, 8)}` : (i.usages ?? []).slice(0, 12).map(u => h(u, 8)).join(' ') || 'no usage';
      lines.push(`${pad}  bit ${bits}: ${i.reportSize} x ${i.reportCount} ${i.isArray ? 'array ' : ''}[${i.logicalMinimum}..${i.logicalMaximum}] ${use}`); bits += n;
    }
    out.push(`${pad}${kind} report ${h(r.reportId)}: ${bits / 8} bytes`, ...lines);
  };
  const walk = (c: HidCollection, depth: number) => {
    const pad = '  '.repeat(depth); out.push(`${pad}collection ${h(c.usagePage, 4)}/${h(c.usage)} type ${c.type}`);
    // Only the outermost collection lists whole reports; nested ones repeat parts of them.
    if (depth === 1) { for (const r of c.inputReports ?? []) report('input', r, pad + '  '); for (const r of c.outputReports ?? []) report('output', r, pad + '  '); for (const r of c.featureReports ?? []) report('feature', r, pad + '  '); }
    else { const ids = (l?: readonly HidReport[]) => (l ?? []).map(r => h(r.reportId)).join(' '); out.push(`${pad}  out ${ids(c.outputReports) || '-'}  feature ${ids(c.featureReports) || '-'}`); }
    for (const k of c.children ?? []) walk(k, depth + 1);
  };
  for (const c of d.collections) walk(c, 1);
  return out.join('\n');
}
