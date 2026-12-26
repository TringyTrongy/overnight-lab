// Invented people and teams. Any likeness to a real driver or team is an accident: tell us and it goes.
import { Rng } from '../core/rng';
import type { GridEntry } from '../core/types';

export interface DriverName { name: string; short: string; country: string }
const RAW: [string, string][] = [
  ['Aravind Selvamoor', 'IN'], ['Nila Karuppan', 'IN'], ['Ishaan Devarkar', 'IN'], ['Tomos Brynteg', 'GB'], ['Harriet Pellowe', 'GB'], ['Callum Strathbeg', 'GB'],
  ['Matteo Bracconi', 'IT'], ['Ilaria Montefosco', 'IT'], ['Bastien Corvelle', 'FR'], ['Maëlle Trévignac', 'FR'], ['Jonas Ehrwald', 'DE'], ['Katrin Moosbauer', 'DE'],
  ['Íñigo Zubelarra', 'ES'], ['Lucía Peñarroble', 'ES'], ['Duarte Valmorim', 'PT'], ['Joost van Elderbeek', 'NL'], ['Femke Duinhoven', 'NL'], ['Wout Kerselaer', 'BE'],
  ['Aksel Fjordheim', 'NO'], ['Signe Lyngaard', 'DK'], ['Elias Norrvik', 'SE'], ['Tuulia Kaskimäki', 'FI'], ['Oskari Rautalampi', 'FI'], ['Birkir Hraunfell', 'IS'],
  ['Kacper Zawiejski', 'PL'], ['Ondřej Havelský', 'CZ'], ['Bence Karvalyi', 'HU'], ['Radu Codreanca', 'RO'], ['Mirela Stanchovska', 'BG'], ['Luka Perkovar', 'HR'],
  ['Nikos Thalassinidis', 'GR'], ['Emre Karadenizli', 'TR'], ['Kristaps Ozolkalns', 'LV'], ['Marta Vasylkiv', 'UA'], ['Reto Hinterberg', 'CH'], ['Valentin Achhorner', 'AT'],
  ['Khalid Al Marwazi', 'AE'], ['Reem Al Dhahran', 'SA'], ['Yousef Benkarrim', 'MA'], ['Tarek Abouzeina', 'EG'], ['Thabo Nkosenye', 'ZA'], ['Wanjiru Kipsoren', 'KE'],
  ['Chidi Okonwarri', 'NG'], ['Haruto Minazuki', 'JP'], ['Ayame Kurosato', 'JP'], ['Seo-jun Hanbyeol', 'KR'], ['Liang Zhenhai', 'CN'], ['Mei-Ling Tsaoyu', 'TW'],
  ['Arthit Phromsuwan', 'TH'], ['Putri Wiranegara', 'ID'], ['Danial Rahimzul', 'MY'], ['Miguel Santibarra', 'PH'], ['Jack Wollandry', 'AU'], ['Tess Kurrawong', 'AU'],
  ['Wiremu Tahatika', 'NZ'], ['Cody Harlanbrook', 'US'], ['Marisol Quintavega', 'US'], ['Étienne Larochemont', 'CA'], ['Thiago Arvelino', 'BR'], ['Bruna Castelmar', 'BR'],
  ['Facundo Ibarguren', 'AR'], ['Catalina Rocamonte', 'CL'], ['Emiliano Xocotla', 'MX'], ['Samuel Quebradillo', 'CO'],
];
export const TEAM_NAMES: readonly string[] = [
  'Harbour Nine Racing', 'Tamarind Motorsport', 'Redshank Engineering', 'Kestrel & Vane', 'Monsoon Works', 'Alder Street Garage', 'Copperline Racing', 'Saltmarsh Autosport',
  'Three Rivers Racing', 'Nightjar Competition', 'Basalt Motorsport', 'Orchard Lane Racing', 'Lantern Bay', 'Quarry Hill Autosport', 'Paper Crane Racing', 'Tidewater Tuning',
  'Juniper Racing Club', 'Ninth Marshal', 'Cinder Track Works', 'Long Meadow Motorsport',
];
const plain = (s: string) => s.normalize('NFD').replace(/[^A-Za-z ]/g, '').toUpperCase();
/** Three letters for the timing tower, from the surname. */
export function shortCode(name: string): string {
  const w = plain(name).trim().split(/ +/).filter(Boolean), last = (w[w.length - 1] ?? '') + w.slice(0, -1).join(''); return (last + 'XXX').slice(0, 3);
}
export const DRIVER_NAMES: readonly DriverName[] = RAW.map(([name, country]) => ({ name, country, short: shortCode(name) }));
/** Codes for one field of cars, all different: a clash takes later letters of the surname, then a digit. */
export function uniqueCodes(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map(n => {
    const w = plain(n).trim().split(/ +/).filter(Boolean), last = w[w.length - 1] ?? '', first = w[0] ?? ''; let c = shortCode(n);
    if (used.has(c)) for (let k = 2; k < last.length && used.has(c); k++) c = last.slice(0, 2) + last[k];
    if (used.has(c) && first) c = first[0] + last.slice(0, 2); for (let k = 1; used.has(c); k++) c = c.slice(0, k > 9 ? 1 : 2) + k;
    used.add(c); return c;
  });
}
/** `count` different drivers, the same for the same seed. Names in `avoid` (the player) are left out. */
export function pickDrivers(count: number, seed: number, avoid: readonly string[] = []): DriverName[] {
  const no = new Set(avoid.map(a => a.toLowerCase())), pool = new Rng(seed ^ 0x6e616d65).shuffle(DRIVER_NAMES.filter(d => !no.has(d.name.toLowerCase()))), out: DriverName[] = [];
  for (let i = 0; i < count; i++) { const d = pool[i % pool.length]; out.push(i < pool.length ? d : { ...d, name: `${d.name} ${Math.floor(i / pool.length) + 1}` }); } return out;
}
export const pickTeams = (count: number, seed: number): string[] => { const p = new Rng(seed ^ 0x7465616d).shuffle([...TEAM_NAMES]); return Array.from({ length: count }, (_, i) => p[i % p.length]); };
/** A field of computer drivers: names, teams (two cars each), numbers and skills spread around `skill`. The caller adds the player. */
export function makeField(o: { count: number; seed: number; carIds: readonly string[]; skill: number; aggression: number; paints?: readonly string[]; avoidNames?: readonly string[]; avoidNumbers?: readonly number[] }): GridEntry[] {
  const r = new Rng(o.seed ^ 0x66696c64), d = pickDrivers(o.count, o.seed, o.avoidNames), t = pickTeams(Math.ceil(o.count / 2), o.seed), used = new Set(o.avoidNumbers ?? []);
  return d.map((n, i) => {
    let num = r.int(2, 99); while (used.has(num)) num = (num % 98) + 2; used.add(num); const c = (v: number) => Math.min(1, Math.max(0, v));
    return { name: n.name, team: t[i >> 1], number: num, carId: o.carIds[i % o.carIds.length], ...(o.paints ? { paint: o.paints[(i >> 1) % o.paints.length] } : {}), ai: { skill: c(o.skill + 0.07 * r.gauss()), aggression: c(o.aggression + 0.15 * r.gauss()), seed: r.int(1, 2 ** 30) } };
  });
}
