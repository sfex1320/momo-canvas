"""将真实输出放到棋盘格上逐层审阅；Alpha 检查不能代替语义检查。"""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import json
import numpy as np
root=Path('.codex/poster-repair-20260926');out=Path('docs/qa/poster-rebuild/isolation-20260926');out.mkdir(parents=True,exist_ok=True)
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20)
rows=[]
for case in ['02','11']:
    folder=root/('isolation-'+case);receipt=folder/'isolation-receipt.json'
    if not receipt.exists():continue
    run=json.loads(receipt.read_text(encoding='utf-8'));plan=json.loads((folder/'plan.json').read_text(encoding='utf-8'))
    if run.get('status')!='success' or not run.get('files'):continue
    sheet=Image.new('RGB',(384*len(plan),560),'white');draw=ImageDraw.Draw(sheet);checks=[]
    for index,(layer,file) in enumerate(zip(plan,run['files'])):
        im=Image.open(folder/file['file']).convert('RGBA');alpha=np.asarray(im)[:,:,3]
        check={'id':layer['id'],'name':layer['name'],'role':layer['role'],'visible':int(np.count_nonzero(alpha>=16)),'transparent':int(np.count_nonzero(alpha<240))}
        check['alphaPass']=check['visible']>=4 and (layer['role']=='background' or check['transparent']>=max(4,im.width*im.height*.0001));checks.append(check)
        bg=Image.new('RGBA',im.size);bd=ImageDraw.Draw(bg)
        for y in range(0,im.height,32):
            for x in range(0,im.width,32):bd.rectangle((x,y,x+31,y+31),fill='#aaaaaa' if (x//32+y//32)%2 else '#dedede')
        bg.alpha_composite(im);bg.thumbnail((376,490));sheet.paste(bg.convert('RGB'),(index*384+(384-bg.width)//2,60))
        draw.text((index*384+6,8),layer['name'],font=font,fill='black');draw.text((index*384+6,34),'Alpha '+('PASS' if check['alphaPass'] else 'FAIL'),font=font,fill='black')
    sheet.save(out/(case+'-layers.jpg'),quality=93)
    rows.append({'case':case,'promptId':run['promptId'],'seconds':run['seconds'],'checks':checks,'semanticAccepted':False,'note':'未自动认定语义无粘连；必须逐层目视审阅'})
(out/'report.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(rows,ensure_ascii=False,indent=2))
