"""Hand-modelled voxel targets, built from simple distance fields. All original artwork.
Writes targets/<name>.bin for the trainer and previews/<name>.png to look at."""
import numpy as np, sys, os
from PIL import Image

class Vox:
    def __init__(s, X, Y, Z):
        s.X, s.Y, s.Z = X, Y, Z
        s.z, s.y, s.x = np.meshgrid(np.arange(Z), np.arange(Y), np.arange(X), indexing='ij')
        s.x = s.x - (X - 1) / 2; s.z = s.z - (Z - 1) / 2; s.y = s.y - 1.0   # y = 0 is the first usable layer
        s.rgb = np.zeros((Z, Y, X, 3), np.float32); s.a = np.zeros((Z, Y, X), np.float32)
    def put(s, m, c, only=False):
        """Colour voxels in mask m. c is a hex string or an (r,g,b) array field. only=True repaints existing voxels."""
        m = m & (s.y >= 0)
        if only: m = m & (s.a > 0)
        c = hexc(c) if isinstance(c, str) else c
        s.rgb[m] = c[m] if getattr(c, 'ndim', 1) == 4 else c
        if not only: s.a[m] = 1
    def carve(s, m): s.a[m] = 0; s.rgb[m] = 0
    def ell(s, c, r):
        r = np.broadcast_to(np.array(r, float), 3)
        return ((s.x - c[0]) / r[0]) ** 2 + ((s.y - c[1]) / r[1]) ** 2 + ((s.z - c[2]) / r[2]) ** 2 <= 1
    def cap(s, a, b, ra, rb=None):
        rb = ra if rb is None else rb; a = np.array(a, float); b = np.array(b, float); d = b - a
        px, py, pz = s.x - a[0], s.y - a[1], s.z - a[2]
        t = np.clip((px * d[0] + py * d[1] + pz * d[2]) / (d @ d), 0, 1)
        return (px - d[0] * t) ** 2 + (py - d[1] * t) ** 2 + (pz - d[2] * t) ** 2 <= (ra + (rb - ra) * t) ** 2
    def mix(s, lo, hi, t):
        t = np.clip(t, 0, 1)[..., None]; return (hexc(lo) * (1 - t) + hexc(hi) * t).astype(np.float32)

def hexc(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)

def axolotl():
    v = Vox(28, 20, 42); y0 = 4.2
    skin = v.mix('#ff9fb8', '#ffd0d8', (5.5 - v.y) / 5)
    # +z is the head end
    v.put(v.cap((0, y0, 7), (0, y0, -4), 4.1, 3.7), skin)
    v.put(v.cap((0, y0, -4), (0, y0 + .3, -12), 3.6, 1.6), skin)
    v.put(v.cap((0, y0 + .3, -12), (0, y0 + .8, -18.5), 1.7, .8), skin)
    fin = (np.abs(v.x) <= .6) & (v.z < 2) & (v.z > -20)
    u = np.clip((2 - v.z) / 22, 0, 1); lobe = np.sin(np.pi * u ** .8) ** .7      # a tail fin that swells and tapers
    v.put(fin & (v.y > y0) & (v.y < y0 + 1.4 + 5.6 * lobe), v.mix('#ff86ad', '#ffc2d4', (v.y - y0 - 2) / 6))
    v.put(fin & (v.z < -6) & (v.y <= y0) & (v.y > y0 - 3.6 * np.sin(np.pi * np.clip((-6 - v.z) / 14, 0, 1))), '#ff86ad')
    v.put(v.ell((0, y0 + 1, 12.5), (6.6, 4.7, 5.6)), v.mix('#ffa9bf', '#ffd6dc', (5.5 - v.y) / 5))
    for sx in (-1, 1):
        for (h0, h1, xe) in ((3.2, 10.5, 9.6), (1.6, 5.6, 11.8), (0, 1.2, 11.2)):      # three feathery gills a side
            v.put(v.cap((sx * 4.8, y0 + h0, 9.6), (sx * xe, y0 + h1, 4.6), 1.5, 1.15), v.mix('#f2467f', '#a80f49', (np.hypot(v.x, v.y - y0) - 6) / 6))
        for z, dz in ((5.5, 2.2), (-3.5, -1.8)):                                      # legs and toes
            v.put(v.cap((sx * 3, 3.4, z), (sx * 7.4, 1.3, z + dz), 1.55, 1.25), '#ff9fb8')
            v.put(v.cap((sx * 7.4, .4, z + dz), (sx * 9.6, .3, z + dz + .8), 1.35, .9), '#ff86a8')
        v.put(v.ell((sx * 4.6, y0 + 2.2, 15.4), (1.7, 1.9, 1.9)), '#1b1330')
        v.put(v.ell((sx * 4.5, y0 + 3.2, 17), (.55, .8, .8)), '#ffffff', only=True)
        v.put(v.ell((sx * 3.6, y0 - .4, 17), (1.3, .9, 1.6)), '#ff7da6', only=True)
    v.put((np.abs(v.x) < 2.6) & (np.abs(v.y - (y0 + np.abs(v.x) * .25 - .2)) < .55) & (v.z > 16), '#a3245a', only=True)
    return v

