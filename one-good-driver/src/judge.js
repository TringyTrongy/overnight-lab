// Decides when the jam has gone, and when it's back.
export class Judge {
  constructor() {
    this.average = 6.5; // everyone's speed, smoothed
    this.calm = false;
    this.since = 0; // since this driver took over
    this.took = 0;
    this.quiet = 0;
  }

  begin() {
    this.since = 0;
    this.quiet = 0;
    this.calm = false;
  }

  watch(ring, dt) {
    this.since += dt;
    this.average += ((ring.mean() - this.average) * dt) / 8;
    const spread = ring.spread(), slowest = Math.min(...ring.v);
    if (spread < 1.1 && slowest > 3.6) this.quiet += dt;
    else if (!this.calm || spread > 2.2) this.quiet = 0;
    if (!this.calm && this.quiet > 8) { this.calm = true; this.took = this.since; }
    if (this.calm && this.quiet === 0) this.calm = false;
  }
}
