"""只整理真实输出，不修图、不抠除失败内容、不自动认定视觉通过。"""
import argparse,json,html,shutil
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import numpy as np
parser=argparse.ArgumentParser();parser.add_argument('--data',default='.codex/poster-five-local-20260926');parser.add_argument('--out',default='docs/qa/poster-rebuild/five-local-20260926');args=parser.parse_args()
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/args.data;OUT=ROOT/args.out;OUT.mkdir(parents=True,exist_ok=True)
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20);small=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',15)
cases=json.loads((DATA/'cases.json').read_text(encoding='utf-8'));rows=[];cards=[]
def read(path):return json.loads(path.read_text(encoding='utf-8'))
def tile(path,size=(360,480)):
 im=Image.open(path).convert('RGBA');im.thumbnail(size)
 bg=Image.new('RGBA',im.size);d=ImageDraw.Draw(bg)
 for y in range(0,im.height,16):
  for x in range(0,im.width,16):d.rectangle((x,y,x+15,y+15),fill='#bbbbbb' if (x//16+y//16)%2 else '#e5e5e5')
 bg.alpha_composite(im);return bg.convert('RGB')
def stats(path):
 im=Image.open(path).convert('RGBA');a=np.asarray(im)[:,:,3];visible=a>=16;ys,xs=np.where(visible)
 return {'width':im.width,'height':im.height,'visibleFraction':round(float(visible.mean()),4),'transparentFraction':round(float((a<240).mean()),4),'bbox':[int(xs.min()),int(ys.min()),int(xs.max()+1),int(ys.max()+1)] if len(xs) else None}
gallery=Image.new('RGB',(5*380,580),'white');gd=ImageDraw.Draw(gallery)
for n,case in enumerate(cases):
 folder=DATA/case['id'];source=folder/'source.png'
 if not source.exists():continue
 dest=OUT/case['id'];dest.mkdir(exist_ok=True);Image.open(source).convert('RGB').save(dest/'original.jpg',quality=95)
 gd.text((n*380+10,12),case['id']+' '+case['name'],font=font,fill='black');gallery.paste(tile(source),(n*380+10,55))
 row={'id':case['id'],'name':case['name'],'original':stats(source),'layers':[],'review':read(folder/'review.json') if (folder/'review.json').exists() else {'status':'待逐层审阅'}}
 plan=read(folder/'plan.json') if (folder/'plan.json').exists() else []
 if plan:
  sheet=Image.new('RGB',(380*len(plan),1120),'white');d=ImageDraw.Draw(sheet)
  for index,layer in enumerate(plan):
   split=folder/f'ming-{index}.png';completed=folder/('complete-'+layer['id'])/'source.png'
   d.text((index*380+8,8),layer['name']+' · 拆分结果',font=font,fill='black')
   item={'id':layer['id'],'role':layer['role'],'name':layer['name'],'productId':layer.get('productId')}
   if split.exists():
    sheet.paste(tile(split),(index*380+10,45));item['split']=stats(split)
    shutil.copyfile(split,dest/('split-'+layer['id']+'.png'))
   d.text((index*380+8,565),'保留原文字层' if layer['role']=='text' else 'Qwen 补齐后（未自动采用）',font=small,fill='black')
   if layer['role']=='text' and split.exists():sheet.paste(tile(split),(index*380+10,600))
   elif completed.exists():
    sheet.paste(tile(completed),(index*380+10,600));item['completed']=stats(completed);shutil.copyfile(completed,dest/('complete-'+layer['id']+'.png'))
   row['layers'].append(item)
  sheet.save(dest/'layers-before-after.jpg',quality=95)
  # 原位合成只作为失真观察，不校正模型漂移，也不把失败候选自动写入 MOMO。
  if all((folder/f'ming-{i}.png').exists() for i in range(len(plan))):
   for name,use_completed in [('split-composite',False),('completed-composite',True)]:
    if use_completed and not all((folder/('complete-'+l['id'])/'source.png').exists() for l in plan if l['role']!='text'):continue
    canvas=Image.new('RGBA',Image.open(source).size)
    for index in reversed(range(len(plan))):
     l=plan[index];path=folder/('complete-'+l['id'])/'source.png' if use_completed and l['role']!='text' else folder/f'ming-{index}.png'
     im=Image.open(path).convert('RGBA').resize(canvas.size,Image.Resampling.LANCZOS);canvas.alpha_composite(im)
    canvas.save(dest/(name+'.png'))
  compare=Image.new('RGB',(1140,555),'white');cd=ImageDraw.Draw(compare)
  for col,(name,title) in enumerate([('original.jpg','原海报'),('split-composite.png','MING 原位合成'),('completed-composite.png','Qwen 补齐候选合成')]):
   cd.text((380*col+8,8),title,font=font,fill='black')
   if (dest/name).exists():compare.paste(tile(dest/name),(380*col+10,48))
  compare.save(dest/'comparison.jpg',quality=95)
 rows.append(row)
 review=row['review'];notes=''.join('<p><strong>'+label+'：</strong>'+html.escape(review[key])+'</p>' for key,label in [('status','验收状态'),('split','分离'),('completion','补齐')] if key in review)
 control=folder/'complete-background-single/source.png'
 if control.exists():
  shutil.copyfile(control,dest/'background-single.png');control_sheet=Image.new('RGB',(1520,555),'white');cd=ImageDraw.Draw(control_sheet)
  for col,(path,title) in enumerate([(source,'完整原图'),(folder/f'ming-{len(plan)-1}.png','MING 背景'),(folder/'complete-background/source.png','双参考背景补齐'),(control,'单参考背景对照')]):
   cd.text((380*col+8,8),title,font=font,fill='black');control_sheet.paste(tile(path),(380*col+10,48))
  control_sheet.save(dest/'background-control.jpg',quality=95);notes+='<p>追加一次背景输入方式对照，保留双参考失败结果：</p><img src="'+case['id']+'/background-control.jpg">'
 movement=dest/'moved-product.png'
 if movement.exists():
  moved_sheet=Image.new('RGB',(1140,555),'white');md=ImageDraw.Draw(moved_sheet)
  for col,(path,title) in enumerate([(dest/'split-composite.png','拆层原位合成'),(dest/'product-only.png','只显示产品及关联层'),(movement,'产品组左上移动后的残留检查')]):
   md.text((380*col+8,8),title,font=small,fill='black');moved_sheet.paste(tile(path),(380*col+10,48))
  moved_sheet.save(dest/'movement-comparison.jpg',quality=95)
  notes+='<p>联动检查：产品及关联层统一左移6%、上移4%，背景和文字位置不变。残留影像表示像素仍分错层，不能把联动通过当作分离通过。</p><img src="'+case['id']+'/movement-comparison.jpg">'
 links=[]
 for l in plan:
  for prefix,label in [('split-','拆层'),('complete-','补齐')]:
   filename=prefix+l['id']+'.png'
   if (dest/filename).exists():links.append('<a href="'+case['id']+'/'+filename+'">'+html.escape(l['name'])+' · '+label+'</a>')
 if links:notes+='<details><summary>下载原始透明图层</summary><p>'+' · '.join(links)+'</p></details>'
 cards.append(f'<section id="case-{case["id"]}"><h2>{case["id"]} · {html.escape(case["name"])}</h2>{notes}<a href="{case["id"]}/original.jpg">完整原图</a> · <a href="{case["id"]}/layers-before-after.jpg">逐层补齐前后</a><img src="{case["id"]}/comparison.jpg"><img src="{case["id"]}/layers-before-after.jpg"></section>')
gallery.save(OUT/'originals.jpg',quality=94)
(OUT/'report.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8')
(OUT/'index.html').write_text('<!doctype html><meta charset="utf-8"><title>5 张本地海报：分离与补齐实测</title><style>body{font:16px system-ui;background:#f2f3f5;color:#20242a;margin:30px}section{background:white;padding:20px;margin:24px 0;border-radius:12px}img{display:block;max-width:100%;margin:16px 0}p{line-height:1.8}</style><h1>5 张本地 Qwen Image 2.1 海报实测</h1><p>Qwen 生成完整海报 → MING 拆层 → Qwen 逐元素/背景补齐。下列合成包含失败候选，未人工美化，不代表最终通过。</p>'+''.join(cards),encoding='utf-8')
print('已整理',len(rows),'张；只展示已有文件，缺失阶段不伪造',flush=True)
