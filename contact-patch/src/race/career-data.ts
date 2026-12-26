// The career as data. Nothing here names a car or a circuit: classes, ratings and themes are matched with whatever the game ships.
import type { CarClassId, CarUpgrades, ThemeId } from '../core/types';

export type WeatherKind = 'dry' | 'hot' | 'cold' | 'overcast' | 'showers' | 'wet' | 'drying' | 'dusk' | 'night' | 'any';
export const WEATHER_LABEL: Record<Exclude<WeatherKind, 'any'>, string> = { dry: 'Dry', hot: 'Hot and dry', cold: 'Cold and dry', overcast: 'Overcast', showers: 'Showers about', wet: 'Wet', drying: 'Wet, drying out', dusk: 'Into the dusk', night: 'Under the lights' };
/** Which skies suit a place, for rounds that leave it open. Repeats make a sky more likely. */
export const THEME_WEATHER: Record<ThemeId, Exclude<WeatherKind, 'any'>[]> = { coast: ['dry', 'dry', 'overcast', 'showers', 'dusk'], teahills: ['overcast', 'showers', 'wet', 'dry', 'drying'], desert: ['hot', 'hot', 'dry', 'dusk', 'night'], forest: ['dry', 'overcast', 'showers', 'drying', 'cold'], alpine: ['cold', 'dry', 'overcast', 'wet', 'dry'], city: ['dry', 'overcast', 'dusk', 'night', 'showers'] };
/** Typical afternoon air temperature, °C, and how much of the sun the road soaks up. */
export const THEME_CLIMATE: Record<ThemeId, { air: number; sun: number }> = { coast: { air: 22, sun: 11 }, teahills: { air: 19, sun: 8 }, desert: { air: 34, sun: 18 }, forest: { air: 17, sun: 8 }, alpine: { air: 10, sun: 9 }, city: { air: 25, sun: 12 } };

