// The page: finds its two elements, starts the game, and says so in plain words when it cannot.
import { createApp } from './app';

const root = document.getElementById('app')!, canvas = document.getElementById('view') as HTMLCanvasElement, note = document.getElementById('boot'), q = new URLSearchParams(location.search), w = window as unknown as { __ready?: boolean };
const say = (title: string, text: string) => { if (!note) return; note.hidden = false; note.replaceChildren(Object.assign(document.createElement('b'), { textContent: title }), Object.assign(document.createElement('p'), { textContent: text })); };
(async () => {
  const test = q.get('test') === '1', app = await createApp(root, canvas, test ? { store: q.get('store') ?? 'contact-patch-test', quality: (q.get('q') ?? 'potato') as 'potato' } : {});
  if (test) (await import('./hooks')).installHooks(app);
  note?.remove(); await document.fonts.ready; requestAnimationFrame(() => requestAnimationFrame(() => { w.__ready = true; }));
})().catch((e: unknown) => {
  console.error(e); const gl = e instanceof Error && /WebGL/.test(e.message);
  say('The game could not start', gl ? 'It needs WebGL 2, which this browser or graphics card does not offer right now. Try an up-to-date Chrome, Edge, Firefox or Safari, and check that hardware acceleration is switched on in its settings.' : 'Something went wrong while loading. Reload the page. If it keeps happening, try another browser. Your saved laps are safe.');
});
