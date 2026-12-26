// node tools/look.mjs track:car:cars:seconds:cameras[:hour[:rain]] ...   Pictures of a running race at 1280x720 into shots/look. Q=high by default.
import { open, raceConfig } from './play-lib.mjs';
const Q = process.env.Q || 'high', W = Number(process.env.W || 1280), H = Number(process.env.H || 720);
const T0 = Date.now(), g = await open({ w: W, h: H, query: `test=1&q=${Q}` });
for (const spec of process.argv.slice(2)) {
  const [track, car, cars, sec, cams, hour, rain] = spec.split(':'), cfg = raceConfig({ track, car, cars: +cars, laps: 5 });
  if (hour) cfg.env = { ...cfg.env, timeOfDay: +hour }; if (rain) cfg.env = { ...cfg.env, rain: +rain, wetness: +rain, cloud: 1 };
  await g.p.evaluate(async ([c, s]) => { await window.__app.race(c); window.__raf ??= window.requestAnimationFrame; window.requestAnimationFrame = f => { window.__held = f; return 0; }; window.__app.autopilot(true, 0.95); await window.__app.step(s); }, [cfg, +sec]); console.log('stepped', ((Date.now() - T0) / 1000) | 0);
  for (const cam of cams.split(',')) {
    const st = await g.p.evaluate(c => { window.__raf ??= window.requestAnimationFrame; window.requestAnimationFrame = f => { window.__held = f; return 0; }; const a = window.__app.app; a.setCamera(c); for (let i = 0; i < 40; i++) a.tick(1 / 60, false); a.tick(1 / 60, true); const gl = document.querySelector('canvas').getContext('webgl2'); gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return window.__app.state(); }, cam); console.log('drawn', ((Date.now() - T0) / 1000) | 0);
    await g.shot(`../look/${track}-${car}-${cam}${hour ? '-' + hour : ''}${rain ? '-wet' : ''}`); 
    await g.p.evaluate(() => { window.requestAnimationFrame = window.__raf; if (window.__held) window.__raf(window.__held); window.__held = null; }); console.log(track, car, cam, 'calls', st.calls, 'tris', st.triangles);
  }
}
await g.close();
