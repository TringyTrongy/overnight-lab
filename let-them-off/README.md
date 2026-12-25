# Let Them Off First

A packed train, one door, and a choice: wait, or push in. Then the next train comes, and other people have seen what you did.

**[Catch a train](https://tringytrongy.github.io/overnight-lab/let-them-off/)**

![A crowd in red pushing into a train door while people in yellow try to get off](docs/card.jpg)

Tap Wait or Push in. On a keyboard, W and P do the same.

## What it found

There are 26 people getting off and 34 getting on. These are average times to get in, each over 30 different trains:

| People who push | They get in after | The ones who wait get in after | Everyone's average |
| --- | --- | --- | --- |
| 0 | | 20 s | 20 s |
| 1 | 15 s | 23 s | 23 s |
| 4 | 20 s | 32 s | 31 s |
| 12 | 34 s | 55 s | 48 s |
| 20 | 48 s | 73 s | 58 s |
| 34 | 50 s | | 50 s |

Whoever pushes gets in sooner than whoever waits, however many people are doing it. So pushing makes sense for each person. But once they all do it, the pushers themselves take two and a half times as long as they would have by waiting.

It's the prisoner's dilemma, at a train door.

## How it works

`src/crowd.js` moves every person 60 times a second. Each one wants to walk somewhere, keeps a little space from the others, and gets held back by rubbing when they're squashed together. This is called the social force model, and it's an old, standard way to simulate crowds.

- **Waiting** means standing to the side of the door until the people getting off are out.
- **Pushing** means walking at the door as soon as it opens.
- **Jams aren't scripted.** They form because two streams meet in a 1.3 metre gap.

Each time somebody pushes in, three more people copy them on the next train. If nobody pushes, one person gives it a go. That's a rule I made up to keep the game short.

## What's simplified

- **The speeds are set by hand.** With everyone waiting, about two people a second get through the door. In [a lab experiment at University College London](https://discovery-pp.ucl.ac.uk/id/eprint/10075682/3/Fujiyama_Exploring%20the%20Effect%20of%20Boarding%20and%20Alighting%20Ratio%20on%20Passengers%27%20Behaviour%20at%20Metro%20Stations%20by%20Laboratory%20Experiments_VoR.pdf) with 1.6 metre doors, people got on at between one and one and a half a second. So this crowd is a bit quicker than a real one, and the times are for comparing with each other.
- **Nobody talks, gives way, or falls over.** People who are stuck for two seconds turn sideways to squeeze past, which is a guess.
- **The painted lines work perfectly here.** Everyone who sees them waits. Real people don't always.
- **You meet the same eight trains every time.** They were picked because their times came close to the averages.
- **The clock** runs three times faster than real life until you're in, then faster still.

## Run it

No build step. Serve the folder with any static server and open it. `npm test` runs the checks, and works out some of the averages again.

The 3D is three.js. The font is Anek, by Ek Type.
