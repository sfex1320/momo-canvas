"""依次消费本次拆层/OCR产物，只写独立QA目录；每项启动最新的生产模块导出测试。"""
import json,os,subprocess,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-tripartite-20260926'
env={**os.environ,'MOMO_QA_NODE_MODULES':'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}
variant=os.environ.get('POSTER_QA_MING_VARIANT')
for n in range(1,21):
 d=OUT/f'{n:02}'
 while True:
  f=d/variant/'ming-fixed-receipt.json' if variant else d/'ming-receipt.json'
  try:ready=json.loads(f.read_text(encoding='utf8')).get('files') and (d/'ocr/result.json').exists()
  except (FileNotFoundError,json.JSONDecodeError):ready=False
  if ready:break
  if (OUT/('ming-fixed-finished.json' if variant else 'ming-finished.json')).exists():break
  time.sleep(3)
 if not ready:print('MOMO',n,'上游失败',flush=True);continue
 p=subprocess.run(['node','--experimental-strip-types','scripts/qa/poster-tripartite-export.mjs'],cwd=ROOT,env={**env,'POSTER_QA_START':str(n),'POSTER_QA_STOP':str(n+1)},capture_output=True,timeout=180)
 (d/'export-worker.log').write_bytes(p.stdout+p.stderr);print(p.stdout.decode('utf8',errors='replace'),flush=True)
 if p.returncode:print(p.stderr.decode('utf8',errors='replace'),flush=True)
(OUT/('export-fixed-finished.json' if variant else 'export-finished.json')).write_text(json.dumps({'finished':time.time()}),encoding='utf8')
