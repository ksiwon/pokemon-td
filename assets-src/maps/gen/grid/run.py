# python run.py <mapId> : 안내 렌더 -> 맨땅 지우기 -> 장애물 채우기 x2 -> 장애물 판 -> 칸별 합성(compose.py)
import subprocess,sys,os
H=os.path.dirname(os.path.abspath(__file__)); os.chdir(H)
m=sys.argv[1]
def sh(*a):
    r=subprocess.run(a,capture_output=True,text=True,encoding='utf-8',errors='replace'); print(m,' '.join(a[:3]),r.stdout.strip()[-200:],r.stderr.strip()[-300:],flush=True)
    if r.returncode: raise SystemExit(1)
def retry(*a):
    for i in range(3):
        try: sh(*a); return
        except SystemExit: pass
    raise SystemExit(f'{m} failed')
sh('python','prep.py',m); sh('python','masks.py',m)
retry('node','gridgen.mjs',m,'a')
sh('python','masks.py',m,'comp',f'out_{m}_a.png',f'out_{m}_a.png','build',f'b0_{m}.png')
retry('node','edit.mjs',f'b0_{m}.png',f'mask_build_{m}.png','clean',m,f'e1_{m}.png')
sh('python','masks.py',m,'comp',f'out_{m}_a.png',f'e1_{m}.png','build',f's1_{m}.png')
retry('node','edit.mjs',f's1_{m}.png',f'mask_ob_{m}.png','fill',m,f'e2_{m}.png')
retry('node','edit.mjs',f's1_{m}.png',f'mask_ob_{m}.png','fill',m,f'e3_{m}.png')
retry('node','sheet.mjs',m)
sh('python','compose.py',m)   # 칸별 덮어쓰기는 손으로: python compose.py <id> 3-2=e3 ...
sh('python','check.py',m,f'final_{m}.png')
print(m,'DONE',flush=True)

