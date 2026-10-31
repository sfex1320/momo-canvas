"""36–40 五张全链路：真实视觉＋正式蒙版引擎＋本地 Qwen 2.1，源工作流只读。"""
import argparse,base64,hashlib,importlib.util,io,json,os,subprocess,time,urllib.request,urllib.error
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-complete-five-20260926';OUT.mkdir(exist_ok=True)
def module(name,file):
 s=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
old=module('poster_previous','poster-vision-batch.py');local=old.local
CASES=[{**c,'id':str(36+i),'seed':202609263600+i} for i,c in enumerate(old.CASES)]
def save(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def recognition(c,folder,model):
 dest=folder/model;dest.mkdir(exist_ok=True)
 if (dest/'plan.json').exists():return
 settings=read(Path(os.environ['APPDATA'])/'site.jinpengi.momo/settings.json')['v4'];provider=next(p for p in settings['models']['providers'] if p['id']==os.environ.get('POSTER_QA_PROVIDER','CpWctVSt'))
 # 本地中转令牌失效后，使用已有 momo 云入口；两模型已由该入口 /models 实查确认。
 assert model in ['MiniMax-M3','k3']
 im=Image.open(folder/'source.png').convert('RGB');im.thumbnail((1200,1600));stream=io.BytesIO();im.save(stream,format='JPEG',quality=94)
 text=read(folder/'ocr-confirmed.json')['texts'];instructions=(OUT/'instructions.txt').read_text(encoding='utf8')
 rows=[{'text':t['text'],'box':[min(p[0] for p in t['polygon']),min(p[1] for p in t['polygon']),max(p[0] for p in t['polygon'])-min(p[0] for p in t['polygon']),max(p[1] for p in t['polygon'])-min(p[1] for p in t['polygon'])]} for t in text]
 for row in rows:row['box']=[v/(c['width'] if i%2==0 else c['height']) for i,v in enumerate(row['box'])]
 body={'model':model,'stream':False,'max_tokens':6000,'thinking':{'type':'disabled'},'reasoning_split':True,'messages':[{'role':'system','content':instructions},{'role':'user','content':[{'type':'text','text':'独立分析原图，按协议返回完整规划。所有层必须有0至1归一化box，包括效果层。确认 OCR 文案和归一化[x,y,width,height]框：'+json.dumps(rows,ensure_ascii=False)},{'type':'image_url','image_url':{'url':'data:image/jpeg;base64,'+base64.b64encode(stream.getvalue()).decode()}}]}]}
 if c.get('recognitionContext'):body['messages'][1]['content'][0]['text']+='\n本次编辑单位要求：'+c['recognitionContext']
 request=urllib.request.Request(provider['baseUrl'].rstrip('/')+'/chat/completions',json.dumps(body).encode(),{'Content-Type':'application/json','Authorization':'Bearer '+old.decrypt(provider['apiKey'])});start=time.time()
 try:
  with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request,timeout=240) as r:result=json.load(r)
  value=(result['choices'][0]['message'].get('content') or '').strip()
  save(dest/'receipt.json',{'model':model,'returnedModel':result.get('model'),'provider':provider['name'],'usage':result.get('usage'),'requestId':result.get('id'),'seconds':time.time()-start,'reasoningSaved':False})
  (dest/'response.txt').write_text(value,encoding='utf8');value=value[value.find('{'):value.rfind('}')+1];plan=json.loads(value)
  save(dest/'plan.json',plan)
 except json.JSONDecodeError as e:save(dest/'failure.json',{'kind':'invalid-json','message':str(e)});print(c['id'],model,'返回 JSON 无效',flush=True);return
 except urllib.error.HTTPError as e:save(dest/'failure.json',{'http':e.code});print(c['id'],model,'HTTP',e.code,flush=True);return
 print(c['id'],model,'识别完成',flush=True)
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('phase',choices=['generate','vision','qwen']);p.add_argument('--request');args=p.parse_args();save(OUT/'cases.json',CASES)
 if args.phase=='qwen':
  req=read(Path(args.request));folder=Path(req['folder']);folder.mkdir(exist_ok=True);case=req['case']
  if req.get('workflow'):
   wf=req['workflow']
   for i,path in enumerate(req.get('references',[])):wf[str(30+i)]['inputs']['image']=local.upload(Path(path),case['id']+'-'+folder.name+'-'+str(i))
   wf['8']['inputs']['filename_prefix']='MOMO_Poster_Complete_20260926/'+case['id']+'/'+folder.name
   local.run.execute(wf,folder,req.get('label','qwen-complete'))
  else:local.qwen(case,folder,req['prompt'],[Path(r) for r in req.get('references',[])],req.get('transparent',False),req.get('label','qwen-complete'))
 else:
  for c in CASES:
   folder=OUT/c['id'];folder.mkdir(exist_ok=True)
   if args.phase=='generate':
    prompt=c['scene']+'。竖版商业海报。保留产品与环境的复杂材质与光照。上方排清晰标题“'+c['copy'][0]+'”，下方写“'+c['copy'][2]+'”。只写这两行中文，不在产品上写字。'
    save(folder/'design.json',{**c,'prompt':prompt});local.qwen(c,folder,prompt)
   else:
    for model in ['MiniMax-M3','k3']:recognition(c,folder,model)
   print(c['id'],args.phase,'完成',flush=True)
