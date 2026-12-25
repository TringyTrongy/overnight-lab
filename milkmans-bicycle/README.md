# The Milkman's Bicycle

A bicycle can balance by itself, with nobody on it, as long as it's going at the right speed. This one has run off without its milkman. It won't fall over, but it can't see the path, so you blow on it to keep it out of the rice.

**[Let it go](https://tringytrongy.github.io/overnight-lab/milkmans-bicycle/)**

![A bicycle with milk cans and no rider on a red path through paddy fields, with its milkman running after it](docs/card.jpg)

Hold Blow left or Blow right, or use the arrow keys. The dots show where it's heading if you leave it alone.

## What it shows

- **Between 16 and 19 km/h it looks after itself.** Knock it, and it wobbles and straightens up.
- **Slower than that, it wobbles more and more** until it falls. **Faster, it doesn't wobble, but it leans over very slowly** and doesn't come back.
- **It does this by steering.** When it starts to fall to the right, its handlebars turn to the right, and that brings the wheels back underneath it.
- **Lock the handlebars and it falls over in about 3 seconds**, at the same speed and with the same spinning wheels.

## How it works

`src/bike.js` uses the equations from [Meijaard, Papadopoulos, Ruina and Schwab, 2007](https://repository.tudelft.nl/record/uuid:3946fbc1-1855-457d-b230-806074d2bf38), which are the standard way to work out a bicycle's balance. They treat it as four solid parts: two wheels, a frame, and the handlebars with the fork.

The paper gives a full set of numbers for one bicycle, so that people can check their own version. The tests here check this one against them. The equations match to about 12 digits, and that bicycle balances itself between 4.29 and 6.02 metres a second, as it should.

The milkman's bicycle uses the same equations with its own weights and lengths, and two 8 kilo milk cans hung either side of the back wheel.

The dots come from running the same equations 2.6 seconds ahead.

## What's simplified

- **The weights and lengths are my estimates** for a heavy steel roadster. They decide the 16 to 19 km/h. The paper's own bicycle, which is made to carry a rider, manages 15 to 22.
- **The equations are for small leans.** They're less accurate once it's leaning a lot, just before it falls.
- **The milk doesn't slosh**, and tyres never slip.
- **The path slopes gently**, which is what keeps it moving and changes its speed. It's drawn flat.
- **The wind only pushes the frame sideways**, and it's stronger or weaker than real breath, depending on who's blowing.

## Run it

No build step. Serve the folder with any static server and open it. `npm test` runs the checks.

The 3D is three.js. The fonts are Yatra One and Hind.
