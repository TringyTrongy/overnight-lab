import { Engine } from './engine.js';

registerProcessor('engine', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = new Engine(sampleRate, (Math.random() * 1e9) | 0);
    this.target = 80; this.pull = 4; this.volume = 0; this.on = false; this.count = 0;
    this.port.onmessage = ({ data }) => {
      if (data.bangs) this.engine.bangs = data.bangs;
      if (data.target !== undefined) { this.target = data.target; this.pull = data.pull; }
      if (data.rpm !== undefined) this.engine.rpm = data.rpm;
      if (data.on !== undefined) this.on = data.on;
    };
  }

  process(_, [out]) {
    const left = out[0], right = out[1] ?? new Float32Array(left.length);
    if (this.on || this.volume > 0.001) {
      this.engine.render(left, right, this.target, this.pull);
      for (let i = 0; i < left.length; i++) {
        this.volume += ((this.on ? 1 : 0) - this.volume) * 0.0004;
        left[i] *= this.volume; right[i] *= this.volume;
      }
      if (++this.count % 8 === 0) this.port.postMessage({ angle: this.engine.angle, rpm: this.engine.rpm });
    }
    return true;
  }
});
