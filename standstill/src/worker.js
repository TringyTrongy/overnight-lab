// The painter. It paints and compiles a scene once, then does nothing but answer
// one question: what are the 256 colours right now?
import { compile, shade } from './picture.js';
import { makeEnv } from './light.js';
import { scenes } from './scenes/index.js';

let art = null, mood = null;
onmessage = ({ data: m }) => {
  if (m.type === 'paint') {
    const t = performance.now(), sc = scenes[m.scene];
    mood = sc.mood;
    art = compile(sc.paint(m.w, m.h, m.seed), 256, mood);
    // a rough brightness for each colour, so "Paint by numbers" keeps the shapes readable
    const day = shade(art.entries, makeEnv({ hour: 9, mood, time: 2 }), new Uint8ClampedArray(1024)), eve = shade(art.entries, makeEnv({ hour: 18, mood, time: 2 }), new Uint8ClampedArray(1024));
    const lum = (p, i) => (p[i * 4] * 0.3 + p[i * 4 + 1] * 0.59 + p[i * 4 + 2] * 0.11) / 255;
    const info = art.entries.map((e, i) => ({ group: e.group, count: e.count, light: (lum(day, i) + lum(eve, i)) / 2 }));
    const index = art.index.slice();
    postMessage({ type: 'painted', id: m.id, w: art.w, h: art.h, index, info, ideas: art.painted, ms: performance.now() - t }, [index.buffer]);
  } else if (m.type === 'shade' && art) {
    const pal = m.buf ? new Uint8ClampedArray(m.buf) : new Uint8ClampedArray(1024);
    shade(art.entries, makeEnv({ ...m.env, mood }), pal);
    postMessage({ type: 'shaded', id: m.id, pal }, [pal.buffer]);
  }
};
