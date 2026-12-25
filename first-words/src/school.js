// One network and what can be done with it: a round of practice, a quiz, one more letter. Used by the worker and the tests.
import { alphabet, clean, encode } from './letters.js';
export const N = 20, B = 64, MOST = 26000;
export async function school(bytes) {
  const w = (await WebAssembly.instantiate(bytes, {})).instance.exports, mem = () => w.memory.buffer; let abc = [' '], len = 0, cut = 0, rounds = 0, quizN = 0, quizStep = 1;
  return {
    get rounds() { return rounds; }, get abc() { return abc; }, get weights() { return w.netSize(); }, get held() { return len - cut; },
    read(text, seed = 3) { const t = clean(text).slice(0, 1200000); abc = alphabet(t); let ids = encode(t, abc); if (ids.length < 600) { const o = new Uint8Array(600); for (let i = 0; i < 600; i++) o[i] = ids[i % ids.length]; ids = o; } len = ids.length; const keep = Math.max(120, Math.min(30000, Math.round(len * .06))); cut = len - keep; new Uint8Array(mem(), w.textPtr(), len).set(ids); w.setText(cut, abc.length); w.init(seed); rounds = 0; quizN = Math.min(1200, keep - N - 1); quizStep = Math.max(1, Math.floor((keep - N - 1) / quizN)); },
    round() { rounds++; return w.train(2e-3 * Math.min(1, rounds / 100) * Math.max(.06, (1 - rounds / MOST) ** 1.2)); },
    quiz() { return w.quiz(cut, quizN, quizStep); },  // letters it has never practised on
    // one letter: the top guesses, and the one it went for
    next(tail, rnd, sharp = 1.3) { const c = new Uint8Array(mem(), w.ctxPtr(), N); c.set(tail.slice(-N)); w.next(); const p = Array.from(new Float32Array(mem(), w.outPtr(), abc.length)); let s = 0; const q = p.map(v => { const x = v ** sharp; s += x; return x; }); let u = rnd * s, k = 0; while (k < q.length - 1 && (u -= q[k]) > 0) k++; const top = p.map((v, i) => [i, v]).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([i, v]) => [abc[i], v]); return { id: k, ch: abc[k], p: p[k], top }; },
    // a place to begin: twenty letters of the book that end on a new line
    start(rnd) { const T = new Uint8Array(mem(), w.textPtr(), len), nl = abc.indexOf('\n'), a = Math.floor(rnd * (cut - 3000 > N ? cut - 3000 : Math.max(1, cut - N))) + N; for (let i = a; i < Math.min(cut, a + 2900); i++) if (T[i - 1] === nl && i >= N) return Array.from(T.slice(i - N, i)); return Array.from(T.slice(a - N, a)); },
    ids(text) { return Array.from(encode(clean(text), abc)); },
  };
}
