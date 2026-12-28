import sys
from pathlib import Path
from PIL import Image, ImageDraw
f=sorted(Path('img/shot').glob('*.jpg')); c=12; w=200; h=250
o=Image.new('RGB',(c*w,-(-len(f)//c)*h)); d=ImageDraw.Draw(o)
for i,p in enumerate(f): o.paste(Image.open(p).resize((w,h)),(i%c*w,i//c*h)); d.text((i%c*w+4,i//c*h+4),p.stem,fill='yellow')
o.save(sys.argv[1])
