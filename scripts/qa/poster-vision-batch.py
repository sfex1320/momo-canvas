"""真实配置视觉调用＋本地 Qwen 五张试验；密钥仅内存使用，模型源工作流只读。"""
import argparse,base64,ctypes,hashlib,importlib.util,io,json,os,time,urllib.request,urllib.error
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'.codex/poster-vision-five-20260926';OUT.mkdir(exist_ok=True)
spec=importlib.util.spec_from_file_location('localqa',Path(__file__).with_name('poster-five-products.py'));local=importlib.util.module_from_spec(spec);spec.loader.exec_module(local)
CASES=[
 {'id':'31','name':'腕表与青色光晕','scene':'一只无品牌银色腕表直立在哑光深蓝台面，表盘与完整金属表带作为一件产品。腕表背后有明显青蓝色柔和圆形光晕，底部有自然接触阴影。表带和光晕边界清楚。真实商业摄影。','copy':['光影之间','精工腕表','限时价 ¥899']},
 {'id':'32','name':'透明香水与镜面倒影','scene':'一只无字透明玻璃方形香水瓶，少量淡金色液体，银色瓶盖，真实通透玻璃边缘和折射。摆在浅灰微反光台面，下方清楚镜面倒影，背景淡灰暖光。只有一个瓶子，没有重复瓶子。真实商业摄影。','copy':['清透之境','纯净香氛','50mL / ¥269']},
 {'id':'33','name':'礼盒彩带与投影','scene':'一个奶油白闭合礼盒，酒红彩带绕过盒体并在盒盖形成蝴蝶结，旁边固定粉色玫瑰花饰。盒子和彩带花饰是一套包装整体。淡紫台面，向右下方投下一道清楚柔和投影。真实摄影。','copy':['心意成礼','花语珍藏','礼盒价 ¥229']},
 {'id':'34','name':'面霜光晕与独立绿叶','scene':'一个无字白色陶瓷面霜罐，金色盖，正面完整。柔和淡金色光晕位于罐后方，右侧独立摆放一片绿色叶子，叶尖轻微遮挡罐边，但叶子不是包装附属物，必须保持可辨别边界。浅米色台面和背景，底部接触阴影。真实商业摄影。','copy':['柔润新生','细腻呵护','50g / ¥199']},
 {'id':'35','name':'蓝色精华与花饰投影','scene':'一只无字深蓝色半透明玻璃滴管精华瓶，银色瓶颈和黑色滴管头，细粉色丝带和一朵白色五瓣小花固定在瓶颈，作为瓶子包装整体。浅灰蓝台面，后方柔和暖金色光晕，瓶底向右投下灰色阴影。细节清晰，只有一只瓶子。','copy':['凝光焕采','清润精华','30mL / ¥199']},
]
for i,c in enumerate(CASES):c.update(width=1536,height=2048,seed=2026092631+i)
def save(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
def decrypt(value):
 if not value.startswith('dpapi:'):return value
 class Blob(ctypes.Structure):_fields_=[('cbData',ctypes.c_ulong),('pbData',ctypes.POINTER(ctypes.c_ubyte))]
 raw=bytes.fromhex(value[6:]);buf=(ctypes.c_ubyte*len(raw)).from_buffer_copy(raw);a=Blob(len(raw),buf);b=Blob()
 if not ctypes.windll.crypt32.CryptUnprotectData(ctypes.byref(a),None,None,None,None,0,ctypes.byref(b)):raise RuntimeError('配置密钥解密失败')
 try:return ctypes.string_at(b.pbData,b.cbData).decode()
 finally:ctypes.windll.kernel32.LocalFree(b.pbData)
PROMPT='''你是精确图像分割规划器。只输出 JSON，不写思考过程。所有坐标是图像归一化 [x,y]，左上[0,0]右下[1,1]。请直接观察图片，不根据期望想象对象。
产品包装上的彩带、蝴蝶结、花饰、瓶盖、表带、标签印花默认与产品是一体，不独立切开。独立摆放的叶子等另列。外部光晕、投影、镜面倒影不是实体产品；玻璃内部高光和折射不能删除。不要把海报文字划入产品。
格式 {"objects":[{"id":"product","name":"中文名称","role":"product|decoration","included_parts":["附件"],"box":[x0,y0,x1,y1],"polygon":[[x,y],...],"positive_points":[[x,y],...],"negative_points":[[x,y],...],"transparent_material":false}],"effects":[{"id":"glow","type":"glow|shadow|reflection","owner":"product","box":[x0,y0,x1,y1],"description":"位置颜色渐变","confidence":0.0}],"text_boxes":[[x0,y0,x1,y1]],"background_description":"去除产品、独立装饰、全部文字和产品效果后场景描述","uncertainties":[]}
polygon沿整个可见物体外轮廓顺序取20-50个点（完整产品含附件，避免凸包吞背景）；不是只沿矩形。positive_points 6-12个落在真实产品和每个附件内；negative_points 8-16个落在周围背景、光晕、投影、倒影和物体空洞内，不能落到产品。严格区分瓶底和下方镜像边界。阴影/光晕只给单独范围，不混入主体polygon。无法可靠判断就写uncertainties，不保证完美。'''
def recognize(source,folder):
 if (folder/'vision.json').exists():return json.loads((folder/'vision.json').read_text(encoding='utf8'))
 settings=json.loads((Path(os.environ['APPDATA'])/'site.jinpengi.momo/settings.json').read_text(encoding='utf-8-sig'))['v4']
 provider=next(p for p in settings['models']['providers'] if p['id']==os.environ.get('POSTER_QA_PROVIDER','Gb1WKi4D'));model=os.environ.get('POSTER_QA_VISION_MODEL','MiniMax-M3')
 assert model in provider['models']['chat']['models'];key=decrypt(provider['apiKey'])
 im=Image.open(source).convert('RGB');im.thumbnail((1200,1600));im.save(folder/'vision-input.jpg',quality=93);stream=io.BytesIO();im.save(stream,format='JPEG',quality=93)
 body={'model':model,'stream':False,'max_tokens':6000,'thinking':{'type':'disabled'},'reasoning_split':True,'messages':[{'role':'system','content':PROMPT},{'role':'user','content':[{'type':'text','text':'请识别整图，生成可执行的分割规划。不要输出Markdown。'},{'type':'image_url','image_url':{'url':'data:image/jpeg;base64,'+base64.b64encode(stream.getvalue()).decode()}}]}]}
 save(folder/'vision-request.json',{'provider':provider['name'],'model':model,'system':PROMPT,'image':'vision-input.jpg','imageSize':im.size,'max_tokens':6000,'stream':False,'thinking':body['thinking'],'reasoning_split':True})
 req=urllib.request.Request(provider['baseUrl'].rstrip('/')+'/chat/completions',json.dumps(body).encode(),{'Content-Type':'application/json','Authorization':'Bearer '+key})
 start=time.perf_counter()
 try:
  opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
  with opener.open(req,timeout=240) as response:result=json.load(response)
 except urllib.error.HTTPError as e:raise RuntimeError(f'视觉请求HTTP {e.code}') from None
 text=result['choices'][0]['message'].get('content') or '';text=text.strip();text=text[text.find('{'):text.rfind('}')+1]
 save(folder/'vision-response-meta.json',{'requestId':result.get('id'),'model':result.get('model'),'usage':result.get('usage'),'finishReason':result['choices'][0].get('finish_reason'),'contentChars':len(text),'reasoningSaved':False})
 plan=json.loads(text)
 assert plan.get('objects'),'视觉未返回对象';save(folder/'vision.json',plan)
 save(folder/'vision-receipt.json',{'provider':provider['name'],'requestedModel':model,'returnedModel':result.get('model'),'requestId':result.get('id'),'usage':result.get('usage'),'seconds':round(time.perf_counter()-start,3),'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'reasoningSaved':False});return plan
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['probe','generate','vision']);args=parser.parse_args();save(OUT/'cases.json',CASES)
 if args.phase=='probe':
  folder=OUT/'probe28';folder.mkdir(exist_ok=True);recognize(ROOT/'.codex/poster-five-products-20260926/28/source.png',folder);print('MiniMax-M3真实视觉调用完成',flush=True)
 else:
  for c in CASES:
   folder=OUT/c['id'];folder.mkdir(exist_ok=True)
   if args.phase=='generate':
    prompt=c['scene']+'。制作竖版商业海报，上方只排以下三行文字：'+'；'.join(c['copy'])+'。文字不要印到产品上。'
    save(folder/'design.json',{**c,'prompt':prompt});local.qwen(c,folder,prompt)
   else:recognize(folder/'source.png',folder)
   print(c['id'],args.phase,'完成',flush=True)
