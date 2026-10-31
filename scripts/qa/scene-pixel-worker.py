"""生产 worker 协议实测；不启动桌面 UI，不写用户画布。"""
import json,os,subprocess,sys,tempfile,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
out=ROOT/'docs/qa/scene-composite/refinement'
with tempfile.TemporaryDirectory(prefix='momo-scene-pixels-') as folder:
    task=Path(folder)
    shutil.copyfile(ROOT/'tools/poster/worker.py',task/'worker.py');shutil.copyfile(ROOT/'tools/poster/scene_worker.py',task/'scene_worker.py')
    shutil.copyfile(ROOT/'docs/qa/scene-composite/interior-trial/interior.png',task/'source.png')
    (task/'request.json').write_text('{"operation":"scene_refine"}',encoding='utf8')
    regions=json.loads((out/'room.json').read_text(encoding='utf8'))['regions']
    (task/'mask.png').write_text(json.dumps({'regions':regions}),encoding='utf8')
    env={**os.environ,'MOMO_POSTER_MODELS':str(Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster/models'),'PYTHONUTF8':'1'}
    completed=subprocess.run([sys.executable,str(task/'worker.py'),str(task)],env=env,capture_output=True,text=True,timeout=600)
    assert completed.returncode==0,completed.stderr[-1200:]
    result=json.loads((task/'result.json').read_text(encoding='utf8'))
    assert len(result['regions'])==len(regions)
    assert result['regions'][0]['src'].startswith('data:image/png;base64,')
    assert len(result['regions'][0]['polygon'])>4,'真实可见边缘应避开家具，而不是矩形框'
    (out/'worker-receipt.json').write_text(json.dumps({'entry':'tools/poster/worker.py / scene_refine','regions':[{k:v for k,v in r.items() if k not in ['src','polygon','holes']} for r in result['regions']],'desktopUiTested':False},ensure_ascii=False,indent=2),encoding='utf8')
    print('生产 worker 批量分面协议通过；返回精细 PNG 蒙版与可见轮廓。')
