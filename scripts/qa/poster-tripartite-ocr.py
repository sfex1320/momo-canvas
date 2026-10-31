"""等待本批次原图逐张到达，调用产品真实 OCR worker；与 GPU 生成并行。"""
import argparse,json,os,subprocess,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-tripartite-20260926'
RUNTIME=Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster'
env={**os.environ,'MOMO_POSTER_MODELS':str(RUNTIME/'models'),'PYTHONIOENCODING':'utf-8'}
parser=argparse.ArgumentParser();parser.add_argument('--background',action='store_true');parser.add_argument('--fixed',action='store_true');args=parser.parse_args()
cases=json.loads((OUT/'cases.json').read_text(encoding='utf8'));done=set()
while len(done)<len(cases):
 progressed=False
 for case in cases:
  id=case['id'];folder=OUT/f'{id:02d}';source=folder/('momo-background.png' if args.background else 'source.png')
  if id in done or not source.exists():continue
  if args.fixed:
   try:current=json.loads((folder/'momo-receipt.json').read_text(encoding='utf8'))
   except (FileNotFoundError,json.JSONDecodeError):continue
   if not current.get('ok') or current.get('variant')!='fixed-labels':continue
  target=folder/('background-ocr-fixed' if args.fixed else 'background-ocr' if args.background else 'ocr');target.mkdir(exist_ok=True)
  if (target/'result.json').exists():done.add(id);continue
  # 传递副本给真实 worker，原文件与像素保持不变。
  (target/'source.png').write_bytes(source.read_bytes());(target/'request.json').write_text('{"operation":"ocr"}',encoding='utf8')
  started=time.time();p=subprocess.run([str(RUNTIME/'runtime/Scripts/python.exe'),str(ROOT/'tools/poster/worker.py'),str(target)],capture_output=True,env=env,timeout=600)
  (target/'worker.log').write_bytes(p.stderr)
  receipt={'seconds':round(time.time()-started,2),'exitCode':p.returncode,'rawUncorrected':True}
  (target/'receipt.json').write_text(json.dumps(receipt),encoding='utf8');done.add(id);progressed=True
  print('ocr',id,receipt,flush=True)
 if (OUT/('export-fixed-finished.json' if args.fixed else 'export-finished.json' if args.background else 'qwen-finished.json')).exists() and not progressed:break
 if not progressed:time.sleep(3)
print('OCR结束：',len(done),'个原图已处理',flush=True)
