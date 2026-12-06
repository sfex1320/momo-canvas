/** P6a：真实浏览器双端口跨源像素回归；不调用模型，不新增依赖。 */
import assert from 'node:assert/strict';
import http from 'node:http';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const runtime=process.env.MOMO_QA_NODE_MODULES;assert.ok(runtime,'请指定 MOMO_QA_NODE_MODULES');
for(const key of ['TEMP','TMP','TMPDIR'])assert.match(process.env[key]??'',/^G:[\\/]/i,'临时文件必须在 G 盘');
const {chromium}=require(join(runtime,'playwright')),{createCanvas}=require(join(runtime,'@napi-rs/canvas'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-cross-origin");await mkdir(dir,{recursive:true});
const image=(w,h,opaque)=>{const c=createCanvas(w,h),x=c.getContext('2d');if(opaque){x.fillStyle='#ffffff';x.fillRect(0,0,w,h);}x.fillStyle='#247c45';x.fillRect(10,8,60,24);if(opaque){x.fillStyle='#7c2445';x.fillRect(100,58,40,30);}return c.toBuffer('image/png');};
const files=new Map([['/sheet.png',image(160,100,true)],['/result.png',image(80,40,false)]]),requests=[];
let saved=0;
const assets=http.createServer(async(req,res)=>{
 requests.push({method:req.method,url:req.url});res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','*');res.setHeader('Cache-Control','no-store');
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
 if(req.method==='POST'&&req.url==='/save'){const chunks=[];for await(const chunk of req)chunks.push(chunk);const path=`/saved-${++saved}.png`;files.set(path,Buffer.concat(chunks));res.setHeader('Content-Type','text/plain');res.end(path);return;}
 const bytes=files.get(req.url);if(bytes){res.setHeader('Content-Type','image/png');res.end(bytes);}else if(req.url==='/invalid.png'){res.end('broken image');}else{res.writeHead(404);res.end('missing');}
});
await new Promise(r=>assets.listen(Number(process.env.MOMO_QA_PORT??1970)+1,'127.0.0.1',r));const remote=`http://127.0.0.1:${assets.address().port}`;
const source=`
import * as mask from './src/core/maskCanvas';import * as quick from './src/core/quickElements';import * as assembly from './src/core/partsAssembly';import * as text from './src/core/partsText';import * as layers from './src/core/layering';
import {quickElementFingerprint} from './src/core/quickElementRules';import {fetchBytes} from './src/core/services/assetFiles';import {readPsd} from 'ag-psd';import {renderPosterComposite} from './src/core/poster/export';import {loadPosterImage,matchPosterFonts} from './src/core/poster/textLayout';
const f=window.cross={remote:${JSON.stringify(remote)},listeners:new Set(),ocr:[],reads:[],writes:[],tasks:{},controllers:{}};
f.reset=(items=true)=>{const job={id:'cross',sourceNodeId:'source',boardId:'qa',sourceSrc:f.remote+'/sheet.png',sourceSize:{width:160,height:100},revision:0,requirements:'',config:{resolution:'original',quality:'standard',view:'original'},items:[]};
 if(items){const item={id:'title',name:'主标题',role:'decoration',description:'',box:[0,0,.5,.4],selected:true,status:'done'};item.result={src:f.remote+'/result.png',rawSrc:f.remote+'/result.png',width:80,height:40,method:'crop',alpha:{kind:'transparent'},reviewed:true,meetsTarget:true,inputFingerprint:quickElementFingerprint(job,item)};job.items=[item];}
 f.state={activeId:'qa',nodes:[{id:'source',type:'image',position:{x:0,y:0},data:{src:job.sourceSrc,quickElementJob:job}}],boards:{},updateData(id,p){const n=this.nodes.find(n=>n.id===id);n.data={...n.data,...p};for(const fn of f.listeners)fn();},snapshot(){},batch(fn){fn();}};f.ocr=[];f.writes=[];return job;};
f.api={mask,quick,assembly,text,layers,fetchBytes,readPsd,renderPosterComposite,loadPosterImage,matchPosterFonts};f.reset();
window.crossReady=true;
`;
const stubs={
 board:`export const useBoard={getState:()=>window.cross.state,subscribe:fn=>{window.cross.listeners.add(fn);return()=>window.cross.listeners.delete(fn);}};`,
 assets:`export const useAssets={getState:()=>({collect:async({src})=>{const bytes=await (await fetch(src)).arrayBuffer(),r=await fetch(window.cross.remote+'/save',{method:'POST',body:bytes});const path=window.cross.remote+await r.text();window.cross.writes.push(path);return {path};}})};`,
 settings:`export const useSettings={getState:()=>({settings:{models:{providers:[]},network:{directAll:false}}})};export const providersOfRole=()=>[];export const resolveModelCard=()=>{throw Error('不请求模型')};export const splitModelKey=()=>({});`,
 usage:`export const useUsage={getState:()=>({record(){}})};`,
 ui:`export const useUi={getState:()=>({})};export const pushError=()=>{};`,
 log:`export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push(){}})};`,
 node:`export const nodeMainImage=n=>n?.data.src;`,
 control:`export const useRunTasks={getState:()=>({tasks:window.cross.tasks})};export const beginTask=id=>{const c=new AbortController();window.cross.controllers[id]=c;return c.signal;};export const endTask=id=>{delete window.cross.controllers[id];};export const updateTask=()=>{};export const abortNode=id=>window.cross.controllers[id]?.abort();export const acquireSlot=async()=>()=>{};`,
 poster:`export const posterFonts=async()=>[];export const recognizePoster=async(src,signal)=>{signal.throwIfAborted();window.cross.ocr.push(src);return [{text:'TITLE',polygon:[[10,8],[60,8],[60,30],[10,30]],confidence:.99}];};export const repairPoster=()=>{throw Error('不调用修补')};`,
 model:`export const generateImage=()=>{throw Error('不调用模型')};`,
 llm:`export const chatStream=()=>{throw Error('不调用模型')};`,
 price:`export const estimateCost=()=>0;`,
 budget:`export const budgetGate=()=>({});`,
 element:`export const layerGroupForExport=()=>{throw Error('不发布画布组')};`,
 production:`export const productionPrefs=()=>({});export const productionRun=()=>{throw Error('不调用导出服务')};`,
 vector:`export const readVectorDraft=()=>undefined;`,
 proxy:`export const serverRouteFor=()=>{throw Error('不访问代理')};export const ensureProxyCore=serverRouteFor;`,
 fs:`export const readFile=async path=>{window.cross.reads.push(path);return new Uint8Array(await(await fetch(window.cross.remote+'/result.png')).arrayBuffer());};export const writeFile=()=>{};export const remove=()=>{};export const stat=()=>({});export const exists=()=>true;export const mkdir=()=>{};`,
};
const keys={'stores/boardStore':'board','stores/assetStore':'assets','stores/settingsStore':'settings','stores/usageStore':'usage','stores/uiStore':'ui','stores/logStore':'log',nodeEdit:'node',runControl:'control','services/posterLocal':'poster',imageGeneration:'model','services/llm':'llm',pricing:'price','capability/budget':'budget',elementSplit:'element',productionTools:'production','vectorRebuild/store':'vector',proxyCore:'proxy','@tauri-apps/plugin-fs':'fs'};
let browser,page,server;const checks=[],errors=[];
try{
 const bundle=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'browser',format:'esm',write:false,define:{'import.meta.env.DEV':'false'},plugins:[{name:'隔离非像素边界',setup(b){b.onResolve({filter:/.*/},a=>{const p=a.path.replace(/\\/g,'/').replace(/\.ts$/,'');const key=Object.keys(keys).find(k=>p===k||p.endsWith('/'+k));if(key)return {path:keys[key],namespace:'stub'};});b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
 server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/bundle.js'?'text/javascript':'text/html');res.end(req.url==='/bundle.js'?bundle.outputFiles[0].contents:'<!doctype html><meta charset="utf-8">'+(req.url==='/desktop'?'<script>window.__TAURI_INTERNALS__={};</script>':'')+'<script type="module" src="/bundle.js"></script>');});
 await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1970),'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;assert.notEqual(origin,remote);
 browser=await chromium.launch({headless:true});page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{const u=r.request().url();return [origin+'/',remote+'/','blob:','data:'].some(p=>u.startsWith(p))?r.continue():r.abort();});
 await page.goto(origin, { timeout: 120000 });await page.waitForFunction(()=>window.crossReady);
 const check=async(name,fn)=>{try{await fn();checks.push({name,pass:true});console.log('通过：'+name);}catch(e){checks.push({name,pass:false,error:e.message});console.log('失败：'+name+'\n'+e.message);}};
 await check('环境对照：旧 Image 无 crossOrigin，CORS 图片仍污染三个 canvas 导出入口',async()=>{
  const control=await page.evaluate(async()=>{const f=window.cross,r=await fetch(f.remote+'/result.png'),i=new Image();i.src=f.remote+'/result.png';await i.decode();const c=document.createElement('canvas');c.width=80;c.height=40;c.getContext('2d').drawImage(i,0,0);const sinks={};for(const [k,fn]of Object.entries({getImageData:()=>c.getContext('2d').getImageData(0,0,1,1),toDataURL:()=>c.toDataURL(),toBlob:()=>c.toBlob(()=>{})})){try{fn();sinks[k]='未抛错';}catch(e){sinks[k]=e.message;}}return {cors:r.headers.get('content-type'),bytes:(await r.arrayBuffer()).byteLength,crossOrigin:i.crossOrigin,sinks};});
  assert.equal(control.crossOrigin,null);assert.ok(control.bytes>0);for(const e of Object.values(control.sinks))assert.match(e,/tainted/i);await writeFile(join(dir,'legacy-control.json'),JSON.stringify(control,null,2));
 });
 await check('结果像素检查：精修落库 URL 进入真实 inspectResult，保持 Alpha 和实际尺寸',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,j=f.reset();const next=await f.api.quick.applyQuickElementMask(j,'title',f.remote+'/result.png');return {r:next.items[0].result,saved:f.writes};});assert.equal(r.r.alpha.kind,'transparent');assert.equal(r.r.width,80);assert.equal(r.r.height,40);assert.equal(r.r.meetsTarget,true);assert.ok(r.r.src.startsWith(remote+'/saved-'));assert.equal(r.r.src,r.saved[0]);
 });
 await check('裁片：跨源总稿 → runQuickElements crop → 落库 → inspectResult',async()=>{
  const j=await page.evaluate(async()=>{const f=window.cross;return f.api.quick.runQuickElements(f.reset(),['title'],'crop',()=>{});});assert.equal(j.items[0].status,'done',j.items[0].error);assert.equal(j.items[0].result.width,80);assert.equal(j.items[0].result.height,40);
 });
 await check('本地框选：跨源总稿检测两件并保存前景框',async()=>{
  const j=await page.evaluate(async()=>{const f=window.cross;return f.api.quick.detectQuickElementsLocal(f.reset(false),()=>{});});assert.equal(j.items.length,2);assert.ok(j.items.every(i=>i.fgBox));
 });
 await check('chromaKey：跨源白底外缘变透明，主体像素保持',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,src=await f.api.mask.chromaKey(f.remote+'/sheet.png',{edgeConnected:true}),i=await f.api.mask.loadImg(src),c=document.createElement('canvas');c.width=160;c.height=100;c.getContext('2d').drawImage(i,0,0);const d=c.getContext('2d').getImageData(0,0,160,100).data;return {edge:d[3],subject:Array.from(d.slice((10*160+20)*4,(10*160+20)*4+4))};});assert.equal(r.edge,0);assert.deepEqual(r.subject,[36,124,69,255]);
 });
 await check('preparePartsAssembly：总稿和高清图均跨源，Alpha 框和放置完整',async()=>{
  const j=await page.evaluate(async()=>{const f=window.cross;return f.api.assembly.preparePartsAssembly(f.reset());});assert.deepEqual(j.items[0].placement.alpha,[.125,.2,.75,.6]);assert.equal(j.items[0].placement.box.length,4);assert.equal(j.assembly.outputScale,2);
 });
 await check('预览合成：跨源图层经 composePositionedLayers 导出 PNG',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross;return f.api.layers.composePositionedLayers([{name:'主标题',src:f.remote+'/result.png',box:[0,0,.5,.4]}],160,100);});assert.match(r,/^data:image\/png;base64,/);
 });
 await check('layeredPsdBytes：跨源合成图和图层生成可回读 PSD 像素',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,bytes=await f.api.layers.layeredPsdBytes({width:160,height:100,composite:f.remote+'/sheet.png',layers:[{name:'主标题',src:f.remote+'/result.png',box:[0,0,.5,.4]}]}),psd=f.api.readPsd(bytes);return {size:bytes.length,width:psd.width,height:psd.height,name:psd.children[0].name,pixel:Array.from(psd.children[0].canvas.getContext('2d').getImageData(20,10,1,1).data)};});assert.ok(r.size>100);assert.equal(r.width,160);assert.equal(r.height,100);assert.equal(r.name,'主标题');assert.deepEqual(r.pixel,[36,124,69,255]);
 });
 await check('文字识别前 canvasFrom：跨源透明图黑白衬底 OCR 两次并读色',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,j=await f.api.text.recognizePartText(f.reset(),'title');return {texts:j.items[0].textConversion.texts,ocr:f.ocr};});assert.equal(r.ocr.length,4/* P16 新去字流程先按当前件重定位残字，多两次黑白衬底本地扫描（免费）；Claude 2026-11-08 接受，证据 docs/qa/p16/i/cross-origin-diagnostic.json */);assert.ok(r.ocr.every(s=>s.startsWith('data:image/png;base64,')));assert.equal(r.texts.length,1);assert.equal(r.texts[0].confirmedText,'TITLE');
 });
 await check('拆件字体比对：loadPosterImage 及 matchPosterFonts 读取跨源源图',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,i=await f.api.loadPosterImage(f.remote+'/result.png'),c=document.createElement('canvas');c.width=80;c.height=40;c.getContext('2d').drawImage(i,0,0);const pixel=Array.from(c.getContext('2d').getImageData(20,10,1,1).data),fonts=await f.api.matchPosterFonts({sourceBox:[0,0,80,40],confirmedText:'TITLE'},{sourceSrc:f.remote+'/result.png'},[{postScriptName:'ArialMT',family:'Arial',label:'Arial'}]);return {pixel,count:fonts.length};});assert.deepEqual(r.pixel,[36,124,69,255]);assert.equal(r.count,1);
 });
 await check('PSD 默认海报渲染器：跨源图层可读回像素',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,c=await f.api.renderPosterComposite({sourceSize:{width:80,height:40},outputSize:{width:80,height:40},texts:[],layers:[{id:'title',name:'主标题',visible:true,src:f.remote+'/result.png',box:[0,0,1,1],zIndex:0}]});return Array.from(c.getContext('2d').getImageData(20,10,1,1).data);});assert.deepEqual(r,[36,124,69,255]);
 });
 await check('对象 URL 生命周期：成功和解码失败都回收，返回图仍能 toBlob',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,created=[],revoked=[],create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=b=>{const u=create(b);created.push(u);return u;};URL.revokeObjectURL=u=>{revoked.push(u);revoke(u);};try{const i=await f.api.mask.loadImg(f.remote+'/result.png');let failure='';try{await f.api.mask.loadImg(f.remote+'/invalid.png');}catch(e){failure=e.message;}const c=document.createElement('canvas');c.width=80;c.height=40;c.getContext('2d').drawImage(i,0,0);const blob=await new Promise(r=>c.toBlob(r));return {created,revoked,bytes:blob.size,failure};}finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}});assert.equal(r.created.length,2);assert.deepEqual(r.revoked,r.created);assert.ok(r.bytes>0);assert.match(r.failure,/图片.*失败/);assert.ok(r.failure.length<=500);
 });
 await check('data 与调用方 blob 保持原加载方式，不被回收',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,blob=await(await fetch(f.remote+'/result.png')).blob(),u=URL.createObjectURL(blob),data=await new Promise(r=>{const x=new FileReader();x.onload=()=>r(x.result);x.readAsDataURL(blob);});try{const a=await f.api.mask.loadImg(data),b=await f.api.mask.loadImg(u);return {a:a.src===data,b:b.src===u,alive:(await(await fetch(u)).blob()).size};}finally{URL.revokeObjectURL(u);}});assert.deepEqual({a:r.a,b:r.b},{a:true,b:true});assert.ok(r.alive>0);
 });
 await check('结果像素错误：中文上下文保留英文诊断并限长',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,j=f.reset(),proto=CanvasRenderingContext2D.prototype,old=proto.getImageData;proto.getImageData=()=>{throw new DOMException("Failed to execute 'getImageData': The canvas has been tainted by cross-origin data. "+'x'.repeat(1200),'SecurityError');};try{await f.api.quick.applyQuickElementMask(j,'title',f.remote+'/result.png');return '未抛错';}catch(e){return e.message;}finally{proto.getImageData=old;}});assert.match(r,/^读取结果像素失败：/);assert.match(r,/tainted/);assert.ok(r.length<=500);
 });
 await check('加载失败：中文简短来源，不泄露 URL 查询参数或 base64',async()=>{
  const r=await page.evaluate(async()=>{const f=window.cross,errors=[];for(const src of [f.remote+'/missing.png?token=private-value',f.remote+'/invalid.png','data:image/png;base64,PRIVATEBASE64']){try{await f.api.mask.loadImg(src);}catch(e){errors.push(e.message);}}return errors;});assert.equal(r.length,3);for(const e of r){assert.match(e,/图片.*失败/);assert.ok(e.length<=500);assert.ok(!/private-value|PRIVATEBASE64|data:image/.test(e));}assert.match(r[0],/127\.0\.0\.1/);
 });
 await check('Tauri 资产协议：真实 fetchBytes 还原路径 → plugin-fs → Blob 像素',async()=>{
  const desktop=await browser.newPage();await desktop.route('**/*',r=>[origin+'/',remote+'/','blob:','data:'].some(p=>r.request().url().startsWith(p))?r.continue():r.abort());try{await desktop.goto(origin+'/desktop', { timeout: 120000 });await desktop.waitForFunction(()=>window.crossReady);const r=await desktop.evaluate(async()=>{const f=window.cross,i=await f.api.mask.loadImg('http://asset.localhost/G%3A%5Cqa%5Cresult.png'),c=document.createElement('canvas');c.width=80;c.height=40;c.getContext('2d').drawImage(i,0,0);return {reads:f.reads,pixel:Array.from(c.getContext('2d').getImageData(20,10,1,1).data)};});assert.deepEqual(r.reads,['G:\\qa\\result.png']);assert.deepEqual(r.pixel,[36,124,69,255]);}finally{await desktop.close();}
 });
 await check('没有未捕获浏览器异常',async()=>assert.deepEqual(errors,[]));
 await writeFile(join(dir,'origins.json'),JSON.stringify({page:origin,assets:remote,cors:'*'},null,2));
} finally {
 await writeFile(join(dir,'results.json'),JSON.stringify({passed:checks.filter(c=>c.pass).length,total:checks.length,checks,errors,requests},null,2));await browser?.close();if(server)await new Promise(r=>server.close(r));await new Promise(r=>assets.close(r));
}
console.log(`跨源像素回归 ${checks.filter(c=>c.pass).length}/${checks.length} 项通过`);process.exitCode=checks.some(c=>!c.pass)?1:0;
