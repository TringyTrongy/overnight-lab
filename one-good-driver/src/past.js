// The past, drawn as rings: angle is where on the road, distance outwards is
// how long ago, and colour is how fast the cars there were going.
import { ROAD, CARS, LENGTH, YOU } from './ring.js';

export const BINS = 1040; // around the road
export const ROWS = 1024; // through time
export const EVERY = 0.25; // seconds of road time in a row

/** Page yellow where traffic flows, red and then maroon where it crawls. */
export const RAMP = [[0, 84, 12, 28], [0.12, 160, 22, 28], [0.25, 212, 45, 28], [0.38, 236, 112, 28], [0.52, 246, 178, 27], [1, 252, 198, 52]];
const TINT = 10; // m/s at the end of the ramp

export class Past {
  constructor() {
    this.speed = new Uint8Array(BINS * ROWS).fill(170); // 0 to 255
    this.trace = new Uint8Array(BINS * ROWS); // 0 road, 90 a car, 255 you
    this.row = 0; // newest
    this.owed = 0;
  }

  /** Note down where everyone is. Call after every step. */
  record(ring, dt) {
    this.owed += dt;
    if (this.owed < EVERY) return false;
    this.owed -= EVERY;
    this.row = (this.row + 1) % ROWS;
    const { x, v } = ring, at = this.row * BINS, per = BINS / ROAD;
    for (let i = 0; i < CARS; i++) {
      const j = (i + 1) % CARS;
      const from = x[i] * per, span = ((((x[j] - x[i]) % ROAD) + ROAD) % ROAD) * per;
      const car = LENGTH * per;
      for (let k = 0; k <= span; k++) {
        const b = at + ((((Math.floor(from) + k) % BINS) + BINS) % BINS);
        this.speed[b] = Math.min(255, ((v[i] + (v[j] - v[i]) * (k / span)) / TINT) * 255);
        // x is the front bumper, so the car lies behind it, at the far end of this span
        this.trace[b] = k >= span - car ? (j === YOU ? 255 : 90) : 0;
      }
    }
    return true;
  }
}

