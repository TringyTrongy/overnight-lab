# Regrow

**Cut it. It grows back.** A 3D creature made of thousands of cells, where every cell runs the same tiny neural network and only sees its six neighbours. Slice it in half and the cells rebuild it, live in your browser.

**[Open it](https://tringytrongy.github.io/overnight-lab/regrow/)** · works on phones · nothing leaves your device

![Regrow](media/cover.png)

## Try this

- **Slice**: drag across the creature. The smaller side falls off.
- **Bite**: press and drag to eat into it.
- **Start from one cell**: watch the whole body grow from a single cube.
- **Lab > Signals**: see the hidden numbers the cells pass to each other.
- **Lab > Training**: grow it with the network from earlier in its training.
- **Lab > Scramble the network**: add noise to every weight and see what grows.
- Press `H` to hide the interface for a clean recording, `R` to regrow. `?s=tree` links straight to a creature.

## How it works

Each cell holds 16 numbers: red, green, blue, an "alive" value, and 12 hidden ones with no assigned meaning. At every step a random half of the living cells and their neighbours:

1. read their own state, the difference between opposite neighbours along x, y and z, and how they differ from the average of the six (80 inputs);
2. run one shared network, 80 → 96 → 16, which is 9,312 weights;
3. add the output to their own state. Cells with no living neighbour are cleared.

The network never receives a position, a step count or a picture of the target. The target file ships with the page only so it can score "% intact".

### Training

`train/trainer.cpp` is a small standalone trainer: C++20 with AVX-512, no libraries, forward and backward passes written by hand. It keeps an undo log of changed cells and rewinds the state during the backward pass, instead of storing every activation. `GRADCHECK=1` compares its gradients with finite differences.

Training grows a pool of creatures, compares them with the target, and backpropagates through every step. A batch always contains one fresh seed, and once the shape is stable some samples are cut before they continue, which is what teaches repair.

### In the browser

`src/nca.c` is the same forward pass in WebAssembly SIMD (7 KB), run in a worker. The page draws only cells with an exposed face, and samples the body as a 3D texture for the soft shading.

## Build it yourself

```sh
npm install
npm run wasm     # clang with the wasm32 target
npm run build
python3 train/models.py                      # voxel targets, needs numpy and pillow
clang++ -O3 -march=native -mprefer-vector-width=512 -ffast-math -std=c++20 -pthread train/trainer.cpp -o train/trainer
```

## Credits

The method is [Growing Neural Cellular Automata](https://distill.pub/2020/growing-ca/) by Mordvintsev, Randazzo, Niklasson and Levin (2020). [Sudhakaran and others](https://arxiv.org/abs/2103.08737) took it to 3D in 2021, and [N3CTAR](https://g4ce99.github.io/N3CTAR) built a desktop version you can damage with a mouse. The creatures, trainer and page here are new. Rendering uses [three.js](https://threejs.org) (MIT) and the type is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (SIL OFL). Code is MIT licensed.
