"""比较 Photoshop 真实重绘与 MOMO 缓存的可见文字；不以 PSD 自解析代替 Photoshop。"""
import json
from pathlib import Path
from PIL import Image
import numpy as np
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-tripartite-20260926'
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def bounds(path):
 a=np.asarray(Image.open(path).convert('RGBA'))[:,:,3]>16
 y,x=np.where(a)
 if not len(x):raise ValueError('文字透明/不可见：'+str(path))
 return [int(x.min()),int(y.min()),int(x.max()+1),int(y.max()+1)]
def area(b):return (b[2]-b[0])*(b[3]-b[1])
reports=[]
for case in read(OUT/'cases.json'):
 d=OUT/f'{case["id"]:02d}';f=d/'photoshop-receipt.json'
 if not f.exists():continue
 ps=read(f);row={'id':case['id'],'variant':ps.get('momoVariant','baseline'),'ok':False,'texts':[]}
 try:
  if not ps['ok']:raise ValueError(ps.get('error','Photoshop结构检查失败'))
  momo=read(d/'momo-receipt.json')
  if not momo.get('ok') or momo.get('variant','baseline')!=ps.get('momoVariant','baseline'):raise ValueError('Photoshop结果不属于当前MOMO候选')
  for text in read(d/'momo-job.json')['texts']:
   if text['mode']!='editable':continue
   a=bounds(d/f'editable-{text["id"]}.png');b=bounds(d/f'photoshop-{text["id"]}.png')
   dx=abs(a[0]+a[2]-b[0]-b[2])/2;dy=abs(a[1]+a[3]-b[1]-b[3])/2
   overlap=max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]));iou=overlap/(area(a)+area(b)-overlap)
   row['texts'].append({'id':text['id'],'momo':a,'photoshop':b,'dx':dx,'dy':dy,'iou':round(iou,5),'ok':dx<=3 and dy<=3 and iou>=.95})
  row['ok']=all(t['ok'] for t in row['texts'])
 except Exception as e:row['error']=str(e)
 (d/'pixel-receipt.json').write_text(json.dumps(row,ensure_ascii=False,indent=2),encoding='utf8');reports.append(row)
(OUT/'pixel-batch.json').write_text(json.dumps(reports,ensure_ascii=False,indent=2),encoding='utf8')
print('Photoshop文字像素检查',sum(r['ok'] for r in reports),'/',len(reports))
