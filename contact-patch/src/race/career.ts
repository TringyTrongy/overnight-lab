// Career: rules, money, rivals and calendar. Pure state and arithmetic: the same save always gives the same next race. See docs/career.md.
import { clamp, clamp01, lerp } from '../core/math';
import { Rng } from '../core/rng';
import { defaultAssists, type Assists, type CarSpec, type CarUpgrades, type GridEntry, type RaceConfig, type RaceResult, type RaceResultRow, type TrackDef } from '../core/types';
import { CodecError, packText, unpackText, unwrapCode, wrapCode } from './codec';
import { FINAL_SEASON, MONEY, PAINTS, PART_IDS, PERSONALITIES, REPUTATION, SEASONS, THEME_CLIMATE, THEME_WEATHER, UPGRADES, WEATHER_LABEL, type Personality, type SeasonSpec, type WeatherKind } from './career-data';
import { DRIVER_NAMES, TEAM_NAMES } from './names';

export interface CareerSeason { id: string; name: string; tier: number; blurb: string; classLimit: string[]; ratingLimit: number; entryFee: number; rounds: { trackId: string; laps: number; weather: string; /** Points and money count double. */ double?: boolean }[]; prize: number[]; unlock: { afterSeason: string | null; minReputation: number; /** Also needs this season completed. */ alsoAfter?: string };
  ratingMin: number; points: number[]; /** Championship bonus by final position. */ seasonPrize: number[]; field: number; mandatoryPit: boolean; /** Ids of the cars that may enter. */ cars: string[] }
export interface CareerTableRow { driverId: string; name: string; team: string; points: number; wins: number; human: boolean; perRound: (number | null)[]; paint: string; /** Finishing position per round, 0 = retired. */ places: (number | null)[] }
export interface CareerObjective { id: string; text: string; reward: number; done: boolean }
export interface CareerState { started: boolean; driver: string; credits: number; reputation: number; ownedCars: { carId: string; upgrades: CarUpgrades; paint: string; condition: number }[]; activeCar: string; season: string | null; round: number; completedSeasons: Record<string, { position: number; points: number }>; history: { season: string; round: number; position: number; credits: number; date: number }[]; /** Set when the final season has been completed. */ finished: 'champion' | 'finished' | null; races: number }
export interface CareerRival { driverId: string; name: string; country: string; team: string; paint: string; carId: string; personality: string; line: string; /** 0..1 */ skill: number; nemesis: boolean }
export interface RaceExtras { /** Worst body damage of the player's car at the end, 0..1. */ damage?: number }
export interface CareerOutcome { points: number; credits: number; reputation: number; objectives: CareerObjective[]; seasonOver: boolean; seasonPosition: number | null; unlocked: string[]; /** How the credits add up. */ breakdown: { label: string; credits: number }[]; careerOver: 'champion' | 'finished' | null }
type Check = { ok: boolean; reason: string };
export interface CareerApi {
  readonly state: CareerState; seasons(): CareerSeason[]; available(seasonId: string): Check;
  begin(driver: string): void; reset(): void; enter(seasonId: string): void; withdraw(): void;
  table(): CareerTableRow[]; objectives(): CareerObjective[]; nextRace(): RaceConfig | null; upgradePrice(carId: string, part: keyof CarUpgrades): number | null;
  buyCar(carId: string): void; sellCar(carId: string): void; upgrade(carId: string, part: keyof CarUpgrades): void; repair(carId: string): void; setActiveCar(carId: string): void; setPaint(carId: string, paint: string): void;
  /** Applies points, money, reputation and damage. Returns what changed, for the results screen. */
  finishRace(r: RaceResult, extra?: RaceExtras): CareerOutcome;
  exportSave(): string; importSave(code: string): void; subscribe(f: () => void): () => void;
  // Added for the screens
  canBuy(carId: string): Check; canSell(carId: string): Check; /** What the dealer pays, or null for a car that is not yours or not for sale. */ sellPrice(carId: string): number | null; repairPrice(carId: string): number | null; /** Rivals of the season being driven. */ rivals(): CareerRival[];
}
export interface CareerDeps {
  cars: readonly CarSpec[]; tracks: readonly TrackDef[];
  /** Clock for the history list only. */ now?: () => number;
  /** Seed of a new career. The app passes something different each time. */ seed?: () => number;
  assists?: () => Assists; player?: () => { number: number; paint: string };
}

// ─── saved state
interface RoundResult { id: string; points: number; place: number }   // place 0 = did not finish
interface Run { season: string; no: number; field: string[]; results: RoundResult[][] }
interface Save extends CareerState { version: 1; seed: number; starter: string; runs: number; /** Learned pace of the player on the drivers' skill scale, and the help or handicap that follows from results. */ pace: number; adapt: number; talent: Record<string, number>; nemesis: string | null; movers: string[]; run: Run | null; last: Run | null }
export const ME = 'you';
const zeroUp = (): CarUpgrades => ({ engine: 0, brakes: 0, weight: 0, aero: 0, tyres: 0, gearbox: 0 });
const blank = (): Save => ({ version: 1, started: false, driver: '', credits: 0, reputation: 0, ownedCars: [], activeCar: '', season: null, round: 0, completedSeasons: {}, history: [], finished: null, races: 0, seed: 1, starter: '', runs: 0, pace: 0.4, adapt: 0, talent: {}, nemesis: null, movers: [], run: null, last: null });
const HISTORY = 500, MAX_CREDITS = 1e12;

// ─── the pool of rivals: who they are never changes, how good they are does
interface Person { id: string; name: string; country: string; talent: number; character: Personality }
const PEOPLE: Person[] = DRIVER_NAMES.map((d, i) => { const r = new Rng(`rival/${d.name}`); r.next(); return { id: `d${i}`, name: d.name, country: d.country, talent: clamp(0.5 + 0.19 * r.gauss(), 0.08, 0.95), character: PERSONALITIES[Math.floor(r.next() * PERSONALITIES.length)] }; });
const BY_ID = new Map(PEOPLE.map(p => [p.id, p]));

