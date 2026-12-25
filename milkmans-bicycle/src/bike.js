// A bicycle's own balance: the linearised Whipple bicycle, as set out by Meijaard, Papadopoulos, Ruina and Schwab in 2007.
// Two things can happen to it: it leans (phi) and its handlebars turn (delta). x is forwards, z is down.
export const G = 9.81;
export const PAPER = { w: 1.02, c: 0.08, lam: Math.PI / 10, R: { r: 0.3, m: 2, xx: 0.0603, yy: 0.12 }, B: { x: 0.3, z: -0.9, m: 85, xx: 9.2, xz: 2.4, zz: 2.8 }, H: { x: 0.9, z: -0.7, m: 4, xx: 0.05892, xz: -0.00756, zz: 0.00708 }, F: { r: 0.35, m: 3, xx: 0.1405, yy: 0.28 } };
export function matrices({ w, c, lam, R, B, H, F }) {
  const mT = R.m + B.m + H.m + F.m, xT = (B.x * B.m + H.x * H.m + w * F.m) / mT, zT = (-R.r * R.m + B.z * B.m + H.z * H.m - F.r * F.m) / mT;
  const Txx = R.xx + B.xx + H.xx + F.xx + R.m * R.r ** 2 + B.m * B.z ** 2 + H.m * H.z ** 2 + F.m * F.r ** 2, Txz = B.xz + H.xz - B.m * B.x * B.z - H.m * H.x * H.z + F.m * w * F.r, Rzz = R.xx, Fzz = F.xx, Tzz = Rzz + B.zz + H.zz + Fzz + B.m * B.x ** 2 + H.m * H.x ** 2 + F.m * w ** 2;
  const mA = H.m + F.m, xA = (H.x * H.m + w * F.m) / mA, zA = (H.z * H.m - F.r * F.m) / mA, Axx = H.xx + F.xx + H.m * (H.z - zA) ** 2 + F.m * (F.r + zA) ** 2, Axz = H.xz - H.m * (H.x - xA) * (H.z - zA) + F.m * (w - xA) * (F.r + zA), Azz = H.zz + Fzz + H.m * (H.x - xA) ** 2 + F.m * (w - xA) ** 2;
  const s = Math.sin(lam), k = Math.cos(lam), uA = (xA - w - c) * k - zA * s, All = mA * uA ** 2 + Axx * s * s + 2 * Axz * s * k + Azz * k * k, Alx = -mA * uA * zA + Axx * s + Axz * k, Alz = mA * uA * xA + Axz * s + Azz * k, mu = (c / w) * k, SR = R.yy / R.r, SF = F.yy / F.r, ST = SR + SF, SA = mA * uA + mu * mT * xT;
  return { M: [Txx, Alx + mu * Txz, Alx + mu * Txz, All + 2 * mu * Alz + mu * mu * Tzz], K0: [mT * zT, -SA, -SA, -SA * s], K2: [0, ((ST - mT * zT) / w) * k, 0, ((SA + SF * s) / w) * k], C1: [0, mu * ST + SF * k + (Txz / w) * k - mu * mT * zT, -(mu * ST + SF * k), (Alz / w) * k + mu * (SA + (Tzz / w) * k)] };
}
// How fast each way of going wrong grows at speed v. The bicycle looks after itself when they're all below zero.
export function grows({ M, K0, K2, C1 }, v) {
  const c = C1.map((a) => a * v), k = K0.map((a, i) => a * G + K2[i] * v * v), det = (a, b) => a[0] * b[3] + a[3] * b[0] - a[1] * b[2] - a[2] * b[1], d1 = (a) => a[0] * a[3] - a[1] * a[2], p = [d1(M), det(M, c), det(M, k) + d1(c), det(c, k), d1(k)].map((x, i, q) => x / q[0]);
  let z = [[0.4, 0.9], [-0.65, 0.72], [-0.9, -0.5], [0.3, -1]].map(([a, b]) => [a * 5, b * 5]); const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; for (let n = 0; n < 200; n++) z = z.map((r, i) => { let f = [1, 0]; for (let j = 1; j < 5; j++) { f = mul(f, r); f[0] += p[j]; } let q = [1, 0]; z.forEach((o, j) => { if (j !== i) q = mul(q, [r[0] - o[0], r[1] - o[1]]); }); const m = q[0] ** 2 + q[1] ** 2 || 1e-12; return [r[0] - (f[0] * q[0] + f[1] * q[1]) / m, r[1] - (f[1] * q[0] - f[0] * q[1]) / m]; }); return z;
}
export function range(mat) { const safe = (v) => Math.max(...grows(mat, v).map((z) => z[0])) < 0; let lo = null, hi = null; for (let v = 0.5; v < 14; v += 0.01) { const s = safe(v); if (s && lo === null) lo = v; if (!s && lo !== null) { hi = v; break; } } return [lo, hi]; }
// The milkman's bicycle: a heavy steel roadster, with two cans of milk hung low on either side of the back wheel.
const join = (...p) => { const m = p.reduce((a, q) => a + q.m, 0), x = p.reduce((a, q) => a + q.m * q.x, 0) / m, z = p.reduce((a, q) => a + q.m * q.z, 0) / m, o = { m, x, z, xx: 0, xz: 0, zz: 0 }; for (const q of p) { o.xx += q.xx + q.m * (q.z - z) ** 2; o.zz += q.zz + q.m * (q.x - x) ** 2; o.xz += q.xz - q.m * (q.x - x) * (q.z - z); } return o; };
export const MILK = { w: 1.14, c: 0.07, lam: 0.33, R: { r: 0.35, m: 2.8, xx: 0.1, yy: 0.2 }, B: join({ m: 14, x: 0.42, z: -0.6, xx: 0.8, xz: 0.25, zz: 1.2 }, { m: 16, x: 0.02, z: -0.52, xx: 1.35, xz: 0, zz: 1.35 }), H: { x: 1.0, z: -0.78, m: 3.4, xx: 0.13, xz: -0.025, zz: 0.035 }, F: { r: 0.35, m: 2.3, xx: 0.09, yy: 0.18 } };
