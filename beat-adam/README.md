# Beat Adam

**Can you out-ski Adam?** A ski race down the error of a real neural network. Your rivals are SGD, Momentum and Adam, the algorithms that train neural networks. None of you can see through the fog.

**[Play it](https://tringytrongy.github.io/overnight-lab/beat-adam/)** · works on phones · nothing leaves your device

![Beat Adam](media/cover.jpg)

## What you are skiing on

When the page opens it trains three small networks (151 weights each) to tell two spirals of dots apart. Three points define a plane, so those three sets of weights fix a flat, two-dimensional slice through the 151-dimensional space of all possible networks. The page measures the true error at 25,600 points of that slice, and that is the mountain. Height is how wrong the network is. The three deep valleys are the three trained networks.

Wherever you ski, you are standing on a complete network. The picture in the corner is what that network believes, updated as you move.

- **SGD** steps down the slope, in bigger steps where it is steeper.
- **Momentum** keeps part of its speed.
- **Adam** adapts its stride to the terrain.

They follow the exact gradient within the slice, computed by backpropagation. All three take the same number of steps per second. That pace is set for each mountain so Adam finishes at about the same time as a simple straight-line skier, which keeps the race close.

## What is simplified

- A real training run can use all the directions, not two of them.
- Height is error to the power 0.42, so the last bit of the descent stays visible.
- The learning rates are fixed: 0.006 for SGD, 0.0008 for Momentum and 0.014 for Adam, in units of the map. Different settings would change who wins.

## Controls

Arrow keys or A and D to steer, down to brake. On a phone, hold the left or right side. The mountain changes every day, and `?m=123` opens a particular one.

## Code

| File | What it does |
| --- | --- |
| `src/net.js` | the network, its gradient, training, the slice and the three rivals |
| `src/mountain.js` | turns the measured error into terrain, trees and flags |
| `src/main.js` | skiing, cameras, race and results |

```sh
npm install
npm run build
npm test                 # gradients against finite differences, and more
node test/hands.mjs      # plays with real key presses (needs Playwright and Chromium)
```

## Credits

Plotting error over a slice through trained networks follows [Li and others, 2018](https://arxiv.org/abs/1712.09913), and using three trained networks to fix the plane follows [Garipov and others, 2018](https://arxiv.org/abs/1802.10026). Rendering uses [three.js](https://threejs.org) (MIT). The type is [Barlow](https://github.com/jpt/barlow) (SIL OFL). Code is MIT licensed.
