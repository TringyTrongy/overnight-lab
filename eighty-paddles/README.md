# Eighty Paddles

**A Kerala snake boat race. You don't paddle. You keep the beat for the eighty people who do.**

[Race](https://tringytrongy.github.io/overnight-lab/eighty-paddles/)

![Four long black snake boats racing past palms and a crowd](docs/card.jpg)

Tap anywhere, or press any key, to bring the pole down on the deck. The crew rows to it. Start slow, get quicker, and find the quickest beat that they can all still follow.

## The boat

A race-day snake boat, a chundan vallam, is about 125 feet long and 5 feet wide. [Kerala Tourism's list of them](https://www.keralatourism.org/champions-boat-league/snake-boats) gives 83 to 91 paddlers, five steersmen and seven or more singers in each, and on one boat, two people whose whole job is to beat the rhythm with a pole. Here, that's you.

## Why the beat matters

Nothing here has a rule that says "be in time". [`src/boat.js`](src/boat.js) works out all eighty paddlers one by one, in all four boats.

- **Everyone's different.** Some pick up a new beat quickly and some don't, and everyone's arms have a top speed.
- **They listen, and they watch.** Each one follows the pole, the back in front of them and the person beside them.
- **Sound takes time.** The beat reaches the ends of the boat about a twentieth of a second after the middle. It's why the paddles go in like a wave.
- **They sit close.** It's 78 cm to the next person, and a paddle swings 64 cm each way. In time, that's fine. Out of time, two paddles meet, turn red, and drag in the water.
- **They get tired.** Past about 235 watts each, they're using up what they've got. Tired arms are slower and less exact.

A paddle only pushes when it's moving backwards faster than the boat is moving forwards. So a slow beat gives a slow boat, however well they keep together. A beat that's too quick gives you eighty people hitting each other. The best one is somewhere around 110, and the last few beats are where it goes wrong.

The tests check that a quicker beat is a quicker boat up to a point and much slower past it, that shaky hands on the pole cost time, that the crew drifts apart if you stop, and that the stroke runs along the boat as a wave.

## What's simplified

- The race is 500 metres. The real course for the Nehru Trophy in Alappuzha is [about 1.4 km](https://en.wikipedia.org/wiki/Nehru_Trophy_Boat_Race), and the winners do it faster than anyone here.
- The boat's weight, the drag and what a paddle can push are my estimates, set so that the speeds come out believable.
- The boats only go straight. The steersmen are there for the look of it.

The place is made up. So is the song.

## Run it

```sh
cd eighty-paddles
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No build step.

## Credits

[three.js](https://threejs.org) draws it, cut down to the parts used here (MIT). The typefaces are Shrikhand by Jonny Pinhorn and Manjari by the Manjari Project at Swathanthra Malayalam Computing, both under the SIL Open Font License. The boats, the people and the sounds are all made by the code here. Code is MIT.
