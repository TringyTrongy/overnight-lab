// Tunes old enough to belong to everyone. "note beats" pairs; a dash is a rest.
const N = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (s) => { const [, l, a, o] = s.match(/^([A-G])([#b]?)(\d)$/); return N[l] + (a === '#' ? 1 : a === 'b' ? -1 : 0) + (Number(o) + 1) * 12; };
const tune = (name, by, beat, text) => { let t = 0; const notes = []; for (const w of text.trim().split(/\s*,\s*/)) { const [n, b] = w.split(' '); if (n !== '-') notes.push({ t: t * beat, note: midi(n) }); t += Number(b); } return { name, by, notes }; };
export const TUNES = {
  jingle: tune('Jingle Bells', 'James Lord Pierpont, 1857', 0.29, `E5 1, E5 1, E5 2, E5 1, E5 1, E5 2, E5 1, G5 1, C5 1.5, D5 .5, E5 4,
    F5 1, F5 1, F5 1.5, F5 .5, F5 1, E5 1, E5 1, E5 .5, E5 .5, E5 1, D5 1, D5 1, E5 1, D5 2, G5 2,
    E5 1, E5 1, E5 2, E5 1, E5 1, E5 2, E5 1, G5 1, C5 1.5, D5 .5, E5 4,
    F5 1, F5 1, F5 1.5, F5 .5, F5 1, E5 1, E5 1, E5 .5, E5 .5, G5 1, G5 1, F5 1, D5 1, C5 4`),
  carol: tune('Carol of the Bells', 'Mykola Leontovych, 1916', 0.2, `Bb5 2, A5 1, Bb5 1, G5 2, Bb5 2, A5 1, Bb5 1, G5 2, Bb5 2, A5 1, Bb5 1, G5 2, Bb5 2, A5 1, Bb5 1, G5 2,
    D6 2, C6 1, D6 1, Bb5 2, D6 2, C6 1, D6 1, Bb5 2, D6 2, C6 1, D6 1, Bb5 2, D6 2, C6 1, D6 1, Bb5 2,
    G6 2, G6 1, G6 1, F6 1, Eb6 1, D6 2, D6 1, D6 1, C6 1, Bb5 1, C6 2, C6 1, C6 1, D6 1, C6 1, G5 2, G5 1, G5 1, G5 2,
    Bb5 2, A5 1, Bb5 1, G5 2, Bb5 2, A5 1, Bb5 1, G5 2`),
  joy: tune('Ode to Joy', 'Ludwig van Beethoven, 1824', 0.34, `E5 1, E5 1, F5 1, G5 1, G5 1, F5 1, E5 1, D5 1, C5 1, C5 1, D5 1, E5 1, E5 1.5, D5 .5, D5 2,
    E5 1, E5 1, F5 1, G5 1, G5 1, F5 1, E5 1, D5 1, C5 1, C5 1, D5 1, E5 1, D5 1.5, C5 .5, C5 2`),
  elise: tune('Für Elise', 'Ludwig van Beethoven, 1810', 0.19, `E6 1, D#6 1, E6 1, D#6 1, E6 1, B5 1, D6 1, C6 1, A5 3, C5 1, E5 1, A5 1, B5 3, E5 1, G#5 1, B5 1, C6 3, E5 1,
    E6 1, D#6 1, E6 1, D#6 1, E6 1, B5 1, D6 1, C6 1, A5 3, C5 1, E5 1, A5 1, B5 3, E5 1, C6 1, B5 1, A5 4`),
};
