# Every Carrom Break

A map of 144,000 ways to start a game of carrom. Every dot is one strike: left to right is where you aim, bottom to top is how hard. The brighter the dot, the more coins go in.

**[Open the map](https://tringytrongy.github.io/overnight-lab/every-carrom-break/)**

![A carrom board covered in the paths of a break, beside a map that looks like a purple and gold flame](docs/card.jpg)

Drag across the map and the board shows what each strike would do. Let go and it plays. Arrow keys move by one dot.

## What it shows

- **59% of breaks put nothing in.** Another 18% get one coin.
- **The best two get 10 of the 19 coins**, without losing the striker. That's 2 strikes out of 144,000.
- **You couldn't find them by practising.** The dots right beside the best ones get 3 and 6. A dot to the side is a change in aim of about a sixth of a degree.
- **The striker goes in on 1 break in 5.** Those dots are darker.
- **Hit it softly and the map is calm.** Hit it harder, there are more knocks on the way, and each knock makes a small difference bigger. That's why the top of the map looks like static.

## How it works

`src/carrom.js` moves the discs 2,400 times a second. They slow down as they slide, bounce off the sides and knock into each other. `tools/map.mjs` played every strike once to make the map, and the page plays the one you pick again from the start.

For the two to agree, every browser has to get exactly the same answer, down to the last digit. So the physics only uses adding, multiplying, dividing and square roots, which all browsers round the same way. Even the aim is worked out without sines and cosines. The tests replay 400 strikes from the map and check each one.

## What's simplified

- **The striker always starts from the middle of the line**, and there's a hair's gap between the coins.
- **Discs don't spin**, so there's no side on the striker.
- **How slippery the board is, and how bouncy the coins and sides are, are my estimates** for a powdered board. Change them a little and it would be a different map, though it would have the same look.
- **It goes by the simplest rule for a pocket**: a disc is in when its middle is over the hole.

So this isn't a guide to a real board. The dot that gets ten here would do something else on yours, and that's the point.

## Run it

No build step. Serve the folder with any static server and open it. `npm test` runs the checks, and `node tools/map.mjs` makes the map again.

The fonts are Bagel Fat One and Figtree.
