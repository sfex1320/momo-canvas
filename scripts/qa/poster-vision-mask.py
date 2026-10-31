"""视觉辅助归属＋生产 CPU GrabCut 对照；只写独立验收目录，不重绘。"""
import importlib.util, json, time, hashlib
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'docs/qa/poster-rebuild/vision-mask-20260926'
OUT.mkdir(parents=True,exist_ok=True)
spec=importlib.util.spec_from_file_location('production',ROOT/'src-tauri/src/production_tools.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
# 当前对话视觉观察给出的粗框和稀疏保留笔，非人工精描轮廓，非独立自动识图接口。
CASES=[
 {'id':26,'name':'香水瓶＋完整粉色飘带','box':[.24,.29,.89,.88], 'keep':[[[.39,.36],[.55,.36]],[[.40,.48],[.67,.46],[.80,.39]],[[.62,.49],[.81,.54]],[[.35,.55],[.36,.79],[.63,.79],[.62,.56]]]},
 {'id':27,'name':'香薰瓶＋瓶颈花饰和系带','box':[.28,.26,.70,.91], 'keep':[[[.49,.30],[.48,.44],[.54,.70],[.52,.85]],[[.33,.39],[.44,.39],[.39,.45]],[[.42,.40],[.53,.38]]]},
 {'id':28,'name':'腕表整体（不含光晕与投影）','box':[.34,.41,.68,.86], 'keep':[[[.50,.44],[.50,.82]],[[.42,.59],[.60,.59]]]},
 {'id':29,'name':'礼盒＋酒红彩带＋包装花饰','box':[.055,.285,.925,.90], 'keep':[[[.17,.52],[.25,.68],[.49,.81],[.75,.66],[.84,.49],[.57,.40],[.38,.49]],[[.46,.38],[.58,.44],[.70,.47],[.71,.64]],[[.63,.35],[.70,.40],[.77,.37]]]},
 {'id':30,'name':'精华瓶整体（不含倒影与光晕）','box':[.38,.27,.62,.755], 'keep':[[[.50,.30],[.50,.72]],[[.43,.48],[.56,.48]]]},
]
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20)
def preview(im):
    a=np.indices((im.height,im.width)).sum(axis=0) # 棋盘只作预览，不写入透明源文件。
    yy,xx=np.indices((im.height,im.width));v=np.where((xx//24+yy//24)%2,215,245).astype('uint8')
    bg=Image.fromarray(np.stack([v,v,v],axis=2)).convert('RGBA');bg.alpha_composite(im);return bg.convert('RGB')
reports=[]
for c in CASES:
    folder=OUT/str(c['id']);folder.mkdir(exist_ok=True)
    src=ROOT/f'.codex/poster-five-products-20260926/{c["id"]}/source.png'
    original=Image.open(src).convert('RGBA');w,h=original.size
    initial=original.copy();alpha=Image.new('L',(w,h));d=ImageDraw.Draw(alpha)
    b=c['box'];d.rectangle((round(b[0]*w),round(b[1]*h),round(b[2]*w),round(b[3]*h)),fill=255);initial.putalpha(alpha)
    marks=Image.new('RGBA',(w,h));d=ImageDraw.Draw(marks)
    for stroke in c['keep']:d.line([(round(x*w),round(y*h)) for x,y in stroke],fill=(0,255,0,255),width=max(3,round(w*.006)))
    # 粗框之外远离主体的区域作为背景标记，不用原 MING 蒙版。
    d.rectangle((0,0,w,round(h*(b[1]-.025))),fill=(255,0,0,255))
    d.rectangle((0,round(h*min(1,b[3]+.025)),w,h),fill=(255,0,0,255))
    initial.save(folder/'initial.png');marks.save(folder/'marks.png')
    original.convert('RGB').resize((600,800)).save(folder/'original.jpg',quality=92)
    output={}
    for mode in ['box','vision']:
        t=time.perf_counter();req={'op':'segment','image':p.png_of(original),'initial':p.png_of(initial)}
        if mode=='vision':req['marks']=p.png_of(marks)
        cut=p.image_of(p.run(req)['png']).convert('RGBA');seconds=time.perf_counter()-t
        cut.save(folder/f'{mode}.png');cut.getchannel('A').save(folder/f'{mode}-mask.png')
        preview(cut).resize((600,800)).save(folder/f'{mode}.jpg',quality=93)
        rgb_equal=bool(np.array_equal(np.asarray(original)[:,:,:3],np.asarray(cut)[:,:,:3]))
        assert rgb_equal,'不得改写原始RGB'
        output[mode]={'seconds':round(seconds,3),'rgbByteExact':rgb_equal,'visiblePixels':int((np.asarray(cut)[:,:,3]>127).sum())}
    panel=Image.new('RGB',(1200,850),'white');draw=ImageDraw.Draw(panel)
    for i,(file,label) in enumerate([('original.jpg','原图'),('box.jpg','仅粗框＋CPU切割'),('vision.jpg','视觉归属＋标记＋CPU切割')]):
        draw.text((i*400+8,10),label,font=font,fill='black');panel.paste(Image.open(folder/file).resize((400,533)),(i*400,45))
    overlay=original.copy();overlay.alpha_composite(marks);overlay.resize((300,400)).convert('RGB').save(folder/'guidance.jpg',quality=90)
    panel=panel.crop((0,0,1200,578));panel.save(folder/'comparison.jpg',quality=93)
    report={**c,'sourceSha256':hashlib.sha256(src.read_bytes()).hexdigest(),'size':[w,h],'metrics':output}
    reports.append(report);print(json.dumps({'id':c['id'],**output},ensure_ascii=False),flush=True)
(OUT/'report.json').write_text(json.dumps({'method':'当前对话视觉归属及稀疏种子＋现有生产GrabCut CPU；未调用独立视觉API，未使用SAM/MING/生图模型','cases':reports},ensure_ascii=False,indent=2),encoding='utf8')
