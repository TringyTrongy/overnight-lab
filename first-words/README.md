# First Words

**A small language model is born in your browser and learns to write. Every time it gets better, a pencil mark goes up on the door frame.**

[Open it](https://tringytrongy.github.io/overnight-lab/first-words/)

![Left, what the model writes now. Right, a growth chart from random letters at birth to word-like Shakespeare at 40%](media/cover.jpg)

It reads Shakespeare and plays one game over and over: guess the next letter. At birth it types random letters. After a second or two it has found spaces and common endings, a little later short words, line breaks, and names in capitals followed by a colon.

- Letters are darker when it was surer of them. Point at one to see what else it considered.
- **Start it off** with a few words of your own and it carries on.
- **Read my own text** starts it again from nothing on whatever you paste. The text stays on your device.

## How it works

The network looks at the last 20 letters. Each letter becomes 16 numbers, two hidden layers of 192 with a skip connection follow, and out comes a chance for every letter in the alphabet. That is 112,576 weights for Shakespeare's 64 letters. A round of practice is 64 random places in the text, with Adam doing the updates.

The height on the door frame is how often its first guess is right on the last part of the text, which it never practises on. In our test run it stood at 45% after 4,000 rounds and 50% after 16,000. It is a plain feed-forward model in the spirit of [Bengio and others (2003)](https://www.jmlr.org/papers/v3/bengio03a.html), not a transformer.

`src/lm.c` holds the forward pass, backpropagation, Adam and the quiz in about a hundred lines of C, compiled to 15 KB of WebAssembly with SIMD. It runs in a worker.

It writes nonsense, and now and then nonsense can look like a rude word.

## Build and test

```sh
npm install
npm run wasm            # needs clang with the wasm32 target
npm run build
npm test                # checks the gradients, then that it learns
node test/hands.mjs     # uses the page like a visitor (needs Playwright and Chromium)
```

## Credits

The text is the first 640,000 letters of the [Tiny Shakespeare](https://github.com/karpathy/char-rnn) collection, from plays in the public domain. The type is [Gochi Hand](https://github.com/huertatipografica/gochihand), [Literata](https://github.com/googlefonts/literata) and [Onest](https://github.com/simpals/onest) (SIL OFL). Code is MIT licensed.
