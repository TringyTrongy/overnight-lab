import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url), page = readFileSync(new URL('index.html', root), 'utf8'), items = [...page.matchAll(/<li><a href="([^"]+)"><time datetime="([^"]+)">.*?<img src="([^"]+)"/g)];
test('there are twenty-one of them, in order', () => { assert.equal(items.length, 21); const t = items.map((x) => x[2]); assert.deepEqual(t, [...t].sort()); });
test('every one has its picture, and a page to open', () => { for (const [, href, , src] of items) { assert.ok(existsSync(new URL(src, root)), src); if (href.startsWith('../')) assert.ok(existsSync(new URL(`${href}index.html`, root)), href); else assert.equal(href, 'https://tringytrongy.github.io/inklap/'); } });
