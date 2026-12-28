"""Make the studio wall texture: the bare wall in catalog photo 04, without its light. Argument: folder of the package photos."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
Image.MAX_IMAGE_PIXELS = None
im = Image.open(Path(sys.argv[1]) / '04_pure_delight.jpg').convert('RGB')
W, H = im.size
im = im.crop((int(.76 * W), int(.01 * H), int(.995 * W), int(.74 * H)))
im = im.resize((1024, round(1024 * im.height / im.width)), Image.LANCZOS)
a = np.asarray(im).astype(np.float32)
low = np.asarray(im.filter(ImageFilter.GaussianBlur(150))).astype(np.float32)
d = (a / low - 1).mean(2, keepdims=True)
out = np.clip(np.array([190, 185, 176]) * (1 + d * .55), 0, 255).astype(np.uint8)
Image.fromarray(out).save(Path(__file__).parents[1] / 'img/lab/t_wall.jpg', quality=88)
print(out.shape, float(d.std()))
