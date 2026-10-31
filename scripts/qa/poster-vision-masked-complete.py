"""经审阅候选形成遮挡区域，先擦除再用Qwen补背景，防止整图参考把产品带回。"""
import json,importlib.util,time,hashlib,re
from pathlib import Path
import cv2,numpy as np
from PIL import Image,ImageDraw,ImageFilter
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926'
spec=importlib.util.spec_from_file_location('b',Path(__file__).with_name('poster-vision-batch.py'));b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
CHOICES={'31':['object-0-parts.png'],'32':['cpu-object-0.png'],'33':['cpu-object-0.png'],'34':['cpu-object-0.png','cpu-object-1.png'],'35':['kimi/object-0.png']}
# 选择是本次验收的目视审阅，不伪称自动采用；框/点全部来自真实API，无手工描轮廓。
for c in b.CASES:
 folder=OUT/c['id'];source=Image.open(folder/'source.png').convert('RGB');w,h=source.size
 vf=folder/'kimi/vision.json' if (folder/'kimi/vision.json').exists() else folder/'vision.json';plan=json.loads(vf.read_text(encoding='utf8'))
 foreground=np.zeros((h,w),np.uint8)
 for file in CHOICES[c['id']]:foreground=np.maximum(foreground,np.array(Image.open(folder/file).getchannel('A')))
 objectsMask=Image.fromarray(foreground);objectsMask.save(folder/'selected-objects-mask.png')
 target=folder/'masked-background';target.mkdir(exist_ok=True)
 mask=objectsMask.filter(ImageFilter.MaxFilter(21));draw=ImageDraw.Draw(mask)
 effects=[e for e in plan['effects'] if not re.search('瓶内|内部|玻璃高光|不可删除',e['description'])]
 for e in effects:
  x0,y0,x1,y1=e['box'];draw.rectangle((max(0,int(x0*w)-12),max(0,int(y0*h)-12),min(w,int(x1*w)+12),min(h,int(y1*h)+12)),fill=255)
 ocr=json.loads((folder/'ocr-source/result.json').read_text(encoding='utf8'))
 for text in ocr['texts']:
  if text['confidence']>.8 and len(text['text'])>1:draw.polygon([tuple(p) for p in text['polygon']],fill=255)
 for box in plan.get('text_boxes',[]):
  x0,y0,x1,y1=box;draw.rectangle((int(x0*w),int(y0*h),int(x1*w),int(y1*h)),fill=255)
 mask=mask.filter(ImageFilter.MaxFilter(15));mask.save(target/'mask.png')
 small=source.resize((768,1024));sm=mask.resize(small.size,Image.Resampling.NEAREST);filled=cv2.inpaint(np.array(small),np.array(sm),7,cv2.INPAINT_TELEA);reference=Image.composite(Image.fromarray(filled).resize((w,h),Image.Resampling.LANCZOS),source,mask);reference.save(target/'reference.png')
 prompt='Retouch this EMPTY photography backdrop. Smooth the smeared inpainted areas and restore a natural continuous tabletop and wall. Keep the exact framing, camera angle, original colors and lighting. Empty scene only. No objects, no product, no bottle, no watch, no gift box, no leaf, no flowers, no text, no halo, no cast shadow, no reflection. Do not invent any object. Preserve the background geometry.'
 b.save(target/'request.json',{'prompt':prompt,'reference':'reference.png','mask':'mask.png','sourceSelections':CHOICES[c['id']],'selectionMethod':'本次目视审阅选择算法候选，未手工改蒙版坐标','sourceVision':str(vf.relative_to(folder))})
 # 已运行任务只等待本批所属队列，不中断或清空别人的任务。
 known={json.loads(p.read_text(encoding='utf8')).get('promptId') for p in OUT.glob('**/*-receipt.json')}
 for attempt in range(180):
  q=b.local.run.get('/queue');active=q['queue_running']+q['queue_pending']
  if not active:break
  if any(row[1] not in known for row in active):raise RuntimeError('出现其他任务，停止提交')
  time.sleep(2)
 else:raise RuntimeError('等待本批已有任务超时')
 b.local.qwen(c,target,prompt,[target/'reference.png'],False,'qwen-masked-background')
 candidate=Image.open(target/'source.png').convert('RGB');assert candidate.size==(w,h)
 # 输出只替换修补白区，原图黑区逐像素保留。
 merged=Image.composite(candidate,source,mask);merged.save(target/'merged.png');a=np.array(merged);orig=np.array(source);assert np.array_equal(a[np.array(mask)==0],orig[np.array(mask)==0])
 b.save(folder/'selected.json',{'objects':CHOICES[c['id']],'vision':str(vf.relative_to(folder)),'effects':effects,'background':'masked-background/merged.png','sourceSize':[w,h],'outsideRepairMaskByteExact':True,'humanCandidateReview':True})
 print(c['id'],'蒙版约束背景补齐完成',flush=True)
