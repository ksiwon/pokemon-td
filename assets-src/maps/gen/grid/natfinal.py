# python natfinal.py <mapId> <workDir> <roadMask.png> <tag> [<tag> …]
# 자연 재생성 후보(n_<id>_<tag>.png)마다:
#  1) 길은 덮어 붙이지 않는다 — 모델 출력의 길 가장자리 오차가 v3(검증본)와 1~2px 차이라(../edge.py 로 잼),
#     덮으면 오히려 이음선(가이드의 밋밋한 땅·어긋난 결)이 생겼다. 길 차이는 참고로만 출력한다.
#  2) 칸 검사 — 빈 칸: 물건 비율(맨땅 색에서 크게 벗어난 픽셀), 막힌 칸: 덮인 비율.
#  3) 확인판(chk_nf_<id>_<tag>.jpg): 막힌 칸 빨강, 의심 빈 칸 노랑, 덜 덮인 막힌 칸 주황.
# 점수가 가장 좋은 후보를 nf_<id>.png 로 남긴다.
import json, sys, os
import numpy as np, cv2
from PIL import Image, ImageDraw

H = os.path.dirname(os.path.abspath(__file__))
mid, W, RM = sys.argv[1], sys.argv[2], sys.argv[3]
tags = sys.argv[4:]
t = json.load(open(os.path.join(H, f'tiles_{mid}.json')))
ob = {tuple(x) for x in t['ob']}; path = {tuple(x) for x in t['path']}
guide = np.asarray(Image.open(os.path.join(W, f'ng_{mid}.png')).convert('RGB')).astype(np.float32)
road = np.asarray(Image.open(RM).convert('L').resize((1536, 1024))) > 127
T = 1536 / 15
box = lambda k: (round(k[1] * T), round((k[1] + 1) * T), round(k[0] * T), round((k[0] + 1) * T))
build = [(x, y) for y in range(10) for x in range(15) if (x, y) not in ob and (x, y) not in path]
blocked = [k for k in ob if k not in path]

def tile(im, k):
    y0, y1, x0, x1 = box(k)
    return cv2.resize(im[y0:y1, x0:x1], (32, 32), interpolation=cv2.INTER_AREA)

best = None
for tag in tags:
    f = os.path.join(W, f'n_{mid}_{tag}.png')
    if not os.path.exists(f): continue
    raw = np.asarray(Image.open(f).convert('RGB').resize((1536, 1024))).astype(np.float32)
    res = raw
    # 길이 얼마나 어긋났나(덮기 전 원본과 가이드의 길 안쪽 차이) — 크면 덮은 자리가 티 난다
    road_shift = float(np.abs(raw[road] - guide[road]).mean())
    g = np.median(np.concatenate([tile(res, k).reshape(-1, 3) for k in build]), axis=0)
    obj = {k: float((np.abs(tile(res, k) - g).sum(-1) > 90).mean()) for k in build}
    cov = {k: float((np.abs(tile(res, k) - g).sum(-1) > 90).mean()) for k in blocked}
    sus = [k for k, v in obj.items() if v > 0.12]
    thin = [k for k, v in cov.items() if v < 0.45]
    score = len(sus) * 2 + len(thin) + road_shift / 10
    print(f'{mid} {tag}: 빈칸 의심 {len(sus)} {sorted(sus)[:8]} | 덜 덮인 막힌칸 {len(thin)} {sorted(thin)[:8]} | 길 차이 {road_shift:.1f} | 점수 {score:.1f}')
    out = Image.fromarray(np.clip(res, 0, 255).astype(np.uint8))
    out.save(os.path.join(W, f'nf_{mid}_{tag}.png'))
    im = out.resize((960, 640)).convert('RGBA'); ov = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    for (x, y) in blocked:
        d.rectangle((x * 64, y * 64, x * 64 + 63, y * 64 + 63), outline=(255, 140, 0, 255) if (x, y) in thin else (255, 40, 40, 170), width=2)
    for (x, y) in sus:
        d.rectangle((x * 64 + 2, y * 64 + 2, x * 64 + 61, y * 64 + 61), outline=(255, 230, 0, 255), width=3)
    Image.alpha_composite(im, ov).convert('RGB').save(os.path.join(W, f'chk_nf_{mid}_{tag}.jpg'), quality=82)
    if best is None or score < best[0]: best = (score, tag, out)
if best:
    best[2].save(os.path.join(W, f'nf_{mid}.png'))
    print(f'{mid} 고름: {best[1]}')
