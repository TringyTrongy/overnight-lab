import type { QualitySettings } from './types';

export type PresetId = QualitySettings['preset'];
export const PRESET_IDS: PresetId[] = ['potato', 'low', 'medium', 'high', 'ultra'];

/** Presets, cheapest first. "Medium" is the reference: smooth at 1080p on an ordinary laptop. */
export const PRESETS: Record<PresetId, QualitySettings> = {
  potato: { preset: 'potato', renderScale: 0.7, dynamicResolution: true, targetFps: 60, shadows: 0, reflections: 0, antialias: 'off', bloom: false, motionBlur: false, ambientOcclusion: false, scenery: 0.2, drawDistance: 450, particles: 0.2, mirrors: false, carDetail: 0 },
  low: { preset: 'low', renderScale: 0.85, dynamicResolution: true, targetFps: 60, shadows: 1, reflections: 0, antialias: 'fxaa', bloom: false, motionBlur: false, ambientOcclusion: false, scenery: 0.4, drawDistance: 700, particles: 0.4, mirrors: false, carDetail: 0 },
  medium: { preset: 'medium', renderScale: 1, dynamicResolution: true, targetFps: 60, shadows: 2, reflections: 1, antialias: 'fxaa', bloom: true, motionBlur: false, ambientOcclusion: false, scenery: 0.65, drawDistance: 1100, particles: 0.7, mirrors: true, carDetail: 1 },
  high: { preset: 'high', renderScale: 1, dynamicResolution: true, targetFps: 60, shadows: 3, reflections: 1, antialias: 'msaa', bloom: true, motionBlur: true, ambientOcclusion: true, scenery: 0.85, drawDistance: 1800, particles: 1, mirrors: true, carDetail: 2 },
  ultra: { preset: 'ultra', renderScale: 1.15, dynamicResolution: true, targetFps: 60, shadows: 3, reflections: 2, antialias: 'msaa', bloom: true, motionBlur: true, ambientOcclusion: true, scenery: 1, drawDistance: 3000, particles: 1, mirrors: true, carDetail: 2 },
};
export const presetQuality = (id: PresetId): QualitySettings => ({ ...PRESETS[id] });

/** Things that follow from the preset but are of no interest outside the renderer. */
export interface QualityDetail {
  shadowSize: number; cascades: number[];   // map size, half-width in metres of each cascade
  cloudSteps: number; msaa: number; ssrSteps: number; anisotropy: number; envSize: number;
  maxPixels: number;                         // ceiling on drawn pixels before dynamic resolution
  roadLod: number;                           // multiplies every level-of-detail distance
}
export function qualityDetail(q: QualitySettings): QualityDetail {
  const i = PRESET_IDS.indexOf(q.preset);
  return {
    shadowSize: q.shadows === 0 ? 0 : i >= 4 ? 3072 : i >= 2 ? 2048 : 1536,
    cascades: q.shadows === 0 ? [] : q.shadows === 1 ? [42] : q.shadows === 2 ? [18, 90] : [16, 70, 320],
    cloudSteps: [0, 0, 9, 13, 20][i], msaa: q.antialias === 'msaa' ? 4 : 0, ssrSteps: [0, 0, 11, 16, 24][i],
    anisotropy: [2, 4, 8, 12, 16][i], envSize: [64, 128, 128, 256, 256][i],
    maxPixels: [1.0e6, 1.6e6, 2.4e6, 4.2e6, 9e6][i], roadLod: [0.5, 0.7, 1, 1.4, 2][i],
  };
}

export interface GpuInfo { renderer: string; vendor: string; memoryGB: number; cores: number; mobile: boolean; maxTexture: number; halfFloat: boolean; benchMs: number | null }

