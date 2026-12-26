// Plays whole careers on paper with simple decision rules. Shared by the balance test and by hand-run tuning.
import { Rng } from '../src/core/rng';
import type { CarSpec, TrackDef } from '../src/core/types';
import { Career, simulateResult } from '../src/race/career';
import { FINAL_SEASON, PART_IDS } from '../src/race/career-data';
export interface PlayerModel { name: string; from: number; to: number; /** races until `to` is nearly reached */ learn: number; retire: number; mistakes: number; damage: number; /** share of free money put in parts */ spend: number; careful: boolean }
export const MODELS: Record<string, PlayerModel> = {
  weak: { name: 'weak', from: 0.28, to: 0.5, learn: 45, retire: 0.12, mistakes: 0.35, damage: 0.35, spend: 0.35, careful: true },
  average: { name: 'average', from: 0.44, to: 0.77, learn: 26, retire: 0.06, mistakes: 0.15, damage: 0.18, spend: 0.35, careful: true },
  strong: { name: 'strong', from: 0.66, to: 0.98, learn: 18, retire: 0.03, mistakes: 0.05, damage: 0.08, spend: 0.35, careful: true },
  spender: { name: 'spender', from: 0.42, to: 0.72, learn: 28, retire: 0.1, mistakes: 0.25, damage: 0.4, spend: 1, careful: false },
};
export interface CareerRun { races: number; done: boolean; champion: boolean; seasons: number; minCredits: number; longestStuck: number; perSeason: Record<string, number>; titles: number; credits: number; avgPos: Record<string, number> }
export function playCareer(cars: readonly CarSpec[], tracks: readonly TrackDef[], m: PlayerModel, seed: number, max = 260): CareerRun {
  const c = new Career({ cars, tracks, seed: () => seed }), g = new Rng(seed * 7 + 13), out: CareerRun = { races: 0, done: false, champion: false, seasons: 0, minCredits: Infinity, longestStuck: 0, perSeason: {}, titles: 0, credits: 0, avgPos: {} }; c.begin('Test Driver'); let since = 0; const pos: Record<string, number[]> = {};
  while (out.races < max && !out.done) {
    const all = c.seasons(), S = c.state;
    // Sell what is no longer needed, buy what the next new season asks for, enter the highest season possible
    const open = (id: string) => { const s = all.find(q => q.id === id)!, d = S.completedSeasons; return (!s.unlock.afterSeason || s.unlock.afterSeason in d) && (!s.unlock.alsoAfter || s.unlock.alsoAfter in d) && S.reputation >= s.unlock.minReputation; }, fresh = all.filter(s => open(s.id) && !(s.id in S.completedSeasons)), price = (id: string) => cars.find(k => k.id === id)!.price;
    let pick: string | null = null;
    for (const s of fresh) { if (S.ownedCars.some(o => s.cars.includes(o.carId)) && S.credits >= s.entryFee) { pick = s.id; break; } const best = [...s.cars].sort((a, b) => price(a) - price(b)).map(id => id).filter(id => cars.find(k => k.id === id)!.class === (s.id.startsWith('gt') ? 'gt' : cars.find(k => k.id === id)!.class))[0]; if (!best) continue; const useful = (carId: string) => all.some(q => q.id !== s.id && !(q.id in S.completedSeasons) && q.cars.includes(carId)); const spare = S.ownedCars.filter(o => c.canSell(o.carId).ok && !useful(o.carId)), worth = spare.reduce((a, o) => a + c.sellPrice(o.carId)!, 0); if (S.credits + worth >= price(best) + s.entryFee) { for (const o of spare) if (S.credits < price(best) + s.entryFee) c.sellCar(o.carId); if (c.canBuy(best).ok) { c.buyCar(best); pick = s.id; break; } } }
    if (!pick) { const can = all.filter(s => c.available(s.id).ok); if (!can.length) throw new Error(`stuck: ${JSON.stringify(S)}`); pick = can.sort((a, b) => b.prize[4] * b.rounds.length - a.prize[4] * a.rounds.length)[0].id; }
    c.enter(pick); out.seasons++;
    for (;;) {
      const car = S.ownedCars.find(o => o.carId === S.activeCar)!; if (car.condition < (m.careful ? 0.7 : 0.35) && S.credits > 0) c.repair(car.carId);
      // Parts: most effect first, as long as the budget rule allows
      for (const part of PART_IDS) { const p = c.upgradePrice(car.carId, part); if (p !== null && p <= S.credits * m.spend * (m.careful ? 0.5 : 1)) { c.upgrade(car.carId, part); break; } }
      out.minCredits = Math.min(out.minCredits, S.credits); const cfg = c.nextRace()!, k = 1 - Math.exp((-out.races * 2.2) / m.learn), pace = m.from + (m.to - m.from) * k + 0.05 * g.gauss(), before = Object.keys(S.completedSeasons).length;
      const r = simulateResult(cfg, cars, pace, g, m), me = r.rows.find(q => q.human)!; (pos[pick] ??= []).push(me.position); const o = c.finishRace(r, { damage: g.next() < 0.5 ? m.damage * g.next() * 2 : 0 }); out.races++; out.perSeason[pick] = (out.perSeason[pick] ?? 0) + 1; since++; if (Object.keys(S.completedSeasons).length > before) { out.longestStuck = Math.max(out.longestStuck, since); since = 0; }
      if (o.seasonOver) { if (o.seasonPosition === 1) out.titles++; if (pick === FINAL_SEASON) { out.done = true; out.champion = o.careerOver === 'champion'; } break; } if (out.races >= max) break;
    }
  }
  out.longestStuck = Math.max(out.longestStuck, since); out.credits = c.state.credits; for (const k in pos) out.avgPos[k] = pos[k].reduce((a, b) => a + b, 0) / pos[k].length; return out;
}
export function summary(r: CareerRun[]) { const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))], f = r.filter(x => x.done), R = f.map(x => x.races), mean = (k: string) => { const v = r.map(x => x.avgPos[k]).filter(x => x !== undefined); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; }; return { done: f.length / r.length, p10: q(R, 0.1), median: q(R, 0.5), p90: q(R, 0.9), max: Math.max(...r.map(x => x.races)), champion: r.filter(x => x.champion).length / r.length, titles: +(r.reduce((a, x) => a + x.titles, 0) / r.length).toFixed(1), stuck: Math.max(...r.map(x => x.longestStuck)), min: Math.min(...r.map(x => x.minCredits)), pos: Object.fromEntries(Object.keys(r[0].avgPos).map(k => [k, mean(k)])), per: Object.fromEntries(['club-cup', 'sport-series', 'junior-formula', 'gt-sprint', 'gt-endurance', 'prototype-cup', 'premier-formula'].map(k => [k, +(r.reduce((a, x) => a + (x.perSeason[k] ?? 0), 0) / r.length).toFixed(1)])) }; }
