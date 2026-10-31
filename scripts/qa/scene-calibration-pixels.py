"""以留存的两个模型结果运行实际 SAM；保存对照，文件成功不代表轮廓验收。"""
import importlib.util,json,os
from pathlib import Path
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'docs/qa/scene-composite/calibration-20260928'
os.environ['MOMO_POSTER_MODELS']=str(Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster/models')
spec=importlib.util.spec_from_file_location('scene',ROOT/'tools/poster/scene_worker.py');worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
source=Image.open(ROOT/'测试素材/智能合成-20260927/01-室内场景.png').convert('RGB');reports=[]
sets={'primary':json.loads((OUT/'primary.json').read_text(encoding='utf8'))['regions'],'reviewed':json.loads((OUT/'review.json').read_text(encoding='utf8'))['merged']['regions']}
for stage,regions in sets.items():
    for region in regions:
        mask,report=worker.refine_result(source,region)
        name=stage+'-'+region['id'];Image.fromarray(mask).save(OUT/(name+'-mask.png'))
        rgb=np.array(source).astype(float);a=(mask.astype(float)/255*.35)[:,:,None]
        overlay=(rgb*(1-a)+np.array([80,160,240])*a).astype(np.uint8)
        Image.fromarray(overlay).save(OUT/(name+'-overlay.png'))
        reports.append({'stage':stage,'id':region['id'],**report})
        print(stage,region['id'],'holes',len(report.get('holes',[])),'points',len(report.get('polygon',[])),flush=True)
(OUT/'pixel-report.json').write_text(json.dumps(reports,ensure_ascii=False,indent=2),encoding='utf8')
