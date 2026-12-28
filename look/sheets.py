import sys,glob,re
from PIL import Image
d=sys.argv[1]; groups={}
import hashlib
last=None
for f in sorted(glob.glob(d+'/*.png')):
    h=hashlib.md5(open(f,'rb').read()).hexdigest()
    if h==last: continue
    last=h
     groups.setdefault(re.sub(r'.*/\d+-([a-z]+).*',r'\1',f),[]).append(f)
W,H,C,R=201,437,9,3
for g,fs in groups.items():
    big=g.startswith('big')
    if big:
        for i,f in enumerate(fs): im=Image.open(f).convert('RGB'); im.resize((402,874)).save(f'{d}/{g}-{i:02}.jpg',quality=85)
        continue
    for n in range(0,len(fs),C*R):
        o=Image.new('RGB',(W*C,H*R))
        for i,f in enumerate(fs[n:n+C*R]): o.paste(Image.open(f).convert('RGB').resize((W,H)),(W*(i%C),H*(i//C)))
        o.save(f'{d}/sheet-{g}-{n//(C*R):02}.jpg',quality=80)