const nice = (v: number) => { if (v <= 0) return 0; const m = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1); return Math.round(v / m) * m; };
/** Value of place p (1..n) between `a` for the winner and `b` for the last. */
const ladder = (p: number, n: number, a: number, b: number, curve: number) => b + (a - b) * (1 - (p - 1) / Math.max(1, n - 1)) ** curve;
/** Rough length of a circuit from its control points, m. */
const roughLength = (t: TrackDef) => { let l = 0; const P = t.points; for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length]; l += Math.hypot(q.x - P[i].x, q.z - P[i].z); } return Math.max(400, l * 1.03); };

interface Resolved { spec: SeasonSpec; cars: CarSpec[]; field: CarSpec[]; min: number; max: number; classes: string[]; money: number; rounds: { track: TrackDef; laps: number; seconds: number; weather: Exclude<WeatherKind, 'any'>; double: boolean }[] }

/** Matches the season data with the cars and circuits that exist. */
function resolve(cars: readonly CarSpec[], tracks: readonly TrackDef[]): Resolved[] {
  if (!cars.length || !tracks.length) throw new Error('A career needs cars and circuits'); const byRating = [...cars].sort((a, b) => a.rating - b.rating || a.price - b.price);
  const out = SEASONS.map((spec, si): Resolved => {
    let main = byRating.filter(c => c.class === spec.cls);
    if (spec.formula && main.length > 1) { let cut = 1, gap = -1; for (let i = 1; i < main.length; i++) if (main[i].rating - main[i - 1].rating > gap) { gap = main[i].rating - main[i - 1].rating; cut = i; } main = spec.formula === 'junior' ? main.slice(0, cut) : main.slice(cut); }
    if (!main.length) { const k = Math.round(((spec.tier - 1) / 4) * (byRating.length - 1)); main = [byRating[k]]; } // no car of that class: the nearest step of the ladder
    if (spec.spread) main = main.filter(c => c.rating <= main[0].rating * spec.spread!); const guests = spec.guest ? byRating.filter(c => c.class === spec.guest!.cls && c.rating >= main[0].rating * spec.guest!.minShare && c.rating < main[0].rating && !main.includes(c)) : [], all = [...guests, ...main];
    const pool = spec.mandatoryPit && tracks.some(t => t.pit) ? tracks.filter(t => t.pit) : tracks, used = new Map<string, number>();
    const rounds = spec.rounds.map((r, ri) => {
      const fit = (t: TrackDef, i: number) => (used.get(t.id) ?? 0) * 100 + (t.theme === r.theme ? 0 : 10) + ((i + si + ri * 3) % pool.length) / pool.length, track = pool.reduce((b, t, i) => (fit(t, i) < fit(b, pool.indexOf(b)) ? t : b), pool[0]); used.set(track.id, (used.get(track.id) ?? 0) + 1);
      const len = roughLength(track), laps = clamp(Math.round((spec.minutes * 60 * (r.length ?? 1) * spec.speed) / len), 3, 60), sky = THEME_WEATHER[track.theme], weather = r.weather === 'any' ? sky[new Rng(`sky/${spec.id}/${ri}`).int(0, sky.length - 1)] : r.weather === 'hot' && THEME_CLIMATE[track.theme].air < 24 ? 'dry' : r.weather;
      return { track, laps, seconds: (laps * len) / spec.speed, weather, double: !!r.double };
    });
    return { spec, cars: all, field: main, min: Math.min(...all.map(c => c.rating)), max: Math.max(...all.map(c => c.rating)), classes: [...new Set(all.map(c => c.class))], money: 0, rounds };
  });
  // Average race money: what an average season must earn, spread over its rounds
  const price = (id: string) => { const r = out.find(q => q.spec.id === id)!; return Math.min(...r.field.map(c => c.price)); };
  for (const r of out) r.money = Math.max(price(r.spec.funds.season) * r.spec.funds.share, Math.min(...r.field.map(c => c.price)) * 0.35) / (r.rounds.reduce((a, q) => a + (q.double ? 2 : 1), 0) + 0.6); return out;
}

const STEP_LOSS = (condition: number) => (condition < 0.3 ? 2 : condition < 0.6 ? 1 : 0);
/** A tired car does not get all it should out of its parts. */
export const wornUpgrades = (u: CarUpgrades, condition: number): CarUpgrades => { const o = zeroUp(), l = STEP_LOSS(condition); for (const k of PART_IDS) o[k] = Math.max(0, u[k] - l); return o; };
/** Share of rating gained by parts: the same weights as applyUpgrades in src/cars. */
const upgradeShare = (u: CarUpgrades) => 0.022 * u.engine + 0.006 * u.brakes + 0.014 * u.weight + 0.01 * u.aero + 0.018 * u.tyres + 0.004 * u.gearbox;
/** How much a car difference is worth on the drivers' skill scale. */
export const carEdge = (rating: number, u: CarUpgrades, against: number) => 0.9 * ((rating * (1 + upgradeShare(u))) / against - 1);

interface Kit { team: string; paint: string; car: CarSpec; number: number; up: CarUpgrades }
export class Career implements CareerApi {
  private kitCache: { key: string; kit: Kit[] } | null = null;
  private s: Save = blank(); private d: CareerDeps; private r: Resolved[]; private car: Map<string, CarSpec>; private subs = new Set<() => void>(); private cache: { key: string; cfg: RaceConfig; ids: string[] } | null = null;
  constructor(deps: CareerDeps) { this.d = deps; this.r = resolve(deps.cars, deps.tracks); this.car = new Map(deps.cars.map(c => [c.id, c])); }
  get state(): CareerState { return this.s; }
  subscribe(f: () => void) { this.subs.add(f); return () => void this.subs.delete(f); }
  private changed() { this.cache = null; for (const f of [...this.subs]) f(); }
  private res(id: string | null): Resolved { const r = this.r.find(q => q.spec.id === id); if (!r) throw new Error('There is no such season'); return r; }
  private own(id: string) { return this.s.ownedCars.find(c => c.carId === id) ?? null; }
  private rng(...k: (string | number)[]) { const r = new Rng([this.s.seed, ...k].join('/')); r.next(); return r; }

