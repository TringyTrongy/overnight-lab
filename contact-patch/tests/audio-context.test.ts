// The sound's page side with a pretend AudioContext: what happens when the browser stops it.
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { CARS } from '../src/cars';
import { makeSnapshot } from '../src/core/snapshot';
import { defaultEnvironment } from '../src/core/types';
let posted = 0; const heard = new Map<string, Set<unknown>>();
class Ctx { state = 'running'; currentTime = 0; destination = {}; audioWorklet = { addModule: async () => {} }; onstatechange: (() => void) | null = null; resumed = 0; constructor() { made = this; } async resume() { this.resumed++; this.state = 'running'; this.onstatechange?.(); } async suspend() { this.state = 'suspended'; this.onstatechange?.(); } async close() {} stop() { this.state = 'interrupted'; this.onstatechange?.(); } }
class Node { port = { postMessage: () => { posted++; }, onmessage: null }; connect() {} disconnect() {} }
class Pan extends Node { positionX = { setTargetAtTime() {} }; positionY = this.positionX; positionZ = this.positionX; }
let made: Ctx | null = null;
beforeEach(() => { heard.clear(); posted = 0; });
vi.stubGlobal('AudioContext', Ctx); vi.stubGlobal('AudioWorkletNode', Node); vi.stubGlobal('PannerNode', Pan);
vi.stubGlobal('window', { addEventListener: (t: string, f: unknown) => (heard.get(t) ?? heard.set(t, new Set()).get(t)!).add(f), removeEventListener: (t: string, f: unknown) => heard.get(t)?.delete(f) });
afterAll(() => vi.unstubAllGlobals());
const { AudioEngine } = await import('../src/audio/engine');
const frame = () => ({ listener: { pos: { x: 0, y: 0, z: 0 }, forward: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 } }, camera: 'chase' as const, focus: 0, snaps: makeSnapshot(), carCount: 1, events: [], env: defaultEnvironment(), dt: 1 / 60, paused: false });

it('sends nothing to a stopped context and starts again with the next click', async () => {
  const a = new AudioEngine(); expect(heard.get('pointerdown')!.size).toBe(1); await a.init(); expect(a.state).toBe('running'); expect(heard.get('pointerdown')!.size).toBe(0); a.setCars([CARS[0]]);
  posted = 0; a.update(frame()); expect(posted).toBe(1); made!.stop(); posted = 0; for (let i = 0; i < 100; i++) a.update(frame()); expect(posted).toBe(0); expect(heard.get('pointerdown')!.size).toBe(1);
  (heard.get('pointerdown')!.values().next().value as () => void)(); await Promise.resolve(); expect(made!.state).toBe('running'); expect(heard.get('pointerdown')!.size).toBe(0); a.update(frame()); expect(posted).toBe(1);
  a.dispose(); expect([...heard.values()].every(s => s.size === 0)).toBe(true);
});
it('comes back with a click when the browser refuses to resume by itself, and saves up no menu clicks meanwhile', async () => {
  const a = new AudioEngine(); await a.init(); a.setCars([CARS[0]]); void a.suspend(); await new Promise(r => setTimeout(r, 140)); expect(made!.state).toBe('suspended'); expect(heard.get('pointerdown')!.size).toBe(0);
  const ok = made!.resume; made!.resume = async () => { throw new Error('NotAllowedError'); }; await a.resume(); posted = 0; for (let i = 0; i < 20; i++) { a.ui('move'); a.update(frame()); } expect(posted).toBe(0); expect(heard.get('pointerdown')!.size).toBe(1);
  made!.resume = ok; (heard.get('pointerdown')!.values().next().value as () => void)(); await Promise.resolve(); a.ui('move'); a.update(frame()); expect(posted).toBe(2); a.dispose();
});
