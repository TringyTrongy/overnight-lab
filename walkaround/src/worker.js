import { sculpt } from './dust.js';
onmessage = e => { const { id, masks } = e.data, r = sculpt(masks, 7); postMessage({ id, ...r }, [r.points.buffer]); };
