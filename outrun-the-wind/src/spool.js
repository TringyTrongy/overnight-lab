// A reel of thread on a table. Pull the thread from under the axle, and the reel outruns your hand.
const FLAME = '#ff4a1c', SUN = '#ffd02e', INK = '#0c1440';

export function spool(canvas) {
  const c = canvas.getContext('2d'), G = 0.62; // the axle's size next to the rim's
  let W = 0, H = 0, R = 0, table = 0, x = 0, hand = 0, aim = 0, turn = 0, held = false, idle = 0, was = 0, wind = 0, touched = false, rest = 0;
  const start = () => R * 1.3, lead = () => R * 0.2 + G * (W - start() - R * 1.3), free = () => W - 34;
  function size() {
    const d = Math.min(2, devicePixelRatio || 1), box = canvas.getBoundingClientRect(); if (!box.width) return;
    W = box.width; H = box.height; canvas.width = W * d; canvas.height = H * d; c.setTransform(d, 0, 0, d, 0, 0);
    R = Math.min((H - 50) * 0.42, W * 0.15); table = H - 38; reset();
  }
  const reset = () => { x = start(); hand = aim = x + lead(); turn = 0; wind = 0; };

  /** The rim rolls on the table and the thread leaves under the axle, so the reel goes 1 / (1 - G) times as far as the hand. */
  function pull(to) {
    // the hand can't pass the point where all the thread is wound up
    const d = Math.max(0, Math.min(to - hand, ((hand - x - R * 0.2) * (1 - G)) / G)), go = d / (1 - G);
    hand += d; x += go; turn += go / R; wind += go - d;
  }

  function draw(now) {
    c.clearRect(0, 0, W, H);
    c.fillStyle = INK; c.fillRect(0, table, W, 3);
    const y = table - R, low = y + R * G;
    // where both started, and how far each has come
    c.font = '600 15px Anybody'; c.textBaseline = 'top';
    const from = start(), h0 = from + lead();
    const bar = (a, b, row, color) => { if (b - a < 2) return; c.fillStyle = color; c.beginPath(); c.roundRect(a, table + 9 + row * 12, b - a, 8, 4); c.fill(); };
    bar(from, x, 0, FLAME); bar(h0, hand, 1, '#2b50e6');
    // thread
    c.strokeStyle = '#2b50e6'; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, low); c.lineTo(hand, low); c.stroke();
    // reel
    c.fillStyle = FLAME; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x, y, R * 0.86, 0, 7); c.fill();
    c.strokeStyle = FLAME; c.lineWidth = R * 0.1; for (let k = 0; k < 3; k++) { const a = turn + (k * Math.PI) / 3; c.beginPath(); c.moveTo(x - Math.cos(a) * R * 0.9, y - Math.sin(a) * R * 0.9); c.lineTo(x + Math.cos(a) * R * 0.9, y + Math.sin(a) * R * 0.9); c.stroke(); }
    c.fillStyle = '#2b50e6'; c.beginPath(); c.arc(x, y, R * G, 0, 7); c.fill();
    c.strokeStyle = '#7f9bf5'; c.lineWidth = 2; for (let k = 1; k < 4; k++) { c.beginPath(); c.arc(x, y, R * G * (k / 4), turn + k, turn + k + 4.4); c.stroke(); }
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x + Math.cos(turn) * R * G * 0.72, y + Math.sin(turn) * R * G * 0.72, 4, 0, 7); c.fill();
    // the knob you pull
    const beat = held ? 0 : 3 * Math.sin(now / 260);
    c.fillStyle = SUN; c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.arc(hand, low, 21 + beat, 0, 7); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(hand - 6, low); c.lineTo(hand + 7, low); c.moveTo(hand + 2, low - 5); c.lineTo(hand + 7, low); c.lineTo(hand + 2, low + 5); c.stroke();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - was) / 1000); was = now;
    if (!held && !touched) { // shows itself until someone takes over
      idle += dt; if (idle > 1 && idle < 4) aim += dt * R * 0.62; if (idle > 6) { idle = 0; reset(); }
    }
    if (!held && touched) { rest += dt; if (rest > 2.5) { rest = 0; touched = false; idle = 0; reset(); } }
    if (aim > hand) pull(hand + (aim - hand) * (1 - Math.exp(-dt * 14)));
    draw(now); requestAnimationFrame(frame);
  }
  const at = (e) => e.clientX - canvas.getBoundingClientRect().left;
  let grip = 0;
  canvas.addEventListener('pointerdown', (e) => { if (Math.abs(at(e) - hand) > 60) return; if (!touched) { reset(); } held = touched = true; rest = 0; grip = at(e) - hand; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (held) aim = Math.min(free(), Math.max(aim, at(e) - grip)); });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { held = false; aim = hand; });
  new ResizeObserver(size).observe(canvas); size(); requestAnimationFrame(frame);
}
