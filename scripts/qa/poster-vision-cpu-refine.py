"""使用真实视觉规划的整体框和点作原尺寸颜色边界精修，保留SAM候选。"""
import json,time
from pathlib import Path
import cv2,numpy as np
from PIL import Image,ImageFilter
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926'
for id in ['31','32','33','34','35']:
 folder=OUT/id;vf=folder/'kimi/vision.json' if (folder/'kimi/vision.json').exists() else folder/'vision.json';plan=json.loads(vf.read_text(encoding='utf8'));im=Image.open(folder/'source.png').convert('RGB');w,h=im.size;work=im.resize((768,1024));a=np.array(work);ww,hh=work.size;records=[]
 for i,obj in enumerate(plan['objects']):
  start=time.perf_counter();mask=np.zeros((hh,ww),np.uint8);b=np.clip(np.array(obj['box']),0,1);x0,y0,x1,y1=(b*[ww,hh,ww,hh]).astype(int)
  # 只缩小计算副本；用实际视觉框作为硬外界，保留包内所有材质和附件。
  margin=round(ww*.015);x0=max(1,x0-margin);x1=min(ww-1,x1+margin);y0=max(1,y0-margin);y1=min(hh-1,y1+margin);mask[y0:y1,x0:x1]=cv2.GC_PR_FGD
  for x,y in obj['positive_points']:
   xx,yy=round(x*ww),round(y*hh)
   if x0<xx<x1 and y0<yy<y1:cv2.circle(mask,(xx,yy),3,cv2.GC_FGD,-1)
  # 不把视觉负点硬写入物体；第一轮已出现落在包装上的负点。
  cv2.grabCut(a,mask,None,np.zeros((1,65),np.float64),np.zeros((1,65),np.float64),5,cv2.GC_INIT_WITH_MASK)
  alpha=Image.fromarray(np.where((mask==1)|(mask==3),255,0).astype('uint8')).resize((w,h),Image.Resampling.LANCZOS);result=im.convert('RGBA');result.putalpha(alpha);result.save(folder/f'cpu-object-{i}.png');alpha.save(folder/f'cpu-object-{i}-mask.png');assert np.array_equal(np.asarray(result)[:,:,:3],np.asarray(im))
  records.append({'name':obj['name'],'file':f'cpu-object-{i}.png','seconds':round(time.perf_counter()-start,3),'rgbByteExact':True,'visionSource':str(vf.relative_to(folder))})
 (folder/'cpu-refinement.json').write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf8');print(id,records,flush=True)
