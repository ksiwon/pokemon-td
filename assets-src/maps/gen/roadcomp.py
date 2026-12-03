import json, numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi
from measure import run
ORIG='../'  # assets-src/maps/ — 합성 바탕(v2 그림)
rows=[]
for mid in json.load(open('paths.json')):
    gt=np.asarray(Image.open(f'mask_{mid}.png'))>127
    m=Image.fromarray((ndi.binary_dilation(gt,iterations=12)*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
    o=Image.open(ORIG+mid+'.png').convert('RGB')
    for t in 'ab':
        g=Image.open(f'road/{mid}_{t}.png').convert('RGB').resize((1536,1024))
        c=Image.composite(g,o,m); c.save(f'road/{mid}_{t}_c.png')
        r=run(mid,f'road/{mid}_{t}_c.png',save=False); print(mid,t,r)
    rows.append(mid)
# 비교판: 맵마다 원본|a|b 를 640x427로
W=Image.new('RGB',(1920,427*8))
for i,mid in enumerate(rows):
    for j,src in enumerate([ORIG+mid+'.png',f'road/{mid}_a_c.png',f'road/{mid}_b_c.png']):
        W.paste(Image.open(src).convert('RGB').resize((640,427)),(j*640,i*427))
W.save('road_sheet.jpg',quality=80)
