// Shared by tools/feel-*.mjs: circuits, stored lines and speed plans.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
export const { CARS, defaultSetup, carById } = await import('../src/cars/index.ts');
export const { TrackModel } = await import('../src/track/model.ts'); export const { TRACKS } = await import('../src/track/library.ts');
const { PathEvaluator } = await import('../src/ai/raceline.ts'); const { buildEnvelope } = await import('../src/ai/ggv.ts');
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const unpack = (s, n) => { const o = new Float32Array(n), c = i => B64.indexOf(s[i]); for (let i = 0; i < n; i++) o[i] = (((c(4 * i) << 18) | (c(4 * i + 1) << 12) | (c(4 * i + 2) << 6) | c(4 * i + 3)) - (1 << 23)) * 1e-5; return o; };
const tracks = new Map(), files = new Map();
export function track(id) { if (!tracks.has(id)) tracks.set(id, new TrackModel(TRACKS.find(t => t.id === id))); return tracks.get(id); }
/** The stored ideal line of a car with speeds for `grip`. */
export function lineFor(tr, spec, grip = 1, setup = defaultSetup(spec), cond = {}) {
  const id = tr.def.id; if (!files.has(id)) files.set(id, JSON.parse(readFileSync(new URL(`../src/data/lines/${id}.json`, import.meta.url)))); const f = files.get(id), n = f.n, l = { ds: tr.length / n, n, lat: unpack((f.cars[spec.id] ?? f.cars[f.classes[spec.class].car]).ideal, n), curvature: new Float32Array(n), speed: new Float32Array(n), lapTime: 0 };
  new PathEvaluator(tr, buildEnvelope(spec, setup, { ...cond, grip }), n).fill(l); return l;
}
/** "--key=value" arguments and the rest. */
export function args() { const o = { _: [] }; for (const a of process.argv.slice(2)) { const m = /^--(\w+)(?:=(.*))?$/.exec(a); if (m) o[m[1]] = m[2] ?? true; else o._.push(a); } return o; }
