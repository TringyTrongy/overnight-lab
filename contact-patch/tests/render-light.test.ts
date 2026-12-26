import { describe, expect, it } from 'vitest';
import { Atmosphere, computeSky, LUT_H, LUT_W, sunDirection } from '../src/render/atmosphere';
import { choosePreset, presetFromName, PRESET_IDS, PRESETS, ResolutionGovernor, type GpuInfo } from '../src/render/quality';

describe('sky', () => {
  const a = new Atmosphere(1), lut = new Float32Array(LUT_W * LUT_H * 3), lum = (c: number[]) => c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2;
  it('is finite and never negative at any hour and weather', () => { for (let h = 0; h < 24; h += 0.5) for (const [cl, ra] of [[0, 0], [0.6, 0], [1, 1]]) { const s = computeSky(a, h, cl, ra, lut); for (const v of lut) if (!(v >= 0 && v < 200)) throw new Error(`lut ${v} at ${h}`); for (const v of [s.exposure, s.fogDensity, ...s.lid, ...s.fog.flat(), s.light.r, s.light.g, s.light.b]) expect(v >= 0 && Number.isFinite(v)).toBe(true); expect(Math.hypot(s.light.x, s.light.y, s.light.z)).toBeCloseTo(1, 5); expect(s.light.y).toBeGreaterThan(0); } });
  it('the sun rises in the east, peaks in the south and sets in the west', () => { expect(sunDirection(8).x).toBeGreaterThan(0.3); expect(sunDirection(16).x).toBeLessThan(-0.3); expect(sunDirection(12).z).toBeGreaterThan(0.3); expect(sunDirection(12).elevation).toBeGreaterThan(sunDirection(9).elevation); expect(sunDirection(0).y).toBeLessThan(-0.3); });
  it('noon is blue overhead, sunset is red toward the sun', () => { const n = computeSky(a, 12, 0, 0, lut), z = ((LUT_H - 1) * LUT_W + 10) * 3; expect(lut[z + 2] / lut[z]).toBeGreaterThan(2.5); void n; const s = computeSky(a, 18.3, 0, 0, lut); expect(s.fog[0][0]).toBeGreaterThan(s.fog[0][2] * 1.8); expect(s.light.r).toBeGreaterThan(s.light.b * 3); });
  it('light never jumps as the clock runs', () => { let p: number[] | null = null; for (let h = 0; h < 24; h += 0.01) { const s = computeSky(a, h, 0.2, 0, null), v = [s.light.r * s.exposure, lum(s.fog[1]) * s.exposure, s.exposure]; if (p) for (let i = 0; i < v.length; i++) expect(Math.abs(v[i] - p[i])).toBeLessThan(0.4); /* 5 % of noon in 36 s of clock */ p = v; } });
  it('cloud takes the direct sun away', () => { const c = computeSky(a, 13, 0, 0, null), o = computeSky(a, 13, 1, 0, null); expect(o.light.g).toBeLessThan(c.light.g * 0.06); expect(o.night).toBe(c.night); });
});
describe('quality', () => {
  const g = (renderer: string, o: Partial<GpuInfo> = {}): GpuInfo => ({ renderer, vendor: '', memoryGB: 8, cores: 8, mobile: false, maxTexture: 16384, halfFloat: true, benchMs: null, ...o });
  it('knows common graphics chips', () => { for (const [n, p] of [['ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU Direct3D11)', 'ultra'], ['ANGLE (NVIDIA GeForce RTX 3060)', 'high'], ['ANGLE (NVIDIA GeForce GTX 1050 Ti)', 'medium'], ['ANGLE (Intel, Intel(R) UHD Graphics 620)', 'low'], ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)', 'low'], ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1)', 'medium'], ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Max)', 'high'], ['ANGLE (AMD, AMD Radeon RX 6800 XT)', 'ultra'], ['Google SwiftShader', 'potato'], ['Mali-G57', 'low']]) expect(presetFromName(n), n).toBe(p); });
  it('is careful with weak machines', () => { expect(choosePreset(g('NVIDIA GeForce RTX 4090', { memoryGB: 4 }))).toBe('medium'); expect(choosePreset(g('NVIDIA GeForce RTX 4090', { halfFloat: false }))).toBe('potato'); expect(choosePreset(g('mystery', { benchMs: 5 }))).toBe('medium'); expect(choosePreset(g('NVIDIA GeForce RTX 4070', { benchMs: 30 }))).toBe('high'); expect(choosePreset(g(''))).toBe('low'); });
  it('presets only ever get heavier', () => { for (let i = 1; i < 5; i++) { const a = PRESETS[PRESET_IDS[i - 1]], b = PRESETS[PRESET_IDS[i]]; for (const k of ['shadows', 'reflections', 'scenery', 'drawDistance', 'particles', 'carDetail'] as const) expect(b[k]).toBeGreaterThanOrEqual(a[k]); } });
  it('dynamic resolution settles without oscillating', () => { const G = new ResolutionGovernor(); let ch = 0, prev = 1; const cost = (s: number) => 4 + 20 * s * s; for (let i = 0; i < 6000; i++) { const s = G.update(16.7, cost(G.scale), 3); if (i > 3000 && s !== prev) ch++; prev = s; } expect(cost(G.scale)).toBeLessThan(16.9); expect(cost(G.scale)).toBeGreaterThan(10); expect(ch).toBeLessThan(8); });
  it('dynamic resolution leaves a busy CPU alone', () => { const G = new ResolutionGovernor(); for (let i = 0; i < 600; i++) G.update(30, null, 28); expect(G.scale).toBe(1); });
});

describe('shader patches', () => {
  it('reach every lit material by reference, so one write a frame is enough', async () => {
    const THREE = await import('three'), { patchShaders, fogUniforms } = await import('../src/render/lighting'); patchShaders();
    for (const k of ['standard', 'physical', 'lambert', 'basic', 'points']) { const u = THREE.UniformsUtils.clone((THREE.ShaderLib as any)[k].uniforms); for (const n of Object.keys(fogUniforms) as (keyof typeof fogUniforms)[]) expect(u[n]?.value, `${k}.${n}`).toBe(fogUniforms[n].value); }
    const merged = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]) as any; expect(merged.cpFogSun.value).toBe(fogUniforms.cpFogSun.value);
    for (const c of ['fog_fragment', 'fog_vertex', 'lights_fragment_begin', 'shadowmap_pars_fragment'] as const) expect(THREE.ShaderChunk[c]).toMatch(/cp|vFogRay/);
  });
});
