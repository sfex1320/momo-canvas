"""五张实际 Qwen 背景补齐，按视觉标注的外部效果生成独立软透明候选。"""
import importlib.util,json,re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926'
spec=importlib.util.spec_from_file_location('batch',Path(__file__).with_name('poster-vision-batch.py'));batch=importlib.util.module_from_spec(spec);spec.loader.exec_module(batch)
for c in batch.CASES:
 folder=OUT/c['id'];plan=json.loads((folder/'vision.json').read_text(encoding='utf8'))
 # 不将物体内部折射/高光当成可删除的外部效果。
 effects=[e for e in plan['effects'] if not re.search('瓶内|内部|玻璃高光|不可删除',e['description'])]
 background=folder/'complete-background';background.mkdir(exist_ok=True)
 prompt='编辑参考海报，只生成完整干净背景。保持原图画幅、台面透视、背景颜色和纹理。移除全部海报文字、产品、包装附件、独立装饰叶子，以及产品产生的全部光晕、投影、镜面倒影。把遮挡处自然补齐。禁止新增产品或任何物体。原场景描述供参考但必须删除其中任何光晕投影和物体：'+plan['background_description']
 batch.save(background/'request.json',{'prompt':prompt,'references':['../source.png'],'purpose':'重建干净背景','preservesOriginalPixels':False})
 batch.local.qwen(c,background,prompt,[folder/'source.png'],False,'qwen-background')
 for i,e in enumerate(effects):
  # 单独效果层保证可独立移动；没有效果则不调用。
  target=folder/f'complete-effect-{i}';target.mkdir(exist_ok=True)
  prompt='根据参考海报仅提取并补齐指定的产品附属效果：'+e['description']+'。效果类型 '+e['type']+'。原图归一化范围 '+json.dumps(e['box'])+'。保持效果在整张画布中的原位置、原方向和原大小；补齐被产品挡住的效果部分。只输出这一种效果，其他区域真实透明 alpha。不要输出产品实体、海报文字、装饰物、台面或者背景。阴影为黑灰色软透明渐变，不能把产品剪影竖起来当投影；光晕为带颜色且逐渐透明的柔光，不能画成不透明圆块；倒影只在原产品下方，不得画第二个直立产品。严禁棋盘格或纯色底。'
  batch.save(target/'request.json',{'prompt':prompt,'references':['../source.png'],'effect':e,'preservesOriginalPixels':False})
  batch.local.qwen(c,target,prompt,[folder/'source.png'],True,'qwen-effect')
 if any(o.get('transparent_material') for o in plan['objects']):
  target=folder/'complete-transparency';target.mkdir(exist_ok=True)
  prompt='只输出参考海报中完整产品及其固定包装附件（瓶盖、彩带、花饰必须整体保留），保持原产品形状、位置、大小和真实材质。去掉全部文字、背景、投影、光晕和倒影；产品外真实透明。保留玻璃的通透感、细边和内部高光，透过玻璃能看到透明底。修复切割可能缺失的轮廓，禁止新增物体或改产品形状。输出与参考相同的全画布构图，不居中放大。'
  batch.save(target/'request.json',{'prompt':prompt,'references':['../source.png'],'purpose':'透明材质重绘候选，需与原像素层比较，不自动采用','preservesOriginalPixels':False})
  batch.local.qwen(c,target,prompt,[folder/'source.png'],True,'qwen-transparency')
 batch.save(folder/'completion-index.json',{'background':'complete-background/source.png','effects':[{'file':f'complete-effect-{i}/source.png','effect':e} for i,e in enumerate(effects)],'filteredInternalEffects':[e for e in plan['effects'] if e not in effects],'transparentCandidate':'complete-transparency/source.png' if (folder/'complete-transparency/source.png').exists() else None})
 print(c['id'],'补齐完成',flush=True)