  // ─── seasons
  private pay(r: Resolved) { return r.money * (this.s.completedSeasons[r.spec.id]?.position === 1 ? MONEY.repeatWinner : 1); }
  private prizes(r: Resolved) { const m = this.pay(r); return Array.from({ length: r.spec.field }, (_, i) => nice(m * ladder(i + 1, r.spec.field, MONEY.win, MONEY.last, MONEY.curve))); }
  private fee(r: Resolved) { return nice(r.money * r.spec.fee); }
  seasons(): CareerSeason[] {
    return this.r.map(r => ({ id: r.spec.id, name: r.spec.name, tier: r.spec.tier, blurb: r.spec.blurb, classLimit: r.classes, ratingLimit: r.max, ratingMin: r.min, entryFee: this.fee(r), rounds: r.rounds.map(q => ({ trackId: q.track.id, laps: q.laps, weather: WEATHER_LABEL[q.weather], ...(q.double ? { double: true } : {}) })), prize: this.prizes(r), points: [...r.spec.points], seasonPrize: MONEY.season.map(v => nice(v * this.pay(r))), field: r.spec.field, mandatoryPit: !!r.spec.mandatoryPit, cars: r.cars.map(c => c.id), unlock: { afterSeason: r.spec.after, minReputation: r.spec.minReputation, ...(r.spec.alsoAfter ? { alsoAfter: r.spec.alsoAfter } : {}) } }));
  }
  private locked(r: Resolved): string | null {
    const done = this.s.completedSeasons; for (const k of [r.spec.after, r.spec.alsoAfter]) if (k && !Object.hasOwn(done, k)) return `Complete the ${this.res(k).spec.name} first`;
    return this.s.reputation < r.spec.minReputation ? `Needs reputation ${r.spec.minReputation}. You have ${Math.floor(this.s.reputation)}.` : null;
  }
  private eligible(r: Resolved) { return this.s.ownedCars.filter(o => r.cars.some(c => c.id === o.carId)); }
  available(id: string): Check {
    const r = this.r.find(q => q.spec.id === id), no = (reason: string) => ({ ok: false, reason }); if (!r) return no('There is no such season'); if (!this.s.started) return no('Start a career first'); if (this.s.season) return no(this.s.season === id ? 'You are in this season' : 'Finish or leave your current season first');
    const l = this.locked(r); if (l) return no(l); if (!this.eligible(r).length) return no(`You need a car that may enter: ${r.cars.map(c => c.name).join(', ')}`); if (this.s.credits < this.fee(r)) return no(`The entry fee is ${this.fee(r).toLocaleString('en-GB')}. You have ${Math.floor(this.s.credits).toLocaleString('en-GB')}.`); return { ok: true, reason: '' };
  }
  begin(driver: string): void {
    const s = blank(), club = [...this.r[0].field].sort((a, b) => a.price - b.price)[0]; s.started = true; s.driver = cleanName(driver); s.seed = (this.d.seed?.() ?? 1) >>> 0 || 1; s.starter = club.id; s.activeCar = club.id; s.credits = nice(club.price * MONEY.startCredits);
    s.ownedCars = [{ carId: club.id, upgrades: zeroUp(), paint: this.d.player?.().paint ?? club.body.defaultPaint, condition: 0.85 }]; this.s = s; this.changed();
  }
  reset(): void { this.s = blank(); this.changed(); }
  enter(id: string): void {
    const a = this.available(id); if (!a.ok) throw new Error(a.reason); const s = this.s, r = this.res(id), el = this.eligible(r); if (!el.some(c => c.carId === s.activeCar)) s.activeCar = [...el].sort((a, b) => this.rated(b) - this.rated(a))[0].carId;
    const start = this.own(s.starter); if (start && start.condition < 0.6) start.condition = 0.6; // the club lends a hand with its own car
    s.credits -= this.fee(r); s.runs++; s.season = id; s.round = 0; s.run = { season: id, no: s.runs, field: this.pickField(r), results: [] }; s.last = null; this.changed();
  }
  withdraw(): void { const s = this.s; if (!s.season) return; s.last = s.run; s.run = null; s.season = null; s.round = 0; s.reputation = Math.max(0, s.reputation + REPUTATION.withdraw); this.changed(); }
  private rated(o: { carId: string; upgrades: CarUpgrades }) { return (this.car.get(o.carId)?.rating ?? 0) * (1 + upgradeShare(o.upgrades)); }

  // ─── rivals
  private talent(id: string) { return this.s.talent[id] ?? BY_ID.get(id)!.talent; }
  /** Old acquaintances first, then regulars of this season (mostly the same people every year). */
  private pickField(r: Resolved): string[] {
    const s = this.s, n = r.spec.field - 1, f = [...new Set([s.nemesis, ...s.movers])].filter((x): x is string => !!x && BY_ID.has(x)).slice(0, 3), me = s.driver.toLowerCase();
    const want = (p: Person) => new Rng(`${s.seed}/reg/${r.spec.id}/${p.id}`).next() + 0.35 * new Rng(`${s.seed}/reg/${r.spec.id}/${p.id}/${s.runs}`).next() - Math.abs(this.talent(p.id) - (0.38 + 0.05 * r.spec.tier)) * 0.9;
    for (const p of PEOPLE.map(p => ({ p, w: want(p) })).sort((a, b) => b.w - a.w)) if (f.length < n && !f.includes(p.p.id) && p.p.name.toLowerCase() !== me) f.push(p.p.id); return f;
  }
  /** Fixed for the season: team, colours, car and number of each rival. */
  private kit(run: Run): Kit[] {
    const pn = this.d.player?.().number ?? 27, ck = `${this.s.seed}/${run.season}/${run.no}/${pn}`; if (this.kitCache?.key === ck) return this.kitCache.kit; const r = this.res(run.season), g = this.rng('kit', run.season, run.no), t = g.shuffle([...TEAM_NAMES]), pt = g.shuffle([...PAINTS]), used = new Set([pn]), top = [...r.field].sort((a, b) => b.rating - a.rating), k0 = g.int(0, top.length - 1);
    const kit = run.field.map((_, i): Kit => { let num = g.int(2, 99); while (used.has(num)) num = (num % 98) + 2; used.add(num); const up = zeroUp(), k = i >> 1; for (const p of PART_IDS) up[p] = clamp(Math.floor(g.next() * 1.7), 0, 2); return { team: t[k % t.length], paint: pt[k % pt.length], car: top[(k + k0) % top.length], number: num, up }; }); this.kitCache = { key: ck, kit }; return kit;
  }
  /** Skill of a rival in one race: talent, the level of the series, form of the day, love of rain, and the mild adjustment to the player. */
  private form(run: Run, id: string, round: number, wet: number): number { const r = this.res(run.season), p = BY_ID.get(id)!, g = new Rng(`${this.s.seed}/form/${run.no}/${round}/${id}`); g.next(); return clamp(r.spec.skill + (this.talent(id) - 0.5) * 0.36 + this.s.adapt + g.gauss() * 0.055 * (1.1 - p.character.consistency) + (p.character.wet - 0.5) * 0.14 * wet, 0.12, 0.985); }
  rivals(): CareerRival[] { const run = this.s.run ?? this.s.last; if (!run) return []; const r = this.res(run.season), k = this.kit(run); return run.field.map((id, i) => { const p = BY_ID.get(id)!; return { driverId: id, name: p.name, country: p.country, team: k[i].team, paint: k[i].paint, carId: k[i].car.id, personality: p.character.label, line: p.character.line, skill: clamp01(r.spec.skill + (this.talent(id) - 0.5) * 0.36), nemesis: id === this.s.nemesis }; }).sort((a, b) => b.skill - a.skill); }

