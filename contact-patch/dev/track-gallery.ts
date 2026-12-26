// Every circuit from above, to scale, with height and curvature below. ?id=saltmarrow shows one, &zoom=4&s=1200 looks closely at one place, ?places=id:zoom:s,id:zoom:s shows several close-ups.
import '@fontsource-variable/saira/wdth.css';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';
import { drawTrackMap, drawTrackProfile, fitTrack } from '../src/track/draw2d';
import { trackStats } from '../src/track/stats';
const q = new URLSearchParams(location.search), main = document.querySelector('main')!, dpr = Math.min(2, devicePixelRatio || 1);
await Promise.all([document.fonts.load('500 13px "Saira Variable"'), document.fonts.load('400 13px "Saira Variable"')]);
for (const def of TRACKS) {
  if (q.get('places')) break;
  if (q.get('id') && q.get('id') !== def.id) continue;
  const t = new TrackModel(def, { terrain: false }), st = trackStats(t), sec = document.createElement('section'), W = innerWidth - 64, H = Number(q.get('h') ?? 720), P = q.get('zoom') ? 0 : 250;
  const facts: [string, string][] = [['Length', `${(st.length / 1000).toFixed(2)} km`], ['Corners', `${st.corners}`], ['Height', `${st.elevation.toFixed(0)} m`], ['Steepest', `${(st.maxGrade * 100).toFixed(1)} %`], ['Tightest', `${st.minRadius.toFixed(0)} m`], ['Width', `${st.minWidth.toFixed(1)} to ${st.maxWidth.toFixed(1)} m`], ['Longest straight', `${st.longestStraight.toFixed(0)} m`], ['Points', `${def.points.length}`]];
  const h1 = document.createElement('h1'), p = document.createElement('p'), dl = document.createElement('dl'), cv = document.createElement('canvas'); h1.textContent = def.name; p.textContent = `${def.location}. ${def.blurb}`;
  for (const [a, b] of facts) { const d = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; d.append(dt, dd); dl.append(d); }
  cv.width = W * dpr; cv.height = (H + P) * dpr; cv.style.height = `${H + P}px`; sec.append(h1, p, dl, cv); main.append(sec);
  const c = cv.getContext('2d')!; c.scale(dpr, dpr); let view = fitTrack(t, { x: 0, y: 0, w: W, h: H }, 56, q.get('fit') === 'auto' ? 'auto' : 0);
  if (q.get('zoom')) { const i = t.index(Number(q.get('s') ?? 0)); view = { ...view, scale: view.scale * Number(q.get('zoom')), cx: t.x[i], cz: t.z[i] }; }
  drawTrackMap(c, t, { x: 0, y: 0, w: W, h: H, view });
  if (!P) { continue; }
  drawTrackMap(c, t, { x: W - 190, y: H - 150, w: 180, h: 140, style: 'line', rotation: 'auto' });
  drawTrackProfile(c, t, { kind: 'elevation', x: 60, y: H + 10, w: W - 80, h: 100 }); drawTrackProfile(c, t, { kind: 'curvature', x: 60, y: H + 120, w: W - 80, h: 100 });
}
if (q.get('places')) {
  main.replaceChildren(); main.style.gridTemplateColumns = '1fr 1fr'; main.style.gap = '8px';
  for (const pl of q.get('places')!.split(',')) {
    const [id, zoom, s] = pl.split(':'), def = TRACKS.find(d => d.id === id); if (!def) continue; const t = new TrackModel(def, { terrain: false }), W = innerWidth / 2 - 40, H = Number(q.get('h') ?? 520), cv = document.createElement('canvas'), i = t.index(Number(s)); cv.width = W * dpr; cv.height = H * dpr; cv.style.height = `${H}px`; main.append(cv);
    const c = cv.getContext('2d')!; c.scale(dpr, dpr); const v = fitTrack(t, { x: 0, y: 0, w: W, h: H }, 20); drawTrackMap(c, t, { x: 0, y: 0, w: W, h: H, view: { ...v, scale: v.scale * Number(zoom), cx: t.x[i], cz: t.z[i] } });
  }
}
(window as any).__ready = true;