export interface RoundSpec { theme: ThemeId; weather: WeatherKind; /** Race length against the season's usual. */ length?: number; /** Points and prize money count double. */ double?: boolean }
export interface SeasonSpec {
  id: string; name: string; tier: 1 | 2 | 3 | 4 | 5; blurb: string;
  /** Main class of the field. 'formula' is split in junior (slower) and premier (faster) by rating. */
  cls: CarClassId; formula?: 'junior' | 'premier';
  /** Highest rating allowed as a multiple of the slowest car of the class, and a second class that may enter as an underdog. */
  spread?: number; guest?: { cls: CarClassId; minShare: number };
  field: number; minutes: number; speed: number;          // cars on the grid, race length, typical average speed m/s
  rounds: RoundSpec[]; mandatoryPit?: boolean; timeScale?: number;
  after: string | null; alsoAfter?: string; minReputation: number;
  /** An average season earns this share of the price of the car needed for another season (or this one). */
  funds: { season: string; share: number };
  /** Entry fee as a share of an average race's money. */
  fee: number;
  /** Mean computer driver skill, and points for the first places. */
  skill: number; aggression: number; points: number[];
}
const P10 = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], P8 = [15, 12, 10, 8, 6, 4, 2, 1];
export const SEASONS: SeasonSpec[] = [
  { id: 'club-cup', name: 'Club Cup', tier: 1, blurb: 'Everyday cars, borrowed vans, real racing. No entry fee, and the club keeps you going when money runs out.', cls: 'club', field: 10, minutes: 6, speed: 29, after: null, minReputation: 0, funds: { season: 'sport-series', share: 1 }, fee: 0, skill: 0.42, aggression: 0.35, points: P8,
    rounds: [{ theme: 'forest', weather: 'dry' }, { theme: 'coast', weather: 'overcast' }, { theme: 'desert', weather: 'dry' }, { theme: 'alpine', weather: 'any' }] },
  { id: 'sport-series', name: 'Sport Series', tier: 2, blurb: 'Fast road cars on slicks of ambition. The first paddock where people remember your name.', cls: 'sport', spread: 1.16, field: 12, minutes: 8, speed: 36, after: 'club-cup', minReputation: 14, funds: { season: 'junior-formula', share: 1.15 }, fee: 0.4, skill: 0.5, aggression: 0.42, points: P10,
    rounds: [{ theme: 'coast', weather: 'dry' }, { theme: 'city', weather: 'dusk' }, { theme: 'teahills', weather: 'any' }, { theme: 'desert', weather: 'hot' }, { theme: 'forest', weather: 'showers' }] },
  { id: 'junior-formula', name: 'Junior Formula', tier: 3, blurb: 'Light, open and honest. Everybody has the same car, so there is nowhere to hide.', cls: 'formula', formula: 'junior', field: 12, minutes: 8, speed: 42, after: 'sport-series', minReputation: 40, funds: { season: 'gt-sprint', share: 0.95 }, fee: 0.4, skill: 0.57, aggression: 0.5, points: P10,
    rounds: [{ theme: 'forest', weather: 'dry' }, { theme: 'desert', weather: 'any' }, { theme: 'coast', weather: 'showers' }, { theme: 'alpine', weather: 'cold' }, { theme: 'city', weather: 'dry' }] },
  { id: 'gt-sprint', name: 'GT Sprint', tier: 3, blurb: 'Big wings, short races, bent panels. A well-built sport car may enter, if you dare.', cls: 'gt', guest: { cls: 'sport', minShare: 0.78 }, field: 12, minutes: 10, speed: 45, after: 'sport-series', minReputation: 60, funds: { season: 'prototype-cup', share: 0.5 }, fee: 0.4, skill: 0.61, aggression: 0.55, points: P10,
    rounds: [{ theme: 'desert', weather: 'dusk' }, { theme: 'coast', weather: 'any' }, { theme: 'forest', weather: 'wet' }, { theme: 'city', weather: 'dry' }, { theme: 'teahills', weather: 'overcast' }] },
  { id: 'gt-endurance', name: 'GT Endurance', tier: 4, blurb: 'Longer races with a compulsory pit stop, from late sun into the dark. Tyres and fuel decide it.', cls: 'gt', field: 10, minutes: 20, speed: 44, mandatoryPit: true, timeScale: 9, after: 'gt-sprint', minReputation: 90, funds: { season: 'prototype-cup', share: 0.85 }, fee: 0.4, skill: 0.69, aggression: 0.4, points: P10,
    rounds: [{ theme: 'coast', weather: 'dusk' }, { theme: 'desert', weather: 'night' }, { theme: 'alpine', weather: 'drying' }, { theme: 'forest', weather: 'any', length: 1.3 }] },
  { id: 'prototype-cup', name: 'Prototype Cup', tier: 4, blurb: 'Closed cockpits, endless grip, and corners you used to brake for.', cls: 'proto', field: 10, minutes: 12, speed: 52, after: 'gt-endurance', minReputation: 118, funds: { season: 'premier-formula', share: 1.05 }, fee: 0.4, skill: 0.71, aggression: 0.5, points: P10,
    rounds: [{ theme: 'forest', weather: 'dry' }, { theme: 'coast', weather: 'dusk' }, { theme: 'teahills', weather: 'any' }, { theme: 'desert', weather: 'night' }, { theme: 'alpine', weather: 'showers' }] },
  { id: 'premier-formula', name: 'Premier Formula', tier: 5, blurb: 'The top. Six rounds, and the last one counts double.', cls: 'formula', formula: 'premier', field: 12, minutes: 14, speed: 56, after: 'prototype-cup', alsoAfter: 'junior-formula', minReputation: 150, funds: { season: 'premier-formula', share: 1.6 }, fee: 0.15, skill: 0.72, aggression: 0.55, points: P10,
    rounds: [{ theme: 'desert', weather: 'night' }, { theme: 'coast', weather: 'dry' }, { theme: 'city', weather: 'any' }, { theme: 'alpine', weather: 'cold' }, { theme: 'forest', weather: 'showers' }, { theme: 'teahills', weather: 'any', length: 1.4, double: true }] },
];
/** The last season. Finishing it ends the story; winning it makes a champion. */
export const FINAL_SEASON = 'premier-formula';

