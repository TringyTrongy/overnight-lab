// node tools/line-run.mjs <file.ts> [args]: runs a TypeScript file of the simulator in Node through Vite's module runner (no server).
import { runnerImport } from 'vite'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await runnerImport(path.resolve(process.argv[2]), { configFile: false, root, logLevel: 'warn' });
