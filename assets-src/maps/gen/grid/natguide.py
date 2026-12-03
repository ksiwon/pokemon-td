# python natguide.py <mapId> <workDir>
# 「자연스러운 장애물」 가이드: 지금 그림(칸 합성본)에서 막힌 칸 덩어리의 바깥선을 둥글고 불규칙하게 깎는다.
#  - 경계는 칸 안쪽으로만 들어간다(8~26px, 부드러운 잡음). 밖으로는 절대 넓히지 않는다 → 빈 칸은 그대로 빈 칸.
#  - 화면 가장자리에 붙은 쪽은 깎지 않는다(바깥은 원래 막혀 있다).
#  - 깎여 나간 자리는 그 맵 맨땅 색으로 칠해 둔다(모델이 바닥 질감으로 다시 그린다).
# 산출: <work>/ng_<id>.png(가이드), <work>/om_<id>.png(유기 마스크, 흰색=장애물 자리)
import json, sys, os
import numpy as np, cv2
from PIL import Image

H = os.path.dirname(os.path.abspath(__file__))
mid, W = sys.argv[1], sys.argv[2]
os.makedirs(W, exist_ok=True)
t = json.load(open(os.path.join(H, f'tiles_{mid}.json')))
ob = {tuple(x) for x in t['ob']}; path = {tuple(x) for x in t['path']}
base = np.asarray(Image.open(os.path.join(H, f'../../{mid}.png')).convert('RGB')).copy()
h, w = base.shape[:2]; T = w / 15

B = np.zeros((h, w), np.uint8)
for (x, y) in ob:
    if (x, y) in path: continue
    B[round(y * T):round((y + 1) * T), round(x * T):round((x + 1) * T)] = 1

# 화면 밖은 막혀 있는 것으로 친다 — 가장자리에 붙은 덩어리는 그쪽을 깎지 않는다.
P = 40
Bp = cv2.copyMakeBorder(B, P, P, P, P, cv2.BORDER_CONSTANT, value=1)
dist = cv2.distanceTransform(Bp, cv2.DIST_L2, 5)[P:-P, P:-P]

rng = np.random.default_rng(sum(map(ord, mid)))  # 맵마다 고정된 잡음
noise = cv2.GaussianBlur(rng.random((h // 8, w // 8)).astype(np.float32), (0, 0), 3)
noise = cv2.resize(noise, (w, h), interpolation=cv2.INTER_CUBIC)
noise = (noise - noise.min()) / (noise.max() - noise.min() + 1e-6)
r = 8 + 18 * noise                      # 안쪽으로 깎는 깊이 8~26px (원본 1536px 기준, 게임 5~16px)
O = (dist > r).astype(np.float32)
O = cv2.GaussianBlur(O, (0, 0), 9)      # 모서리를 둥글게
O = ((O > 0.5) & (B == 1)).astype(np.uint8)

# 맨땅 색: 빈 칸들의 중앙값
build = [(x, y) for y in range(10) for x in range(15) if (x, y) not in ob and (x, y) not in path]
med = np.median(np.concatenate([base[round(y*T):round((y+1)*T), round(x*T):round((x+1)*T)].reshape(-1, 3) for (x, y) in build]), axis=0)
cut = (B == 1) & (O == 0)
guide = base.copy()
jit = rng.normal(0, 4, (h, w, 3))
guide[cut] = np.clip(med + jit[cut], 0, 255).astype(np.uint8)
Image.fromarray(guide).save(os.path.join(W, f'ng_{mid}.png'))
Image.fromarray(O * 255).save(os.path.join(W, f'om_{mid}.png'))
print(mid, 'blocked px', int(B.sum()), 'organic px', int(O.sum()), f'kept {O.sum() / max(1, B.sum()):.2f}')
