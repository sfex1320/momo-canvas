import json,os,subprocess,time
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont
root=Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster'
out=Path('docs/qa/poster-rebuild/repair-validation.json');rows=[]
for method in ['inpaint','inpaint_lama','erase_alpha']:
    task=root/('qa-'+method);task.mkdir(exist_ok=True)
    clean=Image.new('RGB',(512,512));draw=ImageDraw.Draw(clean)
    for y in range(512):draw.line((0,y,512,y),fill=(180+y//8,195+y//12,220))
    source=clean.copy();font=ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),40)
    ImageDraw.Draw(source).text((130,200),'细字 ¥99',font=font,fill=(45,55,65),stroke_width=2)
    # 真值字形差异只用于测试；正式入口由原图候选+人工笔刷生成。
    diff=np.any(np.array(clean)!=np.array(source),axis=2).astype('uint8')*255
    import cv2
    mask=cv2.dilate(diff,np.ones((5,5),'uint8'))
    source.save(task/'source.png');Image.fromarray(mask).save(task/'mask.png')
    (task/'request.json').write_text(json.dumps({'operation':method}))
    started=time.perf_counter();p=subprocess.run([str(root/'runtime/Scripts/python.exe'),str(root/'worker.py'),str(task)],capture_output=True,timeout=120)
    if p.returncode:raise RuntimeError(p.stderr.decode('utf8',errors='replace'))
    actual=np.array(Image.open(task/'result.png'));before=np.array(source.convert('RGBA'))
    assert np.array_equal(actual[mask==0],before[mask==0]),'遮罩外不应变化'
    if method=='erase_alpha':assert np.all(actual[mask==255,3]==0),'字形遮罩内必须真正透明，不能残留20%旧字'
    mae=float(np.abs(actual[mask>0,:3].astype('float32')-np.array(clean)[mask>0].astype('float32')).mean())
    rows.append({'method':method,'seconds':time.perf_counter()-started,'outsideMaskExact':True,'maskedMaeOnSyntheticGradient':None if method=='erase_alpha' else mae,'maskAlphaZero':bool(np.all(actual[mask==255,3]==0)) if method=='erase_alpha' else None})
out.write_text(json.dumps(rows,indent=2),encoding='utf8');print(json.dumps(rows,indent=2))
