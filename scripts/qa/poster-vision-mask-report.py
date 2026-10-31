"""保存有限样本的真实目视结论并生成可检查报告。"""
import json, hashlib, html
from pathlib import Path
from PIL import Image
import numpy as np
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'docs/qa/poster-rebuild/vision-mask-20260926'
data=json.loads((OUT/'report.json').read_text(encoding='utf8'))
notes={26:'附件归属正确：瓶子与整条粉色彩带保留为一个对象。首次夹带右下台面阴影；增加一次删除标记后，主体轮廓明显改善。玻璃内部仍是原图像素，未进行背景折射分解。',27:'瓶体、花饰和细带整体保留；视觉背景标记排除了粗框模式残留的文字。主体预览基本可用，花梗细边仍需放大审阅。',28:'未通过：腕表和青色光晕粘连。增加一次背景标记后只在光晕中打出缺口，没有实现正确分离，不能采用。',29:'重点样本：礼盒、酒红彩带、包装玫瑰完整保留为同一对象，文字与台面背景被排除。无需重绘，也没有把彩带拆成另一件物品。此图粗框切割本身也有较好效果，不能声称提升全部来自视觉标记。',30:'未通过：视觉标记保住了滴管头并排除了大部分光晕和倒影，但瓶底仍夹带一条倒影。追加一轮标记后仍未解决，不能采用。'}
verifications=[];sections=[]
for c in data['cases']:
 id=c['id'];folder=OUT/str(id);source=ROOT/f'.codex/poster-five-products-20260926/{id}/source.png'
 assert hashlib.sha256(source.read_bytes()).hexdigest()==c['sourceSha256']
 original=np.array(Image.open(source).convert('RGBA'))
 for mode in ['box','vision']+(['refined'] if (folder/'refined.png').exists() else []):
  cut=np.array(Image.open(folder/f'{mode}.png').convert('RGBA'));assert cut.shape==original.shape and np.array_equal(cut[:,:,:3],original[:,:,:3]);assert (cut[:,:,3]==0).any() and (cut[:,:,3]>127).any()
  verifications.append({'id':id,'mode':mode,'rgbByteExact':True,'sha256':hashlib.sha256((folder/f'{mode}.png').read_bytes()).hexdigest()})
 tiles=[]
 for mode,label in [('original','原图'),('box','仅粗框'),('vision','视觉归属＋初次标记')]+([('refined','追加一次删除标记')] if (folder/'refined.png').exists() else []):
  tiles.append(f'<figure><figcaption>{label}</figcaption><a href="{id}/{mode}.{"jpg" if mode=="original" else "png"}"><img src="{id}/{mode}.jpg" alt="{id} {label}"></a></figure>')
 sections.append(f'<section><h2>{id} · {html.escape(c["name"])}</h2><p>{notes[id]}</p><div class="grid">{"".join(tiles)}</div><p><a href="{id}/vision.png">初次透明 PNG</a> · <a href="{id}/vision-mask.png">初次蒙版</a> · <a href="{id}/marks.png">视觉标记</a>'+(f' · <a href="{id}/refined.png">校正透明 PNG</a> · <a href="{id}/refined-marks.png">追加标记</a>' if (folder/'refined.png').exists() else '')+'</p></section>')
intro='本轮由当前对话视觉能力提供对象归属、粗框和稀疏标记，再调用 MOMO 已有 production_tools.py 的 CPU GrabCut。未调用独立自动识图 API，未使用 SAM、MING 或补齐模型，不代表软件内全自动流程已验收。'
summary='礼盒／彩带／花饰整体保留的目标已在 29 号样本得到验证；27 号主体预览较好，26 号需一次校正。28 号光晕、30 号倒影仍粘连。本轮只测试可见产品的蒙版提取，没有提取独立效果层、补齐遮挡、重建背景或输出最终 PSD/PDF。五张均缺少独立标注真值，不报告 98%–99% 准确率。'
(OUT/'index.html').write_text('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>视觉归属＋蒙版切割实测</title><style>body{font:16px/1.7 system-ui,sans-serif;background:#f5f4f0;color:#242424;margin:0 auto;padding:30px;max-width:1600px}h1{font-size:28px}section{background:white;border-radius:12px;padding:24px;margin:24px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}figure{margin:0}img{width:100%;display:block}figcaption{padding:8px 0;font-weight:600}a{color:#286a99}.notice{background:#fff4d8;padding:18px;border-radius:10px}</style><h1>视觉归属＋蒙版切割 · 同图实测 26–30</h1><p>'+intro+'</p><p class="notice">'+summary+'</p><p>所有结果保持 1536×2048，RGB 与原图逐字节一致，只更改 Alpha。初次视觉标记后的生产函数耗时约 7–18 秒／张，包含输入输出转换，不含视觉判断与准备标记时间。CPU 执行，未加载 GPU 模型。</p><p>礼盒整体目标与上一轮拆成独立附件层的目标不同，本页不能作为只更换算法的严格 MING 对照。<a href="../five-products-20260926/index.html">查看上一轮 MING 结果</a> · <a href="report.json">初次记录</a> · <a href="refinement.json">校正记录</a> · <a href="verification.json">文件核验</a></p>'+''.join(sections)+'</html>',encoding='utf8')
(OUT/'verification.json').write_text(json.dumps({'outputs':verifications,'sourceUnchanged':True,'productionCodeChanged':False},indent=2),encoding='utf8')
(OUT/'README.md').write_text('# 视觉归属＋蒙版切割实测\n\n'+intro+'\n\n'+summary+'\n\n'+'\n\n'.join(f'- {id}：{note}' for id,note in notes.items())+'\n\n所有 13 个候选逐字节核验 RGB 等于原图，输出大小 1536×2048。计算耗时不是完整用户流程耗时。本轮只新增 QA 脚本及报告，未改正式功能或模型配置。\n',encoding='utf8')
print(json.dumps({'cases':len(data['cases']),'verifiedOutputs':len(verifications),'sourceUnchanged':True,'page':str(OUT/'index.html')},ensure_ascii=False))
