# Talking Pot

**Speak, and a clay pot rises on the wheel. The ridges on its wall are the sound of your voice, so the pot can say it back.**

[Open it](https://tringytrongy.github.io/overnight-lab/talking-pot/)

![A celadon-glazed pot covered in small ridges, on a potter's wheel](media/cover.jpg)

In 1969 a letter called "Acoustic Recordings from Antiquity" suggested that old pots might have recorded the workshop around them by accident. Nobody has convincingly pulled words out of an ancient pot. This one does it on purpose.

- **Speak to the clay** records up to six seconds. A word makes a bowl, a long sentence makes a vase.
- **Play the pot** reads the sound back from the 3D shape. Your recording is not used.
- **Rub it smooth** and the sound drops out where your thumb was.
- **Save pot** gives you an STL file. There is no audio in it, only triangles. Open it on the page and it talks.
- Four glazes: `?glaze=celadon`, `cobalt`, `oxblood` or `tenmoku`.

Everything runs on your device. A saved pot does contain your voice, so share it like a recording.

## How it works

The outer wall is a single spiral of points, 512 to a turn, with 2 mm between turns. Each point is one sound sample, 8,000 a second, and sticks out or dips in by up to 1.4 mm. Quiet syllables are brought up a little first, the way a voice recorder does it. Loudness also shapes the silhouette, but so slowly that it stays below anything you can hear. A foot, a lip and an inside make it a closed solid.

To listen, `trace()` takes the bare corner points of the triangles, in any order. On the spiral every point has a height of its own, while the points of the foot, lip and inside share theirs in rings. Sorting the lonely heights gives the groove from start to finish. Distance from the axis, minus the slow curve of the pot, is the sound.

`src/pot.js` holds both directions. `npm test` makes a pot, checks that it is a closed solid, shuffles all the triangles of its STL file and reads the sound back.

It has not been 3D printed. The ridges are finer than many printers can make.

## Build and test

```sh
npm install
npm run build
npm test
node test/hands.mjs     # speaks into a pretend microphone (needs Playwright, Chromium, ffmpeg)
```

## Credits

Rendering uses [three.js](https://threejs.org) (MIT). The type is [Caprasimo](https://github.com/docrepair-fonts/caprasimo-fonts) and [Figtree](https://github.com/erikdkennedy/figtree) (SIL OFL). The sample voice was made with [eSpeak NG](https://github.com/espeak-ng/espeak-ng); the birdsong and drums are made by a few lines of code. Code is MIT licensed.
