import { describe, expect, it } from 'vitest';
import { choosePreset, presetFromBench, presetFromName, presetQuality, ResolutionGovernor, type GpuInfo } from '../src/render/quality';

const D3D = (v: string, n: string) => `ANGLE (${v}, ${n} (0x00001234) Direct3D11 vs_5_0 ps_5_0, D3D11)`;
const g = (renderer: string, o: Partial<GpuInfo> = {}): GpuInfo => ({ renderer, vendor: '', memoryGB: 8, cores: 16, mobile: false, maxTexture: 16384, halfFloat: true, benchMs: null, ...o });
/** Name as the browser gives it, a believable time for the benchmark, the preset we want. */
const MACHINES: [string, number, string][] = [
  [D3D('Intel', 'Intel(R) UHD Graphics 620'), 50, 'low'], [D3D('Intel', 'Intel(R) UHD Graphics'), 28, 'low'], ['Mesa Intel(R) UHD Graphics 770 (ADL-S GT1)', 24, 'low'], ['Intel(R) HD Graphics 4000', 90, 'potato'],
  [D3D('Intel', 'Intel(R) Iris(R) Xe Graphics'), 11, 'low'], [D3D('Intel', 'Intel(R) Arc(TM) Graphics'), 6, 'medium'], [D3D('Intel', 'Intel(R) Arc(TM) 140V GPU (16GB)'), 5, 'medium'], [D3D('Intel', 'Intel(R) Arc(TM) A770 Graphics'), 2.4, 'high'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', 7, 'medium'], ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 5.5, 'medium'], ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)', 3.6, 'high'], ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)', 4.6, 'high'], ['ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)', 1.2, 'high'], ['Apple GPU', 6, 'medium'],
  [D3D('NVIDIA', 'NVIDIA GeForce RTX 4060 Laptop GPU'), 2.2, 'high'], [D3D('NVIDIA', 'NVIDIA GeForce RTX 4070 Laptop GPU'), 1.9, 'ultra'], [D3D('NVIDIA', 'NVIDIA GeForce RTX 4050 Laptop GPU'), 2.6, 'high'], [D3D('NVIDIA', 'NVIDIA GeForce RTX 3050 Laptop GPU'), 4, 'medium'], [D3D('NVIDIA', 'NVIDIA GeForce RTX 5060 Laptop GPU'), 1.9, 'ultra'], [D3D('NVIDIA', 'NVIDIA GeForce GTX 1650'), 5, 'medium'], [D3D('NVIDIA', 'NVIDIA GeForce MX450'), 9, 'low'],
  [D3D('AMD', 'AMD Radeon 780M Graphics'), 5, 'medium'], [D3D('AMD', 'AMD Radeon 890M Graphics'), 4, 'medium'], [D3D('AMD', 'AMD Radeon(TM) Graphics'), 12, 'low'], [D3D('AMD', 'AMD Radeon RX 7600M XT'), 2, 'high'], [D3D('AMD', 'AMD Radeon RX 7900 XTX'), 0.8, 'ultra'], [D3D('AMD', 'AMD Radeon RX 6500 XT'), 3.8, 'high'], [D3D('AMD', 'AMD Radeon RX 9070 XT'), 0.9, 'ultra'], [D3D('AMD', 'AMD Radeon RX 580 Series'), 4, 'medium'], ['AMD Custom GPU 0405 (radeonsi, vangogh)', 8, 'medium'],
];
describe('which preset a machine gets', () => {
  it('from its name and a measurement', () => { for (const [n, ms, want] of MACHINES) expect(choosePreset(g(n, { benchMs: ms })), `${n} at ${ms} ms`).toBe(want); });
  it('from the name alone when measuring failed', () => { for (const [n, , want] of MACHINES) if (presetFromName(n)) expect(choosePreset(g(n)), n).toBe(want); });
  it('an idle laptop that answers slowly at first is not marked down', () => { expect(choosePreset(g(D3D('NVIDIA', 'NVIDIA GeForce RTX 4070 Laptop GPU'), { benchMs: 3.3 }))).toBe('ultra'); expect(choosePreset(g(D3D('NVIDIA', 'NVIDIA GeForce RTX 4060 Laptop GPU'), { benchMs: 6 }))).toBe('high'); });
  it('a machine that is really slow is', () => { expect(choosePreset(g(D3D('NVIDIA', 'NVIDIA GeForce RTX 4070 Laptop GPU'), { benchMs: 12 }))).toBe('high'); });
  it('Firefox names an old card for all new ones: the measurement decides', () => { const n = 'ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar'; expect(choosePreset(g(n, { benchMs: 1.2 }))).toBe('ultra'); expect(choosePreset(g(n, { benchMs: 6 }))).toBe('medium'); expect(choosePreset(g('Radeon R9 200 Series, or similar', { benchMs: 2 }))).toBe('high'); });
  it('faster measurements never give less', () => { let p = 5; const ids = ['potato', 'low', 'medium', 'high', 'ultra']; for (let ms = 0.2; ms < 100; ms *= 1.2) { const i = ids.indexOf(presetFromBench(ms)); expect(i).toBeLessThanOrEqual(p); p = i; } });
});

