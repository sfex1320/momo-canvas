"""五张新的本地海报：独立任务回执，可恢复，不改源工作流、不自动重试。"""
import argparse,copy,hashlib,json,shutil
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('poster_qa_run',Path(__file__).with_name('poster-tripartite-run.py'));run=module_from_spec(spec);spec.loader.exec_module(run)
ROOT=run.ROOT;OUT=ROOT/'.codex/poster-five-products-20260926';OUT.mkdir(exist_ok=True)
specs=[
 ('26','香水与飘带投影','一只无字琥珀色方形香水瓶，金色瓶盖。玫瑰粉色窄丝带系在瓶颈，右侧一个清晰蝴蝶结和两条短飘带，丝带遮住小部分瓶颈。浅奶油色台面和暖灰背景，瓶子向右后方投下一道柔和但清楚的灰色阴影。商业产品摄影，只有一个瓶子、一条连贯丝带及瓶子投影。',['柔香随行','缎带限定','50mL / ¥269']),
 ('27','花饰礼瓶与投影','一只无字白色陶瓷香薰瓶，瓶颈左侧固定一朵精致的淡黄色五瓣小花，花朵和一小段花梗属于瓶身附属装饰，不添加其他花草。浅薄荷绿色台面和同色背景，右下方保留自然的产品接触阴影。高级商业摄影，瓶身与花饰轮廓清楚。',['花开此刻','清雅香薰','120mL / ¥159']),
 ('28','腕表与光晕投影','一只完整银色金属腕表直立摆在哑光深蓝台面，表带与表盘是完整产品，表面不写品牌文字。腕表后方有一道柔和青蓝色椭圆光晕，光晕中心被腕表遮挡，腕表底部有较暗的接触阴影。干净深蓝背景，精密产品摄影。只有腕表、一个由腕表产生的光晕和底部投影。',['光曜时刻','精密之选','限时价 ¥899']),
 ('29','礼盒与彩带花饰投影','一个无字奶油白色长方形闭合礼盒，酒红色丝带从盒子四周绕过，顶面有一个蝴蝶结；盒盖右上角固定一朵独立的浅粉色小玫瑰，玫瑰与丝带之间保持清楚边界。淡紫色台面和背景，礼盒向右下方形成柔和灰色阴影。真实商业摄影，只出现礼盒、一条丝带、一朵玫瑰和投影。',['心意成礼','花语珍藏','礼盒价 ¥229']),
 ('30','精华瓶与倒影光晕','一只无字深蓝色玻璃精华瓶，银色滴管盖，直立在微反光深灰台面，瓶子下方是一段清楚但逐渐淡出的垂直镜面倒影，倒影不是第二只实体瓶子。瓶后有淡金色圆形柔光晕。深灰背景，真实高端产品摄影，只有产品、倒影和柔光晕，不添加其他装饰。',['焕亮新生','夜间修护','30mL / ¥199'])
]
CASES=[{'id':i,'name':n,'copy':t,'scene':s,'seed':202609290000+int(i),'width':1536,'height':2048} for i,n,s,t in specs]
run.save(OUT/'cases.json',CASES)
def upload(path,name):
 folder=run.COMFY/'input/MOMO_Poster_Five_Products_20260926';folder.mkdir(exist_ok=True);dest=folder/(name+'.png');shutil.copyfile(path,dest);return 'MOMO_Poster_Five_Products_20260926/'+dest.name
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
 wf['8']['inputs']['filename_prefix']='MOMO_Poster_Five_Products_20260926/'+case['id']+'/'+folder.name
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
 for layer in plan:
  if layer['role']=='text':continue
  target=folder/('complete-'+layer['id']);request=run.read(target/'production-request.json')
  result=qwen(case,target,request['prompt'],[target/'reference-0.png'],layer['role']!='background','qwen-complete')
  rows.append({'id':layer['id'],**result})
 return {'layers':rows}

if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['generate','split','repair']);parser.add_argument('--ids',nargs='*');args=parser.parse_args()
 provenance={'qwenWorkflow':str(run.SOURCE),'sha256':hashlib.sha256(run.SOURCE.read_bytes()).hexdigest(),'host':run.HOST,'localOnly':True,'autoRetry':False}
 previous=OUT/'workflow-provenance.json'
 if previous.exists() and run.read(previous)!=provenance:raise RuntimeError('源工作流发生变化，不覆盖原始记录')
 run.save(previous,provenance)
 for case in CASES:
  if args.ids and case['id'] not in args.ids:continue
  folder=OUT/case['id'];folder.mkdir(exist_ok=True)
  if (folder/(args.phase+'-failure.json')).exists():raise RuntimeError('本阶段已有失败回执，请先审阅，不自动重试')
  try:
   result={'generate':generate,'split':split,'repair':repair}[args.phase](case,folder);run.save(folder/(args.phase+'-done.json'),result);print(case['id'],args.phase,'完成',flush=True)
  except Exception as error:run.save(folder/(args.phase+'-failure.json'),{'error':str(error)});raise
