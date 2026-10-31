"""完整物体候选与视觉部件覆盖选择，保留第一轮分数选层，不人工描边。"""
import json,time
from pathlib import Path
import cv2,numpy as np,torch
from PIL import Image,ImageFilter
from sam2.build_sam import build_sam2
from sam2.sam2_image_predictor import SAM2ImagePredictor
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926';torch.set_num_threads(6)
predictor=SAM2ImagePredictor(build_sam2('configs/sam2.1/sam2.1_hiera_s.yaml','G:/ciomfyui AI/ComfyUI-aki-v3/ComfyUI/models/sams/sam2.1_hiera_small.pt',device='cpu',apply_postprocessing=False))
for id in ['31','32','33','34','35']:
 folder=OUT/id;plan=json.loads((folder/'vision.json').read_text(encoding='utf8'));im=Image.open(folder/'source.png').convert('RGB');a=np.array(im);h,w=a.shape[:2];entries=[];start=time.perf_counter()
 with torch.inference_mode():
  predictor.set_image(a)
  for i,obj in enumerate(plan['objects']):
   box=np.clip(np.array(obj['box']),0,1)*[w,h,w,h];positive=np.clip(np.array(obj['positive_points']).reshape(-1,2),0,1)*[w,h]
   # 背景负点可能落错实体，先保存不带负点的整体候选；不抹去失败版。
   candidates=[]
   for mode,pts in [('wholebox',None),('wholepoints',positive)]:
    masks,scores,_=predictor.predict(point_coords=pts,point_labels=np.ones(len(pts)) if pts is not None else None,box=box,multimask_output=False)
    mask=masks[0].astype('uint8');Image.fromarray(mask*255).save(folder/f'object-{i}-{mode}-mask.png');candidates.append((mode,mask,float(scores[0])))
   # 每个视觉正点另作小部件候选。仅并入有较强分数且主要在产品粗框内的区域。
   union=np.zeros((h,w),np.uint8);partRecords=[]
   x0,y0,x1,y1=map(int,box);roi=np.zeros((h,w),bool);roi[max(0,y0-int(h*.04)):min(h,y1+int(h*.04)),max(0,x0-int(w*.04)):min(w,x1+int(w*.04))]=True
   for j,pt in enumerate(positive):
    masks,scores,_=predictor.predict(point_coords=np.array([pt]),point_labels=np.array([1]),multimask_output=True)
    good=[]
    for k,(m,s) in enumerate(zip(masks,scores)):
     m=m>0
     area=int(m.sum());leak=float((m&~roi).sum()/max(1,area))
     if .0001*w*h<area<.6*w*h and leak<.08 and float(s)>.65:good.append((float(s),m,k))
    if good:
     score,m,k=max(good,key=lambda x:x[0]);union|=m;partRecords.append({'pointIndex':j,'candidate':k,'samScoreNotAccuracy':score})
   candidates.append(('parts',union,0.0));Image.fromarray(union*255).save(folder/f'object-{i}-parts-mask.png')
   # 不按精确坐标覆盖率伪称质量通过：仍输出全候选给视觉核对。
   for mode,m,score in candidates:
    result=im.convert('RGBA');result.putalpha(Image.fromarray(m*255).filter(ImageFilter.GaussianBlur(.4)));result.save(folder/f'object-{i}-{mode}.png')
   entries.append({'object':obj['name'],'parts':partRecords,'candidates':[{'file':f'object-{i}-{mode}.png','samScoreNotAccuracy':score,'visiblePixels':int(m.sum())} for mode,m,score in candidates]})
 (folder/'refined-segmentation.json').write_text(json.dumps({'seconds':round(time.perf_counter()-start,3),'entries':entries},ensure_ascii=False,indent=2),encoding='utf8');print(id,'完整候选保存',round(time.perf_counter()-start,2),flush=True)
