"""真实 ComfyUI 批次：源工作流只读，输出/失败/重试均持久记录，只取消所属 prompt。"""
import argparse,copy,hashlib,json,os,shutil,time,urllib.parse,urllib.request
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-tripartite-20260926'
COMFY=Path('G:/ciomfyui AI/ComfyUI-aki-v3/ComfyUI');HOST='http://127.0.0.1:8909'
SOURCE=COMFY.parent/'Qwen21_PE插件_20260922/t2i_full_api.json'
UI_SOURCE=Path('G:/ComfyUI-aki-v2/ComfyUI/user/default/workflows/Qwen Image 2.1/00_统一工作台_比例与原生2K.json')
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def save(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
def get(path):
 with urllib.request.urlopen(HOST+path,timeout=30) as r:return json.load(r)
def post(path,value):
 req=urllib.request.Request(HOST+path,json.dumps(value).encode(),{'Content-Type':'application/json'})
 with urllib.request.urlopen(req,timeout=60) as r:return json.load(r)
def input_file(source,identity):
 folder=COMFY/'input/MOMO_Poster_Tripartite_20260926';folder.mkdir(exist_ok=True)
 dest=folder/f'{identity}.png';shutil.copyfile(source,dest)
 return 'MOMO_Poster_Tripartite_20260926/'+dest.name
def execute(wf,folder,label):
 receipt=folder/(label+'-receipt.json');record=read(receipt) if receipt.exists() else {}
 if record.get('status')=='success' and record.get('files') and all((folder/f['file']).exists() for f in record['files']):return record
 pid=record.get('promptId');entry=get('/history/'+pid).get(pid) if pid else None
 queue=get('/queue');owned=pid and any(x[1]==pid for x in queue['queue_running']+queue['queue_pending'])
 if not entry and not owned:
  if queue['queue_running'] or queue['queue_pending']:raise RuntimeError('存在其它 ComfyUI 任务，本批次停止提交，不清队列')
  save(folder/(label+'-api.json'),wf)
  pid=post('/prompt',{'prompt':wf,'client_id':'momo-poster-tripartite'})['prompt_id']
  record={'promptId':pid,'status':'running','started':time.time()};save(receipt,record)
  print(label,folder.name,'submitted',pid,flush=True)
 try:
  for _ in range(900):
   entry=get('/history/'+pid).get(pid)
   if entry:break
   time.sleep(2)
  else:
   post('/api/jobs/'+pid+'/cancel',{});raise RuntimeError('本任务30分钟超时，已请求所属取消')
 except KeyboardInterrupt:
  post('/api/jobs/'+pid+'/cancel',{});raise
 save(folder/(label+'-history.json'),entry)
 record.update(status=entry.get('status',{}).get('status_str'),seconds=round(time.time()-record['started'],2));save(receipt,record)
 if record['status']!='success':raise RuntimeError(str(entry.get('status',{}))[-1800:])
 outputs=entry.get('outputs',{}).get('8' if label.startswith('qwen') else '22',{}).get('images',[])
 if not outputs:raise RuntimeError('指定输出节点没有图像')
 files=[]
 for i,meta in enumerate(outputs):
  dest=folder/(('source' if label.startswith('qwen') else f'ming-{i}')+'.png')
  with urllib.request.urlopen(HOST+'/view?'+urllib.parse.urlencode(meta),timeout=300) as r:dest.write_bytes(r.read())
  with Image.open(dest) as im:
   alpha=im.getchannel('A').getextrema() if 'A' in im.getbands() else None
   files.append({'file':dest.name,'width':im.width,'height':im.height,'mode':im.mode,'alpha':alpha,'sha256':hashlib.sha256(dest.read_bytes()).hexdigest()})
 record['files']=files;save(receipt,record);return record
def generate(case,folder):
 wf=read(SOURCE)
 wf['6']['inputs']['seed']=case['seed'];wf['8']['inputs']['filename_prefix']=f'MOMO_Poster_Tripartite_20260926/{case["id"]:02d}/qwen'
 wf['9']['inputs'].update(resolution='自定义宽高',custom_width=case['width'],custom_height=case['height']);wf['9']['inputs'].pop('image',None)
 for n in ('4','13'):
  for key in list(wf[n]['inputs']):
   if key.startswith('image_'):del wf[n]['inputs'][key]
 wf.pop('10',None);wf.pop('11',None)
 wf['13']['inputs'].update(enabled=case['pe'],task=case['task'],prompt=case['prompt'],protected_text='\n'.join(case['copy']),rewrite_seed=42,canvas_width=['9',0],canvas_height=['9',1])
 wf['4']['inputs']['transparent']=case['transparent']
 for index,ref in enumerate(case['references'],1):
  source=OUT/f'{ref:02d}/source.png'
  if not source.exists():raise RuntimeError(f'参考样本 {ref} 未成功，不能伪造引用')
  nid=str(30+index);wf[nid]={'class_type':'LoadImage','inputs':{'image':input_file(source,f'ref-{ref:02d}')}}
  wf['4']['inputs'][f'image_{index}']=[nid,0];wf['13']['inputs'][f'image_{index}']=[nid,0]
 try:return execute(wf,folder,'qwen')
 except RuntimeError as error:
  # 本地 PE 输出不合约时保留失败，并显式记录原文直通重试；非 PE 故障不重跑。
  if case['pe'] and any(x in str(error) for x in ['Qwen21PEWorkbench','PE','保护','文字','画布']):
   save(folder/'pe-failure.json',{'error':str(error),'fallback':'关闭PE，原文直通，模型/尺寸/seed不变'})
   wf['13']['inputs']['enabled']=False
   return execute(wf,folder,'qwen-bypass')
  raise
def decompose(case,folder):
 wf=read(ROOT/'integrations/ming/poster-1024.json');wf['4']['inputs']['image']=input_file(folder/'source.png',f'source-{case["id"]:02d}')
 # 艺术标题另设语义层，检验保像素标题与可编辑正文混排。
 descriptions=([f'Original artistic main title lettering only: {case["copy"][0]}. Preserve the original styled lettering exactly; transparent elsewhere.','All remaining typography and price/date information, excluding the main title. Transparent elsewhere.'] if case['rasterTitle'] else ['All original typography, letters, prices and date text only. Preserve original lettering pixels, transparent elsewhere.'])
 descriptions+=['Main photographic product, people, animals or foreground objects. Exclude all typography. Keep full object contours, original position and appearance. Transparent elsewhere.','Complete background, scenery, textures, lights and remaining design. Remove all typography and foreground objects. Preserve composition and color.']
 wf['8']['inputs']['value']=len(descriptions);wf['10']['inputs']['value']='\n'.join(f'{i+1}. {d}' for i,d in enumerate(descriptions));wf['16']['inputs']['seed']=case['seed']+500
 wf['22']['inputs']['filename_prefix']=f'MOMO_Poster_Tripartite_20260926/{case["id"]:02d}/layers';wf['21']['inputs']['filename_prefix']=f'MOMO_Poster_Tripartite_20260926/{case["id"]:02d}/composite'
 return execute(wf,folder,'ming')
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['qwen','ming']);parser.add_argument('--start',type=int,default=1);parser.add_argument('--stop',type=int,default=21);args=parser.parse_args()
 cases=read(OUT/'cases.json');provenance={'source':str(SOURCE),'sha256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),'uiSource':str(UI_SOURCE),'uiSha256':hashlib.sha256(UI_SOURCE.read_bytes()).hexdigest(),'localOnly':True}
 provenance_file=OUT/'workflow-provenance.json'
 if provenance_file.exists():
  original=read(provenance_file)
  if any(original[k]!=provenance[k] for k in ['sha256','uiSha256']):raise RuntimeError('源工作流在测试期间发生变化，请重新核验来源，不覆盖原始哈希')
 else:save(provenance_file,provenance)
 rows=[]
 for case in cases:
  if not args.start<=case['id']<args.stop:continue
  folder=OUT/f'{case["id"]:02d}';folder.mkdir(exist_ok=True)
  try:
   result=(generate if args.phase=='qwen' else decompose)(case,folder);row={'id':case['id'],'name':case['name'],'ok':True,**result}
  except Exception as e:row={'id':case['id'],'name':case['name'],'ok':False,'error':str(e)};save(folder/(args.phase+'-failure.json'),row)
  rows.append(row);save(OUT/(args.phase+'-batch.json'),rows);print(args.phase,case['id'],row['ok'],row.get('seconds',row.get('error','')),flush=True)
 save(OUT/(args.phase+'-finished.json'),{'finished':time.time(),'success':sum(r['ok'] for r in rows),'total':len(rows)})
