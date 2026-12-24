import { squeeze } from './squeeze.js';
import { SAMPLES } from './samples.js';
onmessage = ({ data: m }) => {
  if (m.type === 'sample') { const frames = SAMPLES[m.name](m.w, m.h, m.count); postMessage({ type: 'original', id: m.id, frames }, [frames.buffer]); return; }
  const it = squeeze(m.frames, m.w, m.h, m.count); let r, last = 0;
  while (!(r = it.next()).done) { const now = performance.now(); if (now - last > 60) { last = now; postMessage({ type: 'progress', id: m.id, ...r.value }); } }
  postMessage({ type: 'done', id: m.id, index: r.value.index, film: r.value.film, frames: m.frames }, [r.value.index.buffer, r.value.film.buffer, m.frames.buffer]);
};
