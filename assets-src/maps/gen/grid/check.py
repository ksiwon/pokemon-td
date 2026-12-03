# python check.py <mapId> <file> -> chk_<file>.jpg : 막힌 칸 빨강 테두리, 길 파랑
import json,sys,os
from PIL import Image,ImageDraw
H=os.path.dirname(os.path.abspath(__file__))
mid,f=sys.argv[1],sys.argv[2]
t=json.load(open(os.path.join(H,f'tiles_{mid}.json')))
ob={tuple(x) for x in t['ob']}; path={tuple(x) for x in t['path']}
im=Image.open(os.path.join(H,f)).convert('RGBA').resize((960,640))
ov=Image.new('RGBA',im.size,(0,0,0,0)); d=ImageDraw.Draw(ov)
for ty in range(10):
    for tx in range(15):
        b=(tx*64,ty*64,tx*64+63,ty*64+63)
        if (tx,ty) in ob: d.rectangle(b,outline=(255,40,40,255),width=2)
        elif (tx,ty) in path: pass
        else: d.rectangle(b,outline=(255,255,255,70),width=1)
Image.alpha_composite(im,ov).convert('RGB').save(os.path.join(H,'chk_'+os.path.splitext(f)[0]+'.jpg'),quality=85)
