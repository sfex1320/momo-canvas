"""光效候选：用原图与Qwen干净背景的差值估计软Alpha，遮挡处CPU补齐；保留误差报告。"""
import json
from pathlib import Path
import cv2,numpy as np
from scipy.optimize import least_squares
from PIL import Image,ImageDraw,ImageFilter
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926'
for id in ['31','32','33','34','35']:
 folder=OUT/id
 if not (folder/'selected.json').exists():continue
 selected=json.loads((folder/'selected.json').read_text(encoding='utf8'));source=Image.open(folder/'source.png').convert('RGB');backgroundFile='smooth-background/source.png' if (folder/'smooth-background/source.png').exists() else 'masked-background/source.png';background=Image.open(folder/backgroundFile).convert('RGB');w,h=source.size
 S=np.array(source,dtype=np.float32)/255;B=np.array(background,dtype=np.float32)/255;D=S-B
 holes=np.array(Image.open(folder/'selected-objects-mask.png'))>16
 # OCR高置信文字区域同样不可进入光效层。
 textmask=Image.new('L',(w,h));draw=ImageDraw.Draw(textmask)
 for t in json.loads((folder/'ocr-source/result.json').read_text(encoding='utf8'))['texts']:
  if t['confidence']>.8 and len(t['text'])>1:draw.polygon([tuple(x) for x in t['polygon']],fill=255)
 textmask=textmask.filter(ImageFilter.MaxFilter(21));holes|=np.array(textmask)>0
 holeSmall=cv2.resize(holes.astype('uint8')*255,(768,1024),interpolation=cv2.INTER_NEAREST)
 # 不拿产品像素当光效。先在已知残差场中移除主体，再外推被遮挡的光场。
 reconstructed=[]
 for channel in range(3):
  field=cv2.resize(D[:,:,channel],(768,1024));valid=(holeSmall==0).astype('float32');filled=field.copy();pending=holeSmall>0
  # 多尺度归一化卷积补光场，避免大洞Telea外推产生放射状折痕。
  for sigma in [8,20,50,100,180]:
   weight=cv2.GaussianBlur(valid,(0,0),sigma);estimate=cv2.GaussianBlur(field*valid,(0,0),sigma)/np.maximum(weight,.00001);take=pending&(weight>.02);filled[take]=estimate[take];pending[take]=False
  filled[pending]=0;reconstructed.append(cv2.resize(np.clip(filled,-1,1),(w,h)))
 filledD=np.stack(reconstructed,axis=2);delta=np.where(holes[:,:,None],filledD,D)
 effects=json.loads(json.dumps(selected['effects']));coverage=[];adjustments=[]
 plan=json.loads((folder/selected['vision']).read_text(encoding='utf8'));main=next((o for o in plan['objects'] if o['role']=='product'),plan['objects'][0]);mainMask=np.array(Image.open(folder/selected['objects'][0]).getchannel('A'))>127
 count,labels,stats,centers=cv2.connectedComponentsWithStats(mainMask.astype('uint8'),8);largest=1+int(np.argmax(stats[1:,4]));actualBottom=float((stats[largest,1]+stats[largest,3])/h);predictedBottom=float(main['box'][3])
 for e in effects:
  if e['type'] in ['shadow','reflection'] and e['box'][1]>=predictedBottom-.06:
   previous=e['box'].copy();offset=actualBottom-predictedBottom;e['box'][1]=max(0,min(1,e['box'][1]+offset));e['box'][3]=1.0 if e['type']=='reflection' else max(e['box'][1]+.01,min(1,e['box'][3]+offset));adjustments.append({'type':e['type'],'before':previous,'after':e['box'],'rule':'接触效果以实际产品蒙版底边校正视觉坐标，镜面倒影下缘延续到画布底部'})
 for e in effects:
  mask=np.zeros((h,w),np.uint8);x0,y0,x1,y1=np.clip(e['box'],0,1);mask[int(y0*h):int(y1*h),int(x0*w):int(x1*w)]=1
  feather=np.minimum(1,cv2.distanceTransform(mask,cv2.DIST_L2,3)/max(8,w*.025));coverage.append(feather)
 # 倒影优先拥有下方像素，避免和投影重复叠加；剩余亮差为光、暗差为阴影。
 ownership=np.full((h,w),-1,np.int16);lum=delta.mean(axis=2)
 for i,e in enumerate(effects):
  if e['type']=='reflection':ownership[coverage[i]>.001]=i
 for i,e in enumerate(effects):
  if e['type']=='shadow':ownership[(ownership<0)&(coverage[i]>.001)&(lum<0)]=i
 for i,e in enumerate(effects):
  if e['type']=='glow':ownership[(ownership<0)&(coverage[i]>.001)]=i
 rows=[];composite=background.convert('RGBA');compositeOriginal=background.convert('RGBA')
 for i,e in enumerate(effects):
  d=np.maximum(delta,0) if e['type']=='glow' else np.minimum(delta,0) if e['type']=='shadow' else delta
  reconstruction='原图/背景残差与遮挡区平滑外推'
  if e['type']=='glow':
   # 柔光采用有记录的参数重建候选，避免把旧文字的形状烧进光晕；不冒充逐像素提取。
   yy,xx=np.mgrid[0:h:8,0:w:8];xx=xx/w;yy=yy/h;values=np.max(np.maximum(D[::8,::8],0),axis=2);valid=(~holes[::8,::8])&(coverage[i][::8,::8]>.02)
   x0,y0,x1,y1=e['box'];initial=[(x0+x1)/2,(y0+y1)/2,max(.02,(x1-x0)/3),max(.02,(y1-y0)/3),max(.05,float(values[valid].max()))]
   def gaussian(p,x,y):return p[4]*np.exp(-.5*(((x-p[0])/p[2])**2+((y-p[1])/p[3])**2))
   fit=least_squares(lambda p:gaussian(p,xx[valid],yy[valid])-values[valid],initial,bounds=([x0,y0,.015,.015,0],[x1,y1,.7,.7,1]),loss='soft_l1',f_scale=.05,max_nfev=100)
   gy,gx=np.mgrid[0:h,0:w];strength=gaussian(fit.x,gx/w,gy/h)
   colorSamples=np.maximum(D[(~holes)&(coverage[i]>.1)],0);brightness=np.max(colorSamples,axis=1);chosen=colorSamples[brightness>np.quantile(brightness,.8)];color=np.median(chosen,axis=0);color=color/max(float(color.max()),.001)
   d=(strength[:,:,None]*color).astype('float32');reconstruction='根据原图可见柔光拟合椭圆高斯光场，重新生成渐变；不是原光晕逐像素复制'
  amin=np.maximum(np.max(np.maximum(d,0)/np.maximum(1-B,.001),axis=2),np.max(np.maximum(-d,0)/np.maximum(B,.001),axis=2));alpha=np.clip(amin,0,1)*coverage[i]*(ownership==i)
  alpha[alpha<.008]=0;F=np.clip(B+d/np.maximum(amin[:,:,None],.0001),0,1)
  if e['type']=='shadow':
   attenuation=np.clip(-delta.mean(axis=2)/np.maximum(B.mean(axis=2),.03),0,1);sample=attenuation[(~holes)&(coverage[i]>.3)];baseline=float(np.quantile(sample,.25)) if sample.size else 0
   attenuation=np.clip((attenuation-baseline-.008)/max(.1,1-baseline),0,1);attenuation=cv2.GaussianBlur(attenuation,(0,0),2);alpha=attenuation*coverage[i]*(ownership==i);F=np.zeros_like(B);reconstruction='基于亮度衰减估计软灰影并扣除背景色差基线；不复制矩形台面像素'
  rgba=np.dstack([np.round(F*255).astype('uint8'),np.round(alpha*255).astype('uint8')]);result=Image.fromarray(rgba,'RGBA');result.save(folder/f'effect-soft-{i}.png');composite.alpha_composite(result)
  visible=rgba.copy();visible[holes,3]=0;Image.fromarray(visible,'RGBA').save(folder/f'effect-visible-{i}.png')
  rows.append({'file':f'effect-soft-{i}.png','visibleOnly':f'effect-visible-{i}.png','type':e['type'],'description':e['description'],'reconstruction':reconstruction,'softPixelFraction':float(((rgba[:,:,3]>0)&(rgba[:,:,3]<255)).mean()),'alphaArea':int((rgba[:,:,3]>0).sum()),'note':'依赖Qwen背景正确性；差值估计不是精确物理分解，遮挡区为CPU推断，需目视审阅'})
 for file in selected['objects']:composite.alpha_composite(Image.open(folder/file).convert('RGBA'))
 composite.save(folder/'reassembled.png')
 # 独立产品与效果一起平移，便于检查背景残影；文字本轮不重排。
 moved=background.convert('RGBA');dx=-round(w*.09);dy=-round(h*.035)
 for file in selected['objects'][1:]:moved.alpha_composite(Image.open(folder/file).convert('RGBA'))
 for file in [r['file'] for r in rows]+selected['objects'][:1]:moved.alpha_composite(Image.open(folder/file).convert('RGBA'),(dx,dy))
 moved.save(folder/'moved.png')
 candidate=folder/'complete-transparency/source.png'
 if candidate.exists():
  alt=background.convert('RGBA')
  for row in rows:alt.alpha_composite(Image.open(folder/row['file']).convert('RGBA'))
  alt.alpha_composite(Image.open(candidate).convert('RGBA'));alt.save(folder/'reassembled-transparent.png')
 (folder/'effects-extraction.json').write_text(json.dumps({'effects':rows,'effectGeometryAdjustments':adjustments,'background':backgroundFile,'method':'已选择原像素主体＋Qwen整层背景替换候选＋光场差值/遮挡区CPU外推；局部硬合并版另存merged.png，存在边界色差，不作为这里的底图','textNotRetyped':True,'movement':[dx,dy],'qualityPassed':None},ensure_ascii=False,indent=2),encoding='utf8');print(id,'效果/重组候选已保存',flush=True)
