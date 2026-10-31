"""独立前景之间的可见像素归属去重；保留原RGB及原候选。"""
import json
from pathlib import Path
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'.codex/poster-vision-five-20260926'
for id in ['31','32','33','34','35']:
 folder=BASE/id;path=folder/'selected.json';s=json.loads(path.read_text(encoding='utf8'))
 if len(s['objects'])<2 or s.get('pixelOwnershipChecked'):continue
 original=s['objects'].copy();layers=[np.array(Image.open(folder/p).convert('RGBA')) for p in original];changed=[]
 for i in range(len(layers)-1):
  originalAlpha=layers[i][:,:,3].copy()
  for front in layers[i+1:]:layers[i][:,:,3]=np.minimum(layers[i][:,:,3],255-front[:,:,3])
  count=int((originalAlpha!=layers[i][:,:,3]).sum());name=f'owned-object-{i}.png';Image.fromarray(layers[i],'RGBA').save(folder/name);s['objects'][i]=name;changed.append({'layer':i,'alphaChangedPixels':count})
 s.update(pixelOwnershipChecked=True,originalSelections=original,ownershipAdjustments=changed,ownershipRule='独立装饰在前，产品层仅扣除共享可见像素；原RGB不变')
 path.write_text(json.dumps(s,ensure_ascii=False,indent=2),encoding='utf8');print(id,changed)
