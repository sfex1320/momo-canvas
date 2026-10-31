"""真实配置视觉识别与生产像素细化；密钥只在内存中读取，不输出思考。"""
import ast,base64,ctypes,hashlib,io,json,os,re,time,urllib.request,urllib.error
from pathlib import Path
import importlib.util
from PIL import Image,ImageDraw
import numpy as np
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'docs/qa/scene-composite/refinement';OUT.mkdir(parents=True,exist_ok=True)
os.environ['MOMO_POSTER_MODELS']=str(Path(os.environ['APPDATA'])/'site.jinpengi.momo/poster/models')
source=ROOT/'docs/qa/scene-composite/interior-trial/interior.png'
spec=importlib.util.spec_from_file_location('pixels',ROOT/'tools/poster/scene_worker.py');pixels=importlib.util.module_from_spec(spec);spec.loader.exec_module(pixels)
# 复用已审阅的 DPAPI 解密函数，避免导入其它 QA 的生成副作用。
tree=ast.parse((ROOT/'scripts/qa/poster-vision-batch.py').read_text(encoding='utf-8'))
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='decrypt'],type_ignores=[]),'decrypt','exec'))
def save(name,value):(OUT/name).write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8')
def vision(image,prompt,name):
    cache=OUT/(name+'.json')
    if cache.exists():return json.loads(cache.read_text(encoding='utf-8'))
    settings=json.loads((Path(os.environ['APPDATA'])/'site.jinpengi.momo/settings.json').read_text(encoding='utf-8-sig'))['v4']
    provider=next(p for p in settings['models']['providers'] if p['id']=='Gb1WKi4D');model='MiniMax-M3'
    assert model in provider['models']['chat']['models']
    stream=io.BytesIO();image.save(stream,format='JPEG',quality=95)
    code=(ROOT/'src/core/sceneComposite/analysis.ts').read_text(encoding='utf-8')
    system=re.search(r'SCENE_ANALYSIS_SYSTEM = `([\s\S]*?)`;',code)[1]+re.search(r'SCENE_PIXEL_HINTS = `([\s\S]*?)`;',code)[1]
    body={'model':model,'stream':False,'max_tokens':10000,'thinking':{'type':'disabled'},'reasoning_split':True,'messages':[{'role':'system','content':system},{'role':'user','content':[{'type':'text','text':prompt},{'type':'image_url','image_url':{'url':'data:image/jpeg;base64,'+base64.b64encode(stream.getvalue()).decode()}}]}]}
    req=urllib.request.Request(provider['baseUrl'].rstrip('/')+'/chat/completions',json.dumps(body).encode(),{'Content-Type':'application/json','Authorization':'Bearer '+decrypt(provider['apiKey'])})
    start=time.perf_counter()
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=240) as response:result=json.load(response)
    except urllib.error.HTTPError as error:
        save(name+'-failure.json',{'model':model,'httpStatus':error.code,'contentSaved':False});raise RuntimeError(f'视觉服务 HTTP {error.code}') from None
    text=result['choices'][0]['message'].get('content') or '';value=json.loads(text[text.find('{'):text.rfind('}')+1]);save(name+'.json',value)
    save(name+'-receipt.json',{'provider':provider['name'],'requestedModel':model,'returnedModel':result.get('model'),'requestId':result.get('id'),'usage':result.get('usage'),'seconds':round(time.perf_counter()-start,2),'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'reasoningSaved':False})
    return value
im=Image.open(source).convert('RGB')
plan=vision(im,'识别所有真实可贴合的独立面，尤其主墙、门柱正面和侧面、咖啡桌上表面。四角沿实体棱线，不要包围框。','room')
summary=[];regions=[]
for i,r in enumerate(plan['regions']):
    try:
        mask,result=pixels.refine_result(im,r);Image.fromarray(mask).save(OUT/f'mask-{i}.png')
        q=result.get('quad') or r.get('quad');region={**r,'quad':q,'polygon':result.get('polygon') or q or r['polygon'],'holes':result.get('holes',[]),'visibilityMask':f'/docs/qa/scene-composite/refinement/mask-{i}.png?v='+hashlib.sha256(mask.tobytes()).hexdigest()[:12],'refinement':result['method'],'manual':False};regions.append(region)
        overlay=im.copy();color=Image.new('RGB',im.size,(130,145,170));overlay=Image.composite(color,overlay,Image.fromarray((mask*.25).astype('uint8')));draw=ImageDraw.Draw(overlay)
        if q:draw.line([(p[0]*im.width,p[1]*im.height) for p in q+[q[0]]],fill='white',width=4)
        overlay.save(OUT/f'face-{i}.jpg',quality=92);summary.append({'index':i,'name':r.get('name'),**result})
    except Exception as e:summary.append({'index':i,'name':r.get('name'),'error':str(e)})
    print(i,r.get('name'),summary[-1].get('error','细化完成'),flush=True)
save('regions.json',regions);save('results.json',summary)
# 单面放大重新识别桌面，坐标映射回原图，与运行时相同边距。
table=next((r for r in plan['regions'] if '桌' in r.get('name','') and ('咖啡' in r.get('name','') or '茶几' in r.get('name',''))),None)
if table and os.environ.get("SCENE_DETAIL")=="1":
    p=np.array(table.get('quad') or table['polygon']);left,top=np.floor(np.maximum(0,p.min(axis=0)-.09)*im.size).astype(int);right,bottom=np.ceil(np.minimum(1,p.max(axis=0)+.09)*im.size).astype(int)
    crop=im.crop((left,top,right,bottom));crop.save(OUT/'table-crop.jpg')
    detail=vision(crop,'只识别咖啡桌/茶几上表面，沿四条台面棱线；仅返回一个regions条目。坐标相对当前局部图。','table-detail')
    r=detail['regions'][0]
    def restore(p):return [(left+p[0]*(right-left))/im.width,(top+p[1]*(bottom-top))/im.height]
    for key in ['quad','polygon','positivePoints','negativePoints']:
        if r.get(key):r[key]=list(map(restore,r[key]))
    r['holes']=[list(map(restore,h)) for h in r.get('holes',[])]
    mask,result=pixels.refine(np.array(im),r);Image.fromarray(mask).save(OUT/'table-detail-mask.png');save('table-final.json',{**r,**result})
    draw=ImageDraw.Draw(im);q=result['quad'];draw.line([(p[0]*im.width,p[1]*im.height) for p in q+[q[0]]],fill='white',width=4);im.save(OUT/'table-final.jpg',quality=95)
print('真实视觉与像素细化结束',flush=True)
