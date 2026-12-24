// A tune as a short string: three characters a note, for the pitch and the wait since the one before.
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export const MOST = 90;
export function pack(notes) { let was = notes[0]?.t || 0; return notes.slice(0, MOST).map((n) => { const w = Math.max(0, Math.min(4095, Math.round((n.t - was) * 100))); was += w / 100; return A[Math.max(0, Math.min(63, n.note - 40))] + A[w >> 6] + A[w & 63]; }).join(''); }
export function unpack(text) { if (!/^[\w-]+$/.test(text) || text.length % 3 || text.length < 6 || text.length > MOST * 3) return null; let t = 0; const out = []; for (let i = 0; i < text.length; i += 3) { const [n, a, b] = [...text.slice(i, i + 3)].map((c) => A.indexOf(c)); t += Math.min(3, (a * 64 + b) / 100); out.push({ t, note: n + 40 }); } return out; }