/** Guess from the GPU's name alone. Null when the name says nothing useful. */
export function presetFromName(name: string): PresetId | null {
  const n = name.toLowerCase();
  if (!n) return null;
  if (/\bmx\s?\d{3}/.test(n)) return 'low';
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(n)) return 'potato';
  let m = /(rtx|gtx)[^0-9]*(\d{3,4})/.exec(n) ?? /(geforce|quadro)[^0-9]*(\d{3,4})/.exec(n);
  if (m) {
    const v = Number(m[2]);
    if (m[1] === 'rtx' && v >= 1000) { const tier = v % 100; return tier >= 70 || (v >= 5000 && tier >= 60) ? 'ultra' : tier === 50 && v < 4000 ? 'medium' : 'high'; }
    if (v >= 1000 && v < 2000) return v === 1010 || v === 1030 ? 'low' : v === 1050 || v === 1630 || v === 1650 ? 'medium' : 'high';
    if (v >= 900 && v < 1000) return v >= 960 ? 'medium' : 'low';
    return v >= 700 && v < 900 ? 'low' : 'potato';
  }
  m = /(?:radeon|amd)[^0-9]*(?:rx|pro)?\s*(\d{3,4})(m?)/.exec(n);
  if (m && /rx/.test(n)) { const v = Number(m[1]); return v >= 6000 && v % 1000 >= 700 ? 'ultra' : v >= 9000 && v < 9900 ? (v % 100 >= 70 ? 'ultra' : 'high') : v >= 5500 ? (v % 1000 < 500 ? 'medium' : 'high') : v >= 460 ? 'medium' : 'low'; }
  if (/\b[678]\d0m|vega|radeon.*graphics|\bz[12]\b/.test(n)) return /780m|680m|880m|890m|80[4-6]0s|z[12] extreme/.test(n) ? 'medium' : 'low';
  if (/apple m\d/.test(n)) return /m\d+ (pro|max|ultra)/.test(n) || /m[3-9]/.test(n) ? 'high' : 'medium';
  if (/apple gpu|apple a\d/.test(n)) return 'medium';
  if (/arc/.test(n)) return /a[57]\d0|b5\d0/.test(n) ? 'high' : 'medium';
  if (/iris|xe/.test(n)) return 'low';
  if (/intel.*(uhd|hd)|uhd graphics|hd graphics/.test(n)) return /hd graphics [2-5]\d{3}\b/.test(n) ? 'potato' : 'low';
  if (/adreno.*(7[3-9]\d|8\d\d)|mali-g7[1-9]\d/.test(n)) return 'medium';
  if (/adreno|mali|powervr/.test(n)) return 'low';
  return null;
}

/** The fill-rate benchmark's answer: milliseconds for the fixed workload of `benchmark()`. */
export function presetFromBench(ms: number): PresetId { return ms < 1.6 ? 'ultra' : ms < 3.6 ? 'high' : ms < 9 ? 'medium' : ms < 22 ? 'low' : 'potato'; }

export function choosePreset(g: GpuInfo): PresetId {
  const named = presetFromName(g.renderer), bench = g.benchMs === null ? null : presetFromBench(g.benchMs);
  let i = named !== null ? PRESET_IDS.indexOf(named) : bench !== null ? PRESET_IDS.indexOf(bench) : 1;
  // The measurement may pull a known name by one step, and only when it is two steps off: an idle laptop answers slowly at first, and names lie on
  // battery. Firefox hides the real card behind an old one ("GeForce GTX 980, or similar"): there the measurement decides
  if (named !== null && bench !== null) { const b = PRESET_IDS.indexOf(bench); if (/or similar/i.test(g.renderer)) i = Math.max(b, 1); else if (Math.abs(b - i) >= 2) i += Math.sign(b - i); }
  if (g.memoryGB > 0 && g.memoryGB <= 4) i = Math.min(i, 2);
  if (g.memoryGB > 0 && g.memoryGB <= 2) i = Math.min(i, 1);
  if (g.cores > 0 && g.cores <= 2) i = Math.min(i, 1);
  if (g.mobile) i = Math.min(i, 2);
  if (g.maxTexture < 8192) i = Math.min(i, 1);
  if (!g.halfFloat) i = 0;
  return PRESET_IDS[Math.max(0, i)];
}

/**
 * Times a fixed amount of shading on a throw-away context: 32 full 1280 x 720 passes of about 430 operations a pixel, 13 billion in all.
 * Expect 1.6 ms from an RTX 4070 laptop, 5 from a Radeon 780M, 7 from an Apple M1, 11 from Iris Xe, 50 from UHD 620. Slow machines do fewer passes.
 */
function benchmark(gl: WebGL2RenderingContext): number | null {
  const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 o;uniform float t;void main(){vec3 v=vec3(gl_FragCoord.xy*.01,t);for(int i=0;i<24;i++)v=abs(v.yzx*1.7-vec3(.9,1.1,.7))/dot(v,v+.3);o=vec4(v,1.);}'));
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  gl.useProgram(p); const px = new Uint8Array(4), T = gl.getUniformLocation(p, 't');
  const run = (k: number) => { const a = performance.now(); for (let i = 0; i < k; i++) { gl.uniform1f(T, i); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - a; };
  run(1); const one = run(1); if (one > 8) return one * 32; let best = Infinity; for (let i = 0; i < 4; i++) best = Math.min(best, run(32)); return best;
}

export function probeGpu(bench = true): GpuInfo {
  const nav = typeof navigator === 'undefined' ? ({} as any) : (navigator as any);
  const info: GpuInfo = { renderer: '', vendor: '', memoryGB: nav.deviceMemory ?? 0, cores: nav.hardwareConcurrency ?? 0, mobile: /android|iphone|ipad|mobile/i.test(nav.userAgent ?? ''), maxTexture: 0, halfFloat: false, benchMs: null };
  if (typeof document === 'undefined') return info;
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const gl = c.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' }); if (!gl) return info;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  info.renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ''); info.vendor = String(gl.getParameter(dbg ? dbg.UNMASKED_VENDOR_WEBGL : gl.VENDOR) ?? '');
  info.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE); info.halfFloat = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
  if (bench && presetFromName(info.renderer) !== 'potato') { try { info.benchMs = benchmark(gl); } catch { /* keep the name's guess */ } }
  gl.getExtension('WEBGL_lose_context')?.loseContext(); return info;
}
/** Picks a preset for this machine: GPU name, a short benchmark, device memory. */
export function detectQuality(): { quality: QualitySettings; gpu: GpuInfo } { const gpu = probeGpu(); return { quality: presetQuality(choosePreset(gpu)), gpu }; }

