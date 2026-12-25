// Plays every strike on the map and saves how each one ends. node tools/map.mjs part parts out
import { writeFileSync } from 'node:fs';
import { strike, mark, COLS, ROWS, uOf, vOf } from '../src/carrom.js';
const [, , part = 0, parts = 1, out = 'map.bin'] = process.argv, m = Buffer.alloc(COLS * ROWS, 255); for (let i = +part; i < COLS * ROWS; i += +parts) m[i] = mark(strike(uOf(i % COLS), vOf(Math.floor(i / COLS)))); writeFileSync(out, m);
