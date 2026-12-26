// Runs on the audio thread. Thin wrappers: all the sound is made in ./dsp.
import { Master } from './dsp/master.ts';
import { Mixer } from './dsp/mixer.ts';
import type { ToMixer } from './protocol.ts';

declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class MixerProcessor extends AudioWorkletProcessor {
  private mixer = new Mixer(sampleRate); private alive = true;
  constructor() { super(); this.port.onmessage = (e: MessageEvent<ToMixer | { t: 'end' }>) => { if (e.data.t === 'end') this.alive = false; else this.mixer.message(e.data); }; }
  process(_in: Float32Array[][], out: Float32Array[][]) { this.mixer.render(out); return this.alive; }
}
class MasterProcessor extends AudioWorkletProcessor {
  private m = new Master(sampleRate); private zero = new Float32Array(128); private n = 0; private alive = true;
  constructor() { super(); this.port.onmessage = () => { this.alive = false; }; }
  process(inp: Float32Array[][], out: Float32Array[][]) {
    const i = inp[0], o = out[0], l = i[0] ?? this.zero, r = i[1] ?? l; this.m.process(l, r, o[0], o[1] ?? o[0], o[0].length);
    if (++this.n % 40 === 0) this.port.postMessage([this.m.compDb, this.m.limDb]);
    return this.alive;
  }
}
registerProcessor('cp-mixer', MixerProcessor); registerProcessor('cp-master', MasterProcessor);
