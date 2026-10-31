"""只提交本仓库独立副本，逐项记录 prompt/output；不修改源 workflow。"""
import json, time, urllib.request, urllib.parse, os
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE='http://127.0.0.1:8909'
OUT=ROOT/'.codex/poster-real'; OUT.mkdir(parents=True,exist_ok=True)
def get(path):
    with urllib.request.urlopen(BASE+path,timeout=30) as r:return json.load(r)
def post(path,data):
    req=urllib.request.Request(BASE+path,json.dumps(data).encode(),{'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=60) as r:return json.load(r)
for n in range(int(os.environ.get('POSTER_QA_START','0')),int(os.environ.get('POSTER_QA_STOP','6'))):
    queue=get('/queue')
    if queue.get('queue_running') or queue.get('queue_pending'):raise RuntimeError('其它任务占用队列，停止验收，未清队列')
    wf=json.loads((ROOT/'integrations/ming/poster-1024.json').read_text(encoding='utf8'))
    # 第一轮官方六层；随后为中文2K样本两层；不同seed避免伪缓存测时。
    if n:
        wf['4']['inputs']['image']='momo_poster_fixture.png'
        wf['8']['inputs']['value']=2
        wf['10']['inputs']['value']='1. All original typography on transparent background. Preserve Chinese lettering and numbers exactly.\n2. Complete pale blue-gray background, remove all lettering.'
    wf['16']['inputs']['seed']=2026092600+n
    wf['22']['inputs']['filename_prefix']=f'MOMO_Poster_QA/run-{n}'
    wf['21']['inputs']['filename_prefix']=f'MOMO_Poster_QA/composite-{n}'
    start=time.perf_counter();pid=post('/prompt',{'prompt':wf,'client_id':f'momo-poster-qa-{n}'})['prompt_id'];print('submitted',n,pid,flush=True)
    (OUT/f'run-{n}-prompt.json').write_text(json.dumps({'promptId':pid,'workflow':wf}),encoding='utf8')
    for _ in range(1200):
        time.sleep(2);entry=get('/history/'+pid).get(pid)
        if entry:break
    else:raise RuntimeError('推理超时')
    report={'promptId':pid,'seconds':time.perf_counter()-start,'history':entry,'run':n}
    (OUT/f'run-{n}.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    if entry.get('status',{}).get('status_str')=='error':raise RuntimeError(str(entry['status']))
    for node,out in entry.get('outputs',{}).items():
        for index,image in enumerate(out.get('images',[])):
            query=urllib.parse.urlencode(image)
            urllib.request.urlretrieve(BASE+'/view?'+query,OUT/f'run-{n}-node-{node}-{index}.png')
    print('completed',n,round(report['seconds'],2),flush=True)