/**
 * Dynamic resolution: holds a frame-time target by moving the drawn size in small steps.
 * Drops quickly, climbs slowly, and remembers a level that proved too expensive: it tries that one again after 20 s, then 40, 80 and so on.
 */
export class ResolutionGovernor {
  scale = 1; min = 0.5; max = 1; target = 1000 / 60;
  private avg = 0; private hold = 0; private ceiling = 1; private ceilingAge = 0; private patience = 20000; private probed = false; private good = 0; private slow = 0; private late = 0;
  /** Where the present descent began, and the time between frames that the screen itself keeps to (battery saver, a 50 Hz panel), found by going all the way down in vain. */
  private from: { scale: number; ms: number } | null = null; private pace = 0;
  /** `gpuMs` null when no timer is available: then only the interval between frames is known, and it says nothing while the app draws less often on purpose (`paced`). */
  update(frameMs: number, gpuMs: number | null, cpuMs: number, paced = false): number {
    if (!(frameMs > 0) || (paced && gpuMs === null)) return this.scale;
    if (frameMs > 250) { if (++this.slow < 3) return this.scale; frameMs = 250; if (gpuMs !== null) gpuMs = Math.min(gpuMs, 250); } else this.slow = 0; // once: the tab was away. Again and again: it really is that slow
    const load = gpuMs !== null ? Math.max(gpuMs * 1.08, 0) : frameMs, timed = gpuMs !== null, T = timed ? this.target : Math.max(this.target, this.pace);
    this.avg = this.avg === 0 ? load : this.avg + (load - this.avg) * (1 - Math.exp(-frameMs / 160)); // the same reaction time at 20 and at 144 frames a second
    this.late = load > T * (timed ? 0.98 : 1.12) ? Math.min(8, this.late + 1) : Math.max(0, this.late - 0.5); // several late frames, not one hiccup
    this.ceilingAge += frameMs; if (this.ceiling < this.max && this.ceilingAge > this.patience) { this.ceiling = Math.min(this.max, this.ceiling + 0.05); this.ceilingAge = 0; this.probed = true; }
    if (this.pace > 0 && this.avg < this.pace * 0.85) this.pace = 0; // the screen is quick again
    if ((this.hold -= frameMs) > 0) return this.scale;
    const cpuBound = cpuMs > T * 0.9 && (!timed || cpuMs > gpuMs!); // fewer pixels cannot help a busy CPU
    if (this.avg > T * (timed ? 0.98 : 1.12) && this.late >= 4 && !cpuBound) {
      if (!timed && this.from && this.scale <= this.min + 1e-6 && this.avg < 45 && this.avg > this.from.ms * 0.94) { // a third of the pixels and not one frame more: it was never the graphics card
        this.pace = this.avg; this.ceiling = this.max; this.ceilingAge = 0; this.patience = 20000; this.set(this.from.scale); this.from = null; this.hold = 500; this.good = 0; return this.scale;
      }
      this.from ??= { scale: this.scale, ms: this.avg };
      this.patience = this.probed ? Math.min(320000, this.patience * 2) : 20000; this.probed = false; this.ceiling = Math.max(this.min, this.scale - 0.05); this.ceilingAge = 0;
      this.set(Math.min(this.scale - 0.05, this.scale * Math.max(0.8, Math.sqrt((T * 0.88) / this.avg)))); this.hold = 350; this.good = 0;
    } else if (this.avg < T * (timed ? 0.8 : 1.03)) { this.from = null; this.good += frameMs; if (this.good > (timed ? 1200 : 4000) && this.scale < Math.min(this.max, this.ceiling)) { this.set(Math.min(this.scale + 0.05, this.ceiling, this.max)); this.good = 0; this.hold = 500; } } else this.good = 0;
    return this.scale;
  }
  private set(v: number) { const s = Math.round(Math.min(this.max, Math.max(this.min, v)) * 20) / 20; if (s !== this.scale) { this.scale = s; this.avg = 0; this.late = 0; } }
  reset() { this.scale = this.max; this.avg = 0; this.hold = 1500; this.good = 0; this.ceiling = this.max; this.ceilingAge = 0; this.patience = 20000; this.probed = false; this.slow = this.late = 0; this.from = null; }
}
