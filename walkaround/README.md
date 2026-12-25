# Walkaround

**A cloud of dots that spells a different word from every side. Walk around it to read the sentence.**

[Open it](https://tringytrongy.github.io/overnight-lab/walkaround/)

![The same cloud of dots from six places: dust, then NOBODY, SEES, THE, WHOLE, THING](media/cover.jpg)

The dots never move while you walk. Every word is there all the time, in the same few thousand dots, and shows up only when you stand in the right place.

- Drag, scroll or use the arrow keys to walk.
- Write your own sentence and copy the link. Whoever opens it sees dust, and has to walk around it to read it.
- Up to fifteen words. Up to five get a side each, longer sentences stack two or three to a side.

The sentence travels inside the link, after the `#`, so it is never sent to a server. It is scrambled so that nobody reads it by accident. It is not encrypted.

## How it works

Seen from one side, every dot has to land on ink of that side's word, or it would show up as a stray speck. That has to hold for all five sides at once. Height is shared by every side, so each of the 58 rows is a small flat puzzle of its own:

1. Try about 44,000 spots and keep those that land on ink from all sides.
2. Pick dots greedily, always one that fills in the most bare ink, until none helps.

For "Nobody sees the whole thing" that gives 5,384 dots. Each side is at least 99.2% filled in, with no strays, and a dot fills in 3.5 of the five words on average. Thin letters leave less room, so the page sets words in heavy capitals stretched to fill the space.

Near a reading place the camera steps back and zooms in until there is no perspective left, which is what makes the cloud fold flat.

`src/dust.js` holds the solver, which runs in a worker.

## Build and test

```sh
npm install
npm run build
npm test                # solves three sentences and looks at them from every side
node test/hands.mjs     # walks, writes, copies the link, opens it as a stranger (needs Playwright and Chromium)
```

## Credits

Rendering uses [three.js](https://threejs.org) (MIT). The type is [Anton](https://github.com/googlefonts/AntonFont) and [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) (SIL OFL). Code is MIT licensed.
