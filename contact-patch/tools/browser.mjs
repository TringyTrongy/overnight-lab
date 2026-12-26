// Launches headless Chromium with software WebGL2 (SwiftShader). Every browser script goes through here,
// so that at most two browsers run at once on this small machine.
import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import fs from 'node:fs';
const SLOTS = Number(process.env.CP_BROWSERS || 2);
async function slot() {
  for (;;) {
    for (let i = 0; i < SLOTS; i++) {
      const f = `/tmp/cp-browser-${i}.lock`;
      try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); return f; } catch {
        try { const pid = Number(fs.readFileSync(f, 'utf8')); if (pid) { try { process.kill(pid, 0); } catch { fs.rmSync(f, { force: true }); } } } catch {}
      }
    }
    await new Promise(r => setTimeout(r, 300 + Math.random() * 300));
  }
}
export async function launch(extra = []) {
  const lock = await slot();
  const free = () => { try { if (fs.readFileSync(lock, 'utf8') === String(process.pid)) fs.rmSync(lock, { force: true }); } catch {} };
  process.on('exit', free);
  const executablePath = await chromium.executablePath();
  const b = await pw.launch({
    executablePath, headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio', ...extra],
  });
  b.on('disconnected', free);
  return b;
}
