# Noise Loom

**Teach noise to draw.** Draw something, and a small neural network learns, live in your browser, how to weave random dots into your drawing. AI image generators work in a similar way. This one is small enough to watch.

**[Open it](https://tringytrongy.github.io/overnight-lab/noise-loom/)** · works on phones · your drawing stays on your device

![Noise Loom](media/cover.jpg)

## What you are looking at

The back of the loom is noise: dots with random positions and colours. The front is your drawing. Each thread is the path of one dot, steered by the network in 32 steps. While the network practises, the threads re-weave a few times a second.

- Draw with five inks, or type a word. `?say=Hello` opens with a word already on the pad.
- Drag the slider to stop time anywhere between noise and drawing.
- **Forget everything** restarts the network from random weights.

## How it works

The method is [flow matching](https://arxiv.org/abs/2210.02747) (Lipman and others, 2022). One training example takes a random dot, a random point of ink, and a random moment on the straight line between them. The network is asked for the direction from noise to ink and corrected. A round is 256 examples.

A dot has five numbers: x, y, red, green, blue. The network has 24 inputs (the dot, the time, and some sines of both), three hidden layers of 96 and a skip connection, which makes 21,509 weights.

`src/flow.c` holds all of it, forward pass, backpropagation, Adam and sampling, in under a hundred lines of C, compiled to 24 KB of WebAssembly with SIMD. One worker trains and another samples, so the page stays smooth.

## Build and test

```sh
npm install
npm run wasm            # needs clang with the wasm32 target
npm run build
npm test                # checks that it learns a circle and its colours
node test/hands.mjs     # draws with a real mouse (needs Playwright and Chromium)
```

## Credits

Rendering uses [three.js](https://threejs.org) (MIT). The type is [Young Serif](https://github.com/noirblancrouge/YoungSerif) and [Instrument Sans](https://github.com/Instrument/instrument-sans) (SIL OFL). Code is MIT licensed.
