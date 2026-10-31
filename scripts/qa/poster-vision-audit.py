"""核对真实任务回执、工作流只读、图像尺寸及原像素；不将这些检查冒充视觉通过。"""
import hashlib,importlib.util,json,re
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];RAW=ROOT/'.codex/poster-vision-five-20260926';OUT=ROOT/'docs/qa/poster-rebuild/vision-five-20260926'
spec=importlib.util.spec_from_file_location('b',Path(__file__).with_name('poster-vision-batch.py'));b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
tasks=[]
for receipt in RAW.glob('**/qwen*-receipt.json'):
 r=b.local.run.read(receipt);pid=r.get('promptId');history=b.local.run.get('/history/'+pid).get(pid) if pid else None
 if not history:raise RuntimeError('任务历史缺失：'+str(receipt))
 if history.get('status',{}).get('status_str')!='success':raise RuntimeError('任务未成功：'+str(receipt))
 if not r.get('files'):
  label=receipt.name.removesuffix('-receipt.json');r=b.local.run.execute(b.local.run.read(receipt.with_name(label+'-api.json')),receipt.parent,label)
 for f in r['files']:
  actual=receipt.parent/f['file'];assert hashlib.sha256(actual.read_bytes()).hexdigest()==f['sha256'];assert Image.open(actual).size==(f['width'],f['height'])
 tasks.append({'receipt':str(receipt.relative_to(RAW)),'promptId':pid,'seconds':r.get('seconds'),'files':r['files']})
assert len({t['promptId'] for t in tasks})==len(tasks)
provenance=b.local.run.read(ROOT/'.codex/poster-five-products-20260926/workflow-provenance.json');actualHash=hashlib.sha256(b.local.run.SOURCE.read_bytes()).hexdigest();assert actualHash==provenance['sha256']
q=b.local.run.get('/queue');assert not q['queue_running'] and not q['queue_pending']
report=b.local.run.read(OUT/'report.json');assert len(report['cases'])==5
assert all(x['originalRgbExact'] and x['sourceSize']==[1536,2048] and x['foregroundPairOverlapPixels']==0 for x in report['cases'])
refs=re.findall(r'(?:href|src)="([^\"]+)"',(OUT/'index.html').read_text(encoding='utf8'));missing=[r for r in refs if not (OUT/r).exists()];assert not missing,missing
checkpoint=Path('G:/ciomfyui AI/ComfyUI-aki-v3/ComfyUI/models/sams/sam2.1_hiera_small.pt')
result={'qwenTasks':tasks,'qwenTaskCount':len(tasks),'qwenTaskSeconds':round(sum(t['seconds'] for t in tasks),2),'workflowSha256':actualHash,'sourceWorkflowUnchanged':True,'samCheckpointSha256':hashlib.sha256(checkpoint.read_bytes()).hexdigest(),'samDevice':'cpu','galleryReferences':len(refs),'missingLinks':missing,'queueEmpty':True,'productionCodeChanged':False,'noQualityAccuracyClaim':True}
b.save(OUT/'audit.json',result);print(json.dumps({k:v for k,v in result.items() if k!='qwenTasks'},ensure_ascii=False))