/** A machine: GPU time for a drawn scale, a screen that shows whole refreshes only, and optional noise. */
function play(G: ResolutionGovernor, seconds: number, cost: (scale: number, t: number) => number, o: { timer?: boolean; hz?: number; cpu?: number; noise?: number; from?: number } = {}) {
  const hz = o.hz ?? 60, tick = 1000 / hz, log: { t: number; s: number; ms: number }[] = []; let t = o.from ?? 0, k = 1; const end = t + seconds * 1000, rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647 - 0.5; };
  while (t < end) { const gpu = cost(G.scale, t) * (1 + (o.noise ?? 0.08) * rnd()), work = Math.max(gpu, o.cpu ?? 4), ms = Math.ceil(work / tick - 1e-6) * tick; t += ms; G.update(ms, o.timer === false ? null : gpu, o.cpu ?? 4); log.push({ t, s: G.scale, ms }); }
  return { log, t, changes: log.filter((x, i) => i && x.s !== log[i - 1].s).length, missed: log.filter(x => x.ms > 1000 / 60 + 1).length / log.length, last: G.scale };
}
const gov = () => { const G = new ResolutionGovernor(); G.min = 0.55; return G; };
describe('dynamic resolution', () => {
  const px = (fixed: number, full: number) => (s: number) => fixed + full * s * s;
  it('does nothing on a machine that keeps up', () => { for (const timer of [true, false]) expect(play(gov(), 60, px(3, 7), { timer }).changes).toBe(0); });
  it('settles on a machine that is too slow, with and without a GPU timer', () => { for (const timer of [true, false]) { const G = gov(), a = play(G, 6, px(3, 22), { timer }), b = play(G, 60, px(3, 22), { timer, from: a.t }); expect(px(3, 22)(b.last), `timer ${timer}`).toBeLessThan(16.7); expect(b.last).toBeGreaterThan(0.6); expect(b.changes, `timer ${timer}`).toBeLessThanOrEqual(8); expect(b.missed, `timer ${timer}`).toBeLessThan(0.04); } });
  it('reacts to a heavy stretch within a second and climbs back after it', () => { for (const timer of [true, false]) { const G = gov(), a = play(G, 5, px(3, 8), { timer }); expect(a.last).toBe(1); const b = play(G, 8, px(3, 21), { timer, from: a.t }), hit = b.log.find(x => x.s <= 0.8)!; expect(hit.t - a.t, `timer ${timer}`).toBeLessThan(1600); expect(b.log.slice(-60).every(x => x.ms < 17)).toBe(true); const c = play(G, 90, px(3, 8), { timer, from: b.t }); expect(c.last, `timer ${timer}`).toBeGreaterThanOrEqual(0.9); } });
  it('a hill it cannot climb is tried less and less often', () => { const G = gov(), a = play(G, 600, px(3, 22), { timer: false }), late = a.log.filter(x => x.t > 300000); expect(late.filter((x, i) => i && x.s !== late[i - 1].s).length).toBeLessThanOrEqual(4); });
  it('never drops for one hiccup or a visit to another tab', () => { const G = gov(); play(G, 4, px(3, 9)); for (const ms of [900, 16.7, 16.7, 60, 16.7]) G.update(ms, null, 3); expect(play(G, 3, px(3, 9)).last).toBe(1); });
  it('helps even at three frames a second', () => { const G = gov(); for (let i = 0; i < 12; i++) G.update(330, null, 4); expect(G.scale).toBeLessThan(0.8); });
  it('is not faster or slower on a 144 Hz screen', () => { const G = gov(), a = play(G, 40, px(3, 22), { hz: 144 }); expect(a.last).toBeGreaterThan(0.6); expect(px(3, 22)(a.last)).toBeLessThan(16.7); expect(a.changes).toBeLessThanOrEqual(8); });
  it('a screen that only shows 30 or 50 pictures a second costs no sharpness', () => { for (const [hz, ms] of [[30, 1000 / 30], [50, 20]] as const) { const G = gov(), a = play(G, 12, px(2, 5), { timer: false, hz }), b = play(G, 60, px(2, 5), { timer: false, hz, from: a.t }); expect(b.last, `${hz} Hz`).toBe(1); expect(b.changes, `${hz} Hz`).toBe(0); expect(b.log[0].ms).toBeCloseTo(ms, 3); // and back on the mains a heavy scene is still caught
    const c = play(G, 4, px(2, 5), { timer: false, from: b.t }); expect(c.last).toBe(1); const d = play(G, 6, px(3, 22), { timer: false, from: c.t }); expect(px(3, 22)(d.last)).toBeLessThan(16.7); } });
  it('menus and the pause screen, drawn seldom on purpose, cost no sharpness', () => { const G = gov(); play(G, 4, px(3, 7), { timer: false }); for (let i = 0; i < 200; i++) G.update(90, null, 3, true); for (let i = 0; i < 100; i++) G.update(500, null, 3, true); expect(play(G, 2, px(3, 7), { timer: false }).last).toBe(1); });
  it('every preset may use it', () => { for (const p of ['potato', 'low', 'medium', 'high', 'ultra'] as const) expect(presetQuality(p).dynamicResolution).toBe(true); });
});
