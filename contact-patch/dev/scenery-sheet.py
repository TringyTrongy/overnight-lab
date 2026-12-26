# python3 dev/scenery-sheet.py out.jpg cols width a.png b.png ...   Puts pictures side by side with their names.
import sys; from PIL import Image, ImageDraw
o, c, w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); im = [(p, Image.open(p).convert('RGB')) for p in sys.argv[4:]]
h = max(round(w * i.height / i.width) for _, i in im); S = Image.new('RGB', (c * w, -(-len(im) // c) * h))
for k, (p, i) in enumerate(im):
    x, y = k % c * w, k // c * h; S.paste(i.resize((w, round(w * i.height / i.width)), Image.LANCZOS), (x, y)); d = ImageDraw.Draw(S); d.rectangle((x, y, x + 8 + 6 * len(p), y + 13), fill=0); d.text((x + 3, y + 1), p, fill=(255, 255, 255))
S.save(o, quality=90)
