"""复杂五稿的逐层复核记录；成功出图与视觉验收分别统计。"""
import json,shutil,hashlib
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/'.codex/poster-complex-five-20260927';OUT=ROOT/'docs/qa/poster-rebuild/complex-five-20260927'
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def save(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
AUDITS={
 '41':['多级文字与两个产品已输出独立层；原稿部分小字乱码、主副标题重复，属于生成阶段错误','自动分割把杯子的一部分和白底夹进咖啡袋；大价格字笔画提取不完整，背景补齐又生成了数字与台面','Qwen 局部补齐去除了袋旁杯片和白边，但改变了袋壁纹理；两个产品的投影合在一层，单独移动不合格'],
 '42':['四个实体和光环已列层，丝带与香水瓶保持同层；六条文案均读清','瓶内仍夹带枝叶，透过玻璃的旧背景没有正确解混；光环存在主体形状缺口，底图留有影子和花枝尾部','补齐候选更透明，但玫瑰遮挡处没有完整恢复，部分瓶身细节损失；不采用'],
 '43':['三个产品实体的独立轮廓相对最好；人工把瓶身商标文字留在产品上','原稿出现重复主标题和多行乱码；底图还有未识别小字','三个产品投影被归为一层且只关联第一个瓶子，不能独立移动；透明瓶仍偏实底','Qwen 精华瓶候选去掉了右侧小块残影，但透明材质和原始细节仍需复核'],
 '44':['模型理解了三张照片卡片作为三个整体，而非把山水、灯塔、木屋拆为物件','MiniMax 首次返回无效 JSON，仅 Kimi 规划可用；保留失败记录','照片卡片白边切割不完整、重叠处形成缺口；背景被补成了台面，原设计色块丢失','Qwen 卡片候选仍保留右上遮挡缺口，未完成完整矩形补齐'],
 '45':['模型识别出两张完整照片和一个独立花瓶；明确读清的标题与信息已另做原生字层','原稿密集说明文字大多为乱码；自动蒙版漏掉大照片右下角，花瓶夹带白底','花瓶投影未单列，背景补齐改变了原纸张版式并留有文字','Qwen 花瓶候选去掉白底，但尺寸和外形略变；不自动采用']
}
manifest=read(OUT/'manifest.json');font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20)
contact=Image.new('RGB',(1800,580),'#ebe7df');draw=ImageDraw.Draw(contact)
for col,c in enumerate(manifest):
 d=DATA/c['id'];dest=OUT/c['id'];job=read(d/'job.json')
 c.update(audit=AUDITS[c['id']],visualPass=False,commercialReady=False,manualReview='OCR 去重与明确文案复核；未人工描边美化自动分割',testOutcome='完整成稿未通过',completionAutoAdopted=False)
 receipts=[]
 for p in [d/'qwen-receipt.json',d/'background/qwen-background-receipt.json',*d.glob('complete-*/qwen-region-receipt.json')]:
  r=read(p);receipts.append({'stage':p.parent.name,'status':r['status'],'seconds':r['seconds'],'promptId':r['promptId'],'files':r['files']})
 c['receipts']=receipts
 for name in ['ocr-confirmed.json','text-review.json','plan-validation.json','selection.json']:
  shutil.copyfile(d/name,dest/name)
 for model in ['MiniMax-M3','k3']:
  target=dest/'recognition'/model;target.mkdir(parents=True,exist_ok=True)
  for name in ['plan.json','receipt.json','failure.json']:
   if (d/model/name).exists():shutil.copyfile(d/model/name,target/name)
 layers=[l for l in job['layers'] if l['role']!='text'];audit=Image.new('RGB',(360*len(layers),540),'#ddd');ad=ImageDraw.Draw(audit)
 for i,l in enumerate(layers):
  im=Image.open(l['src']).convert('RGBA');im.thumbnail((350,480));bg=Image.new('RGBA',im.size,'#f4b8d0');bg.alpha_composite(im);audit.paste(bg.convert('RGB'),(i*360,48));ad.text((i*360+4,8),l['name'][:16],font=font,fill='black')
 audit.save(dest/'layer-audit.jpg')
 im=Image.open(d/'source.png').convert('RGB');im.thumbnail((344,490));contact.paste(im,(col*360+(360-im.width)//2,55));draw.text((col*360+8,10),c['id']+' '+c['name'].split(' · ')[0],font=font,fill='#222')
 draw.text((col*360+8,548),'整稿未通过 · 可逐层检查',font=font,fill='#9e3527');save(dest/'report.json',c)
contact.save(OUT/'contact.jpg',quality=92);shutil.copyfile(DATA/'completion-audit.jpg',OUT/'completion-audit.jpg');save(OUT/'manifest.json',manifest)
summary={'cases':len(manifest),'generated':sum(c['receipts'][0]['status']=='success' for c in manifest),'nativeTextLayers':sum(c['textLayers'] for c in manifest),'pixelLayers':sum(len(c['layers']) for c in manifest),'visuallyAccepted':0,'visualCriteria':'整稿无乱码/漏字、实体无串层、完整补齐、产品与自己的软效果独立联动、背景无残字且保持版式','notASuccessRateEstimate':True,'photoshopGuiExecuted':False,'model':'本地 Qwen Image 2.1','scope':'五套合成压力样本，未使用客户稿'}
save(OUT/'test-summary.json',summary)
rows='\n'.join('| '+c['id']+' | '+c['name']+' | '+str(len(c['layers']))+' | '+str(c['textLayers'])+' | 未通过 |' for c in manifest)
(OUT/'README.md').write_text(f'''# 41–45 复杂海报压力测试 · 2026-09-27

五套都完成了本地 Qwen Image 2.1 生图、CPU OCR、MiniMax-M3/Kimi k3 独立视觉规划、正式 SAM 2.1 CPU + GrabCut 分割、本地 Qwen 背景补齐及各一个关键对象补齐、PSD/PDF 测试导出。测试脚本调用软件正式核心，文件与模型传输使用隔离适配器；不是宣称逐项点击了桌面 UI。未操作 Photoshop。

**本批五套均有可见缺陷，未通过完整成稿验收。** 输出文件可读不等于分割、补齐合格；小样本不能证明 98%–99% 成功率。原始自动结果和失败候选保留，没有通过手工描边掩盖模型问题。

| 编号 | 场景 | 像素层 | 明确文案原生层 | 整稿视觉 |
|---|---|---:|---:|---|
{rows}

## 查看

- [交互对比](index.html)：选物件移动、隐藏图层、换粉底/棋盘底、切换局部补齐候选；候选默认不采用。
- [五套原稿](contact.jpg)、[补齐前后对照](completion-audit.jpg)。
- 每套文件夹含原稿、自动重建、逐层 PNG、original-text.psd、editable.psd、preview.pdf、layer-audit.jpg 和 report.json。
- editable.psd 仅将读清的文案换成本机真实字体的原生字层；乱码保留位图，不把 OCR 猜字当成正确原文。底图残字/字形提取的缺陷仍在，文件是测试候选。
- PDF 是合成预览。Photoshop-PDF 为转换输入和固定脚本，本轮未运行 Photoshop，不宣称通用 PDF 编辑能力。

## 逐张发现

'''+''.join('### '+c['id']+' '+c['name']+'\n\n'+''.join('- '+n+'\n' for n in c['audit'])+'\n' for c in manifest)+'''
## 已修正的程序阻断

42 号 Kimi 实际输出七层，被沿用自 MING 的六层上限阻断。现已统一为 SAM/GrabCut 最多16层、MING最多6层，规划提示、候选校验、执行校验和添加按钮同源。切换引擎使识别缓存及审阅确认失效。没有为放过测试而合并不同实体。原始规划未重写，42 和44的超过六层真实计划均通过修正后的正式路径。

## 后续改进依据

1. 密集正文先使用真实文案和原生排版，避免依赖整图模型生成小字。当前原稿41/43/44/45已包含乱码，换 OCR 无法恢复不存在的正确字。
2. 视觉定位点需校验是否真正落在前景。41/45的背景点被强制当正点，产生白底块；不能只用框或 Alpha 判成功。
3. 照片卡片需四边形/完整边框约束，而不是仅靠一般物体的 SAM 蒙版；44补齐仍保留缺口。
4. 多产品的每份投影需要单独归属；目前41/43出现合并阴影，45漏列。
5. 透明玻璃需要透射/颜色解混与形状保持，不能只清除 Alpha；42候选更透明但有细节丢失。

原始任务回执与中间文件：`.codex/poster-complex-five-20260927`。所有绘图请求保留独立 promptId、耗时、实际尺寸与图像 SHA256；只读源工作流，未修改全局模型配置。
''',encoding='utf8')
print(json.dumps(summary,ensure_ascii=False))
