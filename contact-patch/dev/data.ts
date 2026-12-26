// Checks the store against the browser's real IndexedDB, and the replay file against its real compression.
import { DataStore } from '../src/race/store';
import { Career } from '../src/race/career';
import { Replay, exportReplay, importReplay } from '../src/race/replay';
import { createSettingsStore } from '../src/app/settings';
import { CARS } from '../src/cars';
import { TRACKS } from '../src/track/library';
import { CHANNELS } from '../src/race/telemetry';
const out: string[] = [], check = (n: string, ok: boolean, more = '') => { out.push(`${ok ? 'ok  ' : 'FAIL'} ${n} ${more}`); document.body.textContent = out.join('\n'); };
const name = 'cp-dev-check'; await new Promise(r => { const q = indexedDB.deleteDatabase(name); q.onsuccess = q.onerror = q.onblocked = r; });
let s = await DataStore.open({ name }); check('opens a real database', s.persistent && s.problem === null);
const rec = { id: 'a', trackId: 't', carId: 'c', driver: 'D', time: 90, sectors: [30, 30, 30], valid: true, date: 1 }, n = 900, tel = { record: rec, n, ds: 5, channels: Object.fromEntries(CHANNELS.map(c => [c, new Float32Array(n).map((_, i) => i / 10)])) as never };
let t0 = performance.now(); for (let i = 0; i < 40; i++) await s.addLap({ ...rec, id: 'l' + i, time: 90 + i, date: i }, { telemetry: { ...tel, record: { ...rec, id: 'l' + i } } }); check('40 laps with telemetry', s.list().length === 35, `${((performance.now() - t0) / 40).toFixed(1)} ms each`);
await s.saveTrack({ ...TRACKS[0], id: 'mine' }); const c = new Career({ cars: CARS, tracks: TRACKS }); await s.bindCareer(c); c.begin('Asha'); c.enter('club-cup'); await Promise.resolve(); await s.flush(); s.close();
s = await DataStore.open({ name }); const d = new Career({ cars: CARS, tracks: TRACKS }); await s.bindCareer(d); check('laps come back', s.best('t')?.id === 'l0' && s.list().length === 35); const q = await s.telemetry('l0'); check('telemetry comes back', !!q && q.channels.speed[10] === 1); check('circuit comes back', s.tracks()[0]?.id === 'mine'); check('career comes back', JSON.stringify(d.nextRace()) === JSON.stringify(c.nextRace()) && d.state.season === 'club-cup'); s.close();
const r = new Replay({ track: 't', trackLength: 5000, cars: [{ name: 'A', carId: 'c', paint: '#112233', number: 1, human: true }] }), f = new Float32Array(52); f[6] = 1; for (let i = 0; i < 1000; i++) { f[0] = i; r.record(i / 30, f); } const b = await exportReplay(r), z = await importReplay(b), g = new Float32Array(52); z.sample(10, g); check('replay file', Math.abs(g[0] - 300) < 0.01, `${b.length} bytes`);
const st = createSettingsStore({ delayMs: 0 }); st.patch({ player: { name: 'Zoë' } }); check('settings in localStorage', createSettingsStore().value.player.name === 'Zoë'); localStorage.clear(); indexedDB.deleteDatabase(name);
(window as any).__result = out; (window as any).__ready = true;
