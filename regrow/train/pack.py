"""Packs trained networks, targets and loss curves for the web page."""
import numpy as np, json, glob, os, re, shutil
W = '..'; os.makedirs(f'{W}/nets', exist_ok=True); os.makedirs(f'{W}/targets', exist_ok=True); curves = {}
for f in sorted(glob.glob('nets/*.log')):
    n = os.path.basename(f)[:-4]
    if not os.path.exists(f'nets/{n}.bin'): continue
    for b in glob.glob(f'nets/{n}.bin') + glob.glob(f'nets/{n}.bin.[0-9]*'):
        k = re.search(r'\.bin(?:\.(\d+))?$', b).group(1); shutil.copy(b, f'{W}/nets/{n}{"." + k if k else ""}.bin')
    raw = open(f'targets/{n}.bin', 'rb').read(); t = np.frombuffer(raw, '<f4', offset=16)
    with open(f'{W}/targets/{n}.bin', 'wb') as o: o.write(raw[:16]); o.write((np.clip(t, 0, 1) * 255).round().astype('u1').tobytes())
    logs = sorted(glob.glob(f'nets/{n}.part*')) + [f]; seen = {}
    for l in logs: seen.update({int(a): float(b) for a, b in re.findall(r'^(\d+) \d+s loss ([\d.]+)', open(l).read(), re.M)})
    curves[n] = sorted([k, v] for k, v in seen.items())
json.dump(curves, open(f'{W}/curves.json', 'w'), separators=(',', ':')); print({k: len(v) for k, v in curves.items()})
