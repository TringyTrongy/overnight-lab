/** The texture rectangle of brand b (0..11): layer name and uv. Four boards of 4:1 share one layer. */
export const adUV = (b: number): { tex: string; uv: [number, number, number, number] } => { b = ((Math.floor(b) % 12) + 12) % 12; const i = b % 4; return { tex: 'ads' + Math.floor(b / 4), uv: [0.004, 1 - (i + 1) / 4 + 0.004, 0.996, 1 - i / 4 - 0.004] }; };
