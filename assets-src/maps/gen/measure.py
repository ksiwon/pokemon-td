# 생성 이미지의 길 영역을 색 분류로 뽑아 정답 마스크와 비교. 게임 좌표(960x640) 기준 px 오차.
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
def run(mid, img_path, save=True):
    im=np.asarray(Image.open(img_path).convert('RGB').resize((1536,1024)),dtype=np.float32)
    gt=np.asarray(Image.open(f'mask_{mid}.png'))>127
    inner=ndi.binary_erosion(gt,iterations=18)
    outer=~ndi.binary_dilation(gt,iterations=26)
    # 길 내부 / 바깥 대표색(k=4 군집 대신 중앙값+거리)
    from sklearn.cluster import KMeans
    def cents(mask,k):
        px=im[mask][::7]
        return KMeans(k,n_init=3,random_state=0).fit(px).cluster_centers_
    ci=cents(inner,3); co=cents(outer,6)
    flat=im.reshape(-1,3)
    di=np.min(((flat[:,None,:]-ci[None])**2).sum(-1),1)
    do=np.min(((flat[:,None,:]-co[None])**2).sum(-1),1)
    pred=(di<do).reshape(gt.shape)
    pred=ndi.binary_opening(pred,iterations=3); pred=ndi.binary_closing(pred,iterations=5)
    # 경계 근처(±40px)만 평가 — 장식 오분류 영향 줄이기
    band=ndi.binary_dilation(gt,iterations=40)
    p=pred&band
    inter=(p&gt).sum(); uni=(p|gt).sum(); iou=inter/uni
    # 경계 거리: 예측 경계 픽셀 → 정답 경계까지 거리 분포
    gtb=gt^ndi.binary_erosion(gt); pb=p^ndi.binary_erosion(p)
    dt=ndi.distance_transform_edt(~gtb)
    d=dt[pb]/1.6
    res=dict(iou=round(float(iou),3), edge_med=round(float(np.median(d)),1), edge_p90=round(float(np.percentile(d,90)),1),
             miss=round(float((gt&~p).sum()/gt.sum()),3), extra=round(float((p&~gt).sum()/gt.sum()),3))
    if save:
        vis=Image.open(img_path).convert('RGB').resize((1536,1024))
        ov=np.asarray(vis).copy()
        ov[gtb|ndi.binary_dilation(gtb,iterations=1)]=[255,0,0]
        ov[pb]=[0,255,255]
        Image.fromarray(ov).resize((960,640)).save(img_path.replace('.png','_chk.jpg'),quality=85)
    return res
if __name__=='__main__':
    print(sys.argv[2], run(sys.argv[1], sys.argv[2]))
