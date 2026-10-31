"""核对真实回执、图像、生产检查与查看页；不提交模型、不修图。"""
import hashlib,json,urllib.request
from pathlib import Path
from html.parser import HTMLParser
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/'.codex/poster-five-products-20260926';OUT=ROOT/'docs/qa/poster-rebuild/five-products-20260926'
def read(p):return json.loads(p.read_text(encoding='utf-8'))
cases=read(DATA/'cases.json');plans=[read(DATA/c['id']/'plan.json') for c in cases]
completion_count=sum(sum(l['role']!='text' for l in p) for p in plans)
expected=10+completion_count;receipts=list(DATA.rglob('*-receipt.json'));assert len(receipts)==expected,(len(receipts),expected)
files=0;seconds=0;owned=[]
for path in receipts:
 r=read(path);assert r['status']=='success',str(path);seconds+=r['seconds'];owned.append(r['promptId'])
 for entry in r['files']:
  f=path.parent/entry['file'];assert hashlib.sha256(f.read_bytes()).hexdigest()==entry['sha256'],str(f)
  with Image.open(f) as im:assert im.size==(entry['width'],entry['height'])
  files+=1
assert len(set(owned))==expected,'任务 id 不得复用充数'
for case,plan in zip(cases,plans):
 for layer in plan:
  if layer['role']=='text':continue
  folder=DATA/case['id']/('complete-'+layer['id']);request=read(folder/'production-request.json');api=read(folder/'qwen-complete-api.json')
  assert api['13']['inputs']['prompt']==request['prompt'],'实际任务必须使用生产提示词'
  assert api['4']['inputs']['transparent']==(layer['role']!='background')
  assert 'image_1' in api['4']['inputs'] and 'image_2' not in api['4']['inputs'],'本轮补齐只用独立层单参考'
  assert (api['9']['inputs']['custom_width'],api['9']['inputs']['custom_height'])==(case['width'],case['height'])
provenance=read(DATA/'workflow-provenance.json');assert hashlib.sha256(Path(provenance['qwenWorkflow']).read_bytes()).hexdigest()==provenance['sha256']
class Links(HTMLParser):
 def __init__(self):super().__init__();self.refs=[]
 def handle_starttag(self,tag,attrs):
  d=dict(attrs)
  if tag=='img':self.refs.append(d['src'])
  if tag=='a' and not d.get('href','').startswith('#'):self.refs.append(d['href'])
page=Links();page.feed((OUT/'index.html').read_text(encoding='utf-8'))
for ref in page.refs:assert (OUT/ref).is_file(),ref
report=read(OUT/'report.json');assert len(report)==5;assert all('待' not in r['review']['status'] for r in report)
text=read(OUT/'text-check.json')['rows'];assert len(text)==5;assert not any(r.get('completionOcrIncomplete') for r in text)
checks=read(DATA/'production-checks.json');assert len(checks)==completion_count
movement=read(OUT/'movement-check.json');assert len(movement)==5 and all(r['allAssociatedMoved'] and r['backgroundAndTextStayed'] for r in movement)
with urllib.request.urlopen(provenance['host']+'/queue',timeout=20) as r:queue=json.load(r)
assert not any(q[1] in owned for q in queue['queue_running']+queue['queue_pending'])
summary={'tasks':expected,'generatedPosters':5,'decompositions':5,'completionCandidates':completion_count,'verifiedOriginalPngs':files,'modelTaskSeconds':round(seconds,2),'sourceWorkflowUnchanged':True,'sourceCopyDetected':sum(len(r['sourceMatched']) for r in text),'textLayerCopyDetected':sum(len(r['textLayerMatched']) for r in text),'splitForeignText':sum(len(r['foreign']) for r in text),'completionForeignText':sum(len(r['completionForeign']) for r in text),'productionStructuralCheckPassed':sum(r['passedStructuralCheck'] for r in checks),'fullSetAccepted':sum(r['review']['accepted'] for r in report),'productMovementPassed':5,'galleryLinksVerified':len(page.refs),'ownedTasksPending':0,'queueRunning':len(queue['queue_running']),'queuePending':len(queue['queue_pending']),'note':'归属联动、尺寸/透明度、OCR与文件成功均不等于语义分离合格；质量结论逐张目视记录'}
(OUT/'audit.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(summary,ensure_ascii=False),flush=True)
