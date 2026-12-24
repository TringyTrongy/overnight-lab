// A gorge in the monsoon, and whatever is growing across it.
import { NX, NY, DECK, cliffs } from './grow.js';
import { corners, outlines } from './trace.js';

const C = { sky: ['#d7ecd3', '#a9d6b8'], far: ['#8cc4a0', '#5fa583', '#3a8168'], rock: '#123c36', rock2: '#1c5349', moss: '#5fae3f', water: '#1aa39b', foam: '#d9fff2', bark: ['#d58a45', '#9c5226'], side: '#4a2212', edge: '#2d1409', leaf: ['#b9e34b', '#86c93a', '#5fae3f'] };
const rnd = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export function scene(canvas, behind, before) {
  const c = canvas.getContext('2d'); let W = 1, H = 1, D = 1, cell = 8, ox = 0, oy = 0, back = null, front = null, wide = 0, deckAt = 0, tall = 0;
  const haze = document.createElement('canvas'), hz = (haze.width = NX, haze.height = NY, haze.getContext('2d')), dust = hz.createImageData(NX, NY);
  const X = (x) => ox + x * cell, Y = (y) => oy + y * cell;

  function paintBack(rock, deck) { // everything that stays put
    back = behind; back.width = W * D; back.height = H * D; const g = back.getContext('2d'); g.scale(D, D); const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, C.sky[0]); sky.addColorStop(1, C.sky[1]); g.fillStyle = sky; g.fillRect(0, 0, W, H);
    C.far.forEach((color, k) => { const base = Y(deck) + (k - 1.5) * cell * 9, size = cell * (15 - k * 2); g.fillStyle = color; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W + 8; x += 5) { const u = x / size / 6 + k * 7.3; let y = base - size * (0.9 * Math.sin(u * 1.3) + 0.45 * Math.sin(u * 3.1 + 1)); y -= Math.abs(Math.sin(x / (cell * (1.5 - k * 0.2)) + Math.sin(x * 0.05) * 2)) * cell * (0.55 + k * 0.22); g.lineTo(x, y); } g.lineTo(W, H); g.fill(); const mist = g.createLinearGradient(0, base - size, 0, base + size * 3); mist.addColorStop(0, 'rgba(215,240,220,0)'); mist.addColorStop(1, 'rgba(215,240,220,.5)'); g.fillStyle = mist; g.fillRect(0, base - size, W, H); });
    // a waterfall a long way off
    const fx = X(NX * 0.63), fy = Y(deck) - cell * 9; g.fillStyle = 'rgba(240,255,250,.85)'; g.beginPath(); g.moveTo(fx - cell * 0.9, fy); g.lineTo(fx + cell * 0.9, fy + cell * 0.3); g.lineTo(fx + cell * 1.6, H); g.lineTo(fx - cell * 1.7, H); g.fill();
    // the river
    const wy = Y(NY - 5); const wg = g.createLinearGradient(0, wy, 0, H); wg.addColorStop(0, '#5fd0bd'); wg.addColorStop(0.35, C.water); wg.addColorStop(1, '#0a5d62'); g.fillStyle = wg; g.fillRect(0, wy, W, H - wy);
    // the cliffs, with ledges and ferns, stand in front of everything that grows
    front = before; front.width = W * D; front.height = H * D; const h = front.getContext('2d'); h.scale(D, D);
    for (const side of [0, 1]) { const e = side ? rock.right : rock.left, out = side ? W + 60 : -60, dir = side ? -1 : 1; h.beginPath(); h.moveTo(out, Y(-30)); h.lineTo(X(e[0]) - dir * 30 * cell * 0.9, Y(-30)); for (let j = 0; j <= NY; j++) h.lineTo(X(e[j]) + dir * (rnd(j + side * 90) - 0.5) * cell * 0.7, Y(j)); h.lineTo(X(e[NY]) - dir * cell * 4, Y(NY + 260)); h.lineTo(out, Y(NY + 260)); h.closePath(); const rg = h.createLinearGradient(X(e[deck]) - dir * cell * 14, 0, X(e[deck]) + dir * cell * 5, 0); rg.addColorStop(0, '#0b2a28'); rg.addColorStop(1, C.rock2); h.fillStyle = rg; h.fill(); h.save(); h.clip();
      h.strokeStyle = 'rgba(8,30,28,.55)'; h.lineWidth = cell * 0.28; for (let k = 0; k < 26; k++) { const y = Y(deck + 3 + k * 2.4 + rnd(k + side) * 2), x = X(e[Math.min(NY, deck + 3 + Math.round(k * 2.4))]) - dir * rnd(k * 3 + side) * cell * 9; h.beginPath(); h.moveTo(x, y); h.lineTo(x - dir * cell * (3 + rnd(k) * 8), y + cell * (rnd(k * 5) - 0.3) * 1.6); h.stroke(); } h.restore();
    }
    for (const side of [0, 1]) { const e = side ? rock.right : rock.left, dir = side ? -1 : 1;
      for (let j = 0; j < NY; j++) for (let k = 0; k < 2; k++) { const r = rnd(j * 7 + k * 3 + side * 50); if (j > deck - 6 && j < deck + 1) continue; if (r > (j < deck ? 0.95 : 0.5)) continue; const x = X(e[j]) - dir * cell * rnd(j + k) * 1.5, y = Y(j); h.fillStyle = C.leaf[Math.floor(rnd(j * 3 + k) * 3)]; for (let q = -2; q <= 2; q++) { h.save(); h.translate(x, y); h.rotate((dir > 0 ? 0 : Math.PI) + q * 0.42 * dir + 0.35 * dir); h.beginPath(); h.ellipse(cell * 0.95, 0, cell * 1.05, cell * 0.24, 0, 0, 7); h.fill(); h.restore(); } } }
  }

  return {
    size(w, h, dpr, area) { W = w; H = h; D = dpr; canvas.width = w * dpr; canvas.height = h * dpr; wide = area.wide; cell = Math.min(W / (wide + (W > 700 ? 34 : 9)), (area.bottom - area.top) / (area.up + area.down)); ox = area.x - (NX / 2) * cell; deckAt = area.deck; oy = area.top + area.up * cell - deckAt * cell + Math.max(0, (area.bottom - area.top - (area.up + area.down) * cell) * 0.4); back = null; },
    toCell: (px, py) => [(px - ox) / cell, (py - oy) / cell], get cell() { return cell; },
    // x: wood in each cell. sag: how far each grid corner moves, already scaled for show
    draw({ x, kind, deck, gap, sag, walkers, t, scars, tug, chips }) {
      const rock = cliffs(deck, gap); if (!back) paintBack(rock, deck); c.setTransform(D, 0, 0, D, 0, 0); c.clearRect(0, 0, W, H);
      // moving water and mist
      c.fillStyle = 'rgba(217,255,242,.55)'; for (let k = 0; k < 34; k++) { const y = Y(NY - 5) + rnd(k) * (H - Y(NY - 5)), w = cell * (2 + rnd(k * 3) * 6), px = ((rnd(k * 7) * W * 1.3 + t * cell * (1.5 + rnd(k) * 2)) % (W * 1.3)) - W * 0.15; c.fillRect(px, y, w, Math.max(1.5, cell * 0.16)); }
      for (let k = 0; k < 4; k++) { const px = ((rnd(k + 9) * W * 1.6 + t * cell * (0.5 + k * 0.15)) % (W * 1.8)) - W * 0.4, py = Y(deck + 14 + k * 8), r = cell * 26, g = c.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(226,246,230,.4)'); g.addColorStop(1, 'rgba(226,246,230,0)'); c.fillStyle = g; c.save(); c.translate(0, py * 0.72); c.scale(1, 0.28); c.fillRect(px - r, py - r, r * 2, r * 2); c.restore(); }
      const m = 2 * (NY + 1), move = (px, py) => { const i = Math.max(0, Math.min(NX - 1, Math.floor(px))), j = Math.max(0, Math.min(NY - 1, Math.floor(py))), u = Math.max(0, Math.min(1, px - i)), v = Math.max(0, Math.min(1, py - j)), a = i * m + 2 * j, k = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], s = (d) => k[0] * sag[a + d] + k[1] * sag[a + m + d] + k[2] * sag[a + 2 + d] + k[3] * sag[a + m + 2 + d]; return [X(px + s(0)), Y(py + s(1))]; };
      const loops = outlines(corners(x, kind, deck)), path = new Path2D(); for (const l of loops) { l.forEach((p, i) => { const q = move(p[0], p[1]); if (i) path.lineTo(q[0], q[1]); else path.moveTo(q[0], q[1]); }); path.closePath(); }
      // wood that hasn't made up its mind yet hangs in the air as a haze
      let any = 0; for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { const v = kind[i * NY + j] ? 0 : x[i * NY + j], k = 4 * (j * NX + i), a = v < 0.03 ? 0 : Math.min(150, v * 480); any += a; dust.data[k] = 122; dust.data[k + 1] = 66; dust.data[k + 2] = 30; dust.data[k + 3] = a; }
      if (any > 400) { hz.putImageData(dust, 0, 0); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(haze, X(0), Y(0), NX * cell, NY * cell); }
      // the far side first, then slices towards us, then the front
      const deep = cell * 2.1, n = cell < 6 ? 4 : 6; for (let k = n; k >= 1; k--) { c.save(); c.translate((deep * k) / n, (-deep * 0.62 * k) / n); c.fillStyle = k === n ? '#6b3518' : C.side; c.fill(path, 'evenodd'); c.restore(); }
      // people walk between the two edges of the path
      const e = (NX - gap) / 2; for (const w of walkers) if (w.x > e - 3 && w.x < NX - e + 3) person(w, move, deck, t, deep);
      const bg = c.createLinearGradient(0, Y(deck - 4), 0, Y(NY - 6)); bg.addColorStop(0, C.bark[0]); bg.addColorStop(1, C.bark[1]); c.fillStyle = bg; c.fill(path, 'evenodd');
      grain(tug, x, kind, move);
      c.strokeStyle = C.edge; c.lineWidth = Math.max(1.2, cell * 0.2); c.lineJoin = 'round'; c.stroke(path);
      leaves(loops, move, t); c.restore();
      for (const p of chips) { c.save(); c.translate(X(p.x), Y(p.y)); c.rotate(p.turn); c.fillStyle = p.leaf ? C.leaf[p.leaf - 1] : p.id % 2 ? C.bark[0] : C.bark[1]; c.beginPath(); if (p.leaf) c.ellipse(0, 0, cell * 0.8, cell * 0.36, 0, 0, 7); else c.roundRect(-cell * p.r, -cell * p.r * 0.5, cell * 2 * p.r, cell * p.r, cell * 0.2); c.fill(); c.restore(); }
      c.strokeStyle = 'rgba(240,255,250,.32)'; c.lineWidth = 1; c.beginPath(); for (let k = 0; k < 70; k++) { const f = 1 + rnd(k) * 0.6, y = ((rnd(k * 3) + t * 0.9 * f) % 1) * (H + 80) - 40, px = ((rnd(k * 5) * W * 1.2 + (H - y) * 0.12) % (W * 1.2)) - W * 0.1; c.moveTo(px, y); c.lineTo(px - 3.4, y + 26 * f); } c.stroke();
      for (const s of scars) { c.strokeStyle = `rgba(255,255,255,${s.a})`; c.lineWidth = cell * 0.5 * s.a + 1; c.lineCap = 'round'; c.beginPath(); s.p.forEach(([a, b], i) => (i ? c.lineTo(X(a), Y(b)) : c.moveTo(X(a), Y(b)))); c.stroke(); }
    },
  };

  function grain(tug, x, kind, move) { // bark runs the way the wood is being pulled or squeezed
    if (!tug) return; c.lineCap = 'round'; c.lineWidth = Math.max(1, cell * 0.16);
    for (const [color, sign] of [['rgba(255,214,140,.75)', 1], ['rgba(74,30,12,.6)', -1]]) { c.strokeStyle = color; c.beginPath(); for (const g of tug) { if (g.s !== sign) continue; const a = move(g.x - g.dx, g.y - g.dy), b = move(g.x + g.dx, g.y + g.dy); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
  }
  function leaves(loops, move, t) { let k = 0; for (const l of loops) for (let i = 0; i < l.length; i += 3) { const [px, py] = l[i], id = Math.round(px * 1.4) * 131 + Math.round(py * 1.4), r = rnd(id); k++; if (r > 0.2) continue; const n = l[(i + 2) % l.length], nx = n[1] - py, ny = -(n[0] - px), d = Math.hypot(nx, ny) || 1, q = move(px, py), a = Math.atan2(ny / d, nx / d) + Math.sin(t * 1.3 + id) * 0.14, s = cell * (0.75 + r * 3); c.fillStyle = C.leaf[id % 3 < 0 ? 0 : id % 3]; for (const o of [-0.5, 0.45]) { c.save(); c.translate(q[0], q[1]); c.rotate(a + o); c.beginPath(); c.ellipse(s * 0.8, 0, s * 0.8, s * 0.36, 0, 0, 7); c.fill(); c.restore(); } } }
  function person(w, move, deck, t, deep) {
    const q = move(w.x, deck), q2 = move(w.x + 1, deck), a = Math.atan2(q2[1] - q[1], q2[0] - q[0]), s = cell * 1.25 * w.size, swing = Math.sin(t * 7 * w.pace + w.id) * 0.45; c.save(); c.translate(q[0] + deep * 0.5, q[1] - deep * 0.31); c.rotate(a * 0.6); c.scale(w.way, 1);
    c.strokeStyle = '#1b2a2a'; c.lineCap = 'round'; c.lineWidth = s * 0.3;
    if (w.kind === 'goat') { c.fillStyle = '#f7f1e2'; for (const [lx, p] of [[-0.8, 1], [-0.5, -1], [0.5, 1], [0.8, -1]]) { c.strokeStyle = '#d9cdb4'; c.lineWidth = s * 0.2; c.beginPath(); c.moveTo(lx * s, -s * 0.9); c.lineTo((lx + swing * p * 0.6) * s, 0); c.stroke(); } c.beginPath(); c.ellipse(0, -s * 1.25, s * 1.15, s * 0.55, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(s * 1.35, -s * 1.85, s * 0.5, s * 0.33, 0.5, 0, 7); c.fill(); c.strokeStyle = '#4b3a28'; c.beginPath(); c.moveTo(s * 1.2, -s * 2.1); c.lineTo(s * 0.95, -s * 2.6); c.stroke(); c.restore(); return; }
    c.beginPath(); c.moveTo(0, -s * 1.5); c.lineTo(swing * s * 1.2, 0); c.moveTo(0, -s * 1.5); c.lineTo(-swing * s * 1.2, 0); c.stroke(); c.fillStyle = w.shirt; c.beginPath(); c.roundRect(-s * 0.48, -s * 3, s * 0.96, s * 1.7, s * 0.4); c.fill();
    c.fillStyle = '#6b3f24'; c.beginPath(); c.arc(s * 0.08, -s * 3.45, s * 0.46, 0, 7); c.fill();
    if (w.kind === 'knup') { c.fillStyle = '#c99a4b'; c.strokeStyle = '#7d5722'; c.lineWidth = s * 0.14; c.beginPath(); c.moveTo(s * 0.85, -s * 3.75); c.quadraticCurveTo(s * 0.1, -s * 4.6, -s * 0.85, -s * 3.4); c.quadraticCurveTo(-s * 1.35, -s * 2, -s * 0.8, -s * 0.9); c.quadraticCurveTo(-s * 0.45, -s * 2.6, s * 0.85, -s * 3.75); c.fill(); c.stroke(); }
    else { c.strokeStyle = '#1b2a2a'; c.lineWidth = s * 0.12; c.beginPath(); c.moveTo(s * 0.45, -s * 2.2); c.lineTo(s * 0.45, -s * 4.9); c.stroke(); c.fillStyle = w.brolly; c.beginPath(); c.moveTo(-s * 1.1, -s * 4.3); c.quadraticCurveTo(s * 0.45, -s * 6.6, s * 2, -s * 4.3); for (let k = 0; k < 4; k++) { const e = s * (2 - (k + 1) * 0.775); c.quadraticCurveTo(e + s * 0.39, -s * 4.65, e, -s * 4.3); } c.fill(); }
    c.restore();
  }
}
