// Engines as rhythms. A four-stroke engine repeats every two turns of the
// crank, 720 degrees, and each cylinder bangs once in that time. Each bang is
// [where in the 720, which exhaust pipe].

const even = (count, pipes) => Array.from({ length: count }, (_, i) => [(i * 720) / count, pipes[i % pipes.length]]);
const from = (gaps, pipes) => { let a = 0; return gaps.map((g, i) => { const b = [a, pipes[i % pipes.length]]; a += g; return b; }); };

export const ENGINES = [
  { id: 'single', name: 'Single', bangs: [[0, 0]],
    say: 'One cylinder, one bang every two turns. The thump of an old 350 motorbike.' },
  { id: 'vtwin', name: 'V-twin', bangs: [[0, 0], [315, 0]],
    say: 'Two cylinders 45 degrees apart share a crank pin, so the gaps are 315 and 405. That limp is the potato-potato.' },
  { id: 'triple', name: 'Triple', bangs: even(3, [0]),
    say: 'Three even bangs, 240 degrees apart. A growl with an odd number in it.' },
  { id: 'four', name: 'Inline four', bangs: even(4, [0]),
    say: 'A bang every half turn, dead even. This is most of the cars around you.' },
  { id: 'crossfour', name: 'Crossplane four', bangs: from([270, 180, 90, 180], [0]),
    say: 'The same four cylinders on a twisted crank: gaps of 270, 180, 90, 180. Those are the gaps on one side of a big V8, and you can hear it.' },
  { id: 'five', name: 'Inline five', bangs: even(5, [0]),
    say: 'Five bangs in two turns, so they never line up with the crank. That is the rally warble.' },
  { id: 'six', name: 'Inline six', bangs: even(6, [0, 1]),
    say: 'Six even bangs, three to each pipe. As smooth as pistons get for the money.' },
  // firing order 1-8-4-3-6-5-7-2, odd cylinders on the left bank
  { id: 'crossv8', name: 'Crossplane V8', bangs: even(8, [0, 1, 1, 0, 1, 0, 0, 1]),
    say: 'Eight even bangs, but each pipe gets them at 270, 180, 90, 180. The engine is smooth. The pipes are not. That is the burble.' },
  { id: 'flatv8', name: 'Flat-plane V8', bangs: even(8, [0, 1]),
    say: 'The same eight bangs, dealt left, right, left, right. Even pipes, so it screams where the other one burbles.' },
  { id: 'v10', name: 'V10', bangs: even(10, [0, 1]),
    say: 'Two inline fives, taking turns. At the top it sings like an old racing car.' },
  { id: 'v12', name: 'V12', bangs: even(12, [0, 1]),
    say: 'Twelve bangs, one every 60 degrees. The rhythm turns into a note almost at once.' },
];

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** The nearest note to a frequency, like "A2". */
export function note(hz) {
  const n = Math.round(69 + 12 * Math.log2(hz / 440));
  return n < 12 ? '' : NOTES[n % 12] + (Math.floor(n / 12) - 1);
}

/** Bangs in a second. */
export const rate = (bangs, rpm) => (bangs.length * rpm) / 120;
