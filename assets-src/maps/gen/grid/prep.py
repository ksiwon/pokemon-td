# python prep.py <mapId>  -> guide_<id>.png (막힌 칸=마젠타), mask_<id>.png (길 칸만 보호), tiles_<id>.json
import json,sys,os
from PIL import Image,ImageDraw
H=os.path.dirname(os.path.abspath(__file__))
mid=sys.argv[1]
d=json.load(open(os.path.join(H,'maps_dump.json'),encoding='utf-8-sig'))[mid]
S=1536/960; T=64*S
path=set()
for ty in range(10):
    for tx in range(15):
        cx,cy=tx*64+32,ty*64+32
        for p in d['paths']:
            if any(min(a['x'],b['x'])-32<=cx<=max(a['x'],b['x'])+32 and min(a['y'],b['y'])-32<=cy<=max(a['y'],b['y'])+32 for a,b in zip(p,p[1:])):
                path.add((tx,ty));break
ob={tuple(map(int,k.split('-'))) for k in d['obst']}-path
src=Image.open(os.path.join(H,'..','..',f'{mid}.png')).convert('RGB')
guide=src.copy(); g=ImageDraw.Draw(guide)
mask=Image.new('RGBA',src.size,(0,0,0,255)); m=ImageDraw.Draw(mask)
box=lambda tx,ty:(round(tx*T),round(ty*T),round((tx+1)*T)-1,round((ty+1)*T)-1)
for ty in range(10):
    for tx in range(15):
        if (tx,ty) in path: continue
        m.rectangle(box(tx,ty),fill=(0,0,0,0))
        if (tx,ty) in ob: g.rectangle(box(tx,ty),fill=(255,0,255))
guide.save(os.path.join(H,f'guide_{mid}.png')); mask.save(os.path.join(H,f'mask_{mid}.png'))
json.dump({'path':sorted(path),'ob':sorted(ob)},open(os.path.join(H,f'tiles_{mid}.json'),'w'))
print(mid,'path',len(path),'ob',len(ob))
