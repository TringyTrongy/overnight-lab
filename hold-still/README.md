# Hold Still

**Three seconds of video, squeezed into one still picture and 256 colours that change.**

[Open it](https://tringytrongy.github.io/overnight-lab/hold-still/) and use your camera, a video of yours, or the built-in samples. It all happens in the browser and nothing is uploaded.

![A turning globe, the one picture inside it, and its film](docs/card.png)

Left: a frame of the squeezed clip. Right: the only picture it contains, with each number given its own flat colour. Below: the film, where each row is one of the 256 colours over three seconds. The picture and the film are the whole video.

## How it works

Look down through a clip at a single pixel and you see a *path*: the colour it takes at every moment. A 320 by 240 clip has 76,800 paths. This keeps 256.

1. **Follow every pixel.** Each path goes through a cosine transform along time, and only the 14 slowest terms per channel are compared. That keeps the search small.
2. **Choose 256 paths** with k-means, started far apart with k-means++. Moving pixels are sampled more often than still ones, because dithering covers still areas cheaply.
3. **Paint one picture.** Each pixel gets the number of the path that fits best. What it gets wrong over the whole clip is passed to its neighbours by error diffusion, so dots mix in space and in time.
4. **Average.** Each colour's final path is the mean of the pixels that chose it, at full detail.

The code that does this is about 80 lines: [`src/squeeze.js`](src/squeeze.js). On playback the picture goes to the GPU once and only the 256 colours are sent again.

**Save as a web page** gives you one HTML file with the picture, the film and a tiny player inside. It works offline.

## What it's bad at

Big movements leave ghosts, because one number has to serve everything that passes through its pixel. Camera shake is the worst case. This isn't a better video format either: a modern codec makes smaller files that look better.

## Run it

```sh
cd hold-still
python3 -m http.server 8000                      # then open http://localhost:8000
npm test
node tools/try.mjs clip.mp4 compare.png          # original over result, needs ffmpeg
```

No dependencies and no build step.

## Credits

Colour cycling was an art form on 8-bit machines, and Mark Ferrari is its master. Fitting palette animation to video was explored in [*Automated Palette Cycling Animations*](https://www.scitepress.org/Papers/2024/124325/124325.pdf) (2024), which alternates between the picture and the palettes over many rounds. This is written from scratch and takes a different route. Type is Bricolage Grotesque, under the SIL Open Font License. Code is MIT.
