# 각 직선 구간에 수직 단면을 떠서 실제 길 가장자리(색 그래디언트 최대)를 찾고, 기대 위치와의 편차를 게임 px로 보고.
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
P=json.load(open('paths.json')); S=1.6; T=64*S; HW=T/2
def run(mid, path):
    im=np.asarray(Image.open(path).convert('RGB').resize((1536,1024)),dtype=np.float32)
    im=ndi.gaussian_filter(im,(1.2,1.2,0))
    gt=np.asarray(Image.open(f'mask_{mid}.png'))>127
    offs=[]
    for p in P[mid]:
        for (x0,y0),(x1,y1) in zip(p[:-1],p[1:]):
            x0,y0,x1,y1=[v*T for v in (x0,y0,x1,y1)]
            horiz = abs(y1-y0)<1
            a,b=(min(x0,x1),max(x0,x1)) if horiz else (min(y0,y1),max(y0,y1))
            lim=1536 if horiz else 1024
            a=max(a+T,8); b=min(b-T,lim-8)   # 모서리 근처 제외
            for s in np.linspace(a,b,max(2,int((b-a)/40))):
                c = y0 if horiz else x0
                for side in (-1,1):
                    e=c+side*HW                      # 기대 가장자리
                    # 바깥쪽이 다른 길이면(합류·넓은 길) 경계가 아니다 → 건너뜀
                    oc=int(round(e+side*6)); 
                    q=(oc,int(s)) if horiz else (int(s),oc)
                    if 0<=q[0]<1024 and 0<=q[1]<1536 and gt[q]: continue
                    if not (0<=oc<(1024 if horiz else 1536)): continue
                    ts=np.arange(int(e-26),int(e+27))
                    ts=ts[(ts>=1)&(ts<(1024 if horiz else 1536)-1)]
                    prof=np.array([im[t,int(s)] if horiz else im[int(s),t] for t in ts])
                    g=np.linalg.norm(np.diff(prof,axis=0),axis=1)
                    # 바깥에서 안쪽으로 가는 큰 색 변화 중 가장 강한 것
                    k=int(np.argmax(g)); offs.append((ts[k]+0.5-e)/S*(-side))  # +: 길이 좁아짐(안쪽)
    o=np.array(offs); return dict(n=len(o), med_abs=round(float(np.median(np.abs(o))),1), p90_abs=round(float(np.percentile(np.abs(o),90)),1), bias=round(float(np.median(o)),1))
if __name__=='__main__':
    for f in sys.argv[2:]: print(f, run(sys.argv[1], f))
