"""只保存模型可见答复与尺寸，不保存密钥或推理内容。"""
import ast,base64,ctypes,json,os,re,sys,time,urllib.request,urllib.error
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'docs/qa/scene-composite/viewport-20260927';OUT.mkdir(parents=True,exist_ok=True)
tree=ast.parse((ROOT/'scripts/qa/poster-vision-batch.py').read_text(encoding='utf-8'))
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='decrypt'],type_ignores=[]),'decrypt','exec'))
settings=json.loads((Path(os.environ['APPDATA'])/'site.jinpengi.momo/settings.json').read_text(encoding='utf-8-sig'))['v4']
provider=next(p for p in settings['models']['providers'] if p['id']==os.environ.get('SCENE_PROVIDER','Gb1WKi4D'))
source=ROOT/'测试素材/智能合成-20260927/01-室内场景.png'
mode=sys.argv[1] if len(sys.argv)>1 else 'new-cutout'
if mode not in ('scene','new-cutout'):raise ValueError('仅支持 scene / new-cutout；旧提示词答复作为历史证据保留')
if mode=='scene':
    code=(ROOT/'src/core/sceneComposite/analysis.ts').read_text(encoding='utf-8')
    system=re.search(r'SCENE_ANALYSIS_SYSTEM = `([\s\S]*?)`;',code)[1]+re.search(r'SCENE_PIXEL_HINTS = `([\s\S]*?)`;',code)[1]
    prompt='识别整个背景中的独立可贴合平面、连续弯曲道路和前景遮挡；只描述真实可见的区域。不同墙面独立标识，轮廓沿家具与物件边缘避让。'
else:
    code=(ROOT/'src/core/semanticCutoutPlan.ts').read_text(encoding='utf-8')
    system=re.search(r"CUTOUT_SYSTEM\s*=\s*['`]([\s\S]*?)['`];",code)[1]
    prompt='保留图中的“沙发”，为本地像素抠图提供目标位置及前景、背景点。只定位，不重绘图片。'
body={'model':'MiniMax-M3','stream':True,'messages':[{'role':'system','content':system},{'role':'user','content':[{'type':'image_url','image_url':{'url':'data:image/png;base64,'+base64.b64encode(source.read_bytes()).decode()}},{'type':'text','text':prompt}]}]}
headers={'Content-Type':'application/json','Authorization':'Bearer '+decrypt(provider['apiKey'])}
endpoint=provider['baseUrl'].rstrip('/')+'/chat/completions'
if provider['models']['chat']['protocol']=='anthropic':
    endpoint=provider['baseUrl'].rstrip('/')+'/v1/messages'
    headers={'Content-Type':'application/json','x-api-key':decrypt(provider['apiKey']),'anthropic-version':'2023-06-01'}
    body={'model':'MiniMax-M3','stream':True,'max_tokens':8192,'system':system,'messages':[{'role':'user','content':[{'type':'image','source':{'type':'base64','media_type':'image/png','data':base64.b64encode(source.read_bytes()).decode()}},{'type':'text','text':prompt}]}]}
req=urllib.request.Request(endpoint,json.dumps(body).encode(),headers)
start=time.perf_counter();answer=''
try:
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=180) as response:
        for line in response:
            text=line.decode().strip()
            if not text.startswith('data:'):continue
            if text[5:].strip()=='[DONE]':break
            data=json.loads(text[5:]);answer+=(data.get('choices') or [{}])[0].get('delta',{}).get('content') or (data.get('delta',{}).get('text') if data.get('type')=='content_block_delta' else '') or ''
    answer=re.sub(r'<(think|reasoning)>[\s\S]*?</\1>','',answer,flags=re.I).strip()
    (OUT/(mode+'.json')).write_text(json.dumps({'text':answer,'provider':provider['name'],'model':'MiniMax-M3','seconds':round(time.perf_counter()-start,2)},ensure_ascii=False,indent=2),encoding='utf-8')
    print(mode,'已保存最终答复',len(answer),flush=True)
except urllib.error.HTTPError as error:
    print(mode,'HTTP',error.code,flush=True)
    (OUT/(mode+'-error.json')).write_text(json.dumps({'provider':provider['name'],'model':'MiniMax-M3','httpStatus':error.code},ensure_ascii=False),encoding='utf-8')
