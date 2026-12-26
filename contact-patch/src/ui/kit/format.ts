import type { CarSpec } from '../../core/types';
/** 91.482 -> "1:31.482" */
export function lapTime(t: number | null | undefined, digits = 3): string {
  if (t === null || t === undefined || !Number.isFinite(t) || t <= 0) return '-:--.' + '-'.repeat(digits); const k = 10 ** digits, n = Math.round(t * k), m = Math.floor(n / (60 * k)), s = (n - m * 60 * k) / k; if (m >= 60) return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${s.toFixed(digits).padStart(digits ? 3 + digits : 2, '0')}`;
  return `${m}:${s.toFixed(digits).padStart(digits ? 3 + digits : 2, '0')}`;
}
export const gap = (t: number, digits = 3) => (t < 0 ? '\u2212' : '+') + (Math.abs(t) >= 60 ? lapTime(Math.abs(t), digits) : Math.abs(t).toFixed(digits));
export const num = (n: number, d = 0) => n.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '\u2212');
export const signed = (n: number, d = 0) => { const s = Math.abs(n).toFixed(d); return Number(s) === 0 ? s : (n < 0 ? '\u2212' : '+') + s; };
export const credits = (n: number) => `${num(Math.round(n))} cr`;
export type Units = 'kmh' | 'mph';
export const distance = (m: number, u: Units, d = 2) => (u === 'mph' ? `${num(m / 1609.344, d)} mi` : `${num(m / 1000, d)} km`);
/** Heights, straights and corners: metres, or feet beside miles. Number and unit apart, for `stats()`. */
export const shortLength = (m: number, u: Units): [string, string] => (u === 'mph' ? [num(m * 3.28084 < 1000 ? m * 3.28084 : Math.round(m * 0.328084) * 10), 'ft'] : [num(m), 'm']);
/** The speed downforce is quoted at: a round number in either unit, m/s and as text. */
export const REF_SPEED: Record<Units, { v: number; text: string }> = { kmh: { v: 200 / 3.6, text: '200 km/h' }, mph: { v: 125 / 2.23694, text: '125 mph' } };
export const speed = (ms: number, u: 'kmh' | 'mph') => (u === 'mph' ? `${Math.round(ms * 2.23694)} mph` : `${Math.round(ms * 3.6)} km/h`);
export const clock = (hours: number) => { const m = Math.round(hours * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
export const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const plural = (n: number, one: string, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
/** Highest power in kW, from the torque curve itself. */
export function peakPower(s: CarSpec): number { let p = 0; const { rpm, torque } = s.engine; for (let i = 1; i < rpm.length; i++) for (let k = 0; k <= 8; k++) { const r = rpm[i - 1] + ((rpm[i] - rpm[i - 1]) * k) / 8, t = torque[i - 1] + ((torque[i] - torque[i - 1]) * k) / 8; p = Math.max(p, (r * t * Math.PI) / 30000); } return p; }
export function peakTorque(s: CarSpec): number { return Math.max(...s.engine.torque); }
export const powerToWeight = (s: CarSpec) => (peakPower(s) * 1000) / s.mass; // W/kg = kW per tonne
/** Downforce in kg at a speed (m/s), reference wing. */
export const downforceKg = (s: CarSpec, v: number) => (0.6 * v * v * s.aero.area * (s.aero.clFront + s.aero.clRear)) / 9.80665;
/** Road speed (m/s) at an engine speed in a gear. */
export const gearSpeed = (s: CarSpec, gear: number, rpm: number, final = s.gearbox.final) => ((rpm * Math.PI) / 30 / (s.gearbox.ratios[gear] * final)) * (s.drive === 'FWD' ? s.tyres.front.radius : s.tyres.rear.radius) * 0.97;
/** Speed where power equals drag and rolling resistance, capped by the limiter in top gear. */
export function topSpeed(s: CarSpec, final = s.gearbox.final, cd = s.aero.cd): number {
  const P = peakPower(s) * 1000 * s.gearbox.efficiency; let v = 20; while (v < 140 && (0.6 * s.aero.area * cd * v * v + s.mass * 9.81 * 0.013) * v < P) v += 0.25; return Math.min(v, gearSpeed(s, s.gearbox.ratios.length - 1, s.engine.limiter, final));
}
