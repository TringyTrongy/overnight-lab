// node tools/audio-spectrogram.mjs [outDir] [--wav] [--camera cockpit] [--car id]
// Renders an acceleration run through the gears for each engine type to a spectrogram PNG (and optionally a WAV to listen to).
// Picture: time to the right (12 s), frequency up on a log scale 40 Hz .. 16 kHz, 80 dB from black to white. Grey lines: 100, 1000, 10000 Hz. Bottom strip: level, 0 to -48 dB.
import { SAMPLE_CARS, Rig, accelRun, fft, rms, toDb, peak } from '../src/audio/offline.ts';
import zlib from 'node:zlib'; import fs from 'node:fs'; import path from 'node:path';
const args = process.argv.slice(2), opt = k => { const i = args.indexOf('--' + k); return i < 0 ? null : args[i + 1]; }, out = args[0] && !args[0].startsWith('--') ? args[0] : 'shots/audio'; fs.mkdirSync(out, { recursive: true });
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export const png = (w, h, rgb) => { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(8 + b.length); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), 4 + b.length); return o; }, hd = Buffer.alloc(13); hd.writeUInt32BE(w); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', hd), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]); };
const STOPS = [[0, 0, 4], [60, 15, 110], [150, 40, 110], [225, 95, 60], [250, 180, 40], [252, 255, 210]], col = v => { v = Math.max(0, Math.min(.9999, v)) * 5; const i = v | 0, f = v - i; return [0, 1, 2].map(k => STOPS[i][k] + (STOPS[i + 1][k] - STOPS[i][k]) * f); };
export function spectrogram(x, fs, w = 1200, h = 420) {
  const N = 4096, strip = 50, rgb = new Uint8Array(w * (h + strip) * 3), re = new Float64Array(N), im = new Float64Array(N), lo = Math.log(40), hi = Math.log(16000), put = (px, y, c) => { const k = (y * w + px) * 3; rgb[k] = c[0]; rgb[k + 1] = c[1]; rgb[k + 2] = c[2]; };
  for (let px = 0; px < w; px++) {
    const at = Math.floor(px / w * (x.length - N)); for (let i = 0; i < N; i++) { re[i] = x[at + i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; } fft(re, im);
    for (let y = 0; y < h; y++) { const f0 = Math.exp(lo + (hi - lo) * (h - 1 - y) / h) / fs * N, f1 = Math.exp(lo + (hi - lo) * (h - y) / h) / fs * N; let m = 0; for (let b = Math.floor(f0); b <= Math.max(Math.floor(f0), Math.floor(f1)); b++) m = Math.max(m, Math.hypot(re[b], im[b]) * 4 / N); put(px, y, col((toDb(m) + 90) / 80)); }
    const L = Math.max(0, Math.min(1, (toDb(rms(x, at, at + N)) + 48) / 48)) * strip; for (let y = 0; y < strip; y++) put(px, h + y, strip - y <= L ? [120, 190, 140] : [20, 20, 20]);
    for (const f of [100, 1000, 10000]) { const y = Math.round(h - 1 - (Math.log(f) - lo) / (hi - lo) * h); if (px % 4 < 2) put(px, y, [130, 130, 130]); }
  }
  return png(w, h + strip, rgb);
}
export const wav = (L, R, fs) => { const n = L.length, b = Buffer.alloc(44 + n * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(fs, 24); b.writeUInt32LE(fs * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40); for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(L[i] * 32767), 44 + i * 4); b.writeInt16LE(Math.round(R[i] * 32767), 46 + i * 4); } return b; };
if (process.argv[1]?.endsWith('audio-spectrogram.mjs')) for (const c of SAMPLE_CARS) {
  if (opt('car') && opt('car') !== c.id) continue; const r = new Rig([c]); r.camera = opt('camera') ?? 'chase'; accelRun(r); const f = path.join(out, `${c.id}-${r.camera}`);
  fs.writeFileSync(f + '.png', spectrogram(r.L, r.fs)); if (args.includes('--wav')) fs.writeFileSync(f + '.wav', wav(r.L, r.R, r.fs)); console.log(f + '.png', 'rms', toDb(rms(r.L)).toFixed(1), 'peak', toDb(peak(r.L)).toFixed(2));
}