// ─── money, all relative to prices, so a new roster or price list needs no new balance
export const MONEY = {
  /** Prize for the first and last place, as multiples of the average race money, and how the places between them fall off. */
  win: 1.75, last: 0.3, curve: 1.45,
  /** Championship bonus for the first five, in average races. */
  season: [1.6, 1, 0.7, 0.45, 0.25],
  /** Winning the same title again pays this much of the usual. */
  repeatWinner: 0.55,
  startCredits: 0.12,                                        // of the starter car's price
  resale: 0.55, resaleCondition: 0.2, upgradeResale: 0.35,   // share of the price, how much of it depends on condition, share of parts
  repair: 0.2,                                               // of the price for a car in ruins
  wear: 0.05, retireDamage: 0.2,                             // condition lost per race, and extra after a retirement when the damage is not known
} as const;
export const REPUTATION = { win: 7, last: 0.6, curve: 1.3, objective: 0.6, title: [8, 5, 3, 1], retire: -0.5, dirty: -1, withdraw: -3 } as const;
/** Part prices as a share of the car's price, levels 1 to 3. */
export const UPGRADES: Record<keyof CarUpgrades, { name: string; blurb: string; price: [number, number, number] }> = {
  engine: { name: 'Engine', blurb: 'Five percent more torque per step.', price: [0.08, 0.13, 0.19] }, tyres: { name: 'Tyres', blurb: 'Better rubber: more grip everywhere.', price: [0.07, 0.11, 0.16] }, weight: { name: 'Weight', blurb: 'Less to carry, stop and turn.', price: [0.05, 0.08, 0.12] },
  aero: { name: 'Aerodynamics', blurb: 'More downforce, less lift.', price: [0.04, 0.07, 0.1] }, brakes: { name: 'Brakes', blurb: 'Stronger and slower to fade.', price: [0.03, 0.05, 0.08] }, gearbox: { name: 'Gearbox', blurb: 'Quicker shifts, less lost on the way.', price: [0.03, 0.05, 0.07] },
};
export const PART_IDS = Object.keys(UPGRADES) as (keyof CarUpgrades)[];

// ─── rivals
export interface Personality { id: string; label: string; line: string; aggression: number; consistency: number; wet: number }
export const PERSONALITIES: Personality[] = [
  { id: 'metronome', label: 'Metronome', line: 'The same lap, forty times.', aggression: 0.3, consistency: 0.95, wet: 0.5 }, { id: 'charger', label: 'Charger', line: 'Sees a gap before it is there.', aggression: 0.8, consistency: 0.5, wet: 0.5 },
  { id: 'streaky', label: 'Streaky', line: 'Untouchable on Sunday, lost on Monday.', aggression: 0.5, consistency: 0.1, wet: 0.5 }, { id: 'rain', label: 'Rain dancer', line: 'Smiles when the clouds come.', aggression: 0.4, consistency: 0.7, wet: 0.95 },
  { id: 'fairweather', label: 'Fair weather', line: 'Quick, as long as it is dry.', aggression: 0.45, consistency: 0.7, wet: 0.1 }, { id: 'old-hand', label: 'Old hand', line: 'Knows where you will brake.', aggression: 0.35, consistency: 0.85, wet: 0.7 },
  { id: 'hothead', label: 'Hothead', line: 'Never forgets a pass.', aggression: 0.95, consistency: 0.35, wet: 0.4 }, { id: 'student', label: 'Student', line: 'A little better every weekend.', aggression: 0.4, consistency: 0.6, wet: 0.5 },
];
/** Team colours: matt, distinct, two cars each. */
export const PAINTS = ['#b23a2e', '#2f5d8a', '#d8a52a', '#3f7d56', '#e0ddd4', '#5b4a8a', '#d0692c', '#2b2f33', '#7fb2c4', '#9c3f63', '#8a8f3a', '#6b4a36'];
