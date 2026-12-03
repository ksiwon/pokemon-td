# 길 다시 칠하기용 편집 마스크(투명=편집) — 길 + 가장자리 띠
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import json
for mid in json.load(open('paths.json')):
    gt=np.asarray(Image.open(f'mask_{mid}.png'))>127
    ed=ndi.binary_dilation(gt,iterations=16)
    a=np.where(ed,0,255).astype(np.uint8)
    rgba=np.zeros((1024,1536,4),np.uint8); rgba[...,3]=a
    Image.fromarray(rgba,'RGBA').save(f'road/editmask_{mid}.png')
print('ok')
