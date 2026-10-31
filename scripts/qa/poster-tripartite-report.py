"""汇总真实推理、原始OCR、MOMO导出和Photoshop回开证据，缺项不会算通过。"""
import hashlib,html,json
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import numpy as np
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-tripartite-20260926';DOC=ROOT/'docs/qa/poster-rebuild/tripartite-20260926';DOC.mkdir(exist_ok=True)
def read(p,default=None):return json.loads(p.read_text(encoding='utf-8-sig')) if p.exists() else default
def save(p,data):p.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
cases=read(OUT/'cases.json');notes=read(OUT/'visual-notes.json',{});rows=[]
for c in cases:
 d=OUT/f'{c["id"]:02}';q=read(d/'qwen-bypass-receipt.json') or read(d/'qwen-receipt.json',{});fixed=read(d/'fixed-labels/ming-fixed-receipt.json');m=fixed or read(d/'ming-receipt.json',{});o=read(d/'momo-receipt.json',{});p=read(d/'photoshop-receipt.json',{});px=read(d/'pixel-receipt.json',{})
 validation=read(d/'layer-validation.json',{});residual=read(d/('background-ocr-fixed/result.json' if fixed else 'background-ocr/result.json'),{}).get('texts',[]);residual=list(dict.fromkeys(t['text'] for t in residual if t.get('confidence',0)>=.8 and len(t['text'].strip())>=2))
 r={'id':c['id'],'name':c['name'],'task':c['task'],'references':c['references'],'qwen':q.get('status')=='success' and (d/'source.png').exists(),'ming':m.get('status')=='success' and bool(m.get('files')),'momo':bool(o.get('ok')),'photoshop':bool(p.get('ok')),'pixels':bool(px.get('ok')),'pixelDetails':px.get('texts',[]),'copy':c['copy'],'visual':notes.get(str(c['id']),{}),'residualOcr':residual,'rasterTitle':c['rasterTitle'],'textCount':p.get('textCount',0),'outputSize':o.get('outputSize'),'qwenSeconds':q.get('seconds'),'mingSeconds':m.get('seconds'),'errors':[x['error'] for x in [o,p,px] if x.get('error')]}
 r['layerValidation']=bool(validation.get('ok'));r['layerDetails']=validation.get('layers',[]);r['variant']=o.get('variant','baseline')
 r['photoshop']=r['photoshop'] and r['momo'] and p.get('momoVariant','baseline')==r['variant'];r['pixels']=r['pixels'] and r['photoshop'] and px.get('variant','baseline')==r['variant']
 if (d/'source.png').exists():
  a=np.asarray(Image.open(d/'source.png').convert('RGBA'))[:,:,3];r['sourceTransparentFraction']=float(np.mean(a<16));r['sourceNonOpaqueFraction']=float(np.mean(a<250))
 if c['transparent']:
  r['transparentRequestPass']=r.get('sourceTransparentFraction',0)>.05
  if (d/'momo-preview.png').exists():
   candidate=np.asarray(Image.open(d/'momo-preview.png').convert('RGBA'))[:,:,3];r['candidateTransparentFraction']=float(np.mean(candidate<16))
 rows.append(r)
