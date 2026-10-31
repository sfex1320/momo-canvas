"""仅对已发现折痕的35号背景做一次有记录的修正，不循环重试。"""
import json,importlib.util
from pathlib import Path
import cv2,numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926'
spec=importlib.util.spec_from_file_location('b',Path(__file__).with_name('poster-vision-batch.py'));b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
c=next(c for c in b.CASES if c['id']=='35');folder=OUT/'35';target=folder/'smooth-background';target.mkdir(exist_ok=True)
im=Image.open(folder/'source.png').convert('RGB');a=np.array(im,dtype=np.float32);h,w=a.shape[:2];mask=np.array(Image.open(folder/'masked-background/mask.png'))>0
left=np.zeros((h,3),np.float32);right=left.copy()
for y in range(h):
 valid=np.where(~mask[y])[0]
 if len(valid)>16:left[y]=np.median(a[y,valid[:max(8,len(valid)//8)]],axis=0);right[y]=np.median(a[y,valid[-max(8,len(valid)//8):]],axis=0)
 else:left[y]=np.median(a[y,:round(w*.08)],axis=0);right[y]=left[y]
left=cv2.GaussianBlur(left,(1,11),2);right=cv2.GaussianBlur(right,(1,11),2);t=np.linspace(0,1,w)[None,:,None];reference=(left[:,None,:]*(1-t)+right[:,None,:]*t).clip(0,255).astype('uint8');Image.fromarray(reference).save(target/'reference.png')
prompt='An empty photography studio background. Keep the supplied warm cream wall and pale blue-gray tabletop, same horizontal boundary and exact colors. Add only subtle natural fine photographic surface texture. No object, no bottle, no product, no flower, no ribbon, no text, no cast shadow, no halo. Perfectly smooth natural backdrop without creases or polygon patches.'
b.save(target/'request.json',{'prompt':prompt,'reference':'reference.png','reason':'原背景候选保留了大孔修补的折痕；改用已知背景像素的逐行颜色插值作参考，属于规则简单的摄影背景试验'})
b.local.qwen(c,target,prompt,[target/'reference.png'],False,'qwen-smooth-background');print('35背景修正候选完成',flush=True)
