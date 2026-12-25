// text to numbers and back. Up to 96 different letters; anything rarer becomes a space.
export function alphabet(text) { const c = new Map(); for (const x of text) c.set(x, (c.get(x) || 0) + 1); for (const x of ['\n', ' ']) c.set(x, 1e9); return [...c].sort((a, b) => b[1] - a[1]).slice(0, 96).map(x => x[0]); }
export const clean = t => t.replace(/\r\n?/g, '\n').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[\t\u00a0]/g, ' ').replace(/\n{3,}/g, '\n\n').normalize('NFC');
export function encode(text, abc) { const id = new Map(abc.map((x, i) => [x, i])), sp = id.get(' '); return Uint8Array.from(Array.from(text), x => id.get(x) ?? sp); }