def tree():
    v = Vox(31, 42, 31); r = np.hypot(v.x, v.z); th = np.arctan2(v.z, v.x)
    v.put((r < 4.6 - .25 * (4 - v.y)) & (v.y < 4), v.mix('#8f2d2d', '#d14b41', v.y / 4))
    v.put((r < 5.2) & (v.y >= 3) & (v.y < 5), '#f3d27a')
    v.put((r < 1.9) & (v.y >= 4) & (v.y < 10), '#6b4226')
    for y0, y1, R in ((8, 17, 12.3), (14.5, 23, 9.8), (20.5, 28.5, 7.2), (26, 33, 4.6)):
        t = (v.y - y0) / (y1 - y0); w = R * (1 - t) ** .85 * (1 + .09 * np.cos(th * 7 + y0))
        v.put((t >= 0) & (t <= 1) & (r <= w), v.mix('#0e5a3a', '#35a05a', (r / R) * .9 + .12 * np.sin(v.y * 2)))
        v.put((t >= 0) & (t < .22) & (r <= w) & (r > w - 1.3), '#e9fbff')
    gold, cols = '#ffd45e', ['#ff4d5a', '#4dc3ff', '#ffb02e', '#e86bff']
    for k in range(26):
        y = 10 + k * .82; R = np.interp(y, [8, 17, 17.1, 23, 23.1, 28, 32], [12.2, 6.4, 8, 5, 5.8, 3.4, 1.5]); a = k * 2.399
        v.put(v.ell((np.cos(a) * R, y, np.sin(a) * R), 1.35), cols[k % 4])
    star = ['....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..#####..', '.###.###.', '.#.....#.']
    for j, row in enumerate(star):
        for i, ch in enumerate(row):
            if ch == '#': v.put((v.x == i - 4) & (v.y == 38 - j) & (np.abs(v.z) <= 1), gold)
    return v

def mushroom():
    v = Vox(28, 26, 28); r = np.hypot(v.x, v.z)
    v.put(r < 3.1 + 1.5 * np.exp(-v.y / 2.5), v.mix('#d9c7a3', '#fff6e2', v.y / 12)); v.carve(v.y > 14)
    cap = ((r / 11.2) ** 2 + ((v.y - 10.5) / 11) ** 2 <= 1) & (v.y >= 10)
    v.put(cap, v.mix('#c21f33', '#ff5a4d', (v.y - 10) / 11))
    v.put((r < 10.2) & (r > 2.6) & (v.y >= 10) & (v.y < 12), '#ffe3c2')
    v.put((r < 10) & (r > 3.4) & (v.y >= 10) & (v.y < 11) & (np.cos(np.arctan2(v.z, v.x) * 12) > .2), '#e8b98e')
    for k in range(13):
        h = 1 - (k + .3) / 13 * .9; a = k * 2.399; s = np.sqrt(1 - h * h)
        v.put(v.ell((np.cos(a) * s * 11, 10.5 + h * 10.8, np.sin(a) * s * 11), 2.7 if k % 3 == 0 else 2.0), '#fff8ee', only=True)
    v.put((np.abs(v.y - 7.5) < 1.1) & (r < 4.7), '#fff1d0')
    for x, z, h, R in ((7, 4.5, 4, 2.9), (-6.5, 6, 3, 2.4)):
        q = np.hypot(v.x - x, v.z - z)
        v.put((q < 1.2) & (v.y < h), '#fff1d6'); v.put(((q / R) ** 2 + ((v.y - h) / R) ** 2 <= 1) & (v.y >= h), '#ff6a55')
    v.put((r < 7.5 - .9 * v.y) & (v.y < 2), '#6f9c4a')
    v.put((np.hypot(v.x, v.z - 3) < 9.4 - 1.2 * v.y) & (v.y < 2), '#6f9c4a')
    return v

