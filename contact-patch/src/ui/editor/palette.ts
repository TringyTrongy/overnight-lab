/** The four meaning colours, read from the theme so the colour-safe setting also reaches the canvases. */
export const PAL = { cold: '#4d9fe3', work: '#58ba66', warm: '#e9bf38', hot: '#ee5440' };
export function readPalette(el: Element): boolean { const s = getComputedStyle(el); let changed = false; for (const k of Object.keys(PAL) as (keyof typeof PAL)[]) { const v = s.getPropertyValue('--cp-' + k).trim(); if (v && v !== PAL[k]) { PAL[k] = v; changed = true; } } return changed; }
