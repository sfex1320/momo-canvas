"""当前批次运行期间，最多两路 CPU 识别已落盘的补齐候选；全部检查完即退出。"""
import json,os,shutil,subprocess,time
from concurrent.futures import ThreadPoolExecutor,wait,FIRST_COMPLETED
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/'.codex/poster-five-products-20260926';runtime=Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster'
cases=json.loads((DATA/'cases.json').read_text(encoding='utf-8'))
targets=[DATA/c['id']/('complete-'+l['id']) for c in cases for l in json.loads((DATA/c['id']/'plan.json').read_text(encoding='utf-8')) if l['role']!='text']
def recognize(folder):
 task=folder/'ocr-source';task.mkdir(exist_ok=True);shutil.copyfile(folder/'source.png',task/'source.png');(task/'request.json').write_text('{"operation":"ocr"}',encoding='utf-8')
 env={**os.environ,'MOMO_POSTER_MODELS':str(runtime/'models'),'PYTHONIOENCODING':'utf-8','OMP_NUM_THREADS':'2'}
 p=subprocess.run([str(runtime/'runtime/Scripts/python.exe'),str(ROOT/'tools/poster/worker.py'),str(task)],capture_output=True,env=env,timeout=180)
 (task/'worker.log').write_bytes(p.stdout+p.stderr)
 if p.returncode:raise RuntimeError(str(task)+' OCR 失败')
 texts=json.loads((task/'result.json').read_text(encoding='utf-8'))['texts'];print(folder.parent.name,folder.name,sorted(set(t['text'] for t in texts)),flush=True)
with ThreadPoolExecutor(max_workers=2) as pool:
 pending={};started=time.time()
 while True:
  complete=[p for p in targets if (p/'ocr-source/result.json').exists()]
  if len(complete)==len(targets) and not pending:break
  if time.time()-started>3600:raise RuntimeError('本轮 OCR 等待超时，保留已完成结果')
  failures=list(DATA.glob('*/repair-failure.json'))
  if failures:raise RuntimeError('补齐存在失败回执，停止等待后续候选')
  for folder in targets:
   if len(pending)>=2:break
   if folder in complete or folder in pending.values():continue
   receipt=folder/'qwen-complete-receipt.json'
   if not receipt.exists():continue
   r=json.loads(receipt.read_text(encoding='utf-8'))
   if r.get('status')=='success' and r.get('files') and (folder/'source.png').exists():pending[pool.submit(recognize,folder)]=folder
  if pending:
   done,_=wait(pending,timeout=5,return_when=FIRST_COMPLETED)
   for future in done:future.result();del pending[future]
  else:time.sleep(5)
print('完成全部',len(targets),'个补齐候选的独立 CPU OCR',flush=True)