def cactus():
    v = Vox(30, 36, 24); r = np.hypot(v.x, v.z)
    v.put((r < 5.6 + .28 * v.y) & (v.y < 7), v.mix('#b5532c', '#e07a45', v.y / 7)); v.put((r < 8) & (v.y >= 6) & (v.y < 8), '#f0965e')
    v.put((r < 6.4) & (v.y >= 7) & (v.y < 9), '#5a3a28')
    def rib(ax, az): return v.mix('#157a55', '#43c57f', .5 + .5 * np.cos(np.arctan2(v.z - az, v.x - ax) * 8))
    v.put(v.cap((0, 8, 0), (0, 26, 0), 4.5, 4.1), rib(0, 0))
    v.put(v.cap((-3, 15, 0), (-9, 15.5, 0), 2.3), '#2ba56c'); v.put(v.cap((-9.3, 15.5, 0), (-9.3, 23, 0), 2.6), rib(-9.3, 0))
    v.put(v.cap((3, 18, 0), (9, 18.5, 0), 2.2), '#2ba56c'); v.put(v.cap((9.2, 18.5, 0), (9.2, 27, 0), 2.5), rib(9.2, 0))
    for c, R in (((0, 31, 0), 3.4), ((-9.3, 26.2, 0), 2.1), ((9.2, 30, 0), 2.1)):
        for k in range(5):
            a = k * 2 * np.pi / 5; v.put(v.ell((c[0] + np.cos(a) * R * .62, c[1], c[2] + np.sin(a) * R * .62), (R * .55, R * .42, R * .55)), '#ff5fa2')
        v.put(v.ell((c[0], c[1] + .4, c[2]), R * .42), '#ffe066')
    return v

def heart():
    v = Vox(30, 27, 20); x, y, z = v.x / 9.8, (v.y - 10.4) / 9.8, v.z / 9.8
    f = (x * x + 2.25 * z * z + y * y - 1) ** 3 - x * x * y ** 3 - .1125 * z * z * y ** 3
    v.put(f <= 0, v.mix('#8e1038', '#ff3b5c', v.y / 20))
    v.put(v.ell((-5, 16.4, 5), (2.3, 1.8, 3)), '#ffb3c1', only=True)
    return v

def tiny():  # a small stand-in for tuning the trainer quickly
    v = Vox(18, 17, 18); r = np.hypot(v.x, v.z); v.put((r < 2) & (v.y < 7), '#fff6e2')
    v.put((r ** 2 + (v.y - 6) ** 2 < 36) & (v.y >= 6), '#e03a3f'); v.put(v.ell((3, 10, 3), 2.2), '#ffffff', only=True); return v

MODELS = dict(tiny=tiny, axolotl=axolotl, tree=tree, mushroom=mushroom, cactus=cactus, heart=heart)

def preview(v, path, yaw=.7, pitch=.42, N=420):
    cy, sy, cp, sp = np.cos(yaw), np.sin(yaw), np.cos(pitch), np.sin(pitch)
    right = np.array([cy, 0, -sy]); fwd = np.array([-sy * cp, -sp, -cy * cp]); up = np.cross(right, fwd)
    S = max(v.X, v.Y, v.Z) * 1.25; g = (np.arange(N) / N - .5) * S; U, V = np.meshgrid(g, -g)
    o = U[..., None] * right + V[..., None] * up - fwd * S; img = np.full((N, N, 3), .1); done = np.zeros((N, N), bool); prev = np.full((N, N, 3), -99)
    c = np.array([(v.X - 1) / 2, (v.Y - 1) / 2, (v.Z - 1) / 2]); lit = np.array([.8, 1.05, .62])
    for k in range(int(S * 2 * 5)):
        q = np.round(o + fwd * k * .2 + c).astype(int); ok = ((q >= 0) & (q < [v.X, v.Y, v.Z])).all(-1) & ~done
        h = ok.copy(); h[ok] = v.a[q[ok][:, 2], q[ok][:, 1], q[ok][:, 0]] > 0
        ax = np.argmax(q != prev, -1); img[h] = v.rgb[q[h][:, 2], q[h][:, 1], q[h][:, 0]] * lit[ax[h]][:, None]; done |= h; prev = q
    Image.fromarray((np.clip(img, 0, 1) * 255).astype('u1')).save(path)

if __name__ == '__main__':
    os.makedirs('targets', exist_ok=True); os.makedirs('previews', exist_ok=True)
    for n in (sys.argv[1:] or [m for m in MODELS if m != 'tiny']):
        v = MODELS[n](); b = np.zeros_like(v.a, bool); b[2:-2, 1:-2, 2:-2] = True; clipped = int((v.a * ~b).sum()); v.carve(~b)
        occ = v.a > 0; ys = np.where(occ.any((0, 2)))[0]
        # seed: the living voxel whose farthest fellow cell is nearest, so no limb has far to grow
        zi, yi, xi = np.where(occ); q = np.stack([zi, yi, xi], 1); far = np.array([np.abs(q - c).sum(1).max() for c in q]); k = np.argmin(far)
        seed = int(zi[k] * v.X * v.Y + yi[k] * v.X + xi[k])
        t = np.concatenate([v.rgb * v.a[..., None], v.a[..., None]], -1).astype('<f4')
        with open(f'targets/{n}.bin', 'wb') as f: np.array([v.X, v.Y, v.Z, seed], '<i4').tofile(f); t.tofile(f)
        preview(v, f'previews/{n}.png'); print(n, (v.X, v.Y, v.Z), 'voxels', int(occ.sum()), 'clipped', clipped, 'y', ys.min(), ys.max(), 'seed', (int(xi[k]), int(yi[k]), int(zi[k])), 'reach', int(far[k]))
