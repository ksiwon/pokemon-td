# python final2.py <mapId> [full=0.7]
# 빈 칸 = 맨땅(s1). 흐려지거나 색이 튄 칸은 가장 가까운 멀쩡한 맨땅 칸으로.
# 막힌 칸 = 원본 v3가 '꽉 찼으면'(맨땅 색이 아닌 픽셀 비율 ≥ full) 원본, 아니면 장애물 판의 같은 자리.
import json,sys,os
from PIL import Image,ImageFilter,ImageStat
H=os.path.dirname(os.path.abspath(__file__)); os.chdir(H)
mid=sys.argv[1]; FULL=0.7
# 덮어쓰기: 'x-y=src' (src = orig|sheet|e2|e3) — 덩어리 첫 칸이 아니라 칸 하나하나에 적용
OV={a.split('=')[0]:a.split('=')[1] for a in sys.argv[2:]}
t=json.load(open(f'tiles_{mid}.json'))
ob={tuple(x) for x in t['ob']}; path={tuple(x) for x in t['path']}
S=1536/960; T=64*S
box=lambda k:(round(k[0]*T),round(k[1]*T),round((k[0]+1)*T),round((k[1]+1)*T))
ORIG=Image.open(f'../../{mid}.png').convert('RGB')
S1=Image.open(f's1_{mid}.png').convert('RGB').resize(ORIG.size)
SH=Image.open(f'sheet_{mid}_a.png').convert('RGB').resize(ORIG.size)
SRC={'orig':ORIG,'sheet':SH}
for n in ('e2','e3'):
    if os.path.exists(f'{n}_{mid}.png'): SRC[n]=Image.open(f'{n}_{mid}.png').convert('RGB').resize(ORIG.size)
build=[(x,y) for y in range(10) for x in range(15) if (x,y) not in ob and (x,y) not in path]
en=lambda im,k: ImageStat.Stat(im.crop(box(k)).convert('L').filter(ImageFilter.FIND_EDGES)).mean[0]
col=lambda im,k: ImageStat.Stat(im.crop(box(k))).median
E={k:en(S1,k) for k in build}; Cc={k:col(S1,k) for k in build}
med=lambda v: sorted(v)[len(v)//2]
me=med(list(E.values())); G=[med([c[i] for c in Cc.values()]) for i in range(3)]
d3=lambda a,b: sum(abs(a[i]-b[i]) for i in range(3))
bad={k for k in build if E[k]<0.55*me or d3(Cc[k],G)>18}
good=[k for k in build if k not in bad]
res=ORIG.copy()
for k in build:
    src=k if k not in bad else min(good,key=lambda g:(g[0]-k[0])**2+(g[1]-k[1])**2)
    res.paste(S1.crop(box(src)),box(k)[:2])
# 원본은 원본 땅 색과 비교(원본 풀색이 새 맨땅과 다르다)
GO=[med([ImageStat.Stat(ORIG.crop(box(k))).median[i] for k in build]) for i in range(3)]
def fullness(im,k,g=None):
    g=g or G; px=im.crop(box(k)).resize((32,32)).getdata()
    return sum(1 for p in px if d3(p,g)>45)/len(px)
use={'orig':0,'sheet':0}; thin=[]
for k in sorted(ob):
    key=f'{k[0]}-{k[1]}'
    if key in OV: res.paste(SRC[OV[key]].crop(box(k)),box(k)[:2]); use[OV[key]]=use.get(OV[key],0)+1; continue
    f=fullness(ORIG,k,GO)
    if f>=FULL: res.paste(ORIG.crop(box(k)),box(k)[:2]); use['orig']+=1
    else:
        res.paste(SH.crop(box(k)),box(k)[:2]); use['sheet']+=1
        fs=fullness(SH,k)
        if fs<FULL: thin.append((k,round(fs,2)))
res.save(f'final_{mid}.png')
print('  orig ground color',GO,'new ground',G)
print(mid,'ground bad',len(bad),'| blocked from',use,'| sheet tiles still thin:',thin)


