# Meter Coffee

In South India, filter coffee gets poured from one steel cup to another, from as high as an arm will go, to cool it down. It's fun to watch, and it works. In this game you're the top hand.

**[Pour some](https://tringytrongy.github.io/overnight-lab/meter-coffee/)**

![A man in a white shirt at a coffee stall, pouring a long stream of coffee from a steel tumbler into a small bowl](docs/card.jpg)

Hold to lift the top cup, and let go to bring it down. Any mouse, finger, or the space bar will do.

## What it shows

- **Left alone, the cup takes about 14 minutes** to go from 85 to 60 degrees. **Poured from 0.85 metres, it takes about a minute.**
- **Higher is quicker.** A longer fall means more time in the air, and the stream gets faster and thinner, so more of it touches the air.
- **Past about 0.85 metres, it breaks into drops.** Those cool faster still, but they scatter. From the full 1.3 metres it's ready in about 35 seconds, and about half of it is on the floor.
- **Lifting fast spills too.** The coffee in the air was poured a moment ago, from a different height, and the lower hand is always catching up.
- **The tumbler is harder to hit than the davara**, the wide bowl it comes with. They take turns.

## How it works

`src/pour.js` lets go of a small parcel of coffee 240 times a second. Each one falls on its own and loses heat all the way down, faster when it's moving faster and when it's thinner. It lands in the cup if the cup is under it. What's left in the end is the coffee, its temperature and the mess.

The tests check that every drop ends up in a cup or on the floor, that it falls the way things fall, and that it never gets warmer.

## What's simplified

- **How fast it loses heat is an estimate**, for a stream about 9 mm thick, with the steam included. It decides how many pours you need. Each pour from 0.85 metres takes away about two degrees.
- **The height where it breaks up is my choice**, in the range you'd expect for a stream this size. Real coffee with milk and froth in it will differ.
- **The cups don't take any heat**, though cold steel would help at first.
- **The cups and the stream are drawn a bit bigger than they are**, so you can see them.

## Run it

No build step. Serve the folder with any static server and open it. `npm test` runs the checks.

The 3D is three.js. The fonts are Lemon and Mukta.
