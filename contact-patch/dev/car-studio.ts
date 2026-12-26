// The renderer's own studio with one car in it. window.show('car=<id>&yaw=&pitch=&zoom=&q=high&night=1') draws another picture; ?car=... draws the first.
import '@fontsource-variable/saira';
import { CARS } from '../src/cars/index'; import { defaultEnvironment, Snap } from '../src/core/types'; import { Renderer } from '../src/render/renderer'; import { presetQuality } from '../src/render/quality'; import type { FrameInput } from '../src/render/types';
await document.fonts.load('800 40px "Saira Variable"').catch(() => null);
const Q0 = new URLSearchParams(location.search), q = presetQuality((Q0.get('q') ?? 'high') as 'high'); q.dynamicResolution = false; q.renderScale = 1; const r = new Renderer(document.getElementById('c') as HTMLCanvasElement, q); r.resize(innerWidth, innerHeight, 1); r.openStudio(); const env = { ...defaultEnvironment(), timeOfDay: 13 }; let time = 0;
async function show(qs: string) {
  const Q = new URLSearchParams(qs), n = (k: string, d: number) => (Q.has(k) ? Number(Q.get(k)) : d), s = CARS.find(c => c.id === Q.get('car')) ?? CARS[0], sn = new Float32Array(Snap.SIZE); await r.setCars([{ spec: s, paint: Q.get('paint') ?? s.body.defaultPaint, number: n('n', 7), name: 'A. Lindqvist' }]);
  sn[1] = s.cgHeight; sn[6] = 1; sn[Snap.STEER] = n('steer', 0.35); sn[Snap.RPM] = 900; for (let w = 0; w < 2; w++) sn[Snap.WHEELS + w * Snap.WHEEL_STRIDE + Snap.W_STEER] = n('steer', 0.35) * s.steerLock; r.cut();
  for (let i = 0; i < n('frames', 3); i++) { time += 1 / 60; r.frame({ dt: 1 / 60, time, snaps: sn, carCount: 1, focus: 0, camera: 'showroom', env, events: [], paused: false, look: { yaw: n('yaw', 0), pitch: n('pitch', 0), back: false, zoom: n('zoom', 1) }, line: null, startLights: -1 } as FrameInput); await new Promise(z => setTimeout(z, 0)); } const st = r.stats(); return { car: s.id, calls: st.drawCalls, tris: st.triangles };
}
(window as any).show = show; await show(location.search); (window as any).__ready = true;
