"""复用真实 SAM 轮廓，调用生产入口升级旧矩形透视；不运行新模型。"""
import importlib.util,json,time,tempfile,shutil
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'docs/qa/scene-composite/stable-layout-20260928';OUT.mkdir(parents=True,exist_ok=True)
OLD=ROOT/'docs/qa/scene-composite/calibration-20260928'
sp=importlib.util.spec_from_file_location('scene',ROOT/'tools/poster/scene_worker.py');worker=importlib.util.module_from_spec(sp);sp.loader.exec_module(worker)
report=next(r for r in json.loads((OLD/'pixel-report.json').read_text(encoding='utf8')) if r['stage']=='reviewed' and r['id']=='main_back_wall')
region={'id':'wall','name':'客厅主墙','semantic':'墙面','manual':False,'polygon':report['polygon'],'holes':report['holes'],'quad':[[.4375,.001953125],[.9993489583333334,.001953125],[.9993489583333334,.7041015625],[.4375,.7041015625]]}
with tempfile.TemporaryDirectory(prefix='momo-plane-') as temp:
    task=Path(temp);shutil.copyfile(ROOT/'测试素材/智能合成-20260927/01-室内场景.png',task/'source.png')
    (task/'mask.png').write_text(json.dumps({'geometryOnly':True,'regions':[region]}),encoding='utf8')
    start=time.perf_counter();result=worker.run(task);duration=time.perf_counter()-start
calibrated=result['regions'][0];assert calibrated['evidence']>=3
region['quad']=calibrated['quad'];region['planeCalibrationVersion']=1;region['visibilityMask']='/docs/qa/scene-composite/calibration-20260928/reviewed-main_back_wall-mask.png'
(OUT/'region.json').write_text(json.dumps(region,ensure_ascii=False,indent=2),encoding='utf8')
(OUT/'geometry.json').write_text(json.dumps({'method':'生产 scene_worker.run geometryOnly；既有 SAM 轮廓，不新增模型调用','seconds':duration,**result},ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps({'seconds':duration,**result},ensure_ascii=False))
