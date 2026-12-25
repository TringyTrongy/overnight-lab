// The flake lies on a knitted mitten. One full-screen shader draws the wool, the shadow and the ice.
const FS = `#version 300 es
precision highp float; uniform sampler2D ice; uniform vec2 res, mid, tilt; uniform float size, zoom, turn, time, lod; uniform vec3 yarn; out vec4 o;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
// one leg of a knit stitch: height and place along the yarn
vec2 leg(vec2 p, float s){ p.x*=s; p-=vec2(.25,0.); float a=.52; p=mat2(cos(a),-sin(a),sin(a),cos(a))*p; vec2 q=p/vec2(.235,.62); return vec2(1.-dot(q,q),atan(p.x*4.,.35)+p.y*9.); }
vec3 wool(vec2 p){ vec2 g=vec2(1.,.82); float top=-1., tw=0., row=0.; vec2 c=floor(p/g); for(int j=-1;j<=1;j++) for(int s=0;s<2;s++){ vec2 id=c+vec2(0.,float(j)); vec2 q=p-(id+.5)*g; vec2 l=leg(q,s==0?1.:-1.); float h=l.x-float(j)*.16; if(l.x>0.&&h>top){ top=h; tw=l.y*(s==0?1.:-1.); row=hash(id+float(s)*7.); } }
  float h=max(top,0.); float ply=.5+.5*sin(tw*2.6+p.x*2.); float fuzz=noise(p*34.)*.6+noise(p*vec2(80.,60.))*.4; vec3 col=yarn*(.42+.58*sqrt(h))*(.86+.2*ply)*(.82+.34*fuzz)*(.92+.16*row); return top<0.?yarn*.27:mix(yarn*.27,col,smoothstep(0.,.10,h)); }
vec2 at(vec2 f){ vec2 t=f*.5+.5; return texture(ice,t).rg; }
void main(){
  vec2 px=gl_FragCoord.xy, p=(px-mid)/size; vec3 base=wool(px/res.y*13.+3.); vec2 v=(px-.5*res)/res.y; base*=1.08-.55*dot(v,v);
  mat2 R=mat2(cos(turn),-sin(turn),sin(turn),cos(turn)); vec2 q=R*p*(1.+dot(p,tilt)*.10); vec2 f=q/zoom; vec3 col=base;
  // soft shadow on the wool, a little to the lower right
  vec2 s=R*(p+vec2(-.035,.05)-tilt*.03)/zoom; if(max(abs(s.x),abs(s.y))<1.1){ float sh=textureLod(ice,s*.5+.5,lod).g*.55+textureLod(ice,s*.5+.5,lod+1.6).g*.45; col*=1.-.74*smoothstep(0.,.85,sh); }
  if(max(abs(f.x),abs(f.y))<.995){ vec2 c=at(f); float k=smoothstep(.34,.64,c.g); if(k>0.){ float e=1.2/256.; vec2 gx=at(f+vec2(e,0.))-at(f-vec2(e,0.)), gy=at(f+vec2(0.,e))-at(f-vec2(0.,e)); float E=3.2/256.; vec2 wide=vec2(textureLod(ice,(f+vec2(E,0.))*.5+.5,1.6).g-textureLod(ice,(f-vec2(E,0.))*.5+.5,1.6).g,textureLod(ice,(f+vec2(0.,E))*.5+.5,1.6).g-textureLod(ice,(f-vec2(0.,E))*.5+.5,1.6).g);
      vec2 n=vec2(gx.r,gy.r)*1.5+wide*1.25; n=transpose(R)*n; vec3 N=normalize(vec3(-n,1.)); N=normalize(N+vec3(tilt*.35,0.)); vec3 back=wool(px/res.y*13.+3.+N.xy*1.5)*1.25+yarn*.10; float edge=clamp(length(n),0.,1.5);
      vec3 L1=normalize(vec3(-.55,.65,.52)), L2=normalize(vec3(.8,-.25,.5)), H=normalize(L1+vec3(0.,0.,1.)); float d1=max(dot(N,L1),0.), d2=max(dot(N,L2),0.), sp=pow(max(dot(N,H),0.),46.), thick=clamp(c.r*.42,0.,1.);
      vec3 frost=vec3(.84,.93,1.)*(.22+1.25*d1*d1)+vec3(1.,.84,.76)*.42*d2*d2; float body=.50+.26*thick+.30*smoothstep(.05,.7,edge); vec3 icec=mix(back,frost,body)+sp*vec3(1.)*.95+vec3(.9,.96,1.)*.42*smoothstep(.4,1.1,edge);
      col=mix(col,icec,k); } }
  col=col/(1.+.12*col); o=vec4(pow(clamp(col,0.,1.),vec3(1./1.12)),1.); }`;
