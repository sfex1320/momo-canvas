"""五张真实视觉识别、蒙版和补齐验收页；不把结构检查称为视觉成功率。"""
import hashlib,html,importlib.util,json,shutil
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw
ROOT=Path(__file__).resolve().parents[2];RAW=ROOT/'.codex/poster-vision-five-20260926';OUT=ROOT/'docs/qa/poster-rebuild/vision-five-20260926';OUT.mkdir(exist_ok=True)
def read(p):return json.loads(p.read_text(encoding='utf8'))
def save(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
notes={
 '31':'腕表与光晕已分为独立层，表盘和表带原像素保留。初次直接让Qwen提光效会复制腕表，失败候选保留。最终柔光为原图约束下的参数重建，不能当作原光晕逐像素提取；接触效果按真实表带底边校正。',
 '32':'CPU精修保住瓶盖与瓶身。普通原像素层内部仍带原背景色；Qwen透明材质候选在深色和蓝色底上能透出背景，但玻璃内部细节发生变化。倒影属于单独候选，位置已按瓶底校正，仍需核对强度、底边与漂浮感。',
 '33':'Kimi比首次MiniMax给出的礼盒范围更完整，CPU切割保留了盒体、彩带和花饰整体。SAM候选曾漏掉花饰，因此没有只按SAM分数采用。盒底两侧仍有浅色阴影残留，移动后需继续精修。原图生成没有出现要求的文案，本轮不记作完整海报合格。',
 '34':'面霜罐与独立绿叶分开；罐盖保留，叶子在联动测试中保持位置。光晕和接触阴影独立，文字遮挡区域通过光场重建补回。遮挡处罐体未专门重绘，光晕形态与原图可能有差异。',
 '35':'Kimi规划＋SAM保住瓶体、瓶盖、彩带、花饰整体，外部投影独立。首次背景补齐残留多边形折痕，另做一次平滑参考背景候选；需检查修正后的台面质感。原图没有按提示出现文案，不记作完整海报合格。',
}
sections=[];audits=[];modelCalls=[];overview=Image.new('RGB',(1500,840),'white');overviewDraw=ImageDraw.Draw(overview)
for col,c in enumerate(read(RAW/'cases.json')):
 id=c['id'];folder=RAW/id;dest=OUT/id;dest.mkdir(exist_ok=True);selected=read(folder/'selected.json');effects=read(folder/'effects-extraction.json');source=Image.open(folder/'source.png').convert('RGBA');w,h=source.size;sourceArr=np.array(source)
 def copy(file,name=None):
  target=dest/(name or Path(file).name);shutil.copyfile(folder/file,target);return target.name
 copy('source.png','original.png');copy(effects['background'],'background.png');copy('vision.json','minimax-plan.json');copy('vision-receipt.json','minimax-receipt.json')
 if (folder/'kimi/vision.json').exists():copy('kimi/vision.json','kimi-plan.json');copy('kimi/vision-receipt.json','kimi-receipt.json')
 objects=[]
 for i,file in enumerate(selected['objects']):
  name=copy(file,f'object-{i}.png');im=Image.open(dest/name).convert('RGBA');assert im.size==(w,h);assert np.array_equal(np.array(im)[:,:,:3],sourceArr[:,:,:3]);objects.append(name)
 effectFiles=[copy(e['file'],f'effect-{i}.png') for i,e in enumerate(effects['effects'])]
 # 采用最终像素归属后重组，确保报告预览与下载图层完全同源。
 rebuilt=Image.open(dest/'background.png').convert('RGBA')
 for file in effectFiles+objects:rebuilt.alpha_composite(Image.open(dest/file).convert('RGBA'))
 rebuilt.save(folder/'reassembled.png')
 for file in ['reassembled.png','reassembled-transparent.png']:
  if (folder/file).exists():copy(file)
 copy('masked-background/merged.png','hard-merge-failed.png');copy('masked-background/reference.png','inpaint-reference.png')
 if (folder/'complete-transparency/source.png').exists():copy('complete-transparency/source.png','transparent-redraw.png')
 if (folder/'complete-effect-0/source.png').exists():copy('complete-effect-0/source.png','direct-effect-failed.png')
 # 独立装饰（如34号叶子）不随产品平移；此处保存与页面一致的真实图层移动结果。
 moved=Image.open(dest/'background.png').convert('RGBA');dx,dy=effects['movement']
 for file in objects[1:]:moved.alpha_composite(Image.open(dest/file).convert('RGBA'))
 for file in effectFiles+objects[:1]:moved.alpha_composite(Image.open(dest/file).convert('RGBA'),(dx,dy))
 moved.save(dest/'moved.png')
 source.convert('RGB').resize((300,400)).save(dest/'original-preview.jpg',quality=92);overview.paste(source.convert('RGB').resize((300,400)),(col*300,25));overviewDraw.text((col*300+6,5),id,fill='black');overview.paste(Image.open(dest/'reassembled.png').convert('RGB').resize((300,400)),(col*300,440))
 for file in ['background.png','reassembled.png','moved.png','hard-merge-failed.png']:
  Image.open(dest/file).convert('RGB').resize((600,800)).save(dest/(Path(file).stem+'.jpg'),quality=92)
 obj=Image.open(dest/objects[0]).convert('RGBA');gray=Image.new('RGBA',(w,h),'#d8d8d8');gray.alpha_composite(obj);gray.convert('RGB').resize((600,800)).save(dest/'object-preview.jpg',quality=92)
 panels=[('original-preview.jpg','原图'),('object-preview.jpg','已审阅主体候选'),('background.jpg','Qwen干净背景候选'),('reassembled.jpg','重组候选（未重排文字）'),('moved.jpg','产品与效果联动移动')]
 tiles=''.join(f'<figure><figcaption>{label}</figcaption><a href="{id}/{file}"><img loading="lazy" src="{id}/{file}" alt="{id} {label}"></a></figure>' for file,label in panels)
 layerImgs=''.join(f'<figure><figcaption>{"产品整体" if i==0 else "独立装饰"}</figcaption><a href="{id}/{file}" download><img class="alpha" loading="lazy" src="{id}/{file}"></a></figure>' for i,file in enumerate(objects))
 layerImgs+=''.join(f'<figure><figcaption>{html.escape(e["type"])} · {html.escape(e.get("reconstruction","效果候选"))}</figcaption><a href="{id}/{file}" download><img class="alpha" loading="lazy" src="{id}/{file}"></a></figure>' for file,e in zip(effectFiles,effects['effects']))
 if (dest/'transparent-redraw.png').exists():layerImgs+=f'<figure><figcaption>Qwen通透重绘候选（非原像素）</figcaption><a href="{id}/transparent-redraw.png" download><img class="alpha" loading="lazy" src="{id}/transparent-redraw.png"></a></figure>'
 stack=f'<img src="{id}/background.png">'+''.join(f'<img src="{id}/{file}">' for file in objects[1:])+f'<div class="product">'+''.join(f'<img class="fx" src="{id}/{file}">' for file in effectFiles)+f'<img src="{id}/{objects[0]}"></div>'
 failed=f'<details><summary>保留的失败候选与真实识别记录</summary><p><a href="{id}/minimax-plan.json">MiniMax识别</a> · <a href="{id}/minimax-receipt.json">调用回执</a>'+(f' · <a href="{id}/kimi-plan.json">Kimi通道识别</a>' if (dest/'kimi-plan.json').exists() else '')+f'</p><div class="layers"><figure><figcaption>局部硬合并：有接缝，不采用</figcaption><img loading="lazy" src="{id}/hard-merge-failed.jpg"></figure>'+(f'<figure><figcaption>整图直提光效：夹带产品，不采用</figcaption><img class="alpha" loading="lazy" src="{id}/direct-effect-failed.png"></figure>' if (dest/'direct-effect-failed.png').exists() else '')+'</div></details>'
 sections.append(f'<section><h2>{id} · {html.escape(c["name"])}</h2><p>{notes[id]}</p><div class="panels">{tiles}</div><details open><summary>原尺寸独立图层（点击下载 PNG）</summary><div class="layers">{layerImgs}</div></details><details><summary>交互检查：光效开关与产品联动</summary><label><input type="checkbox" checked onchange="this.closest(\'section\').querySelectorAll(\'.fx\').forEach(e=>e.hidden=!this.checked)">显示独立光效</label><label>产品移动<input type="range" min="-15" max="15" value="0" oninput="this.closest(\'section\').querySelector(\'.product\').style.transform=\'translateX(\'+this.value+\'%)\'"></label><div class="stack">{stack}</div></details>{failed}</section>')
 alphaStats=[]
 for file in objects+effectFiles:
  array=np.array(Image.open(dest/file).convert('RGBA'));alpha=array[:,:,3];alphaStats.append({'file':file,'width':array.shape[1],'height':array.shape[0],'visible':int((alpha>0).sum()),'fractionalAlpha':int(((alpha>0)&(alpha<255)).sum()),'sha256':hashlib.sha256((dest/file).read_bytes()).hexdigest()})
 pairOverlap=0
 if len(objects)>1:pairOverlap=int(((np.array(Image.open(dest/objects[0]))[:,:,3]>127)&(np.array(Image.open(dest/objects[1]))[:,:,3]>127)).sum())
 audit={'id':id,'sourceSize':[w,h],'selectedSourceFiles':selected['objects'],'humanCandidateReview':True,'originalRgbExact':True,'foregroundPairOverlapPixels':pairOverlap,'layers':alphaStats,'effects':effects,'review':notes[id]};audits.append(audit);save(dest/'audit.json',audit)
 for p in folder.glob('**/vision-receipt.json'):modelCalls.append(read(p))
overview.save(OUT/'overview.jpg',quality=93)
save(OUT/'report.json',{'cases':audits,'visionCallsWithReceipts':modelCalls,'notProven':['未测原生4K输入质量','非完整自动化UI验收','没有准确率标注真值','未验证98%或99%成功率','没有证明成本最低'],'failures':['momo公网地址首次TLS握手失败，改用软件已配置momo本地中转站','MiniMax33首次未返回可解析JSON，关闭思考后重试成功','Kimi通道32返回HTTP403，未自动重试','整图参考Qwen直提光效夹带产品，停止此支路后续提交；已提交任务正常结束']})
intro='真实调用软件已配置的 MiniMax-M3；33、35 另用 Kimi 通道 k3 对照。视觉定位 → SAM 2.1 Small / CPU 精修 → 人工审阅候选 → 本地 Qwen 2.1 补背景或透明材质 → 独立软光效候选。没有调用 MING。'
limits='主体层保持原始 1536×2048，RGB逐字节不变；模型识别与SAM内部仍使用缩小计算副本，不能据此声称原生4K边缘已验收。光晕是拟合重建，阴影/倒影依赖背景差值估计，仍需目视检查。候选选择经过人工审阅，未手工编写视觉框点。页面仅为拆分/补齐试验，不是最终可交付海报或PSD/PDF。'
page='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>31–35 · 真实视觉识别与蒙版切割</title><style>body{font:16px/1.7 system-ui,sans-serif;background:#f3f2ef;color:#252525;max-width:1680px;margin:auto;padding:28px}section{background:white;padding:22px;border-radius:12px;margin:24px 0}h1{font-size:28px}.notice{background:#fff2d4;padding:18px}.panels{display:grid;grid-template-columns:repeat(5,1fr);gap:12px}.layers{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}figure{margin:0}figcaption{padding:8px 0;font-size:14px}img{width:100%;display:block}details{margin:18px 0}summary{cursor:pointer;font-weight:600}.alpha{background:var(--alpha-bg,repeating-conic-gradient(#dedede 0% 25%,#f7f7f7 0% 50%) 50%/20px 20px)}.stack{position:relative;aspect-ratio:3/4;max-width:550px;margin:15px auto}.stack>img,.stack .product,.product img{position:absolute;inset:0;width:100%;height:100%}.product{transition:transform .15s}.fx[hidden]{display:none}a{color:#236a98}label{margin-right:18px}button{padding:7px 14px;margin-right:8px} @media(max-width:900px){.panels{grid-template-columns:repeat(2,1fr)}}</style><h1>31–35 · 真实视觉识别＋原尺寸蒙版＋Qwen补齐</h1><p>'+intro+'</p><p class="notice">'+limits+'</p><p>透明图层检查底色：<button onclick="document.body.style.setProperty(\'--alpha-bg\',\'#eeeeee\')">浅灰</button><button onclick="document.body.style.setProperty(\'--alpha-bg\',\'#242424\')">深灰</button><button onclick="document.body.style.setProperty(\'--alpha-bg\',\'#93c5e5\')">蓝色</button><button onclick="document.body.style.removeProperty(\'--alpha-bg\')">棋盘</button> · <a href="report.json">完整记录</a></p>'+''.join(sections)+'</html>'
(OUT/'index.html').write_text(page,encoding='utf8');(OUT/'README.md').write_text('# 31–35 真实视觉模型＋蒙版＋补齐试验\n\n'+intro+'\n\n'+limits+'\n\n'+'\n\n'.join(f'- {i}：{n}' for i,n in notes.items())+'\n\n本轮只新增QA脚本及报告，没有替换正式元素工坊入口或变更用户模型设置。\n',encoding='utf8')
print(json.dumps({'cases':len(audits),'visionReceipts':len(modelCalls),'rgbExact':all(x['originalRgbExact'] for x in audits),'objectOverlapPixels':[x['foregroundPairOverlapPixels'] for x in audits],'out':str(OUT)},ensure_ascii=False))
