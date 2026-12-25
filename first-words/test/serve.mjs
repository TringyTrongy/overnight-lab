import http from 'http'; import fs from 'fs'; import path from 'path';
const root = path.resolve(import.meta.dirname, '..');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
export const serve = () => new Promise(ok => { const srv = http.createServer((rq, rs) => { const f = path.join(root, decodeURIComponent(rq.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { rs.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); rs.end(b); }); }).listen(0, () => ok(srv.address().port)); });
