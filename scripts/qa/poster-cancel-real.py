"""只取消本次验收 prompt，再确认服务可继续生成；不使用全局 interrupt。"""
import json,time,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE='http://127.0.0.1:8909'
def get(p):return json.load(urllib.request.urlopen(BASE+p,timeout=30))
def post(p,d):return json.load(urllib.request.urlopen(urllib.request.Request(BASE+p,json.dumps(d).encode(),{'Content-Type':'application/json'}),timeout=30))
queue=get('/queue')
if queue['queue_running'] or queue['queue_pending']:raise RuntimeError('队列有其它任务，未执行取消验收')
wf=json.loads((ROOT/'integrations/ming/poster-1024.json').read_text(encoding='utf8'));wf['4']['inputs']['image']='momo_poster_fixture.png';wf['8']['inputs']['value']=2;wf['10']['inputs']['value']='1. All original typography on transparency.\n2. Pale blue-gray background without lettering.';wf['16']['inputs']['seed']=202609261234
pid=post('/prompt',{'prompt':wf,'client_id':'momo-poster-cancel-qa'})['prompt_id'];time.sleep(4)
response=post('/api/jobs/'+pid+'/cancel',{})
for _ in range(60):
 time.sleep(1);q=get('/queue')
 if not any(item[1]==pid for item in q['queue_running']+q['queue_pending']):break
else:raise RuntimeError('本任务取消未完成')
report={'promptId':pid,'cancelResponse':response,'history':get('/history/'+pid).get(pid),'systemAfter':get('/system_stats'),'globalInterruptUsed':False,'remainingQueue':q}
(ROOT/'docs/qa/poster-rebuild/comfy-cancel-real.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8');print('本次 prompt 已退出，其它队列未清空',pid)
