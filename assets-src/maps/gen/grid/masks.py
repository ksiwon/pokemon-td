# python masks.py <mapId> -> mask_build_<id>.png (빈 땅 칸만 편집), mask_ob_<id>.png (막힌 칸만 편집)
#   python masks.py <mapId> comp <base.png> <edit.png> <build|ob> <out.png>  : 해당 칸만 edit에서 가져와 합성
import json,sys,os
from PIL import Image,ImageDraw,ImageFilter
H=os.path.dirname(os.path.abspath(__file__))
mid=sys.argv[1]
t=json.load(open(os.path.join(H,f'tiles_{mid}.json')))
ob={tuple(x) for x in t['ob']}; path={tuple(x) for x in t['path']}
S=1536/960; T=64*S
box=lambda tx,ty:(round(tx*T),round(ty*T),round((tx+1)*T)-1,round((ty+1)*T)-1)
def region(kind):
    for ty in range(10):
        for tx in range(15):
            k=(tx,ty)
            if kind=='ob' and k in ob: yield k
            if kind=='build' and k not in ob and k not in path: yield k
if len(sys.argv)==2:
    for kind in ('build','ob'):
        m=Image.new('RGBA',(1536,1024),(0,0,0,255)); d=ImageDraw.Draw(m)
        for k in region(kind): d.rectangle(box(*k),fill=(0,0,0,0))
        m.save(os.path.join(H,f'mask_{kind}_{mid}.png'))
    print('masks ok')
else:
    _,_,_,base,edit,kind,out=sys.argv
    B=Image.open(os.path.join(H,base)).convert('RGB'); E=Image.open(os.path.join(H,edit)).convert('RGB').resize(B.size)
    a=Image.new('L',B.size,0); d=ImageDraw.Draw(a)
    for k in region(kind): d.rectangle(box(*k),fill=255)
    # 경계 2px만 살짝 섞되, 칸 밖으로는 절대 번지지 않게(침식 후 블러 → 원래 영역과 min)
    soft=a.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.5))
    from PIL import ImageChops
    soft=ImageChops.lighter(soft, a.filter(ImageFilter.MinFilter(3)))
    soft=ImageChops.darker(soft,a)
    Image.composite(E,B,soft).save(os.path.join(H,out)); print('comp',out)
