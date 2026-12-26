/** Small helpers. `fin` is the gate every outside number passes: NaN and infinities become a safe value. */
export const fin = (x: unknown, or = 0): number => (typeof x === 'number' && Number.isFinite(x) ? x : or);
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Share of the way to a target covered in `dt` by a first-order lag, whatever the frame rate. */
export const lag = (dt: number, tau: number): number => (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau));
export const approach = (x: number, target: number, step: number): number => (x < target ? Math.min(target, x + step) : Math.max(target, x - step));
export const hex4 = (n: number): string => n.toString(16).padStart(4, '0');
