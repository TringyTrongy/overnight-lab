// Settings: defaults, checks and storage. Whatever is in localStorage, the result is complete and in range.
import { defaultAssists, type Assists, type CarSetup } from '../core/types';
import type { CameraMode, QualitySettings } from '../render/types';
import { PRESETS } from '../render/quality';
import type { DeepPartial, Settings, SettingsStore } from './api';

export const SETTINGS_KEY = 'contact-patch.settings';
/** Picture presets as data, cheapest first. The renderer owns the numbers. */
export const QUALITY_PRESETS: Record<QualitySettings['preset'], QualitySettings> = PRESETS;
/** Driving help presets for the first-run screen. */
export const ASSIST_PRESETS: Record<'gentle' | 'standard' | 'real', { label: string; blurb: string; assists: Assists }> = {
  gentle: { label: 'Gentle', blurb: 'Brakes, gears and slides looked after. For keyboards and first laps.', assists: { ...defaultAssists(), abs: 'on', tc: 'on', stability: true, autoGears: true, autoClutch: true, steerHelp: 0.4, racingLine: 'full', damage: false, tyreWear: 0, fuelUse: 0 } },
  standard: { label: 'Standard', blurb: 'What the car was built with, plus automatic gears and a line in the corners.', assists: defaultAssists() },
  real: { label: 'Bare', blurb: 'Only what the real car has. You shift, you watch the tyres.', assists: { ...defaultAssists(), abs: 'factory', tc: 'factory', stability: false, autoGears: false, autoClutch: true, steerHelp: 0, racingLine: 'off' } },
};
/** Before anyone has chosen: full help with driving, because the keyboard is what everybody has. Tyres and fuel are used up as usual. */
const unasked = (): Assists => { const d = defaultAssists(); return { ...ASSIST_PRESETS.gentle.assists, tyreWear: d.tyreWear, fuelUse: d.fuelUse }; };
export const defaultSettings = (quality: QualitySettings['preset'] = 'medium'): Settings => ({
  version: 1, player: { name: 'Driver', number: 27, paint: '#c8452e' }, quality: { ...QUALITY_PRESETS[quality] },
  audio: { master: 0.8, engine: 0.8, tyres: 0.8, effects: 0.8, opponents: 0.7, ui: 0.5, muted: false },
  display: { units: 'kmh', fov: 62, cockpitFov: 70, headMotion: 0.5, shake: 0.4, lookToApex: 0.25, hud: { standings: true, map: true, tyres: true, delta: true, inputs: false, telemetry: false, radio: true, scale: 1 }, colourSafe: false, reducedMotion: false, defaultCamera: 'cockpit' },
  assists: unasked(), input: null, setups: {}, opponents: { count: 11, skill: 0.6, aggression: 0.45 },
});

