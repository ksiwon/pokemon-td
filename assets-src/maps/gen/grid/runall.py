import subprocess,os
from concurrent.futures import ThreadPoolExecutor
H=os.path.dirname(os.path.abspath(__file__))
M=['easiest_straight','easy_loop','extreme_aggro_shortcut','medium_multi_s','medium_merge','hard_straight_wide','hard_dual_path','extreme_central']
def go(m):
    r=subprocess.run(['python',os.path.join(H,'run.py'),m],capture_output=True,text=True,encoding='utf-8',errors='replace')
    open(os.path.join(H,f'log_{m}.txt'),'w',encoding='utf-8').write(r.stdout+r.stderr); return m,r.returncode
with ThreadPoolExecutor(8) as ex:
    for m,rc in ex.map(go,M): print(m,rc,flush=True)
