/** P13 提速验收：真实前端管线，隔离模型、本地服务与原生文件系统。 */
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import http from 'node:http';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
export const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-speed');
export const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/p13-speed-harness");
export const source=`
import {useBoard} from './src/core/stores/boardStore';import {useSettings} from './src/core/stores/settingsStore';import {useAssets} from './src/core/stores/assetStore';import {useUsage} from './src/core/stores/usageStore';
import {DEFAULT_SETTINGS} from './src/core/types';import * as engine from './src/core/quickElements';import * as rules from './src/core/quickElementRules';import * as control from './src/core/runControl';import * as text from './src/core/partsText';import * as pixels from './src/core/partsPixelClient';
const canvas=document.createElement('canvas');canvas.width=180;canvas.height=120;const ctx=canvas.getContext('2d');ctx.fillStyle='#eeeeee';ctx.fillRect(0,0,180,120);ctx.fillStyle='#113355';ctx.fillRect(20,20,90,60);const src=canvas.toDataURL();
const delay=(ms,signal,ignore=false)=>new Promise((resolve,reject)=>{const done=()=>{signal?.removeEventListener('abort',abort);resolve();},timer=setTimeout(done,ms),abort=()=>{if(ignore)return;clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(new DOMException('已取消','AbortError'));};if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});});
const makeImage=id=>{const c=document.createElement('canvas');c.width=180;c.height=120;const x=c.getContext('2d');x.fillStyle='rgb('+(80+id*18)+',130,160)';x.fillRect(0,0,180,120);return c.toDataURL();};
function job(){return useBoard.getState().nodes.find(n=>n.id==='source')?.data.quickElementJob;}
function reset(count=6,ocr=false){
 const q=window.qa,j={version:1,id:'p13-speed-'+Math.random(),boardId:'board',sourceNodeId:'source',sourceSrc:src,sourceSize:{width:180,height:120},revision:0,requirements:'原样重绘',config:{resolution:'original',quality:'auto',view:'original',modelId:'qa::gpt-image-2.5'},items:[]};
 j.items=Array.from({length:count},(_,id)=>({id:String(id),name:'件-'+id,role:'decoration',description:'件-'+id,box:[0,0,1,1],mask:{mode:'none'},selected:true,status:'idle',...(ocr?{textMode:'editable',textConversion:{source:'sheet',baseSrc:src,sourceSize:j.sourceSize,sheetBox:[0,0,1,1],mode:'editable',texts:[{id:'t'+id,rawText:'Known',confirmedText:'Known',confirmed:true,confidence:.99,source:'sheet',mode:'editable',fontFamily:'Arial',fontPostScriptName:'Arial',fontWeight:400,fontStyle:'normal',fontConfirmed:true,fontSizePx:18,color:'#113355',align:'left',lineHeightPx:22,letterSpacingPx:0,baselinePx:18,sourceBox:[35,35,55,20],sourcePolygon:[[35,35],[90,35],[90,55],[35,55]],transform:[1,0,0,1,35,35]}]}}:{})}));
 useBoard.setState({activeId:'board',loaded:false,nodes:[{id:'source',type:'image',position:{x:0,y:0},data:{src,name:'P13',quickElementJob:j}}],edges:[],boards:{board:{meta:{id:'board',name:'P13',createdAt:1,updatedAt:1},nodes:[],edges:[]}},archived:{}});
 useSettings.setState({settings:{...DEFAULT_SETTINGS,models:{providers:[{id:'qa',name:'隔离模型',baseUrl:'http://127.0.0.1:9/v1',apiKey:'qa-only',models:{image:{protocol:'openai',models:['gpt-image-2.5']}}}],defaults:{image:'qa::gpt-image-2.5'}}}});
 useAssets.setState({items:[],loaded:false,collect:async input=>{q.collected.push(input);return {path:input.src};}});useUsage.setState({record:(card,value)=>q.usage.push({card:card.id,...value}),todayCost:()=>0});
 Object.assign(q,{requests:[],usage:[],collected:[],progress:[],locals:[],modelActive:0,modelPeak:0,localActive:0,localPeak:0,modelMs:90,localMs:25,fail:[],residual:false,ignoreModelAbort:false,repaired:new Set()});control.setMaxConcurrent(3);return j;
}
window.qa={useBoard,engine,rules,control,text,pixels,delay,makeImage,src,job,reset,run:async()=>{const j=job(),quote=engine.quoteQuickElements(j);return engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);}};
control.useRunTasks.subscribe(s=>{for(const task of Object.values(s.tasks))if(task.kind==='元素快速拆件')window.qa.progress.push({percent:task.percent,stage:task.progress});});reset();
`;
const stubs={
 core:`export class Channel{};export class Resource{};export const convertFileSrc=s=>s;export async function invoke(cmd,args){throw Error('未授权原生调用：'+cmd);}`,
 path:`export const appDataDir=async()=>'/stub';export const join=async(...v)=>v.join('/');export const dirname=p=>p.slice(0,p.lastIndexOf('/'));export const basename=p=>p.split('/').pop();export const extname=()=>'.png';`,
 fs:`export const exists=async()=>true;export const writeFile=async()=>{};export const readFile=async()=>new Uint8Array();export const writeTextFile=async()=>{};export const readTextFile=async()=>'';export const remove=async()=>{};export const mkdir=async()=>{};export const readDir=async()=>[];export const stat=async()=>({});export const rename=async()=>{};export const copyFile=async()=>{};`,
 image:`export async function generateImage(card,req){const q=window.qa,match=/件-(\\d+)/.exec(req.prompt),id=match?Number(match[1]):-1,call={id,prompt:req.prompt,refs:[...req.refImages],mask:req.mask};q.requests.push(call);q.modelActive++;q.modelPeak=Math.max(q.modelPeak,q.modelActive);try{await q.delay(q.modelMs+(5-id)*(q.modelJitter??7),req.signal,q.ignoreModelAbort);if(q.fail.includes(id))throw Error('桩模型失败 '+id);req.onRequestSpec?.({requestedSize:req.size});return [q.modelReply?await q.modelReply(card,req,call):id<0?req.refImages[0]:q.modelOutputs?.[id]??q.makeImage(id)];}finally{q.modelActive--;}}`,
 poster:`export const posterFonts=async()=>[{postScriptName:'Arial',family:'Arial',label:'Arial'},{postScriptName:'TimesNewRomanPSMT',family:'Times New Roman',label:'Times New Roman'}];
 async function local(kind,src,signal,options){const q=window.qa;q.localActive++;q.localPeak=Math.max(q.localPeak,q.localActive);q.locals.push({kind,src,options});try{await q.delay(q.localMs,signal);}finally{q.localActive--;}}
 export async function recognizePoster(src,signal,options){await local('ocr',src,signal,options);if(window.qa.recognizeReply)return window.qa.recognizeReply(src);if(!window.qa.residual||window.qa.repaired.has(src))return [];const i=new Image();i.src=src;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);const rgb=x.getImageData(50,45,1,1).data;if(rgb[0]>225&&rgb[1]>225)return [];return [{text:'Known',confidence:.99,polygon:[[35,35],[90,35],[90,55],[35,55]]}];}
 export async function repairPoster(src,mask,signal,method){await local('lama',src,signal);const i=new Image();i.src=src;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.fillStyle='#eeeeee';x.fillRect(0,0,c.width,c.height);const result=c.toDataURL();window.qa.repaired.add(result);return {src:result,method,device:'cpu',needsReview:true};}
 export const refineScenePixels=()=>{throw Error('未授权')};export const refineScenePixelBatch=refineScenePixels;export const calibrateScenePlanes=refineScenePixels;`
};
export async function runtimeQA(work,{extraSource='',bridge}={}){
 await mkdir(cache,{recursive:true});for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;
 const annotationDelayMs=Number(process.env.MOMO_QA_ANNOTATION_DELAY_MS??0);
 if(!Number.isFinite(annotationDelayMs)||annotationDelayMs<0)throw Error('标注延迟必须为非负毫秒数');
 const bundle=await build({stdin:{contents:source+extraSource,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'browser',format:'esm',write:false,loader:{'.md':'text','.css':'empty'},define:{'import.meta.env.DEV':'false'},plugins:[{name:'P13 隔离服务',setup(b){
 b.onResolve({filter:/\?raw$/},a=>({path:resolve(a.resolveDir,a.path.replace(/\?raw$/,'')),namespace:'raw'}));b.onLoad({filter:/.*/,namespace:'raw'},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));
 b.onResolve({filter:/posterLocal$|@tauri-apps\/api\/path$|@tauri-apps\/api\/core$|@tauri-apps\/plugin-fs$|imageGeneration$/},a=>({path:a.path.includes('posterLocal')?'poster':a.path.includes('imageGeneration')?'image':a.path.includes('plugin-fs')?'fs':a.path.endsWith('/core')?'core':'path',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:bridge&&a.path==='poster'?bridge.source:stubs[a.path],loader:'js'}));
  // I3 压力用例：只延迟真实标注函数入口，仍执行原裁片/标注及取消逻辑。
  if(annotationDelayMs)b.onLoad({filter:/[\\/]partsText\.ts$/},async a=>{
   const source=await readFile(a.path,'utf8'),name='export async function partTextReference(';
   if(!source.includes(name))throw Error('未找到真实标注入口');
   return {contents:source.replace(name,'async function undelayedPartTextReference(')+`\nexport async function partTextReference(...args:Parameters<typeof undelayedPartTextReference>){if(window.qa.annotationDelayMs){window.qa.annotationDelays++;await window.qa.delay(window.qa.annotationDelayMs,args[3]);}return undelayedPartTextReference(...args);}`,loader:'ts',resolveDir:resolve(a.path,'..')};
  });
 }}]});
 const worker=await build({entryPoints:['src/core/partsPixelWorker.ts'],bundle:true,platform:'browser',format:'esm',write:false});
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/'?'text/html; charset=utf-8':'text/javascript');res.end(req.url==='/'?'<meta charset="utf-8"><div id="root"></div><script type="module" src="/qa.js"></script>':req.url==='/partsPixelWorker.ts'?worker.outputFiles[0].text:bundle.outputFiles[0].text);});
 const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));let browser;const errors=[];
 try{await new Promise((r,j)=>server.listen(Number(process.env.MOMO_QA_PORT??1463),'127.0.0.1',r).once('error',j));browser=await chromium.launch({headless:true});const page=await browser.newPage();page.setDefaultTimeout(600000);if(bridge)await page.exposeFunction('p13Local',bridge.handler);
 page.on('pageerror',e=>errors.push(e.message));const origin='http://127.0.0.1:'+server.address().port;await page.route('**/*',r=>r.request().url().startsWith(origin)||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());await page.goto(origin);await page.waitForFunction(()=>!!window.qa);const result=await work(page);if(errors.length)throw Error(errors.join('\n'));return result;
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