// ─── checks: every reader takes anything and answers something usable
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d), b = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d), one = <T extends string | number>(v: unknown, a: readonly T[], d: T): T => (a.includes(v as T) ? (v as T) : d);
const colour = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d), text = (v: unknown, max: number, d: string) => (typeof v === 'string' && v.replace(/[\u0000-\u001f\u202a-\u202e]/g, '').trim() ? v.replace(/[\u0000-\u001f\u202a-\u202e]/g, '').trim().slice(0, max) : d);
const CAMS: CameraMode[] = ['cockpit', 'hood', 'bumper', 'chase', 'far', 'tv'];
const SETUP: Record<Exclude<keyof CarSetup, 'compound'>, [number, number, number]> = { fuel: [0, 200, 20], pressureFront: [60, 300, 170], pressureRear: [60, 300, 170], springFront: [-1, 1, 0], springRear: [-1, 1, 0], damperFront: [-1, 1, 0], damperRear: [-1, 1, 0], arbFront: [-1, 1, 0], arbRear: [-1, 1, 0], rideFront: [-1, 1, 0], rideRear: [-1, 1, 0], camberFront: [-1, 1, 0], camberRear: [-1, 1, 0], toeFront: [-1, 1, 0], toeRear: [-1, 1, 0], wingFront: [-1, 1, 0], wingRear: [-1, 1, 0], finalDrive: [-1, 1, 0], diffPower: [-1, 1, 0], diffCoast: [-1, 1, 0], diffPreload: [-1, 1, 0], brakeBias: [-1, 1, 0], brakePressure: [-1, 1, 0] };
export function validSetup(v: unknown): CarSetup | null { const o = obj(v); if (typeof o.compound !== 'string') return null; const s = { compound: one(o.compound, ['road', 'soft', 'medium', 'hard', 'wet'], 'road') } as CarSetup; for (const [k, [lo, hi, d]] of Object.entries(SETUP) as [Exclude<keyof CarSetup, 'compound'>, [number, number, number]][]) s[k] = n(o[k], lo, hi, d); return s; }
export function validAssists(v: unknown, d: Assists = defaultAssists()): Assists { const o = obj(v), m = ['off', 'factory', 'on'] as const; return { abs: one(o.abs, m, d.abs), tc: one(o.tc, m, d.tc), stability: b(o.stability, d.stability), autoGears: b(o.autoGears, d.autoGears), autoClutch: b(o.autoClutch, d.autoClutch), steerHelp: n(o.steerHelp, 0, 1, d.steerHelp), racingLine: one(o.racingLine, ['off', 'corners', 'full'] as const, d.racingLine), damage: b(o.damage, d.damage), tyreWear: n(o.tyreWear, 0, 10, d.tyreWear), fuelUse: n(o.fuelUse, 0, 10, d.fuelUse) }; }
function validQuality(v: unknown, d: QualitySettings): QualitySettings {
  const o = obj(v), p = typeof o.preset === 'string' && Object.hasOwn(QUALITY_PRESETS, o.preset) ? QUALITY_PRESETS[o.preset as QualitySettings['preset']] : d; // missing details come from the chosen preset
  return { preset: p.preset, renderScale: n(o.renderScale, 0.5, 1.5, p.renderScale), dynamicResolution: b(o.dynamicResolution, p.dynamicResolution), targetFps: n(o.targetFps, 24, 240, p.targetFps), shadows: one(o.shadows, [0, 1, 2, 3] as const, p.shadows), reflections: one(o.reflections, [0, 1, 2] as const, p.reflections), antialias: one(o.antialias, ['off', 'fxaa', 'msaa'] as const, p.antialias), bloom: b(o.bloom, p.bloom), motionBlur: b(o.motionBlur, p.motionBlur), ambientOcclusion: b(o.ambientOcclusion, p.ambientOcclusion), scenery: n(o.scenery, 0, 1, p.scenery), drawDistance: n(o.drawDistance, 200, 6000, p.drawDistance), particles: n(o.particles, 0, 1, p.particles), mirrors: b(o.mirrors, p.mirrors), carDetail: one(o.carDetail, [0, 1, 2] as const, p.carDetail) };
}
/** Switches the menus know beyond the contract. Kept when they are there, never made up. */
const extras = (h: Record<string, unknown>): Record<string, boolean> => { const o: Record<string, boolean> = {}; for (const k of ['speed', 'relative', 'weather', 'proximity', 'alerts', 'everyone']) if (typeof h[k] === 'boolean') o[k] = h[k]; return o; };
/** Turns anything into complete settings: older versions are brought up to date, missing or odd values become the default. */
export function validateSettings(v: unknown, d: Settings = defaultSettings()): Settings {
  const o = migrate(obj(v)), pl = obj(o.player), a = obj(o.audio), g = obj(o.display), h = obj(g.hud), op = obj(o.opponents), D = d.display, setups: Settings['setups'] = {};
  for (const [k, list] of Object.entries(obj(o.setups)).slice(0, 400)) { if (k.length > 200 || k === '__proto__' || !k.includes('/') || !Array.isArray(list)) continue; const ok = list.slice(0, 20).flatMap(e => { const s = validSetup(obj(e).setup); return s ? [{ name: text(obj(e).name, 40, 'Setup'), setup: s }] : []; }); if (ok.length) setups[k] = ok; }
  return {
    version: 1, player: { name: text(pl.name, 24, d.player.name), number: Math.round(n(pl.number, 0, 999, d.player.number)), paint: colour(pl.paint, d.player.paint) }, quality: validQuality(o.quality, d.quality),
    audio: { master: n(a.master, 0, 1, d.audio.master), engine: n(a.engine, 0, 1, d.audio.engine), tyres: n(a.tyres, 0, 1, d.audio.tyres), effects: n(a.effects, 0, 1, d.audio.effects), opponents: n(a.opponents, 0, 1, d.audio.opponents), ui: n(a.ui, 0, 1, d.audio.ui), muted: b(a.muted, d.audio.muted), ...(a.quality === 'low' || a.quality === 'high' ? { quality: a.quality } : {}) },
    display: { units: one(g.units, ['kmh', 'mph'] as const, D.units), fov: n(g.fov, 30, 120, D.fov), cockpitFov: n(g.cockpitFov, 30, 120, D.cockpitFov), headMotion: n(g.headMotion, 0, 1, D.headMotion), shake: n(g.shake, 0, 1, D.shake), lookToApex: n(g.lookToApex, 0, 1, D.lookToApex), hud: { standings: b(h.standings, D.hud.standings), map: b(h.map, D.hud.map), tyres: b(h.tyres, D.hud.tyres), delta: b(h.delta, D.hud.delta), inputs: b(h.inputs, D.hud.inputs), telemetry: b(h.telemetry, D.hud.telemetry), radio: b(h.radio, D.hud.radio), scale: n(h.scale, 0.6, 1.8, D.hud.scale), ...extras(h) }, colourSafe: b(g.colourSafe, D.colourSafe), reducedMotion: b(g.reducedMotion, D.reducedMotion), defaultCamera: one(g.defaultCamera, CAMS, D.defaultCamera) },
    assists: validAssists(o.assists, d.assists), input: o.input === undefined ? d.input : o.input, setups, opponents: { count: Math.round(n(op.count, 0, 23, d.opponents.count)), skill: n(op.skill, 0, 1, d.opponents.skill), aggression: n(op.aggression, 0, 1, d.opponents.aggression) },
  };
}
/** Steps from older saves. Version 0 is what early builds wrote: no version number, volume 0..100 and `graphics` as a preset name. */
function migrate(o: Record<string, unknown>): Record<string, unknown> {
  if (o.version === 1 || Object.keys(o).length === 0) return o; const r = { ...o };
  if (o.version === undefined) { if (typeof o.graphics === 'string' && o.quality === undefined) r.quality = { preset: o.graphics }; if (typeof o.volume === 'number' && o.audio === undefined) r.audio = { master: o.volume / 100 }; if (typeof o.name === 'string' && o.player === undefined) r.player = { name: o.name }; }
  return r; // a newer version: known fields are read, the rest is left out
}

