"""五张新的本地海报：独立任务回执，可恢复，不改源工作流、不自动重试。"""
import argparse,copy,hashlib,json,shutil
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('poster_qa_run',Path(__file__).with_name('poster-tripartite-run.py'));run=module_from_spec(spec);spec.loader.exec_module(run)
ROOT=run.ROOT;OUT=ROOT/'.codex/poster-five-local-20260926';OUT.mkdir(exist_ok=True)
specs=[
 ('21','产品与叶子','浅绿色无字护肤乳液瓶，瓶后右侧有一片宽大的完整绿色叶子，瓶子遮住叶片中间一部分，叶尖伸到右上方。浅米色摄影背景，柔和日光，精致真实产品广告。只有一个瓶子和一片叶子，不加其他装饰。',['绿意新生','轻润保湿','100mL / ¥129']),
 ('22','香水与花枝','透明琥珀色香水瓶置于奶油色台面，一支白色兰花枝从瓶子后方斜伸到右上方，瓶子遮挡花枝下段。背景淡紫色渐变，商业摄影，玻璃折射真实。只出现一个瓶子和一支连在一起的兰花枝，不再添加左侧花朵或散落花瓣。',['晨露香氛','白兰限定','50mL / ¥299']),
 ('23','主体与符咒','深蓝色陶瓷香炉位于下方中央，一张完整长方形金黄色符咒纸在香炉后偏右悬浮，香炉遮住纸张左下角，纸上用红色抽象符号，不写可读文字。深靛蓝背景，淡金色光晕，中式奇幻文创商品摄影。只有香炉和一张符咒，不加烟雾与碎纸。',['夜阑祈愿','东方香器','限定价 ¥168']),
 ('24','礼盒与丝带','一个深红色闭合方形礼盒，礼盒本身没有文字。独立完整金色丝带从盒子后面绕过，右侧有清晰蝴蝶结，前方一小段丝带遮住盒子，形成真实前后遮挡。暖红色桌面和干净背景，中式礼品广告摄影。只有一个盒子和一条完整丝带。',['礼遇金秋','心意珍藏','礼盒价 ¥188']),
 ('25','饮料与水果','一瓶无字透明橙色果汁，左前方一个切开的圆形橙子切片遮住瓶子左下边，右后方一个完整橙子被瓶子遮住一小块。清爽浅蓝色背景和台面，真实饮料广告摄影。只有一个瓶子、一个橙子切片和一个完整橙子，不加水花、叶子或其他水果。',['橙意满满','鲜活每一天','330mL / ¥19'])
]
CASES=[{'id':i,'name':n,'copy':t,'scene':s,'seed':202609280000+int(i),'width':1536,'height':2048} for i,n,s,t in specs]
run.save(OUT/'cases.json',CASES)
def upload(path,name):
 folder=run.COMFY/'input/MOMO_Poster_Five_Local_20260926';folder.mkdir(exist_ok=True);dest=folder/(name+'.png');shutil.copyfile(path,dest);return 'MOMO_Poster_Five_Local_20260926/'+dest.name
def qwen(case,folder,prompt,references=(),transparent=False,label='qwen'):
 wf=run.read(run.SOURCE)
 for n in ('10','11'):wf.pop(n,None)
 for n in ('4','13'):
  for key in list(wf[n]['inputs']):
   if key.startswith('image_'):del wf[n]['inputs'][key]
 wf['9']['inputs'].pop('image',None)
 wf['9']['inputs'].update(resolution='自定义宽高',custom_width=case['width'],custom_height=case['height'])
 wf['13']['inputs'].update(enabled=False,task='多图编辑' if len(references)>1 else '单图编辑' if references else '文生图',prompt=prompt,protected_text='\n'.join(case['copy']),canvas_width=['9',0],canvas_height=['9',1])
 wf['4']['inputs']['transparent']=transparent;wf['6']['inputs']['seed']=case['seed']+(1000 if references else 0)
 for index,path in enumerate(references,1):
  nid=str(30+index);wf[nid]={'class_type':'LoadImage','inputs':{'image':upload(path,case['id']+'-'+folder.name+'-'+str(index))}}
  wf['4']['inputs']['image_'+str(index)]=[nid,0];wf['13']['inputs']['image_'+str(index)]=[nid,0]
 wf['8']['inputs']['filename_prefix']='MOMO_Poster_Five_Local_20260926/'+case['id']+'/'+folder.name
 return run.execute(wf,folder,label)