export class View {
  constructor(canvas) {
    const g = this.g = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: false }); if (!g) throw Error('no WebGL 2'); this.c = canvas; const sh = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(x)); return x; }, p = this.p = g.createProgram(); g.attachShader(p, sh(g.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.; gl_Position=vec4(p,0.,1.); }')); g.attachShader(p, sh(g.FRAGMENT_SHADER, FS)); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p)); g.useProgram(p); g.bindVertexArray(g.createVertexArray());
    this.u = new Proxy({}, { get: (o, k) => o[k] ??= g.getUniformLocation(p, k) }); g.bindTexture(g.TEXTURE_2D, g.createTexture()); g.texStorage2D(g.TEXTURE_2D, 10, g.RG16F, 512, 512); for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v); this.zoom = 3; this.want = 3; this.yarn = [.62, .05, .07]; this.tilt = [0, 0]; this.turn = Math.PI / 6; this.room = { x: 0, y: 0, w: 1, h: 1 };
  }
  ice(p, radius) { const g = this.g; g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, 512, 512, g.RG, g.FLOAT, p); g.generateMipmap(g.TEXTURE_2D); this.radius = radius; this.want = 252 / Math.max(42, radius + 4); }
  size(scale) { const w = Math.round(innerWidth * scale), h = Math.round(innerHeight * scale); if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; } this.scale = scale; }
  draw(dt, w = this.c.width, h = this.c.height, room = this.room, scale = this.scale) { const { g, u } = this; this.zoom = Math.min(this.zoom + (this.want - this.zoom) * (1 - Math.exp(-dt * 2.4)), this.want * 1.03); g.viewport(0, 0, w, h); const S = Math.min(room.w, room.h * 1.0) * .5 * scale; g.uniform2f(u.res, w, h); g.uniform2f(u.mid, (room.x + room.w / 2) * scale, h - (room.y + room.h / 2) * scale); g.uniform1f(u.size, S); g.uniform1f(u.zoom, this.zoom); g.uniform1f(u.turn, this.turn); g.uniform2f(u.tilt, ...this.tilt); g.uniform3f(u.yarn, ...this.yarn); g.uniform1f(u.lod, Math.max(1.5, 4.6 - Math.log2(this.zoom + .4))); g.drawArrays(g.TRIANGLES, 0, 3); }
  // a square picture to keep, with the name under the flake
  async card(name, px = 1600) { const { c } = this, W = c.width, H = c.height, z = this.zoom; c.width = c.height = px; this.zoom = this.want; this.draw(0, px, px, { x: px * .12, y: px * .05, w: px * .76, h: px * .76 }, 1); const o = document.createElement('canvas'); o.width = o.height = px; const k = o.getContext('2d'); k.drawImage(c, 0, 0); c.width = W; c.height = H; this.zoom = z; await document.fonts.load('600 80px Bodoni'); let f = px * .1; k.fillStyle = '#fff4e6'; k.textAlign = 'center'; do { k.font = `600 ${f}px Bodoni, serif`; f *= .94; } while (k.measureText(name).width > px * .84); k.shadowColor = 'rgb(0 0 0 / .5)'; k.shadowBlur = px * .012; k.fillText(name, px / 2, px * .925); return new Promise(ok => o.toBlob(ok, 'image/png')); }
}