type Bag = Record<string, unknown>; const WHOLE = new Set(['input']), BLOCK = new Set(['__proto__', 'constructor', 'prototype']);
function merge(a: Bag, p: Bag): Bag { const o: Bag = { ...a }; for (const k of Object.keys(p)) { if (BLOCK.has(k) || p[k] === undefined) continue; const v = p[k], w = o[k]; o[k] = !WHOLE.has(k) && typeof v === 'object' && v !== null && !Array.isArray(v) && typeof w === 'object' && w !== null && !Array.isArray(w) ? merge(w as Bag, v as Bag) : v; } return o; }

export interface SettingsStoreFull extends SettingsStore { /** Writes at once instead of shortly. Call when the page closes. */ flush(): void; readonly saved: boolean }
export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** `storage` defaults to localStorage; without one the settings last for the visit. `quality` is the preset for a first visit. */
export function createSettingsStore(o: { storage?: KeyValue | null; quality?: QualitySettings['preset']; delayMs?: number } = {}): SettingsStoreFull {
  let st: KeyValue | null = null; if (o.storage !== undefined) st = o.storage; else try { st = typeof localStorage === 'undefined' ? null : localStorage; } catch { st = null; }
  const base = defaultSettings(o.quality); let raw: unknown = null; try { const t = st?.getItem(SETTINGS_KEY); raw = t && t.length < 4_000_000 ? JSON.parse(t) : null; } catch { raw = null; }
  let value = validateSettings(raw, base), timer: ReturnType<typeof setTimeout> | null = null, saved = st !== null; const subs = new Set<(s: Settings) => void>();
  const flush = () => { if (timer !== null) { clearTimeout(timer); timer = null; } if (!st) return; try { st.setItem(SETTINGS_KEY, JSON.stringify(value)); saved = true; } catch { saved = false; } };
  const change = (v: Settings) => { value = v; if (o.delayMs === 0) flush(); else if (timer === null) timer = setTimeout(flush, o.delayMs ?? 250); for (const f of [...subs]) f(value); };
  return {
    get value() { return value; }, get saved() { return saved; }, flush,
    /** Deep merge. Arrays and `input` are replaced whole. A new quality preset brings all its details unless the patch names them. An empty list of setups removes that entry. */
    patch(p: DeepPartial<Settings>) { let v = value as unknown as Bag; const q = p.quality; if (q?.preset && q.preset !== value.quality.preset && Object.hasOwn(QUALITY_PRESETS, q.preset)) v = { ...v, quality: { ...QUALITY_PRESETS[q.preset] } }; change(validateSettings(merge(v, p as Bag), value)); },
    reset(section?: keyof Settings) { const d = defaultSettings(o.quality); change(section ? { ...value, [section]: d[section] } : { ...d, setups: value.setups, player: value.player }); },
    subscribe(f) { subs.add(f); return () => void subs.delete(f); },
  };
}
