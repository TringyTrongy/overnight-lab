// What goes on inside a pressure cooker. Joules, seconds, kilograms, degrees Celsius, bar above the air outside.
export const ROOM = 30, POT = 1.6 * 900, WATER = 4186, LOSS = 2.2, STEAM = 2.2e6, POPS = 1.0, SHUTS = 0.7;
export const FLAMES = { high: 1100, medium: 650, low: 330, off: 0 }; // watts that actually get into the pot
// How long each takes in plain boiling water before it's done, and before it's gone too far, in minutes. These are kitchen estimates.
export const FOODS = {
  dal: { name: 'dal', done: 28, gone: 52, food: 0.2, water: 0.7, says: 'three whistles' }, rice: { name: 'rice', done: 18, gone: 34, food: 0.25, water: 0.5, says: 'two whistles' },
  potatoes: { name: 'potatoes', done: 23, gone: 42, food: 0.6, water: 0.45, says: 'three whistles' }, rajma: { name: 'rajma', done: 52, gone: 95, food: 0.35, water: 0.9, says: 'eight whistles' },
};
// Water's boiling point under pressure, from the Antoine equation, and the other way round. Absolute bar.
export const boils = (bar) => 1810.94 / (8.14019 - Math.log10(bar * 750.062)) - 244.485, presses = (T) => 10 ** (8.14019 - 1810.94 / (T + 244.485)) / 750.062;
// How many times faster food cooks than at 100 degrees. The published figures are 2 times at 0.4 bar, 2.6 at 0.6 and 4.3 at 1.0.
export const speed = (T) => Math.exp(0.0705 * (T - 100));

export function cooker(food) { const f = FOODS[food]; return { food, f, heat: POT + f.water * WATER + f.food * WATER * 0.45, T: ROOM, bar: 0, t: 0, flame: 'off', open: false, whistles: 0, cooked: 0, after: 0, off: null, peak: 0, blow: 0, log: [], next: 0, gone: 0, news: [] }; }
export function step(c, dt) {
  const flow = FLAMES[c.flame]; c.t += dt; let q = flow - LOSS * (c.T - ROOM); if (c.open) { const g = 3.0e-3 * (1 + c.bar) / 2; c.gone += g * dt; q -= g * STEAM; c.blow = 1; } else c.blow = 0; c.T = Math.max(ROOM, c.T + (q * dt) / c.heat);
  c.bar = Math.max(0, presses(c.T) - 1.013); if (!c.open && c.bar >= POPS) { c.open = true; c.whistles++; c.news.push('whistle'); } else if (c.open && c.bar <= SHUTS) { c.open = false; c.news.push('shut'); }
  c.peak = Math.max(c.peak, c.bar); const add = (speed(c.T) * dt) / 60; c.cooked += add; if (c.off !== null) c.after += add; if (c.t >= c.next) { c.next = c.t + 5; c.log.push([c.t / 60, speed(c.T), c.off !== null]); } return c;
}
export const turn = (c, flame) => { if (flame === c.flame) return; c.flame = flame; c.off = flame === 'off' ? c.t : null; if (flame !== 'off') c.after = 0; };
export const lidFree = (c) => c.off !== null && c.bar < 0.02 && c.T < 100.6;
export const verdict = (c) => { const { done, gone } = c.f, k = c.cooked; return k < done * 0.8 ? 'raw' : k < done ? 'firm' : k <= gone ? 'right' : k < gone * 1.35 ? 'soft' : 'mush'; };
export const share = (c) => c.after / c.cooked; // how much of the cooking happened after the flame went off
// Everything from a cold start: this flame, off after this many whistles, then wait for the lid.
export function cook(food, flame, whistles) { const c = cooker(food); turn(c, flame); while (c.t < 4 * 3600) { step(c, 0.25); if (c.off === null && c.whistles >= whistles && !c.open) turn(c, 'off'); if (lidFree(c)) break; } return c; }
