# 경로 데이터(타일 단위)로 1536x1024 가이드/마스크 생성. 960x640 게임 좌표 ×1.6.
import json
from PIL import Image, ImageDraw, ImageFilter
P=json.load(open('paths.json'))
S=1.6; T=64*S; W,H=1536,1024
THEME={
 "easiest_straight":((96,168,72),(196,160,104)),
 "easy_loop":((104,160,80),(196,160,104)),
 "extreme_aggro_shortcut":((110,170,90),(226,204,150)),
 "medium_multi_s":((52,46,44),(120,98,74)),
 "medium_merge":((222,170,98),(168,118,70)),
 "hard_straight_wide":((90,150,64),(190,154,98)),
 "hard_dual_path":((232,240,248),(150,170,196)),
 "extreme_central":((50,44,42),(124,100,76)),
}
def draw_paths(d,paths,fill,width):
    for p in paths:
        pts=[(x*T,y*T) for x,y in p]
        d.line(pts,fill=fill,width=int(width),joint='curve')
        r=width/2
        for x,y in pts:   # 둥근 모서리(라운드 조인) — 게임 오버레이와 동일
            d.ellipse([x-r,y-r,x+r,y+r],fill=fill)
for mid,paths in P.items():
    g,r=THEME[mid]
    im=Image.new('RGB',(W,H),g); d=ImageDraw.Draw(im)
    draw_paths(d,paths,r,T)
    im.save(f'guide_{mid}.png')
    m=Image.new('L',(W,H),0); draw_paths(ImageDraw.Draw(m),paths,255,T)
    m.save(f'mask_{mid}.png')
print('ok')
