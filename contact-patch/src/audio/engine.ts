// The page's handle on the sound. Owns the AudioContext; everything audible is made in the worklet.
import type { AppApi, AudioSettings } from '../app/api.ts';
import type { CarSpec } from '../core/types.ts';
import { OUT_FOCUS, OUT_NEAR, OUT_OPP, OUT_UI, OUTPUTS, SLOTS, F, type Shot, type ShotKind, type ToMixer } from './protocol.ts';
import { AudioScene, type AudioUpdate } from './scene.ts';
import workletUrl from './worklet.ts?worker&url';

export type { AudioUpdate, Listener } from './scene.ts';
export type UiSound = Parameters<AppApi['uiSound']>[0];
export interface AudioOptions {
  /** 'high' places opponents with HRTF, 'low' with plain stereo panning. */
  quality?: 'low' | 'high';
  /** For tests: render into this context instead of a live one. */
  context?: BaseAudioContext;
}
const UI_GAIN: Record<UiSound, number> = { move: .35, select: .5, back: .5, error: .5, confirm: .6, buy: .6 };
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

/**
 * Create one, call `setSettings` and `setCars` whenever they change and `update` once per drawn frame.
 * Before the first click or key press (browser rule) every call is accepted and stays silent.
 */
export class AudioEngine {
  readonly scene = new AudioScene(); ctx: BaseAudioContext | null = null;
  /** 'waiting' for a gesture, 'loading', 'running', or 'failed' (the game goes on without sound). */
  state: 'waiting' | 'loading' | 'running' | 'suspended' | 'failed' | 'disposed' = 'waiting';
  /** dB of gain taken by the compressor and the limiter, for a meter. */
  meter = { compressor: 0, limiter: 0 };
  private node: AudioWorkletNode | null = null; private master: AudioWorkletNode | null = null; private pans: PannerNode[] = []; private quality: 'low' | 'high'; private given: BaseAudioContext | undefined; private ready: Promise<boolean> | null = null; private held = false;
  constructor(o: AudioOptions = {}) {
    this.quality = o.quality ?? 'high'; this.given = o.context;
    if (!o.context) this.regesture();
  }
  private gesture = () => { void this.init(); };
  private regesture() { if (typeof window !== 'undefined') for (const g of GESTURES) window.addEventListener(g, this.gesture, { capture: true, passive: true }); }
  private ungesture() { if (typeof window !== 'undefined') for (const g of GESTURES) window.removeEventListener(g, this.gesture, { capture: true }); }
  /** Starts the sound. Runs by itself on the first gesture; safe to call again. */
  init(): Promise<boolean> {
    if (this.state === 'disposed') return Promise.resolve(false);
    const live = this.ctx as AudioContext | null; if (this.ready) { if (live && 'resume' in live && live.state !== 'running' && !this.held && this.state !== 'failed') void live.resume().then(() => { if (live.state === 'running') this.ungesture(); }); return this.ready; }
    this.state = 'loading'; return (this.ready = this.start().catch(e => { console.warn('Sound is off:', e); this.state = 'failed'; this.ungesture(); const c = this.ctx; if (c instanceof AudioContext) void c.close().catch(() => {}); return false; }));
  }
  private async start(): Promise<boolean> {
    const ctx = (this.ctx = this.given ?? new AudioContext({ latencyHint: 'interactive' })); if (!ctx.audioWorklet) throw new Error('AudioWorklet needs a secure page (https or localhost)');
    const live = ctx instanceof AudioContext ? ctx : null; if (live && live.state !== 'running') void live.resume().catch(() => {});
    await ctx.audioWorklet.addModule(workletUrl); if ((this.state as string) === 'disposed') return false;
    const ch = Array.from({ length: OUTPUTS }, (_, i) => (i === OUT_NEAR || i === OUT_UI ? 2 : 1));
    const node = (this.node = new AudioWorkletNode(ctx, 'cp-mixer', { numberOfInputs: 0, numberOfOutputs: OUTPUTS, outputChannelCount: ch }));
    const master = (this.master = new AudioWorkletNode(ctx, 'cp-master', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' }));
    node.onprocessorerror = master.onprocessorerror = () => { console.warn('Sound stopped: the audio thread reported an error'); this.state = 'failed'; };
    master.port.onmessage = e => { this.meter.compressor = e.data[0]; this.meter.limiter = e.data[1]; };
    node.connect(master, OUT_NEAR); node.connect(master, OUT_UI); master.connect(ctx.destination);
    for (let i = 0; i <= SLOTS; i++) {
      // Distance, delay and air are done in the worklet, so the panner only turns direction into two ears.
      const p = new PannerNode(ctx, { panningModel: this.quality === 'high' ? 'HRTF' : 'equalpower', distanceModel: 'linear', rolloffFactor: 0, positionZ: -1 }); node.connect(p, i === 0 ? OUT_FOCUS : OUT_OPP + i - 1); p.connect(master); this.pans.push(p);
    }
    if (this.scene.voices.length) this.post({ t: 'cars', voices: this.scene.voices }); this.volumes();
    this.state = this.held ? 'suspended' : 'running'; if (live) { live.onstatechange = () => { if (this.state === 'running' && !this.held) { if (live.state === 'running') this.ungesture(); else this.regesture(); } }; /* a phone call or a lost sound card stops the sound: the next click brings it back */ if (this.held) void live.suspend(); else if (live.state === 'running') this.ungesture(); } return true;
  }
  private post(m: ToMixer) { this.node?.port.postMessage(m); }
  private volumes() { this.post({ t: 'vol', v: this.scene.frame.slice(F.VOL, F.VOL + 6) }); }
  /** One entry per car, in snapshot order. A few milliseconds per car model the first time (levels are measured), then cached. */
  setCars(specs: readonly CarSpec[]) { this.post({ t: 'cars', voices: this.scene.setCars(specs) }); }
  /** Optional: where spectators sit. `size` 1 = a stand of about 100 m. */
  setCrowd(stands: { x: number; y: number; z: number; size: number }[]) { this.scene.setCrowd(stands); }
  /** Call once per drawn frame, also while paused (or stop calling: the sound fades out by itself after 0.4 s). */
  update(u: AudioUpdate) {
    if (!this.node || this.state !== 'running') return;                        // `lights`, `go` and hits from before the first gesture are simply lost
    const ctx = this.ctx!; if (ctx instanceof AudioContext && ctx.state !== 'running') return;   // nothing reads the queue now, and old bangs must not all go off later
    const f = this.scene.update(u), d = this.scene.dirs, t = ctx.currentTime, shots = this.scene.shots;
    this.post({ t: 'frame', f, shots: shots.length ? shots : null });
    for (let i = 0; i <= SLOTS; i++) {
      if (i === 0 ? f[F.SPATIAL] < .5 : this.scene.slotCar[i - 1] < 0) continue;
      // Close sources are pulled toward the centre: a car alongside is wide, not a point.
      const k = i * 3, p = this.pans[i], dist = i === 0 ? f[F.DIST] : f[F.SLOTS + (i - 1) * F.SSTRIDE + 8], w = Math.min(1, dist / 5); const x = d[k] * w, y = d[k + 1] * w, z = d[k + 2] * w - (1 - w) * .5;
      p.positionX.setTargetAtTime(x, t, .025); p.positionY.setTargetAtTime(y, t, .025); p.positionZ.setTargetAtTime(z, t, .025);
    }
  }
  /** After a restart or a jump in a replay. */
  reset() { this.scene.reset(); }
  setSettings(s: AudioSettings) { this.scene.setSettings(s); this.volumes(); }
  setQuality(q: 'low' | 'high') { this.quality = q; for (const p of this.pans) p.panningModel = q === 'high' ? 'HRTF' : 'equalpower'; }
  /** Interface sound. Works while the race is paused. */
  ui(kind: UiSound) { const c = this.ctx; if (c instanceof AudioContext && c.state !== 'running') return; /* or every press made meanwhile sounds at once later */ const shot: Shot = { kind: kind as ShotKind, gain: UI_GAIN[kind], pan: 0, pitch: 1, ui: true }; this.post({ t: 'shot', shot }); }
  /** For a hidden tab: stops the audio thread. `resume` brings it back. */
  suspend(): Promise<void> {
    this.held = true; if (this.state !== 'running') return Promise.resolve(); this.state = 'suspended'; this.post({ t: 'stop' }); const c = this.ctx;
    return new Promise(r => setTimeout(() => { if (this.held && c instanceof AudioContext && c.state === 'running') c.suspend().then(r, r); else r(); }, 110)); // let the fade finish first
  }
  resume(): Promise<void> { this.held = false; if (this.state !== 'suspended') return Promise.resolve(); this.state = 'running'; const c = this.ctx; if (!(c instanceof AudioContext)) return Promise.resolve(); const again = () => { if (c.state !== 'running' && !this.held && this.state === 'running') this.regesture(); }; /* refused without a click, or a call is on: the next click brings it back */ return c.resume().then(again, again); }
  dispose() {
    this.ungesture(); this.state = 'disposed'; this.node?.port.postMessage({ t: 'end' }); this.master?.port.postMessage(0); this.node?.disconnect(); this.master?.disconnect(); for (const p of this.pans) p.disconnect(); this.pans = []; this.node = this.master = null;
    if (this.ctx instanceof AudioContext) void this.ctx.close().catch(() => {}); this.ctx = null;
  }
}
