"""20 张有真值的合成测试图；不冒充真实客户海报质量抽样。"""
import json,os,subprocess,sys,time
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-ocr';OUT.mkdir(parents=True,exist_ok=True)
RUNTIME=Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster'
fontpath=Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'
samples=[]
for i in range(20):
    size=2040 if i%2==0 else 2048
    img=Image.new('RGB',(size,size),(235,239,244));draw=ImageDraw.Draw(img)
    expected=['秋日设计展',f'价格 ¥{99+i}.00',f'2026.09.{i+1:02d}']
    if i in (3,7,11,15):
        for y in range(size):draw.line((0,y,size,y),fill=(180+y*60//size,200+y*30//size,225))
    x=1050 if i in (4,9,14,19) else 160
    color=(150,155,165) if i in (5,10,15) else (24,24,24)
    for j,text in enumerate(expected):
        fontsize=(72 if j==0 else (24 if i%4==0 else 48))
        draw.text((x,200+j*250),text,font=ImageFont.truetype(str(fontpath),fontsize),fill=color,stroke_width=1 if i in (6,12,18) else 0)
    folder=OUT/f'sample-{i:02d}';folder.mkdir(exist_ok=True);img.save(folder/'source.png')
    (folder/'request.json').write_text('{"operation":"ocr"}',encoding='utf8')
    start=time.perf_counter();p=subprocess.run([str(RUNTIME/'runtime/Scripts/python.exe'),str(RUNTIME/'worker.py'),str(folder)],capture_output=True,timeout=180)
    (folder/'worker.log').write_bytes(p.stderr)
    data=json.loads((folder/'result.json').read_text(encoding='utf8')) if p.returncode==0 else {'texts':[]}
    found=set(t['text'] for t in data['texts'])
    record={'id':i,'size':size,'expected':expected,'recognized':sorted(found),'exactLines':sum(t in found for t in expected),'seconds':time.perf_counter()-start,'exitCode':p.returncode,'kind':'synthetic-ground-truth'}
    samples.append(record);print(json.dumps(record,ensure_ascii=False),flush=True)
    (OUT/'report.json').write_text(json.dumps(samples,ensure_ascii=False,indent=2),encoding='utf8')
montage=Image.new('RGB',(5*320,4*320),'white')
for i in range(20):
    tile=Image.open(OUT/f'sample-{i:02d}/source.png');tile.thumbnail((320,320));montage.paste(tile,((i%5)*320,(i//5)*320))
montage.save(OUT/'contact-sheet.png')
