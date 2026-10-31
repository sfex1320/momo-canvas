"""核对本批真实任务、原始文件哈希和查看页链接，不提交模型请求。"""
import hashlib,json
from pathlib import Path
from html.parser import HTMLParser
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/'.codex/poster-five-local-20260926';OUT=ROOT/'docs/qa/poster-rebuild/five-local-20260926'
def read(p):return json.loads(p.read_text(encoding='utf-8'))
receipts=list(DATA.rglob('*-receipt.json'));assert len(receipts)==27,len(receipts)
files=0;seconds=0
for path in receipts:
 receipt=read(path);assert receipt['status']=='success',str(path);seconds+=receipt['seconds']
 for item in receipt['files']:
  file=path.parent/item['file'];assert hashlib.sha256(file.read_bytes()).hexdigest()==item['sha256'],str(file)
  with Image.open(file) as im:assert im.size==(item['width'],item['height'])
  files+=1
assert files==43,files
provenance=read(DATA/'workflow-provenance.json');assert hashlib.sha256(Path(provenance['qwenWorkflow']).read_bytes()).hexdigest()==provenance['sha256']
class Links(HTMLParser):
 def __init__(self):super().__init__();self.images=[];self.links=[]
 def handle_starttag(self,tag,attrs):
  attrs=dict(attrs)
  if tag=='img':self.images.append(attrs['src'])
  if tag=='a':self.links.append(attrs['href'])
page=Links();page.feed((OUT/'index.html').read_text(encoding='utf-8'))
for ref in page.images+page.links:assert (OUT/ref).is_file(),ref
assert len(page.images)==11,len(page.images)
ocr=read(OUT/'text-check.json');assert len(ocr['rows'])==5
assert sum(len(r['sourceMatched']) for r in ocr['rows'])==15
assert sum(len(r['textLayerMatched']) for r in ocr['rows'])==15
report=read(OUT/'report.json');assert len(report)==5;assert all('待' not in r['review']['status'] for r in report)
summary={'tasks':27,'generatedPosters':5,'decompositions':5,'layerCompletionCandidates':16,'additionalControl':1,'verifiedOriginalPngs':files,'modelTaskSeconds':round(seconds,2),'sourceCopyDetected':15,'textLayerCopyDetected':15,'fullSetAccepted':sum(r['review']['accepted'] for r in report),'galleryImageLinksVerified':len(page.images),'sourceWorkflowUnchanged':True,'note':'文件核验与指定文案检出不等于视觉合格；总体质量结论逐张保留'}
(OUT/'audit.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(summary,ensure_ascii=False),flush=True)
