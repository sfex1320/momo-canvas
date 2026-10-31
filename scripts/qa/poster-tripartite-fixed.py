"""20张同源同seed复测，只修正MING层标签；初始失败产物不覆盖。"""
import re
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('tripartite_run',Path(__file__).with_name('poster-tripartite-run.py'));run=module_from_spec(spec);spec.loader.exec_module(run)
rows=[]
for case in run.read(run.OUT/'cases.json'):
 folder=run.OUT/f'{case["id"]:02}/fixed-labels';folder.mkdir(exist_ok=True)
 wf=run.read(folder.parent/'ming-api.json');wf['10']['inputs']['value']=re.sub(r'^(\d+)\. ',r'Layer \1: ',wf['10']['inputs']['value'],flags=re.M)
 for node,kind in [('21','composite'),('22','layers')]:wf[node]['inputs']['filename_prefix']=f'MOMO_Poster_Tripartite_20260926/{case["id"]:02}/fixed-{kind}'
 try:record=run.execute(wf,folder,'ming-fixed');row={'id':case['id'],'ok':True,**record}
 except Exception as error:row={'id':case['id'],'ok':False,'error':str(error)}
 rows.append(row);run.save(run.OUT/'ming-fixed-batch.json',rows);print('fixed',case['id'],row['ok'],row.get('seconds',row.get('error')),flush=True)
run.save(run.OUT/'ming-fixed-finished.json',{'total':len(rows),'success':sum(r['ok'] for r in rows)})
