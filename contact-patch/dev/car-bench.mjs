// node dev/car-bench.mjs [id ...]   Build times (CPU time of this thread, so other work on the machine does not count) and triangle counts per part, in Node (no browser).
import { rolldown } from 'rolldown'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const out = '/tmp/cars/bench.mjs', b = await rolldown({ input: { bench: path.resolve('dev/car-bench-entry.ts') }, external: [/^three/], logLevel: 'silent' }); await b.write({ file: path.resolve('node_modules/.cache/car-bench.mjs'), format: 'esm' }); void out;
const m = await import(pathToFileURL(path.resolve('node_modules/.cache/car-bench.mjs')).href); m.run(process.argv.slice(2));
