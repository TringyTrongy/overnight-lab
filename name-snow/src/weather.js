// Every letter is a stretch of weather. The same letter always brings the same weather; the order of the letters makes the flake.
const frac = x => x - Math.floor(x), mix = (a, b, t) => a + (b - a) * t;
export const letters = name => Array.from(name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()).filter(c => /[\p{L}\p{N}]/u.test(c)).slice(0, 24);
const number = c => { const k = c.codePointAt(0); return k >= 65 && k <= 90 ? k - 65 : k >= 48 && k <= 57 ? 26 + k - 48 : k % 97 + 36; };
export function weather(c) { const k = number(c) + 1, u = [.7548777, .5698403, .4142136, .7320508, .2360680, .6457513, .3166248].map((g, i) => frac(k * g + .37 * i)); return { beta: mix(1.06, 1.75, u[0]), alpha: mix(.02, .35, u[1]), theta: mix(.02, .1, u[2]), kappa: mix(.0005, .004, u[3]), mu: mix(.03, .15, u[4]), gamma: mix(.00001, .0004, u[5] ** 2), air: mix(.42, .64, u[6]) }; }
// air that stays put slowly turns damp, so even the driest letter sprouts in the end
export const damp = (w, spent) => w.air + Math.min(.42, Math.max(0, spent - 900) * .00016);
// in words: how eagerly the arms branch in this weather
export const feel = c => { const w = weather(c), v = w.air / w.beta; return v > .42 ? 'damp, feathery branches' : v > .33 ? 'mild, stubby arms' : 'dry, broad plates'; };
