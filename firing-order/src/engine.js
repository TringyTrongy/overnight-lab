// The sound. Each bang is a puff of exhaust pressed into one of two pipes. The
// puffs run down the pipe, partly bounce off its open end and come back upside
// down, which is what gives an exhaust its pitch and boom.

export class Engine {
  constructor(rate = 48000, seed = 1) {
    this.fs = rate;
    this.seed = seed;
    this.angle = 719;
    this.rpm = 80;
    this.load = 0.6; // how hard it's working, 0 to 1
    this.bangs = [];
    this.puffs = [];
    this.pipes = [new Pipe(rate, 2.35), new Pipe(rate, 2.72)]; // never quite the same length
    this.room = new Room(rate);
    this.sway = 0;
    this.level = 0.4; // recent peak, for keeping the volume even
  }

  rand() {
    let s = (this.seed = (this.seed + 0x6d2b79f5) >>> 0);
    s = Math.imul(s ^ (s >>> 15), 1 | s);
    s = (s + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s;
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  }

  /** Fill left and right with sound. target is the engine speed to head for. */
  render(left, right, target, pull = 4) {
    const { fs, puffs, pipes, bangs } = this;
    const follow = 1 - Math.exp(-pull / fs);
    for (let n = 0; n < left.length; n++) {
      const change = (target - this.rpm) * follow;
      this.rpm += change;
      const effort = Math.min(1, Math.max(0.12, 0.5 + (change * fs) / 5000));
      this.load += (effort - this.load) * (12 / fs);
      const before = this.angle;
      this.sway += (this.rand() - 0.5) * 0.0002 - this.sway * (2.5 / fs); // no engine holds a perfect note
      this.angle += (this.rpm * (1 + this.sway) * 6) / fs;
      const wrapped = this.angle >= 720;
      if (wrapped) this.angle -= 720;
      for (let i = 0; i < bangs.length; i++) {
        const a = bangs[i][0];
        if (wrapped ? a > before || a <= this.angle : a > before && a <= this.angle) this.bang(i);
      }
      let a = 0, b = 0;
      for (let k = puffs.length - 1; k >= 0; k--) {
        const p = puffs[k];
        if (p.wait > 0) { p.wait--; continue; }
        const x = p.t * p.quick;
        p.t++;
        if (x > 9) { puffs[k] = puffs[puffs.length - 1]; puffs.pop(); continue; }
        // a steep front, a soft tail, and the hiss of gas squeezing past the valve
        const shape = x * Math.exp(1 - x);
        p.hiss += ((this.rand() * 2 - 1) - p.hiss) * 0.2;
        const v = p.size * (shape * (1 + p.hiss * 1.1) - 0.22 * Math.exp(-0.5 * (x - 4.2) ** 2));
        if (p.pipe) b += v; else a += v;
      }
      const l = pipes[0].tick(a, this.load), r = pipes[1].tick(b, this.load);
      // you're standing behind the car, a little nearer to the left pipe
      const wetL = l + r * 0.42, wetR = r * 0.86 + l * 0.42;
      const echo = this.room.tick((wetL + wetR) * 0.5);
      const x = wetL + echo[0], y = wetR + echo[1], loud = Math.max(Math.abs(x), Math.abs(y));
      this.level += (loud - this.level) * (loud > this.level ? 0.004 : 0.000012);
      const gain = 0.62 / Math.max(0.16, this.level);
      left[n] = Math.tanh(x * gain);
      right[n] = Math.tanh(y * gain);
    }
  }

  bang(i) {
    // lift off at speed and a little unburnt fuel goes off in the pipe
    if (this.load < 0.24 && this.rpm > 2600 && this.rand() < 0.1) this.puffs.push({ pipe: this.bangs[i][1], t: 0, hiss: 0, wait: Math.round((0.004 + 0.01 * this.rand()) * this.fs), quick: 1 / (0.0009 * this.fs), size: 0.5 + 0.6 * this.rand() });
    const [, pipe] = this.bangs[i];
    // at high speed the valve is open for less time, so the puff is sharper
    const width = Math.min(0.0034, 34 / (6 * Math.max(60, this.rpm)));
    const crowd = 1 / (1 + (this.bangs.length * this.rpm) / 26000);
    this.puffs.push({
      pipe, t: 0, hiss: 0,
      wait: Math.round(((0.42 + 0.05 * ((i * 5) % 4)) / 520) * this.fs), // each header its own length
      quick: 1 / (width * this.fs),
      size: (0.45 + 0.75 * this.load) * (0.94 + 0.12 * this.rand()) * crowd,
    });
  }
}

class Pipe {
  constructor(fs, metres) {
    const trip = Math.round((metres / 520) * fs); // hot gas carries sound faster than air
    this.out = new Float32Array(trip); this.back = new Float32Array(trip);
    this.at = 0;
    this.bounce = 0; this.valve = 0; this.last = 0; this.dc = 0;
    this.boom = new Peak(fs, 92, 2.2); this.box = new Peak(fs, 340, 0.9);
    this.soft = 0; this.softer = 0; this.fs = fs;
  }

  tick(push, load) {
    const { out, back } = this, i = this.at;
    const end = out[i], home = back[i];
    this.valve += (home - this.valve) * 0.35; // nearly closed at the engine
    this.bounce += (end - this.bounce) * 0.22; // open at the tail: low notes bounce back, high ones escape
    out[i] = push + this.valve * 0.62;
    back[i] = -this.bounce * 0.72;
    this.at = (i + 1) % out.length;
    const leaves = end + back[i];
    this.dc += (leaves - this.dc) * (150 / this.fs); // steady flow is silent
    const crack = leaves - this.last; // the sharp front is what cracks
    this.last = leaves;
    const flow = leaves - this.dc;
    const v = flow * 0.62 + crack * (1.8 + 2.2 * load) + this.boom.tick(flow) * 0.75 + this.box.tick(flow) * 0.9;
    const open = 0.12 + 0.2 * load; // the silencer swallows the top, less so when working hard
    this.soft += (v - this.soft) * open;
    this.softer += (this.soft - this.softer) * open;
    return Math.tanh(this.softer * 1.9);
  }
}

/** A resonance: rings at one pitch. */
class Peak {
  constructor(fs, hz, q) {
    const w = (2 * Math.PI * hz) / fs, al = Math.sin(w) / (2 * q), a0 = 1 + al;
    this.b0 = al / a0; this.a1 = (-2 * Math.cos(w)) / a0; this.a2 = (1 - al) / a0;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  tick(x) {
    const y = this.b0 * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

/** A courtyard: a few early echoes and a short tail. */
class Room {
  constructor(fs) {
    this.lines = [0.0297, 0.0371, 0.0411, 0.0437].map((s) => ({ d: new Float32Array(Math.round(s * fs)), i: 0, lp: 0 }));
    this.pre = new Float32Array(Math.round(0.019 * fs)); this.p = 0;
    this.o = [0, 0];
  }
  tick(x) {
    const late = this.pre[this.p]; this.pre[this.p] = x; this.p = (this.p + 1) % this.pre.length;
    const s = this.lines.map((l) => l.d[l.i]);
    const sum = (s[0] + s[1] + s[2] + s[3]) * 0.5;
    this.lines.forEach((l, k) => {
      l.lp += (s[k] - sum - l.lp) * 0.4;
      l.d[l.i] = late * 0.5 + l.lp * 0.68;
      l.i = (l.i + 1) % l.d.length;
    });
    this.o[0] = (s[0] - s[2]) * 0.2; this.o[1] = (s[1] - s[3]) * 0.2;
    return this.o;
  }
}
