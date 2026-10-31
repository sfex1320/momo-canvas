"""三张失败图的人工笔刷等价蒙版；只调用产品修补 worker，保留先前失败底图。"""
from pathlib import Path
from PIL import Image,ImageDraw
import json,subprocess,os,sys
base=Path('.codex/poster-repair-20260926').resolve()
regions={8:[(1017,1631,1140,1674)],14:[(935,1640,1170,1785)],18:[(32,335,257,525),(995,85,1087,168),(576,354,646,460),(902,351,1037,439),(772,377,835,413),(1190,275,1260,330)]}
for n,boxes in regions.items():
    if len(sys.argv)>1 and str(n) not in sys.argv[1:]:continue
    d=base/f'{n:02d}';job=json.loads((d/'job.json').read_text(encoding='utf8'));bg=next(l for l in job['layers'] if l['role']=='background');task=d/'manual-repair';task.mkdir(exist_ok=True)
    src=Image.open(d/'layer-0.png').convert('RGBA');mask=Image.new('L',src.size,0);draw=ImageDraw.Draw(mask)
    for box in boxes:draw.rectangle(box,fill=255)
    src.save(task/'source.png');mask.save(task/'mask.png');(task/'request.json').write_text('{"operation":"inpaint"}')
    env={**os.environ,'MOMO_POSTER_MODELS':str(Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster/models'),'PYTHONIOENCODING':'utf-8'}
    p=subprocess.run([str(Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster/runtime/Scripts/python.exe'),str(Path('tools/poster/worker.py').resolve()),str(task)],capture_output=True,env=env,timeout=180)
    (task/'worker.log').write_bytes(p.stderr)
    if p.returncode:raise RuntimeError(p.stderr.decode('utf8',errors='replace'))
    bg['src']=str(task/'result.png');job['originalTextCleared']=False
    (d/'job.json').write_text(json.dumps(job,ensure_ascii=False,indent=2),encoding='utf8')
    report=json.loads((d/'receipt.json').read_text(encoding='utf8'));report['manualRepairs']=[{'method':'telea','boxes':boxes,'reason':'目视发现补底后残笔画，局部遮罩修补，不计自动成功'}]
    (d/'receipt.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8');print(n,'人工局部修补完成')
