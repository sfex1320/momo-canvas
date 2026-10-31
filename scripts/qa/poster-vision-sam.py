"""MiniMax 实际框/点驱动 SAM 2.1，缓存单图特征；CPU执行，原尺寸提取RGB。"""
import argparse,json,time,hashlib
from pathlib import Path
import numpy as np
import torch
from PIL import Image,ImageDraw,ImageFilter
from sam2.build_sam import build_sam2
from sam2.sam2_image_predictor import SAM2ImagePredictor
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926';MODEL=Path('G:/ciomfyui AI/ComfyUI-aki-v3/ComfyUI/models/sams/sam2.1_hiera_small.pt')
parser=argparse.ArgumentParser();parser.add_argument('--probe',action='store_true');parser.add_argument('--ids',nargs='*');args=parser.parse_args()
torch.set_num_threads(6);start=time.perf_counter();predictor=SAM2ImagePredictor(build_sam2('configs/sam2.1/sam2.1_hiera_s.yaml',str(MODEL),device='cpu',apply_postprocessing=False));loadtime=time.perf_counter()-start
folders=[OUT/'probe28'] if args.probe else [OUT/i for i in (args.ids or ['31','32','33','34','35'])]
for folder in folders:
 if (folder/'segmentation.json').exists():continue
 plan=json.loads((folder/'vision.json').read_text(encoding='utf8'));source=ROOT/'.codex/poster-five-products-20260926/28/source.png' if args.probe else folder/'source.png'
 im=Image.open(source).convert('RGB');a=np.array(im);h,w=a.shape[:2];start=time.perf_counter()
 overlay=im.copy();draw=ImageDraw.Draw(overlay);outputs=[]
 with torch.inference_mode():
  predictor.set_image(a)
  for index,obj in enumerate(plan['objects']):
   name=f'object-{index}';box=np.clip(np.array(obj['box'],dtype=float),0,1)*np.array([w,h,w,h]);positive=np.clip(np.array(obj.get('positive_points',[]),dtype=float).reshape(-1,2),0,1)*[w,h];negative=np.clip(np.array(obj.get('negative_points',[]),dtype=float).reshape(-1,2),0,1)*[w,h]
   candidates=[]
   for variant in ['box','points']:
    coords=np.concatenate([positive,negative]) if variant=='points' else None;labels=np.array([1]*len(positive)+[0]*len(negative)) if variant=='points' else None
    masks,scores,_=predictor.predict(point_coords=coords,point_labels=labels,box=box,multimask_output=True)
    for k,(mask,score) in enumerate(zip(masks,scores)):
     Image.fromarray(mask.astype('uint8')*255).save(folder/f'{name}-{variant}-{k}-mask.png')
     # SAM 的分数只是内部候选排序，不能当成分割准确率。
     candidates.append((float(score),variant,k,mask))
   candidates.sort(key=lambda x:x[0],reverse=True);score,variant,k,mask=candidates[0]
   alpha=Image.fromarray(mask.astype('uint8')*255).filter(ImageFilter.GaussianBlur(.4));cut=im.convert('RGBA');cut.putalpha(alpha);cut.save(folder/f'{name}.png');alpha.save(folder/f'{name}-mask.png')
   assert np.array_equal(np.asarray(cut)[:,:,:3],a)
   x0,y0,x1,y1=box;draw.rectangle((x0,y0,x1,y1),outline='yellow',width=4)
   for points,color in [(positive,'lime'),(negative,'red')]:
    for x,y in points:draw.ellipse((x-7,y-7,x+7,y+7),fill=color)
   outputs.append({'id':obj.get('id',name),'name':obj['name'],'role':obj['role'],'file':f'{name}.png','mask':f'{name}-mask.png','selected':{'variant':variant,'candidate':k,'samScoreNotAccuracy':score},'transparentMaterial':obj.get('transparent_material',False),'rgbByteExact':True,'visiblePixels':int(mask.sum()),'size':[w,h]})
 overlay.save(folder/'vision-guidance.jpg',quality=92)
 result={'model':MODEL.name,'device':'cpu','loadSeconds':round(loadtime,3),'imageSeconds':round(time.perf_counter()-start,3),'outputs':outputs,'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'note':'仅候选分数排序；未人工改动视觉返回坐标；不代表软透明材质抠像或光效已完成'}
 (folder/'segmentation.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');print(folder.name,round(time.perf_counter()-start,2),[(o['name'],o['selected']) for o in outputs],flush=True)
