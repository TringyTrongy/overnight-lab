// A page that holds the whole clip: one picture, one film, and the few lines that play them.
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
export function webPage({ w, h, count, index, film, loop, fps }) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>One still picture</title>
<style>html,body{height:100%;margin:0;background:#16302b;display:grid;place-items:center}canvas{width:min(96vw,${((96 * w) / h).toFixed(1)}vh);image-rendering:pixelated}</style>
<canvas id="c" width="${w}" height="${h}"></canvas>
<script>
// One picture (${w}x${h}, one byte per pixel) and 256 colours that change ${fps} times a second.
const get = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const picture = get("${b64(index)}");
const film = get("${b64(film)}");
const W = ${w}, H = ${h}, N = ${count}, FPS = ${fps}, LOOP = ${loop};
const g = c.getContext("2d"), im = g.createImageData(W, H), px = new Uint32Array(im.data.buffer), pal = new Uint8ClampedArray(1024), p32 = new Uint32Array(pal.buffer);
(function play(ms) {
  let t = (ms || 0) / 1000 * FPS; t = LOOP ? t % N : Math.abs(((t + N - 1) % (2 * N - 2)) - (N - 1));
  const a = Math.floor(t) % N, b = LOOP ? (a + 1) % N : Math.min(N - 1, a + 1), f = t - Math.floor(t);
  for (let i = 0; i < 256; i++) { for (let k = 0; k < 3; k++) { const x = film[(a * 256 + i) * 3 + k]; pal[i * 4 + k] = x + (film[(b * 256 + i) * 3 + k] - x) * f; } pal[i * 4 + 3] = 255; }
  for (let i = 0; i < px.length; i++) px[i] = p32[picture[i]];
  g.putImageData(im, 0, 0); requestAnimationFrame(play);
})();
</script>`;
}
