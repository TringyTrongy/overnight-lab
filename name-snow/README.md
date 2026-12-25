# Name Snow

**Every name grows its own snowflake. Type one and watch it freeze.**

[Open it](https://tringytrongy.github.io/overnight-lab/name-snow/)

![A glassy six-armed snowflake lying on red knitted wool, with the name Viswes](media/cover.jpg)

Each letter is a stretch of weather. The flake falls through the name from first letter to last, and the physics of freezing does the rest. The same name always gives the same flake.

- **Save picture** gives a square image with the name under the flake.
- **Copy link** gives an address that grows the same flake for whoever opens it: `?n=Asha&y=green`.
- Four colours of wool: `red`, `green`, `navy`, `mustard`.

## How it works

`src/snow.c` runs the snow crystal model of [Gravner and Griffeath (2008)](https://doi.org/10.1016/j.physd.2007.09.008). Vapour spreads over a honeycomb grid, settles on the edge of the ice, melts back a little, and freezes for good once enough has gathered. Tips reach into fresh vapour and grow faster, which is where branches come from.

A flake is the same twelve times over, so only one twelfth of the grid is worked out, about 16,000 cells, and neighbours across the fold read their mirror image. Most names take 10,000 to 25,000 steps, well under two seconds of computing. The page slows it down so that you can watch.

`src/weather.js` turns letters into weather: seven numbers of the model for each letter. This is the invented part. Real flakes answer to temperature and humidity, and the letters stand in for those. Air that stays put slowly turns damp, so that every letter grows something in the end.

The ice, its shadow and the wool are one WebGL 2 shader that reads the thickness of the ice as a relief.

## Build and test

```sh
npm install
npm run wasm            # needs clang with the wasm32 target
npm run build
npm test                # same name same flake, different names different flakes, six-fold symmetry
node test/hands.mjs     # types, watches, saves and shares (needs Playwright and Chromium)
```

## Credits

The model is by Janko Gravner and David Griffeath, "Modeling snow crystal growth II", Physica D 237 (2008). The type is [Bodoni Moda](https://github.com/indestructible-type/Bodoni) and [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) (SIL OFL). Code is MIT licensed.
