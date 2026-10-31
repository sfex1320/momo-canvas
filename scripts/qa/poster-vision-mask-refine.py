"""保留首次结果，对明确失败区域增加一次视觉删除标记，记录校正成本。"""
import importlib.util, json, time
from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'docs/qa/poster-rebuild/vision-mask-20260926'
spec=importlib.util.spec_from_file_location('production',ROOT/'src-tauri/src/production_tools.py');p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
corrections={26:[[[.74,.86],[.88,.87]]],28:[[[.32,.54],[.32,.69]],[[.69,.53],[.70,.68]],[[.42,.41],[.58,.41]],[[.36,.78],[.43,.82]],[[.58,.81],[.66,.75]]],30:[[[.32,.47],[.33,.68]],[[.67,.47],[.66,.68]],[[.40,.78],[.60,.78]]]}
report=[]
for id,strokes in corrections.items():
 folder=OUT/str(id);original=Image.open(ROOT/f'.codex/poster-five-products-20260926/{id}/source.png').convert('RGBA');w,h=original.size
 marks=Image.open(folder/'marks.png').convert('RGBA');d=ImageDraw.Draw(marks)
 for s in strokes:d.line([(round(x*w),round(y*h)) for x,y in s],fill=(255,0,0,255),width=round(w*.018))
 marks.save(folder/'refined-marks.png');t=time.perf_counter()
 result=p.image_of(p.run({'op':'segment','image':p.png_of(original),'initial':p.png_of(Image.open(folder/'vision.png')),'marks':p.png_of(marks)})['png']).convert('RGBA')
 elapsed=time.perf_counter()-t;assert np.array_equal(np.asarray(original)[:,:,:3],np.asarray(result)[:,:,:3]);result.save(folder/'refined.png')
 result.getchannel('A').save(folder/'refined-mask.png')
 yy,xx=np.indices((h,w));v=np.where((xx//24+yy//24)%2,215,245).astype('uint8');bg=Image.fromarray(np.stack([v,v,v],axis=2)).convert('RGBA');bg.alpha_composite(result);bg.convert('RGB').resize((600,800)).save(folder/'refined.jpg',quality=93)
 entry={'id':id,'additionalNegativeStrokes':strokes,'seconds':round(elapsed,3),'rgbByteExact':True};report.append(entry);print(json.dumps(entry),flush=True)
(OUT/'refinement.json').write_text(json.dumps(report,indent=2),encoding='utf8')
