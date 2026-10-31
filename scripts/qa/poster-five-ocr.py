"""对真实原图和拆层逐项运行独立 CPU OCR，最多两个进程，不调用 GPU。"""
import argparse,json,os,shutil,subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--data',default='.codex/poster-five-local-20260926');parser.add_argument('--phase',choices=['all','source','split','completion'],default='all');args=parser.parse_args()
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/args.data;runtime=Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster';tasks=[]
for folder in sorted(DATA.iterdir()):
 if not folder.is_dir():continue
 files=([folder/'source.png'] if args.phase in ['all','source'] else [])+(sorted(folder.glob('ming-*.png')) if args.phase in ['all','split'] else [])+(sorted(folder.glob('complete-*/source.png')) if args.phase=='completion' else [])
 for file in files:
  if file.exists():tasks.append((file,file.parent/('ocr-'+file.stem)))
def run(item):
 file,task=item;task.mkdir(exist_ok=True)
 if not (task/'result.json').exists():
  shutil.copyfile(file,task/'source.png');(task/'request.json').write_text('{"operation":"ocr"}',encoding='utf-8')
  env={**os.environ,'MOMO_POSTER_MODELS':str(runtime/'models'),'PYTHONIOENCODING':'utf-8','OMP_NUM_THREADS':'2'}
  p=subprocess.run([str(runtime/'runtime/Scripts/python.exe'),str(ROOT/'tools/poster/worker.py'),str(task)],capture_output=True,env=env,timeout=180)
  (task/'worker.log').write_bytes(p.stdout+p.stderr)
  if p.returncode:raise RuntimeError(str(task)+' OCR 失败')
 texts=json.loads((task/'result.json').read_text(encoding='utf-8'))['texts'];print(file.parent.name,file.name,sorted(set(t['text'] for t in texts)),flush=True)
 return {'case':file.parent.name,'file':file.name,'texts':texts}
with ThreadPoolExecutor(max_workers=2) as pool:rows=list(pool.map(run,tasks))
(DATA/('ocr-report.json' if args.phase=='all' else args.phase+'-ocr-report.json')).write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8')
