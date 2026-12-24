# Any Wheel

**Draw a wheel of any shape. You get the road it rides on without a single bump.**

[Draw one](https://tringytrongy.github.io/overnight-lab/any-wheel/). A square wheel rides level on rows of humps, and the chai on the cart stays in the glass. Then press **Flat road** and watch it spill.

![A cart on two square wheels rolling level over a road of humps, with a glass of chai on top](docs/card.jpg)

- Draw a shape in one go. It closes the gap for you.
- Drag the yellow dot to move the axle. The road changes as you drag.
- **Send this wheel** copies a link with your shape in it.

## How it works

Think of the axle moving along a dead level line. At any moment some part of the rim is straight below it. The road has to be exactly there.

So walk round the wheel in small steps. At each step:

1. The road is as far below the axle as the rim is from it.
2. The cart moves forward by the size of the turn times that same distance, so nothing slips.

That's the whole method, and it's a dozen lines in [`src/wheel.js`](src/wheel.js). For a square it gives a row of upside-down hanging chains, a known result. The tests check that one against its formula, and check for every ready-made shape that the axle stays level and that rim and road are equally long.

The two wheels of the cart are one full turn of road apart, so both are always turned the same way.

## What doesn't work

Some shapes ride level only on paper. A triangle's corners cut into the next hump before they get there. The page tests every wheel for this, tells you, and marks the spots in red.

If your shape folds back on itself, only its outermost edge counts as the rim. And the axle can't sit on the very edge, so the rim is kept a little away from it.

The chai is there for show. It swings like a pendulum, tuned by eye.

## Run it

```sh
cd any-wheel
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No dependencies and no build step.

## Credits

The typefaces are Modak and Baloo 2 by Ek Type, under the SIL Open Font License. Code is MIT.