function colour(t) {
  for (let i = 1; i < RAMP.length; i++) if (t <= RAMP[i][0]) {
    const a = RAMP[i - 1], b = RAMP[i], f = (t - a[0]) / (b[0] - a[0]);
    return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * f);
  }
  return RAMP.at(-1).slice(1);
}

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D speed, trace, ramp;
uniform vec2 centre; uniform float inner, outer, scale, newest, height;
uniform vec3 page;
out vec4 o;
void main() {
  vec2 d = vec2(gl_FragCoord.x, height - gl_FragCoord.y) - centre;
  float r = length(d);
  float a = atan(d.x, -d.y) / 6.2831853;           // clockwise from the top
  float ago = (r - inner) / scale;                  // in rows
  vec2 uv = vec2(a, (newest - max(ago, 0.) + .5) / ${ROWS}.);
  float s = texture(speed, uv).r;
  float t = texture(trace, uv).r;
  vec3 c = texture(ramp, vec2(s, .5)).rgb;
  float car = smoothstep(.1, .3, t);
  c *= 1. - .13 * car;
  c = mix(c, vec3(1., .985, .94), smoothstep(.45, .8, t));
  float fade = smoothstep(outer * .7, outer, r);
  fade = max(fade, smoothstep(${ROWS}. - 60., ${ROWS}. - 8., ago));
  o = vec4(mix(c, page, fade), 1.);
}`;

/** Draws the past with the graphics card, or in plain JavaScript without one. */
export function painter(canvas, past, page = [246, 178, 27]) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  return gl ? card(gl, canvas, past, page) : plain(canvas, past, page);
}

function card(gl, canvas, past, page) {
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const texture = (unit, w, h, format, inside, data, wrap) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, inside, w, h, 0, format, gl.UNSIGNED_BYTE, data);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
    for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, wrap);
  };
  texture(0, BINS, ROWS, gl.RED, gl.R8, past.speed, gl.REPEAT);
  texture(1, BINS, ROWS, gl.RED, gl.R8, past.trace, gl.REPEAT);
  const ramp = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) ramp.set([...colour(i / 255), 255], i * 4);
  texture(2, 256, 1, gl.RGBA, gl.RGBA, ramp, gl.CLAMP_TO_EDGE);
  const at = (n) => gl.getUniformLocation(prog, n);
  gl.uniform1i(at('speed'), 0); gl.uniform1i(at('trace'), 1); gl.uniform1i(at('ramp'), 2);
  gl.uniform3f(at('page'), ...page.map((v) => v / 255));
  const u = Object.fromEntries(['centre', 'inner', 'outer', 'scale', 'newest', 'height'].map((n) => [n, at(n)]));
  let sent = past.row, all = true;
  const send = (row) => {
    gl.activeTexture(gl.TEXTURE0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, BINS, 1, gl.RED, gl.UNSIGNED_BYTE, past.speed, row * BINS);
    gl.activeTexture(gl.TEXTURE1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, BINS, 1, gl.RED, gl.UNSIGNED_BYTE, past.trace, row * BINS);
  };
  return (view) => {
    if (all) { for (let i = 0; i < ROWS; i++) send(i); all = false; sent = past.row; }
    while (sent !== past.row) { sent = (sent + 1) % ROWS; send(sent); }
    const k = view.dpr;
    const W = Math.round(view.w * k), H = Math.round(view.h * k);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.viewport(0, 0, W, H);
    gl.uniform2f(u.centre, view.x * k, view.y * k);
    gl.uniform1f(u.inner, view.inner * k); gl.uniform1f(u.outer, view.outer * k); gl.uniform1f(u.scale, view.scale * k);
    gl.uniform1f(u.newest, past.row + past.owed / EVERY - 1); gl.uniform1f(u.height, H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

function plain(canvas, past, page) {
  const c = canvas.getContext('2d');
  const pack = ([r, g, b]) => (255 << 24) | (b << 16) | (g << 8) | r;
  const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
  const FADES = 16;
  const paint = new Int32Array(FADES * 3 * 256); // fade, then trace, then speed
  for (let f = 0; f < FADES; f++) for (let t = 0; t < 3; t++) for (let s = 0; s < 256; s++) {
    let q = colour(s / 255);
    if (t === 1) q = q.map((v) => v * 0.87);
    if (t === 2) q = [255, 251, 240];
    paint[f * 768 + t * 256 + s] = pack(mix(q, page, f / (FADES - 1)));
  }
  let key = '', image, where, ago, veil;
  return (view) => {
    const k = Math.min(1, Math.sqrt(420000 / (view.w * view.h)));
    const W = Math.round(view.w * k), H = Math.round(view.h * k);
    const now = [W, H, view.x, view.y, view.inner, view.outer, view.scale].join();
    if (now !== key) { // where each pixel looks only changes with the window
      key = now;
      canvas.width = W; canvas.height = H;
      image = c.createImageData(W, H);
      where = new Uint16Array(W * H); ago = new Float32Array(W * H); veil = new Uint16Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const dx = (x + 0.5) / k - view.x, dy = (y + 0.5) / k - view.y, r = Math.hypot(dx, dy), i = x + y * W;
        const a = Math.atan2(dx, -dy) / (2 * Math.PI);
        where[i] = Math.floor((a - Math.floor(a)) * BINS) % BINS;
        ago[i] = Math.min(ROWS - 3, Math.max(0, (r - view.inner) / view.scale));
        const f = Math.min(1, Math.max(0, (r / view.outer - 0.7) / 0.3));
        veil[i] = Math.round(f * f * (3 - 2 * f) * (FADES - 1)) * 768;
      }
    }
    const out = new Int32Array(image.data.buffer), newest = past.row + past.owed / EVERY - 1 + ROWS * 2;
    const { speed, trace } = past;
    for (let i = 0; i < out.length; i++) {
      const t = newest - ago[i], n = Math.floor(t), f = t - n;
      const p = (n % ROWS) * BINS + where[i], q = ((n + 1) % ROWS) * BINS + where[i];
      const s = (speed[p] * (1 - f) + speed[q] * f) | 0, m = f < 0.5 ? trace[p] : trace[q];
      out[i] = paint[veil[i] + (m > 200 ? 512 : m > 40 ? 256 : 0) + s];
    }
    c.putImageData(image, 0, 0);
  };
}
