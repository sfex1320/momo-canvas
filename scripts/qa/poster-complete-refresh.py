"""使用修复后的正式像素引擎重跑五张，单独保存审阅版本，不覆盖首轮证据。"""
import json,importlib.util,time,base64
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parents[2];out=root/'.codex/poster-complete-five-20260926'
s=importlib.util.spec_from_file_location('engine',root/'src-tauri/src/poster_masks.py');engine=importlib.util.module_from_spec(s);s.loader.exec_module(engine)
for n in range(36,41):
 folder=out/str(n);file=folder/'review-job.json'
 if file.exists():continue
 job=json.loads((folder/'job.json').read_text(encoding='utf8'));start=time.time()
 result=engine.segment_poster({'image':engine.poster_png(Image.open(job['sourceSrc'])),'plan':job['plan'],'texts':job['texts'],'engine':'sam2'})
 for layer in result['layers']:
  target=folder/('review-'+layer['id']+'.png');target.write_bytes(base64.b64decode(layer['src'].split(',')[1]));next(l for l in job['layers'] if l['id']==layer['id'])['src']=str(target)
 for name in ['occupied','backgroundSeed']:(folder/('review-'+name+'.png')).write_bytes(base64.b64decode(result[name].split(',')[1]))
 file.write_text(json.dumps(job,ensure_ascii=False,indent=2),encoding='utf8')
 (folder/'refresh-receipt.json').write_text(json.dumps({'model':result['model'],'seconds':round(time.time()-start,2),'changes':['文字极性过滤','布尔蒙版适配','小连通噪点过滤','可选字段不写null'],'manualPixels':False},ensure_ascii=False,indent=2),encoding='utf8')
 print(n,'正式引擎复测完成',round(time.time()-start,2),flush=True)
