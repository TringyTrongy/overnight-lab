// The painter. It paints and compiles a scene once, then does nothing but answer
// one question: what are the 256 colours right now?
import { compile, shade } from './picture.js';
import { makeEnv } from './light.js';
import { describe } from './numbers.js';
import { scenes } from './scenes/index.js';

let art = null, mood = null;
onmessage = ({ data: m }) => {
  if (m.type === 'paint') {
    const t = performance.now(), sc = scenes[m.scene];
    mood = sc.mood;
    art = compile(sc.paint(m.w, m.h, m.seed), 256, mood);
    const info = describe(art.entries, shade, makeEnv, mood);
    const index = art.index.slice();
    postMessage({ type: 'painted', id: m.id, w: art.w, h: art.h, index, info, ideas: art.painted, ms: performance.now() - t }, [index.buffer]);
  } else if (m.type === 'shade' && art) {
    const pal = m.buf ? new Uint8ClampedArray(m.buf) : new Uint8ClampedArray(1024);
    shade(art.entries, makeEnv({ ...m.env, mood }), pal);
    postMessage({ type: 'shaded', id: m.id, pal }, [pal.buffer]);
  }
};
