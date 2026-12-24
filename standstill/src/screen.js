// Puts an indexed picture on a canvas. The picture is uploaded once, as 8-bit
// numbers. After that only a 256x1 strip of colours is ever sent again.
export function makeScreen(canvas) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  const stats = { pictures: 0, colours: 0 };
  if (!gl) return fallback(canvas, stats);
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0,1);}'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D pic,pal;void main(){float i=texture2D(pic,v).r;gl_FragColor=texture2D(pal,vec2((i*255.+.5)/256.,.5));}'));
  gl.linkProgram(p); gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'a'), 2, gl.FLOAT, false, 0, 0);
  const tex = (unit) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  tex(0); tex(1);
  gl.uniform1i(gl.getUniformLocation(p, 'pic'), 0); gl.uniform1i(gl.getUniformLocation(p, 'pal'), 1);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  return {
    stats,
    setPicture(w, h, index) {
      canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, index);
      stats.pictures++; stats.colours = 0;
    },
    setPalette(pal) {
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pal.buffer, pal.byteOffset, 1024));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      stats.colours += 256;
    },
  };
}

function fallback(canvas, stats) {
  const c = canvas.getContext('2d'); let img, idx, out;
  return {
    stats,
    setPicture(w, h, index) { canvas.width = w; canvas.height = h; idx = index; img = c.createImageData(w, h); out = new Uint32Array(img.data.buffer); stats.pictures++; stats.colours = 0; },
    setPalette(pal) { const p = new Uint32Array(pal.buffer.slice(pal.byteOffset, pal.byteOffset + 1024)); for (let i = 0; i < idx.length; i++) out[i] = p[idx[i]]; c.putImageData(img, 0, 0); stats.colours += 256; },
  };
}
