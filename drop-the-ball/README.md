# Drop the Ball

**Tap a tune. Get a marble run that plays it. One falling ball, and every bounce is the next note.**

[Drop it](https://tringytrongy.github.io/overnight-lab/drop-the-ball/), with the sound on.

![A tall tangle of coloured bars, with the dotted path of a ball that has just hit all of them in order](docs/card.jpg)

- Pick a tune, or press **Tap your own** and play one. A keyboard works too: `A` is the first white key.
- When it's done, try **A hair to the right**. The ball starts a tenth of a millimetre off, and the tune falls apart.
- Then try **On the Moon**.
- **Send this tune** copies a link with your notes in it.

## Nothing steers the ball

It would be easy to slide a ball along a path in time with the music. This page doesn't. It hangs the bars, lets the ball go, and a small physics loop finds out what it hits and when. The sound comes from those hits. [`src/physics.js`](src/physics.js) knows nothing about music.

That's why nudging the ball ruins the tune. It really does miss.

## How it finds the places

Once the ball has bounced, gravity decides where it will be at every later moment. So take the time the next note is due, work out where the ball is by then, and hang the bar there. The only choice left is how far to tilt it, which decides where the ball goes next.

[`src/plan.js`](src/plan.js) tries many tilts for every bar. It throws out any where the ball would clip something on the way, and keeps the tidiest few to build on. When it gets stuck, it takes down a few bars and tries again. Most tunes take a fraction of a second.

Long gaps in the tune are filled with purple felt pads, which make a soft thud.

## Two surprises

**It's chaotic.** Every bounce makes a small error about a third bigger. That's so quick that by the 60th bar, the rounding in the last digit of the computer's arithmetic was enough to throw the ball off. The fix was to hang the bars one at a time, each where the simulated ball really arrives.

**The Moon doesn't break it.** With a sixth of the gravity, the ball still hits every bar in the right order. It takes exactly the same path, 2.46 times slower. A ball dropped from rest always does, because gravity only sets how fast the whole thing runs.

## What's simplified

- The ball doesn't spin, the bars don't grip it and there's no air. Real balls do all three.
- Every bar gives back 86% of the speed straight into it, and felt 62%. Those are fair guesses for steel and felt, not measurements.
- The ball stays in one plane, a fixed distance from the wall.
- One ball can't hit two bars at once, so notes closer than a tenth of a second are played one after the other.
- You couldn't build this. A real one would need every bar placed to far better than a hair's width.

The bars ring like real ones that are free at both ends: the overtones are 2.76, 5.40 and 8.93 times the note, and a bar twice as long sounds two octaves lower. The pins that hold them sit where a ringing bar stays still.

## Run it

```sh
cd drop-the-ball
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No build step. `node tools/hang.mjs` works out the four built-in tunes again.

## Credits

The tunes are old enough to belong to everyone: Jingle Bells (James Lord Pierpont, 1857), Carol of the Bells (Mykola Leontovych, 1916), Ode to Joy (1824) and Für Elise (1810), both by Ludwig van Beethoven. The recordings are made by the page.

[three.js](https://threejs.org) draws it, cut down to the parts used here (MIT). The typefaces are Shrikhand by Jonny Pinhorn and Anek Latin by Ek Type, both under the SIL Open Font License. Code is MIT.