  // ─── the next race
  nextRace(): RaceConfig | null { return this.build()?.cfg ?? null; }
  private build(): { key: string; cfg: RaceConfig; ids: string[] } | null {
    const s = this.s, run = s.run; if (!run || !s.season) return null; const mine = this.own(s.activeCar); if (!mine) return null; const key = `${run.no}/${s.round}/${s.activeCar}/${mine.condition}/${mine.paint}/${JSON.stringify(mine.upgrades)}`; const pl = this.d.player?.(), asst = this.d.assists?.() ?? defaultAssists(), full = key + JSON.stringify(asst) + pl?.number;
    if (this.cache?.key === full) return this.cache; const r = this.res(s.season), q = r.rounds[s.round], sky = this.sky(r, s.round), kit = this.kit(run), wet = Math.max(sky.env.wetness ?? 0, sky.env.rain ?? 0), up = wornUpgrades(mine.upgrades, mine.condition), g = this.rng('grid', run.no, s.round), ref = r.field.reduce((a, c) => a + c.rating, 0) / r.field.length;
    // Qualifying is not driven: rivals line up by form with some luck, the player where recent results say
    const slots: { id: string; q: number; e: GridEntry }[] = run.field.map((id, i) => { const p = BY_ID.get(id)!, skill = this.form(run, id, s.round, wet); return { id, q: skill + carEdge(kit[i].car.rating, kit[i].up, ref) + 0.035 * g.gauss(), e: { name: p.name, carId: kit[i].car.id, paint: kit[i].paint, number: kit[i].number, team: kit[i].team, upgrades: kit[i].up, ai: { skill: Math.round(skill * 1000) / 1000, aggression: Math.round(clamp01(lerp(r.spec.aggression, p.character.aggression, 0.6)) * 1000) / 1000, seed: g.int(1, 2 ** 30) } } }; });
    slots.push({ id: ME, q: s.pace - 0.02 + 0.035 * g.gauss(), e: { name: s.driver, carId: mine.carId, paint: mine.paint, number: pl?.number ?? 27, team: `${s.driver.split(' ').at(-1)} Racing`, upgrades: up, ai: null } }); slots.sort((a, b) => b.q - a.q);
    const cfg: RaceConfig = { kind: 'race', track: q.track.id, laps: q.laps, entries: slots.map(x => x.e), env: sky.env, ...(sky.weather ? { weather: sky.weather } : {}), rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: !!r.spec.mandatoryPit && !!q.track.pit, flags: true }, assists: { ...asst }, timeScale: r.spec.timeScale ?? 1, seed: g.int(1, 2 ** 30) };
    return (this.cache = { key: full, cfg, ids: slots.map(x => x.id) });
  }
  private sky(r: Resolved, round: number): { env: RaceConfig['env']; weather: RaceConfig['weather'] } {
    const q = r.rounds[round], g = this.rng('sky', this.s.run!.no, round), c = THEME_CLIMATE[q.track.theme], T = q.seconds, k = q.weather, scale = r.spec.timeScale ?? 1, span = (T * scale) / 3600;
    const tod = k === 'night' ? 21 + g.range(0, 1) : k === 'dusk' ? 19 - Math.min(2.5, span * 0.7) + g.range(-0.4, 0.2) : 11 + g.range(0, 4.5), sun = clamp01(Math.sin(((tod - 6.3) / 13) * Math.PI)), cloud = k === 'hot' ? g.range(0, 0.15) : k === 'dry' || k === 'dusk' || k === 'night' ? g.range(0.05, 0.4) : k === 'cold' ? g.range(0.1, 0.6) : k === 'overcast' ? g.range(0.7, 0.9) : k === 'showers' ? g.range(0.6, 0.8) : g.range(0.88, 1);
    const rain = k === 'wet' ? g.range(0.35, 0.75) : k === 'drying' ? g.range(0.1, 0.25) : 0, wetness = k === 'wet' ? g.range(0.5, 0.75) : k === 'drying' ? g.range(0.4, 0.6) : 0, air = c.air + (k === 'hot' ? 4 : k === 'cold' ? -7 : 0) - (1 - sun) * 5 - (rain > 0 ? 4 : 0) + g.range(-2, 2), wind = g.range(0.5, k === 'dry' || k === 'hot' ? 4 : 7), dir = g.range(0, 6.283);
    const r1 = (v: number) => Math.round(v * 100) / 100, env = { timeOfDay: r1(tod), airTemp: r1(air), trackTemp: r1(air + c.sun * sun * (1 - 0.75 * cloud)), wetness: r1(wetness), rain: r1(rain), cloud: r1(cloud), windX: r1(Math.cos(dir) * wind), windZ: r1(Math.sin(dir) * wind), rubber: r1(clamp(0.35 + 0.08 * r.spec.tier + g.range(-0.1, 0.1) - wetness * 0.4, 0.1, 0.95)) }, at = (t: number, rn: number, cl: number) => ({ t: Math.round(t), rain: r1(rn), cloud: r1(cl) });
    let w: RaceConfig['weather']; if (k === 'showers') { const a = T * g.range(0.1, 0.5), p = g.range(0.2, 0.65), comes = g.next() < 0.75; w = [at(0, 0, cloud), at(a, 0, 0.85), at(a + Math.min(120, T * 0.15), comes ? p : 0, comes ? 0.95 : 0.8), at(a + T * g.range(0.3, 0.45), comes ? p * 0.5 : 0, 0.8), at(T * 1.1, 0, 0.5)]; w = w.filter((x, i) => i === 0 || x.t > w![i - 1].t); }
    else if (k === 'drying') w = [at(0, rain, cloud), at(T * g.range(0.15, 0.35), 0, 0.75), at(T, 0, 0.4)]; else if (k === 'wet') w = [at(0, rain, cloud), at(T * 0.5, clamp01(rain + g.range(-0.25, 0.2)), 1), at(T, clamp01(rain + g.range(-0.2, 0.2)), 0.95)]; return { env, weather: w };
  }

  // ─── objectives: one for the position, one against a person, one for the way you drive
  objectives(): CareerObjective[] { return this.goals().map(({ test: _t, ...o }) => o); }
  private goals(): (CareerObjective & { test: (me: RaceResultRow, r: RaceResult, place: (id: string) => number) => boolean })[] {
    const s = this.s, run = s.run, b = this.build(); if (!run || !b) return []; const r = this.res(run.season), n = b.ids.length, m = this.pay(r) * (r.rounds[s.round].double ? 2 : 1), grid = b.ids.indexOf(ME) + 1, g = this.rng('goals', run.no, s.round), fin = (q: RaceResultRow) => q.status !== 'retired';
    // Expected place: how many of the field are faster than the learned pace
    const ref = r.field.reduce((a, c) => a + c.rating, 0) / r.field.length, faster = b.cfg.entries.filter(e => e.ai && e.ai.skill + carEdge(this.car.get(e.carId)!.rating, e.upgrades!, ref) > s.pace).length, top = clamp(faster + 1, 3, n - 2), rival = this.target(run, b.ids), rn = BY_ID.get(rival)!.name;
    const extra = [{ id: 'clean', text: 'Finish without a penalty', reward: 0.09, test: (q: RaceResultRow) => fin(q) && q.penalty === 0 }, { id: 'fastest', text: 'Set the fastest lap', reward: 0.2, test: (_q: RaceResultRow, x: RaceResult) => !!x.fastestLap && !!x.rows.find(y => y.entry === x.fastestLap!.entry)?.human }, ...(grid > 5 ? [{ id: 'gain', text: `Gain 3 places from P${grid} on the grid`, reward: 0.14, test: (q: RaceResultRow) => fin(q) && q.position <= grid - 3 }] : [{ id: 'hold', text: `Finish no lower than you start, P${grid}`, reward: 0.12, test: (q: RaceResultRow) => fin(q) && q.position <= grid }]), ...(r.spec.mandatoryPit ? [{ id: 'leadlap', text: 'Finish on the same lap as the winner', reward: 0.12, test: (q: RaceResultRow, x: RaceResult) => fin(q) && q.laps >= Math.max(...x.rows.map(y => y.laps)) }] : [])], e = extra[g.int(0, extra.length - 1)];
    return [{ id: 'top', text: `Finish in the top ${top}`, reward: nice(m * 0.16), done: false, test: q => fin(q) && q.position <= top }, { id: 'rival', text: `Finish ahead of ${rn}`, reward: nice(m * 0.12), done: false, test: (q, _x, place) => fin(q) && q.position < place(rival) }, { id: e.id, text: e.text, reward: nice(m * e.reward), done: false, test: e.test }];
  }
  /** The rival of the day: the old one, or whoever is just ahead in the table. */
  private target(run: Run, ids: string[]): string { if (run.results.length === 0) return this.s.nemesis && ids.includes(this.s.nemesis) ? this.s.nemesis : ids[clamp(ids.indexOf(ME) - 1, 0, 1e9)] === ME ? ids[1] : ids[Math.max(0, ids.indexOf(ME) - 1)]; const t = this.rows(run), i = t.findIndex(x => x.human); return t[i > 0 ? i - 1 : 1].driverId; }

  // ─── after the race
  finishRace(x: RaceResult, extra: RaceExtras = {}): CareerOutcome {
    const s = this.s, run = s.run, b = this.build(), none: CareerOutcome = { points: 0, credits: 0, reputation: 0, objectives: [], seasonOver: false, seasonPosition: null, unlocked: [], breakdown: [], careerOver: null }; if (!run || !b) return none; const r = this.res(run.season), n = b.ids.length, dbl = r.rounds[s.round].double ? 2 : 1, locked = this.r.filter(q => this.locked(q)).map(q => q.spec.id), m = this.pay(r) * dbl, goals = this.goals();
    const { order, me } = classify(x, b.ids, b.cfg); const place = (id: string) => { const i = order.findIndex(o => o.id === id); return order[i].out ? n + 1 : i + 1; }, pos = place(ME), ok = pos <= n, objectives = goals.map(({ test, ...o }) => ({ ...o, done: test({ ...me, position: ok ? pos : n, status: ok ? 'finished' : 'retired' }, x, place) }));
    const res: RoundResult[] = order.map((o, i) => ({ id: o.id, place: o.out ? 0 : i + 1, points: o.out ? 0 : (r.spec.points[i] ?? 0) * dbl })); run.results.push(res); const points = res.find(q => q.id === ME)!.points, breakdown: CareerOutcome['breakdown'] = [];
    const prizes = this.prizes(r), prize = ok ? prizes[pos - 1] * dbl : me.laps >= b.cfg.laps * 0.5 ? nice(prizes[n - 1] * 0.5) : 0; breakdown.push({ label: ok ? `Prize for P${pos}` : 'Start money', credits: prize }); for (const o of objectives) if (o.done) breakdown.push({ label: o.text, credits: o.reward });
    let rep = ok ? ladder(pos, n, REPUTATION.win, REPUTATION.last, REPUTATION.curve) : REPUTATION.retire; rep += objectives.filter(o => o.done).length * REPUTATION.objective + (me.penalty >= 10 ? REPUTATION.dirty : 0);
    // Learn from the result: whose pace was matched, and is it too easy or too hard
    const aiPace = (i: number) => { const e = b.cfg.entries[i], ref = r.field.reduce((a, c) => a + c.rating, 0) / r.field.length; return e.ai!.skill + carEdge(this.car.get(e.carId)!.rating, e.upgrades!, ref); }, paces = b.ids.map((id, i) => (id === ME ? null : aiPace(i))).filter((v): v is number => v !== null).sort((p, q) => q - p);
    if (ok) { const hi = paces[Math.max(0, pos - 2)] + (pos === 1 ? 0.04 : 0), lo = paces[Math.min(paces.length - 1, pos - 1)] - (pos === n ? 0.04 : 0); s.pace = clamp(s.pace + ((hi + lo) / 2 - s.pace) * 0.35, 0.05, 1.2); s.adapt = clamp(s.adapt + (0.4 - (pos - 1) / (n - 1)) * 0.022, -0.07, 0.05); }
    const car = this.own(s.activeCar)!; car.condition = clamp01(Math.round((car.condition - MONEY.wear - (extra.damage !== undefined && Number.isFinite(extra.damage) ? clamp01(extra.damage) * 0.5 : ok ? 0 : MONEY.retireDamage)) * 1000) / 1000);
    s.races++; s.round++; let seasonOver = false, seasonPosition: number | null = null, careerOver: CareerOutcome['careerOver'] = null;
    if (s.round >= r.rounds.length) {
      seasonOver = true; const t = this.rows(run); seasonPosition = t.findIndex(q => q.human) + 1; const bonus = nice((MONEY.season[seasonPosition - 1] ?? 0) * this.pay(r)); if (bonus) breakdown.push({ label: `P${seasonPosition} in the ${r.spec.name}`, credits: bonus }); rep += REPUTATION.title[seasonPosition - 1] ?? 0; this.closeSeason(r, run, t, seasonPosition);
      if (r.spec.id === FINAL_SEASON) { careerOver = seasonPosition === 1 ? 'champion' : 'finished'; if (s.finished !== 'champion') s.finished = careerOver; }
    }
    const credits = breakdown.reduce((a, q) => a + q.credits, 0), before = s.reputation; s.credits = Math.min(MAX_CREDITS, s.credits + credits); s.reputation = Math.max(0, Math.round((s.reputation + rep) * 10) / 10);
    s.history.push({ season: r.spec.id, round: run.results.length - 1, position: ok ? pos : 0, credits, date: this.d.now?.() ?? 0 }); if (s.history.length > HISTORY) s.history.splice(0, s.history.length - HISTORY);
    const unlocked = this.r.filter(q => locked.includes(q.spec.id) && !this.locked(q)).map(q => q.spec.id); this.changed(); return { points, credits, reputation: Math.round((s.reputation - before) * 10) / 10, objectives, seasonOver, seasonPosition, unlocked, breakdown, careerOver };
  }
  private closeSeason(r: Resolved, run: Run, t: CareerTableRow[], pos: number): void {
    const s = this.s, old = s.completedSeasons[r.spec.id], pts = t[pos - 1].points; if (!old || pos < old.position || (pos === old.position && pts > old.points)) s.completedSeasons[r.spec.id] = { position: pos, points: pts };
    // Drivers develop: students learn, old hands fade a little, results give confidence
    t.forEach((row, i) => { if (row.human) return; const p = BY_ID.get(row.driverId)!, g = this.rng('grow', run.no, row.driverId), now = this.talent(row.driverId); s.talent[row.driverId] = Math.round(clamp(now + (p.talent - now) * 0.15 + g.gauss() * 0.025 + (p.character.id === 'student' ? 0.02 : p.character.id === 'old-hand' ? -0.01 : 0) + (i < 3 ? 0.012 : 0), 0.05, 0.97) * 1e4) / 1e4; });
    // The closest fight of the season becomes a lasting one, and moves up with the player together with two of the best
    const ai = t.filter(q => !q.human), near = [...ai].sort((a, b) => Math.abs(a.points - t[pos - 1].points) - Math.abs(b.points - t[pos - 1].points))[0]; if (!s.nemesis || !run.field.includes(s.nemesis) || Math.abs(ai.find(q => q.driverId === s.nemesis)!.points - t[pos - 1].points) > 25) s.nemesis = near.driverId; s.movers = ai.slice(0, 2).map(q => q.driverId); s.last = run; s.run = null; s.season = null; s.round = 0;
  }
  // ─── standings
  table(): CareerTableRow[] { const run = this.s.run ?? this.s.last; return run ? this.rows(run) : []; }
  private rows(run: Run): CareerTableRow[] {
    const kit = this.kit(run), R = this.res(run.season).rounds.length, s = this.s, cell = <T>(id: string, f: (q: RoundResult) => T) => Array.from({ length: R }, (_, i) => { const q = run.results[i]?.find(y => y.id === id); return q ? f(q) : null; }), row = (id: string, name: string, team: string, paint: string): CareerTableRow => { const perRound = cell(id, q => q.points), places = cell(id, q => q.place); return { driverId: id, name, team, paint, human: id === ME, perRound, places, points: perRound.reduce<number>((a, v) => a + (v ?? 0), 0), wins: places.filter(v => v === 1).length }; };
    const rows = run.field.map((id, i) => row(id, BY_ID.get(id)!.name, kit[i].team, kit[i].paint)); rows.push(row(ME, s.driver, `${s.driver.split(' ').at(-1)} Racing`, this.own(s.activeCar)?.paint ?? '#c8452e'));
    const best = (q: CareerTableRow, p: number) => q.places.filter(v => v === p).length; return rows.sort((a, b) => { if (a.points !== b.points) return b.points - a.points; for (let p = 1; p <= rows.length; p++) { const d = best(b, p) - best(a, p); if (d) return d; } return a.human ? -1 : b.human ? 1 : a.driverId < b.driverId ? -1 : 1; });
  }

  // ─── garage
  upgradePrice(id: string, part: keyof CarUpgrades): number | null { const o = this.own(id), c = this.car.get(id); if (!o || !c || !Object.hasOwn(UPGRADES, part) || o.upgrades[part] >= 3) return null; return nice(c.price * UPGRADES[part].price[o.upgrades[part]]); }
  canBuy(id: string): Check { const c = this.car.get(id); return !this.s.started ? { ok: false, reason: 'Start a career first' } : !c ? { ok: false, reason: 'That car is not for sale' } : this.own(id) ? { ok: false, reason: 'You own this car' } : this.s.credits < c.price ? { ok: false, reason: `You are ${Math.ceil(c.price - this.s.credits).toLocaleString('en-GB')} short` } : { ok: true, reason: '' }; }
  canSell(id: string): Check { const no = (reason: string) => ({ ok: false, reason }); return !this.own(id) ? no('You do not own this car') : id === this.s.starter ? no('The club car stays with you, whatever happens') : this.s.season && id === this.s.activeCar ? no('You are racing this car this season') : { ok: true, reason: '' }; }
  sellPrice(id: string): number | null { const o = this.own(id), c = this.car.get(id); if (!o || !c || id === this.s.starter) return null; let parts = 0; for (const p of PART_IDS) for (let l = 0; l < o.upgrades[p]; l++) parts += nice(c.price * UPGRADES[p].price[l]); return Math.floor(c.price * MONEY.resale * (1 - MONEY.resaleCondition * (1 - o.condition)) + parts * MONEY.upgradeResale); }
  repairPrice(id: string): number | null { const o = this.own(id), c = this.car.get(id); return o && c ? Math.ceil(c.price * MONEY.repair * (1 - o.condition)) : null; }
  buyCar(id: string): void { const a = this.canBuy(id); if (!a.ok) throw new Error(a.reason); const c = this.car.get(id)!; this.s.credits -= c.price; this.s.ownedCars.push({ carId: id, upgrades: zeroUp(), paint: this.d.player?.().paint ?? c.body.defaultPaint, condition: 1 }); if (!this.s.season) this.s.activeCar = id; this.changed(); }
  sellCar(id: string): void { const a = this.canSell(id); if (!a.ok) throw new Error(a.reason); this.s.credits += this.sellPrice(id)!; this.s.ownedCars = this.s.ownedCars.filter(c => c.carId !== id); if (this.s.activeCar === id) this.s.activeCar = this.s.starter; this.changed(); }
  upgrade(id: string, part: keyof CarUpgrades): void { const p = this.upgradePrice(id, part); if (p === null) throw new Error('There is nothing more to fit there'); if (this.s.credits < p) throw new Error(`You are ${Math.ceil(p - this.s.credits).toLocaleString('en-GB')} short`); this.s.credits -= p; this.own(id)!.upgrades[part]++; this.changed(); }
  /** Repairs as far as the money goes. */
  repair(id: string): void { const o = this.own(id), p = this.repairPrice(id); if (!o || p === null) throw new Error('You do not own this car'); if (p <= 0) return; if (this.s.credits <= 0) throw new Error('There is no money for repairs'); const f = Math.min(1, this.s.credits / p), pay = f === 1 ? p : Math.floor(this.s.credits); o.condition = f === 1 ? 1 : o.condition + Math.floor((1 - o.condition) * f * 1000) / 1000; this.s.credits -= pay; this.changed(); }
  setActiveCar(id: string): void { if (!this.own(id)) throw new Error('You do not own this car'); if (this.s.season && !this.res(this.s.season).cars.some(c => c.id === id)) throw new Error(`That car may not enter the ${this.res(this.s.season).spec.name}`); this.s.activeCar = id; this.changed(); }
  setPaint(id: string, paint: string): void { const o = this.own(id); if (!o) throw new Error('You do not own this car'); if (!/^#[0-9a-f]{6}$/i.test(paint)) return; o.paint = paint.toLowerCase(); this.changed(); }

  // ─── saving
  serialize(): unknown { return structuredClone(this.s); }
  /** Takes a saved career. Returns false, changing nothing, when it is not one. */
  load(v: unknown): boolean { const s = this.validate(v); if (!s) return false; this.s = s; this.changed(); return true; }
  exportSave(): string { return wrapCode('CPC1', packText(JSON.stringify(this.s))); }
  importSave(code: string): void { const b = unwrapCode('CPC1', 'CPC', 'career', code, 200_000); let v: unknown; try { v = JSON.parse(unpackText(b, 1_000_000)); } catch (e) { throw e instanceof CodecError ? e : new CodecError('The career code is damaged'); } if (!this.load(v)) throw new CodecError('That code does not hold a career this game can use'); }
  private validate(v: unknown): Save | null {
    type O = Record<string, any>; const obj = (x: unknown): O => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as O) : {}), num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, lo, hi) : d), int = (x: unknown, lo: number, hi: number, d: number) => Math.round(num(x, lo, hi, d)), arr = (x: unknown, max: number): any[] => (Array.isArray(x) ? x.slice(0, max) : []);
    const o = obj(v), s = blank(); if (o.version !== 1 || typeof o.started !== 'boolean') return null; if (!o.started) return s; if (typeof o.driver !== 'string') return null;
    const starter = this.r[0].field.some(c => c.id === o.starter) ? (o.starter as string) : [...this.r[0].field].sort((a, b) => a.price - b.price)[0].id, seen = new Set<string>(); s.started = true; s.driver = cleanName(o.driver); s.starter = starter; s.credits = num(o.credits, 0, MAX_CREDITS, 0); s.reputation = num(o.reputation, 0, 1e6, 0); s.seed = int(o.seed, 1, 0xffffffff, 1); s.runs = int(o.runs, 0, 1e6, 0); s.races = int(o.races, 0, 1e6, 0); s.pace = num(o.pace, 0.05, 1.2, 0.4); s.adapt = num(o.adapt, -0.07, 0.05, 0); s.finished = o.finished === 'champion' || o.finished === 'finished' ? o.finished : null;
    for (const c of arr(o.ownedCars, 200)) { const q = obj(c); if (typeof q.carId !== 'string' || !this.car.has(q.carId) || seen.has(q.carId)) continue; seen.add(q.carId); const up = zeroUp(), u = obj(q.upgrades); for (const p of PART_IDS) up[p] = int(u[p], 0, 3, 0); s.ownedCars.push({ carId: q.carId, upgrades: up, paint: typeof q.paint === 'string' && /^#[0-9a-f]{6}$/i.test(q.paint) ? q.paint : this.car.get(q.carId)!.body.defaultPaint, condition: num(q.condition, 0, 1, 0.8) }); }
    if (!seen.has(starter)) s.ownedCars.unshift({ carId: starter, upgrades: zeroUp(), paint: this.car.get(starter)!.body.defaultPaint, condition: 0.85 }); s.activeCar = s.ownedCars.some(c => c.carId === o.activeCar) ? o.activeCar : starter;
    const done = obj(o.completedSeasons); for (const r of this.r) if (Object.hasOwn(done, r.spec.id)) { const q = obj(done[r.spec.id]); s.completedSeasons[r.spec.id] = { position: int(q.position, 1, r.spec.field, r.spec.field), points: num(q.points, 0, 1e4, 0) }; }
    const known = (id: unknown): id is string => typeof id === 'string' && this.r.some(r => r.spec.id === id); s.history = arr(o.history, HISTORY).map(obj).filter(h => known(h.season)).map(h => ({ season: h.season, round: int(h.round, 0, 20, 0), position: int(h.position, 0, 60, 0), credits: num(h.credits, 0, MAX_CREDITS, 0), date: num(h.date, 0, 8.64e15, 0) }));
    const tal = obj(o.talent); for (const p of PEOPLE) if (Object.hasOwn(tal, p.id)) s.talent[p.id] = num(tal[p.id], 0.05, 0.97, p.talent); s.nemesis = typeof o.nemesis === 'string' && BY_ID.has(o.nemesis) ? o.nemesis : null; s.movers = arr(o.movers, 2).filter(x => typeof x === 'string' && BY_ID.has(x));
    const run = (x: unknown): Run | null => { const q = obj(x); if (!known(q.season)) return null; const r = this.res(q.season), f = arr(q.field, 60); if (f.length !== r.spec.field - 1 || !f.every(id => typeof id === 'string' && BY_ID.has(id)) || new Set(f).size !== f.length) return null; const ids = [...f, ME], results = arr(q.results, r.rounds.length).map(z => arr(z, 60).map(obj).map(w => ({ id: w.id as string, points: num(w.points, 0, 100, 0), place: int(w.place, 0, ids.length, 0) }))); return results.every(z => z.length === ids.length && new Set(z.map(w => w.id)).size === z.length && z.every(w => ids.includes(w.id))) ? { season: q.season, no: int(q.no, 0, 1e6, 0), field: f, results } : null; };
    s.last = run(o.last); const cur = run(o.run); if (cur && o.season === cur.season) { const r = this.res(cur.season); if (cur.results.length < r.rounds.length && r.cars.some(c => c.id === s.activeCar)) { s.run = cur; s.season = cur.season; s.round = cur.results.length; } } return s;
  }
}
export const createCareer = (d: CareerDeps): Career => new Career(d);
const cleanName = (t: string) => t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Driver';

/** Finishing order by driver id from whatever the session reports: retired cars last, cars it left out classified by skill behind those it knows. */
function classify(x: RaceResult, ids: string[], cfg: RaceConfig): { order: { id: string; out: boolean }[]; me: RaceResultRow } {
  const rows = new Map<number, RaceResultRow>(); for (const r of Array.isArray(x?.rows) ? x.rows : []) if (Number.isInteger(r.entry) && r.entry >= 0 && r.entry < ids.length && !rows.has(r.entry)) rows.set(r.entry, r);
  const k = ids.map((id, i) => { const r = rows.get(i), out = r ? r.status === 'retired' : id === ME; return { id, out, key: (out ? 1e6 : r ? 0 : 1e3) + (r && Number.isFinite(r.position) ? r.position : 500 - (cfg.entries[i].ai?.skill ?? 0) * 100) - (out && r ? Math.min(9e5, r.laps * 100) : 0) }; }).sort((a, b) => a.key - b.key), mi = ids.indexOf(ME), q = rows.get(mi);
  return { order: k, me: q ? { ...q, penalty: Number.isFinite(q.penalty) ? q.penalty : 0, laps: Number.isFinite(q.laps) ? q.laps : 0 } : { entry: mi, name: '', carId: '', position: ids.length, grid: mi + 1, laps: 0, time: 0, bestLap: 0, penalty: 0, status: 'retired', pits: 0, human: true } };
}

/** Plays a race on paper: skill, car, start position and luck. Used to balance the career and in tests, not in the game itself. `pace` is the player on the drivers' skill scale. */
export function simulateResult(cfg: RaceConfig, cars: readonly CarSpec[], pace: number, rng: Rng, o: { retire?: number; mistakes?: number } = {}): RaceResult {
  const byId = new Map(cars.map(c => [c.id, c])), ref = cfg.entries.filter(e => e.ai).reduce((a, e) => a + byId.get(e.carId)!.rating, 0) / Math.max(1, cfg.entries.length - 1), base = 90;
  const r = cfg.entries.map((e, i) => { const s = (e.ai ? e.ai.skill : pace) + carEdge(byId.get(e.carId)!.rating, e.upgrades ?? zeroUp(), ref), out = rng.next() < (e.ai ? 0.03 : (o.retire ?? 0.04)), lap = base * (1 - 0.09 * s), laps = out ? rng.int(0, cfg.laps - 1) : cfg.laps, pen = rng.next() < (e.ai ? 0.05 : (o.mistakes ?? 0.12)) ? 5 : 0; return { entry: i, name: e.name, carId: e.carId, position: 0, grid: i + 1, laps, time: lap * laps * (1 + 0.0022 * rng.gauss()) + i * 0.35 + pen, bestLap: lap * (1 - 0.004 + 0.002 * rng.gauss()), penalty: pen, status: (out ? 'retired' : 'finished') as RaceResultRow['status'], pits: cfg.rules.mandatoryPit ? 1 : 0, human: !e.ai }; });
  r.sort((a, b) => b.laps - a.laps || a.time - b.time); r.forEach((q, i) => (q.position = i + 1)); const f = r.reduce((a, b) => (b.bestLap < a.bestLap ? b : a)); return { trackId: typeof cfg.track === 'string' ? cfg.track : cfg.track.id, kind: 'race', laps: cfg.laps, rows: r, fastestLap: { entry: f.entry, time: f.bestLap } };
}
