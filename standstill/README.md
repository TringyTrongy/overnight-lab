# Standstill

**This picture never changes. Only its 256 colours do.**

[Open it](https://tringytrongy.github.io/overnight-lab/standstill/)

![One picture at four hours of the day](docs/one-picture.png)

That is one image, shown four times. Each pixel is a number from 0 to 255, and only the table that says which colour each number means has been swapped. The numbers are identical in all four panels.

The live page runs the same trick thirty times a second, so a still picture has a flowing river, falling rain, a full day and night, an aurora, a train crossing a viaduct and a lighthouse beam that sweeps the sky.

![Four scenes](docs/scenes.png)

## Try to catch it out

- **Stop the colours.** Everything freezes, because nothing else was moving.
- **Click the picture** to see the numbers behind the pixels. The colours change and the numbers don't.
- **Point at a colour in the tray** to light up every pixel that uses it.
- **Paint by numbers** swaps in 256 flat colours. Every sun along the sky shows up at once.
- **Paint another** grows a new world from a new seed.
- **Save PNG** gives you a real 8-bit indexed PNG with its colour table.

Keys: `Space` stops and starts the colours, `H` hides the controls, `Esc` closes what's open.

## How it works

Classic colour cycling was drawn by hand by artists who planned every index. Here nothing is drawn by hand, so the planning had to be automated.

1. **Paint with ideas, not colours.** Scenes are painted by code into a grid of *slots*. A slot is a colour written as a function of the hour, the weather and the clock: "wet rock facing west, half in haze", "ripple 5 of 8 over a reflection of that rock". A scene uses between about 1,000 and 17,000 of them. See [`src/scenes`](src/scenes).
2. **Light the slots.** [`src/light.js`](src/light.js) works out the sky, sun, moon and haze for any hour. A rock face that looks east holds the numbers for east, so the sun can move across the land without repainting it.
3. **Squeeze to 256.** [`src/picture.js`](src/picture.js) samples every slot at 61 moments across the day, in dry weather and wet, which turns each one into a vector. Slots that behave alike are merged with k-medoids. Moving things come in many phases and would crowd out the land, so each kind has a quota.
4. **Hide the weather.** Rain, snow, the aurora and the beam must vanish when they're off. The compiler finds the few palette entries that cover the most ground, gives each a set of twins that differ only in that weather, and places a drop only where a twin matches what's already there.
5. **Show it.** The picture is uploaded to the GPU once as 8-bit numbers. Each frame after that sends 1,024 bytes: 256 colours. A worker does the painting and the colour sums, so the page stays smooth.

There are no dependencies and no build step.

## Run it

```sh
cd standstill
python3 -m http.server 8000     # then open http://localhost:8000
npm test                        # paints every scene at several shapes and seeds
node tools/render.mjs tarn --hours 6.3,12,18.2,23 --out sheet.png
```

## Known limits

- Large flat areas show ordered dithering. 256 colours for a whole day doesn't leave many for a smooth sky.
- When the window changes shape a lot, the scene is painted again to fit.
- A dry sky can show a very faint trace of the discs where the sun will be later.

## Credits

Inspired by the colour-cycled scenes of Mark Ferrari, who explains the craft in his GDC talk [*8 Bit & '8 Bitish' Graphics*](https://gdcvault.com/play/1023586/8-Bit-8-Bitish-Graphics), and by Joseph Huckaby's Canvas Cycle, which brought them to the browser. No art or code of theirs is used here. The idea of fitting palette animation by clustering how colours behave over time is related to [*Automated Palette Cycling Animations*](https://www.scitepress.org/Papers/2024/124325/124325.pdf) (2024), which does it for video.

Type is [Departure Mono](https://fontsource.org/fonts/departure-mono/about) by Helena Zhang, under the SIL Open Font License. Code is MIT.
