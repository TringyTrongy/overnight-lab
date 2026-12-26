// node dev/car-raster.mjs <w>x<h> "car=<id>&view=<name>" <out.png> [...]   Shape previews without a browser (views: front34 side rear34 chase top front rear tail nose low cockpit).
import { rolldown } from 'rolldown'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const out = path.resolve('node_modules/.cache/car-raster.mjs'), b = await rolldown({ input: { r: path.resolve('dev/car-raster-entry.ts') }, external: [/^three/, /^node:/], logLevel: 'silent' }); await b.write({ file: out, format: 'esm' });
(await import(pathToFileURL(out).href)).run(process.argv.slice(2));