provenance=read(OUT/'workflow-provenance.json');provenance['unchangedAtEnd']=all(hashlib.sha256(Path(provenance[p]).read_bytes()).hexdigest()==provenance[h] for p,h in [('source','sha256'),('uiSource','uiSha256')])
summary={key:sum(r[key] for r in rows) for key in ['qwen','ming','layerValidation','momo','photoshop','pixels']};summary.update(total=len(rows),textLayers=sum(r['textCount'] for r in rows),sourceWorkflowsUnchanged=provenance['unchangedAtEnd'])
baseline=read(OUT/'baseline-report.json',{}).get('summary',{})
report={'scope':'20张本地模型生成复杂海报，非客户盲测；MOMO使用生产OCR/渲染/PSD代码接口，Photoshop使用真实公开脚本接口，不冒充桌面逐按钮验收。','summary':summary,'baselineSummary':baseline,'workflow':provenance,'rows':rows}
save(OUT/'report.json',report);save(DOC/'report.json',report);save(DOC/'cases.json',cases)
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',23)
def contact(filename,columns):
 for page in range(4):
  selected=rows[page*5:(page+1)*5];canvas=Image.new('RGB',(len(columns)*380,len(selected)*425),(232,235,240));draw=ImageDraw.Draw(canvas)
  for y,r in enumerate(selected):
   for x,(label,file) in enumerate(columns):
    draw.text((x*380+10,y*425+4),f'{r["id"]:02} {label}',font=font,fill=(22,30,40));p=OUT/f'{r["id"]:02}'/file
    if p.exists():
     im=Image.open(p).convert('RGBA');im.thumbnail((370,380));bg=Image.new('RGBA',im.size,(226,229,234,255));bg.alpha_composite(im);canvas.paste(bg.convert('RGB'),(x*380+(380-im.width)//2,y*425+36))
    else:draw.text((x*380+15,y*425+110),'未通过/未产出',font=font,fill=(170,40,40))
  canvas.save(DOC/f'{filename}-{page+1}.jpg',quality=88)
contact('compare',[('Qwen原图','source.png'),('去字底图','momo-background.png'),('MOMO候选','momo-preview.png'),('PS改字后','photoshop-after.png')])
cards=[]
for r in rows:
 n=f'{r["id"]:02}';note=html.escape(r['visual'].get('note','待视觉复核')+' '+r['visual'].get('rebuild',''));status=' / '.join(k+('✓' if r[k] else '×') for k in ['qwen','ming','layerValidation','momo','photoshop','pixels'])
 images=''.join(f'<figure><a href="{n}/{file}"><img loading="lazy" src="{n}/{file}"></a><figcaption>{label}</figcaption></figure>' for label,file in [('Qwen原图','source.png'),('拆层后去字底图','momo-background.png'),('MOMO可编辑候选','momo-preview.png'),('Photoshop修改保存回开','photoshop-after.png')] if (OUT/n/file).exists())
 cards.append(f'<article><h2>{n} {html.escape(r["name"])}</h2><p>{status}</p><p>{note}</p><p>底图OCR候选（含保留艺术标题，不自动判错）：{html.escape(" / ".join(r["residualOcr"])) or "无高置信候选"}</p><div class="images">{images}</div><p><a href="{n}/momo.psd">MOMO PSD</a> · <a href="{n}/photoshop-edited.psd">PS改字后PSD</a> · <a href="{n}/photoshop-receipt.json">PS验收记录</a></p></article>')
page='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>MOMO × Qwen Image 2.1 × Photoshop 实测</title><style>body{margin:30px;background:#eef1f5;color:#192536;font:16px/1.65 "Microsoft YaHei",sans-serif}main{max-width:1600px;margin:auto}article{background:white;border-radius:12px;padding:22px;margin:24px 0}.images{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}figure{margin:0}img{width:100%;height:470px;object-fit:contain;background:#e5e7eb}a{color:#145ac3}h1{font-size:27px}h2{font-size:22px}figcaption{font-size:14px}p{overflow-wrap:anywhere}@media(max-width:800px){.images{grid-template-columns:repeat(2,1fr)}img{height:330px}}</style><main><h1>MOMO × Qwen Image 2.1 × Photoshop：20张真实模型海报</h1><p>'+html.escape(report['scope'])+'</p><p>'+html.escape(json.dumps(summary,ensure_ascii=False))+'</p><p>字体是经本机核验后的明确替代；预先定义的文案用于人工校对。结构检查不评价字体复刻、主体保真、艺术标题拆分和去字残留。每张原图、失败、推理历史、OCR原文和PSD均保留。</p>'+''.join(cards)+'</main></html>'
(OUT/'report.html').write_text(page,encoding='utf8')
lines=['# Qwen Image 2.1 × MOMO × Photoshop 三方实测（2026-09-26）','',report['scope'],'','## 结果','', '| 阶段 | 已通过/20 |','|---|---:|']
for k,label in [('qwen','Qwen实际出图'),('ming','MING实际返回图层'),('layerValidation','原始图层通过修复后的Alpha校验'),('momo','MOMO底层候选PSD结构（不代表采用通过）'),('photoshop','Photoshop改字/改色保存回开'),('pixels','PS实际文字重绘字框')]:lines.append(f'| {label} | {summary[k]} |')
lines+=['',f'原生文字层总数：{summary["textLayers"]}。两个源工作流 SHA-256 前后相同：{summary["sourceWorkflowsUnchanged"]}。','', '## 逐张记录','', '|编号|主题|生成文案复核|PS结构|文字像素|观察|','|---|---|---|---|---|']
for r in rows:lines.append(f'|{r["id"]:02}|{r["name"]}|{r["visual"].get("sourceCopy","待审")}|{"通过" if r["photoshop"] else "未通过"}|{"通过" if r["pixels"] else "未通过"}|{r["visual"].get("note","")} {r["visual"].get("rebuild","")}|')
lines+=['','## 验证范围与证据','','- 15张文生图、2张单图编辑、2张双参考编辑、1张透明请求；6/15艺术标题保像素。','- GPU为本机RTX 5090；Qwen 2.1 INT8，部分本地PE；MING独立1024副本。源工作流只读，不调用Qwen-Image-Layered。','- OCR用真实独立CPU worker；文案按预设测试要求人工校对，未计算客户盲测OCR准确率。','- MOMO使用生产几何、原位合成及PSD导出模块，生成独立候选文件；不写用户画布。字库真实枚举，字体明确替换，不宣称复刻原艺术字/透视/混合字号。','- Photoshop全程DialogModes.NO，修改文字和颜色、保存、关闭自身测试文件、重新打开核对；各文字另存透明PNG检查，中心偏差≤3px且字框IoU≥0.95才算像素通过。','- 此批候选供验收，不代表逐张商业视觉验收通过。底图OCR用于残留排查；其无检出也不能证明像素清除正确。','- 未覆盖MOMO桌面三主题与逐按钮交互；没有冒充真实客户盲测。','',f'本机全部原始证据及交互式对照：[report.html]({(OUT/"report.html").as_posix()})。数据摘要：[report.json](report.json)。','', '## 对照图','']
for i in range(1,5):lines.append(f'![第{i}组：原图、去字底图、MOMO候选、PS修改回开](compare-{i}.jpg)\n')
(DOC/'README.md').write_text('\n'.join(lines),encoding='utf8');print(json.dumps(summary,ensure_ascii=False))
