"""Dev: put rendered pictures on one sheet. sheet.py out.png name [name ...] [cols=2]"""
import sys, math
from PIL import Image
a=[x for x in sys.argv[2:] if '=' not in x]; c=int(dict(x.split('=') for x in sys.argv[2:] if '=' in x).get('cols',2))
im=[Image.open(f'outbox/{n}.jpg') for n in a]; w=2000//c; im=[i.resize((w,round(i.height*w/i.width)),Image.LANCZOS) for i in im]; h=max(i.height for i in im)
o=Image.new('RGB',(w*c,h*math.ceil(len(im)/c)))
for k,i in enumerate(im): o.paste(i,(k%c*w,k//c*h))
o.save(sys.argv[1])
