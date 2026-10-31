"""有界对照：只改变MING层编号表达，其余模型、种子、原图、描述不变。"""
import json,re,time
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
HERE=Path(__file__).resolve().parent
spec=spec_from_file_location('tripartite_run',HERE/'poster-tripartite-run.py');run=module_from_spec(spec);spec.loader.exec_module(run)
while not (run.OUT/'ming-finished.json').exists():time.sleep(3)
folder=run.OUT/'01/layer-label-trial';folder.mkdir(exist_ok=True)
wf=run.read(run.OUT/'01/ming-api.json');old=wf['10']['inputs']['value'];wf['10']['inputs']['value']=re.sub(r'^(\d+)\. ',r'Layer \1: ',old,flags=re.M)
wf['21']['inputs']['filename_prefix']='MOMO_Poster_Tripartite_20260926/01/label-trial-composite';wf['22']['inputs']['filename_prefix']='MOMO_Poster_Tripartite_20260926/01/label-trial-layers'
run.save(folder/'comparison.json',{'onlySemanticChange':'编号从1.变为Layer 1:；输出文件名前缀隔离','before':old,'after':wf['10']['inputs']['value']})
print(run.execute(wf,folder,'ming-label-trial'),flush=True)
