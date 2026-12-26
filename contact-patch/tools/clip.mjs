// Records the demo clip. node tools/clip.mjs [--scout] [scene ...]   Frames go to shots/clip/<scene>/, sound data beside them; tools/clip-sound.mjs and ffmpeg finish it.
// Drawing is on the CPU here, so every frame is stepped by hand: the clip runs at 24 pictures a second although one takes seconds to draw.
import { open, raceConfig } from './play-lib.mjs';
import fs from 'node:fs'; import path from 'node:path';
const FPS = 24, args = process.argv.slice(2), scout = args.includes('--scout'), pick = args.filter(a => !a.startsWith('--'));
const RIDE = { hud: true }, FILM = { hud: false };
// wait: seconds of racing before the scene. cams: [from second, camera, focus car]
export const SCENES = {
  grid: { track: 'zafraan', car: 'brannock-bulwark-gt', cars: 12, me: 7, hour: 19.2, wait: 4.4, len: 5, cams: [[0, 'chase', 7]], ...RIDE },
  ghat: { track: 'panimalai', car: 'meridian-nightjar', cars: 12, me: 6, hour: 8, wait: 34, len: 5.5, cams: [[0, 'tv', 4]], ...FILM },
  cockpit: { track: 'saltmarrow', car: 'vespera-tramontane-gt', cars: 12, me: 8, hour: 17.2, wait: 30, len: 6, cams: [[0, 'cockpit', 8]], ...RIDE },
  wet: { track: 'varnholt', car: 'brannock-bulwark-gt', cars: 10, me: 4, hour: 13, rain: 0.8, wait: 22, len: 4.5, cams: [[0, 'chase', 4]], ...FILM },
  city: { track: 'kestrelquay', car: 'oriole-or12', cars: 10, me: 5, hour: 21.5, wait: 25, len: 5, cams: [[0, 'tv', 3], [2, 'chase', 5]], ...FILM },
};
const g = await open({ w: scout ? 640 : 1280, h: scout ? 360 : 720, query: `test=1&q=${scout ? 'low' : 'high'}`, dist: !!process.env.CP_DIST });
await g.p.evaluate(() => { window.requestAnimationFrame = () => 0; });
for (const name of pick.length ? pick : Object.keys(SCENES)) {
  const s = SCENES[name], dir = path.join('shots/clip', name + (scout ? '-scout' : '')); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const cfg = raceConfig({ track: s.track, car: s.car, cars: s.cars, me: s.me, laps: 5 }); const P = ['#c8312b', '#e9e6dc', '#1f4fa8', '#e2b31c', '#1d7a4c', '#2a2d33', '#e06a1f', '#5bb3d8']; cfg.entries.forEach((e, i) => { e.paint = P[(i * 3 + 1) % P.length]; }); cfg.env = { ...cfg.env, timeOfDay: s.hour, ...(s.rain ? { rain: s.rain, wetness: s.rain, cloud: 1 } : {}) };
  if (s.rain) for (const e of cfg.entries) e.setup = await g.p.evaluate(id => ({ ...window.__app.setup(id), compound: 'wet' }), e.carId);
  await g.p.evaluate(async ([c, wait]) => { await window.__app.race(c); window.__app.autopilot(true, 0.95); await window.__app.step(Math.max(0, wait - 2)); const a = window.__app.app; for (let i = 0; i < 48; i++) a.tick(1 / 24, false); }, [cfg, s.wait]);
  await g.p.evaluate(({ hud }) => {
    document.getElementById('clip-css')?.remove(); if (!hud) document.head.insertAdjacentHTML('beforeend', '<style id="clip-css">#app { opacity: 0 !important }</style>');
    const R = window.__app.app.renderer; if (!R.__raw) { R.__raw = R.frame.bind(R); R.frame = f => { if (window.__cam) { f.camera = window.__cam[0]; f.focus = window.__cam[1]; } R.__raw(f); const m = (R.camera ?? R.ctx?.camera)?.matrixWorld?.elements; window.__last = { snaps: Array.from(f.snaps.slice(0, f.carCount * 52), x => +x.toFixed(4)), focus: f.focus, camera: f.camera, m: m ? Array.from(m) : null, events: f.events.map(e => ({ ...e })), env: { rain: f.env.rain, wetness: f.env.wetness } }; }; }
  }, s);
  const N = s.len * FPS, log = []; const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const cam = s.cams.filter(c => c[0] <= i / FPS).at(-1); const draw = !scout || i % 12 === 0;
    const L = await g.p.evaluate(([c, draw]) => { window.__cam = [c[1], c[2]]; const a = window.__app.app; a.tick(1 / 24, draw); return draw ? window.__last : null; }, [cam, draw]);
    if (draw) { await g.p.screenshot({ path: path.join(dir, String(scout ? i / 12 : i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 93 }); log.push(L); }
  }
  fs.writeFileSync(path.join(dir, 'sound.json'), JSON.stringify({ fps: FPS, cars: cfg.entries.map(e => e.carId), frames: log })); console.log(name, N, 'frames in', ((Date.now() - t0) / 1000).toFixed(0), 's', log[0]?.m ? 'camera ok' : 'no camera pose');
}
await g.close();