def generate(case,folder):
 prompt=case['scene']+'制作完整竖版商业海报。上方标题、次标题和下方价格使用以下准确文字，每条只出现一次，不增加任何其他文字，文字不要印在产品表面：'+'；'.join('「'+x+'」' for x in case['copy'])+'。标题清晰、细节丰富，保留上述遮挡关系，禁止退化成纯色底加文字。'
 run.save(folder/'design.json',{**case,'prompt':prompt})
 return qwen(case,folder,prompt)
def split(case,folder):
 if not (folder/'ocr-source/result.json').exists():raise RuntimeError('原图 OCR 尚未完成，不跳过识别阶段')
 wf=run.read(folder/'split-request.json');wf['4']['inputs']['image']=upload(folder/'source.png',case['id']+'-source');return run.execute(wf,folder,'ming')
def repair(case,folder):
 plan=run.read(folder/'plan.json');rows=[]
 for index,layer in enumerate(plan):
  if layer['role']=='text':continue
  target=folder/('complete-'+layer['id']);target.mkdir(exist_ok=True)
  background=layer['role']=='background'
  prompt=('第一张是需要修正补齐的独立图层，第二张是原海报，仅参考外观、位置和光照。当前只处理「'+layer['name']+'」。'+
   ('只输出完整干净背景与台面，去除全部文字、产品、装饰物与其残影，补齐被它们遮住的背景。' if background else '只输出这个独立物体。移除任何文字和其他物体，补齐被遮挡的部位，使物体结构完整。物体之外必须真实透明，不画白底或棋盘格。')+
   '严格保持原海报的完整画布比例、该物体所在位置、大小、颜色、材质与朝向，不重新设计构图。'+layer.get('completion',''))
  run.save(target/'instruction.json',{'layer':layer,'prompt':prompt,'references':['../ming-'+str(index)+'.png','../source.png'],'transparent':not background})
  result=qwen(case,target,prompt,[folder/('ming-'+str(index)+'.png'),folder/'source.png'],not background,'qwen-complete');rows.append({'id':layer['id'],**result})
 return {'layers':rows}
def control(case,folder):
 if case['id']!='21':return {'skipped':True}
 target=folder/'complete-background-single';target.mkdir(exist_ok=True)
 prompt='编辑这张海报，只保留原来米白色背景和台面，彻底删除绿色乳液瓶、瓶盖、绿色叶片、全部标题副标题价格和瓶身文字，以及物体阴影。填补所有被删除物体占据的区域，延续原有米白色纹理、地面和柔和光照。输出必须是没有任何物体和文字的完整干净背景，保持整幅1536×2048画布。不要新增任何产品、叶片、装饰或文字。'
 run.save(target/'instruction.json',{'purpose':'对照双参考背景回带主体失败；只用原海报一个参考，不改种子、模型、尺寸','prompt':prompt,'references':['../source.png']})
 return qwen(case,target,prompt,[folder/'source.png'],False,'qwen-control')
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['generate','split','repair','control']);parser.add_argument('--ids',nargs='*');args=parser.parse_args()
 provenance={'qwenWorkflow':str(run.SOURCE),'sha256':hashlib.sha256(run.SOURCE.read_bytes()).hexdigest(),'host':run.HOST,'localOnly':True,'autoRetry':False}
 run.save(OUT/'workflow-provenance.json',provenance)
 for case in CASES:
  if args.ids and case['id'] not in args.ids:continue
  folder=OUT/case['id'];folder.mkdir(exist_ok=True)
  try:
   result={'generate':generate,'split':split,'repair':repair,'control':control}[args.phase](case,folder);run.save(folder/(args.phase+'-done.json'),result);print(case['id'],args.phase,'完成',flush=True)
  except Exception as error:run.save(folder/(args.phase+'-failure.json'),{'error':str(error)});raise
