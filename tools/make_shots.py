"""Turn the renders of dev/shots.html (dev/outbox/s_<id>.jpg) into img/shot/<id>.jpg."""
from pathlib import Path
from PIL import Image
R = Path(__file__).parents[1]; (R / 'img/shot').mkdir(exist_ok=True)
for f in sorted((R / 'dev/outbox').glob('s_*.jpg')):
    im = Image.open(f).convert('RGB'); im.resize((480, 600), Image.LANCZOS).save(R / 'img/shot' / (f.stem[2:] + '.jpg'), quality=84, optimize=True, progressive=True)
    print(f.stem[2:], end=' ')
