/** P10c1：真实核心流程、隔离 Vite/Chromium；模型只返回预先编码的同尺寸 PNG。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer} from './qa/p13-integ-vite.mjs';
import {existsSync} from 'node:fs';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const root=process.cwd(),cache=resolve(process.env.TEMP??'work/build-cache/p10c1'),dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-core-perf-runtime");
const phase=process.env.MOMO_QA_PHASE??'after',port=Number(process.env.MOMO_QA_PORT??1433),origin=`http://[::1]:${port}`;
await mkdir(cache,{recursive:true});await mkdir(dir,{recursive:true});
const source=`
import * as engine from '/src/core/quickElements.ts';import * as assembly from '/src/core/partsAssembly.ts';
import {useBoard} from '/src/core/stores/boardStore.ts';import {useAssets} from '/src/core/stores/assetStore.ts';import {useSettings} from '/src/core/stores/settingsStore.ts';
import {DEFAULT_SETTINGS} from '/src/core/types.ts';import {quickElementRequest,quickElementFingerprint,quickElementReady} from '/src/core/quickElementRules.ts';
import {composePositionedLayers} from '/src/core/layering.ts';
const q=window.partsPerf={engine,assembly,useBoard,useAssets,useSettings,composePositionedLayers,models:{},calls:0};
const provider={id:'perf',name:'离线模型桩',baseUrl:'http://blocked.invalid',apiKey:'offline',models:{image:{protocol:'openai',models:['gpt-image-2.5']}}};
useSettings.setState({settings:{...DEFAULT_SETTINGS,models:{providers:[provider],defaults:{image:'perf::gpt-image-2.5'}}}});
const canvas=document.createElement('canvas');canvas.width=3840;canvas.height=2160;const ctx=canvas.getContext('2d');ctx.fillStyle='#f9e2bd';ctx.fillRect(0,0,3840,2160);
for(let n=0;n<10;n++){const x=150+n%5*735,y=160+Math.floor(n/5)*1040;ctx.fillStyle=n%2?'#af4836':'#247746';ctx.fillRect(x,y,480,700);ctx.fillStyle='#194c79';ctx.fillRect(x+40,y+80,150,200);}
const src=canvas.toDataURL();canvas.width=canvas.height=1;
const job={version:1,id:'perf',boardId:'perf',sourceNodeId:'source',sourceSrc:src,sourceSize:{width:3840,height:2160},revision:0,requirements:'',config:{resolution:'2K',quality:'auto',view:'original'},items:[]};
useBoard.setState({activeId:'perf',loaded:false,nodes:[{id:'source',type:'image',position:{x:0,y:0},data:{src,quickElementJob:job}}],edges:[],boards:{perf:{meta:{id:'perf',name:'离线性能',createdAt:1,updatedAt:1},nodes:[],edges:[]}},archived:{}});
useAssets.setState({items:[],loaded:false,collect:async input=>({id:String(q.calls++),path:input.src,...input})});
q.job=()=>useBoard.getState().nodes[0].data.quickElementJob;
q.setupModels=()=>{const quote=engine.quoteQuickElements(q.job());for(const item of q.job().items){const req=quickElementRequest(quote.cards.get(item.id),q.job().config,item,q.job().sourceSize);if(q.models[req.size])continue;const [w,h]=req.size.split('x').map(Number),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#247746';x.fillRect(Math.round(w*.08),Math.round(h*.06),Math.round(w*.84),Math.round(h*.88));x.fillStyle='#194c79';for(let n=0;n<20;n++)x.fillRect(w*.18,n*h*.04+h*.1,w*.2,5);const transparent=c.toDataURL();x.globalCompositeOperation='destination-over';x.fillStyle='#f9e2bd';x.fillRect(0,0,w,h);q.models[req.size]={transparent,opaque:c.toDataURL()};c.width=c.height=1;}return Object.keys(q.models);};
q.opaque=()=>{const j=q.job();return engine.editQuickElements(j,{items:j.items.map(i=>({...i,mask:{mode:'auto'},result:{...i.result,rawSrc:q.models[i.result.requestedSize].opaque,src:q.models[i.result.requestedSize].opaque,alpha:{...i.result.alpha,kind:'opaque'}}}))});};
q.shape=()=>engine.editQuickElements(q.job(),{items:q.job().items.map(i=>({...i,mask:{mode:'roundRect',inset:4,radius:20,feather:2}}))});
q.ready=()=>q.job().items.every(i=>quickElementReady(q.job(),i));q.loaded=true;
`;
const baseline=join(cache,'baseline','src','core');
const plugin={name:'parts-core-perf',enforce:'pre',async load(id){if(phase!=='before')return;const sourcePath=id.replaceAll('\\','/').split('?')[0];if(process.env.MOMO_QA_BASELINE_REF&&sourcePath.includes('/src/'))return execFileSync('git',['show',process.env.MOMO_QA_BASELINE_REF+':'+relative(root,sourcePath).replaceAll('\\','/')],{encoding:'utf8',maxBuffer:16*1024**2});const name=id.replaceAll('\\','/').split('/').at(-1)?.split('?')[0];if(!name||!id.replaceAll('\\','/').includes('/src/core/'))return;const path=join(baseline,name);if(existsSync(path))return readFile(path,'utf8');},configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url==='/__parts_perf__'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><script type="module" src="/__parts_perf__.ts"></script>');}else if(req.url==='/__parts_perf__.ts'){res.setHeader('Content-Type','text/javascript');res.end(source);}else next();});}};
const server=await createServer({configFile:false,root,cacheDir:join(cache,'vite-core-perf'),optimizeDeps:{entries:[]},plugins:[plugin],server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']},host:'::1',port,strictPort:true,open:false,hmr:false},logLevel:'error'});
let browser;const report={phase,baselineRef:process.env.MOMO_QA_BASELINE_REF??null,scenario:{width:3840,height:2160,parts:10,model:'预编码透明 PNG；实际请求尺寸'},flows:[],errors:[],temp:cache};
try{
 await server.listen();browser=await chromium.launch({headless:true,args:['--js-flags=--expose-gc']});const page=await browser.newPage();page.setDefaultTimeout(180000);
 page.on('pageerror',e=>report.errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
 await page.route('**/src/core/imageGeneration.ts*',r=>r.fulfill({contentType:'text/javascript',body:`export async function generateImage(card,req){const q=window.partsPerf,p=q.models[req.size];if(!p)throw Error('没有预编码的同尺寸 PNG：'+req.size);req.signal.throwIfAborted();req.onRequestSpec?.({requestedSize:req.size});return [p.transparent];}`}));
 await page.goto(origin+'/__parts_perf__');await page.waitForFunction(()=>window.partsPerf?.loaded);
 const cdp=await page.context().newCDPSession(page),rootCdp=await browser.newBrowserCDPSession();await cdp.send('HeapProfiler.enable');let sequence=0;
 const workerCommand=(sessionId,method)=>new Promise((accept,reject)=>{const id=++sequence,receive=e=>{if(e.sessionId!==sessionId)return;const message=JSON.parse(e.message);if(message.id!==id)return;rootCdp.off('Target.receivedMessageFromTarget',receive);message.error?reject(Error(message.error.message)):accept(message.result);};rootCdp.on('Target.receivedMessageFromTarget',receive);rootCdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method})}).catch(reject);});
 const workerHeaps=async()=>{const rows=[];for(const target of (await rootCdp.send('Target.getTargets')).targetInfos.filter(t=>t.type==='worker'&&t.url.includes('partsPixelWorker'))){const {sessionId}=await rootCdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});try{await workerCommand(sessionId,'HeapProfiler.collectGarbage');rows.push(await workerCommand(sessionId,'Runtime.getHeapUsage'));}finally{await rootCdp.send('Target.detachFromTarget',{sessionId});}}return rows;};
 const measure=async(name,run)=>{
  await page.evaluate(()=>{window.partsPerf.long=[];window.partsPerf.observer=new PerformanceObserver(list=>window.partsPerf.long.push(...list.getEntries().map(e=>({start:e.startTime,ms:e.duration}))));window.partsPerf.observer.observe({type:'longtask'});});
  const started=Date.now();await run();await page.evaluate(()=>new Promise(r=>setTimeout(r,100)));
  const tasks=await page.evaluate(()=>{const q=window.partsPerf;q.observer.disconnect();return q.long;});
  await cdp.send('HeapProfiler.collectGarbage');const heap=await cdp.send('Runtime.getHeapUsage'),workers=await workerHeaps();
  const workerHeapBytes=workers.reduce((n,h)=>n+h.usedSize,0),workerBackingBytes=workers.reduce((n,h)=>n+(h.backingStorageSize??0),0);
  const row={name,elapsedMs:Date.now()-started,longTasks:tasks.length,totalMs:tasks.reduce((n,t)=>n+t.ms,0),maxMs:Math.max(0,...tasks.map(t=>t.ms)),heapBytes:heap.usedSize,workerHeapBytes,workerBackingBytes,totalHeapAndBackingBytes:heap.usedSize+(heap.backingStorageSize??0)+workerHeapBytes+workerBackingBytes,workers,tasks};report.flows.push(row);console.log(JSON.stringify(row));
 };
 await measure('② 本地框选',()=>page.evaluate(()=>{const q=window.partsPerf;return q.engine.detectQuickElementsLocal(q.job(),()=>{}).then(j=>j.items.length);}));
 assert.equal(await page.evaluate(()=>window.partsPerf.job().items.length),10);report.modelSizes=await page.evaluate(()=>window.partsPerf.setupModels());
 await measure('③ 批量重绘 10 件',()=>page.evaluate(()=>{const q=window.partsPerf,j=q.job();return q.engine.runQuickElements(j,j.items.map(i=>i.id),'redraw',()=>{},q.engine.quoteQuickElements(j)).then(()=>{if(!q.ready())throw Error('批量结果不完整');});}));
 await page.evaluate(()=>window.partsPerf.opaque());
 await measure('③ 批量 auto 蒙版 10 件',()=>page.evaluate(()=>{const q=window.partsPerf,j=q.job();return q.engine.runQuickElements(j,j.items.map(i=>i.id),'clean',()=>{}).then(()=>{if(!q.ready())throw Error('自动蒙版失败');});}));
 await page.evaluate(()=>window.partsPerf.shape());
 await measure('③ 批量形状蒙版 10 件',()=>page.evaluate(()=>{const q=window.partsPerf,j=q.job();return q.engine.runQuickElements(j,j.items.map(i=>i.id),'clean',()=>{}).then(()=>{if(!q.ready())throw Error('形状蒙版失败');});}));
 await measure('④ 准备组装与预览',()=>page.evaluate(async()=>{const q=window.partsPerf;const j=await q.assembly.preparePartsAssembly(q.job(),{outputScale:1,background:'transparent'});const layers=q.assembly.partsPreviewLayers(j);if(layers.length!==10)throw Error('组装层数不完整');q.preview=j;q.previewPng=await q.composePositionedLayers(layers,3840,2160);const image=new Image();image.src=q.previewPng;await image.decode();if(image.naturalWidth!==3840||image.naturalHeight!==2160)throw Error('预览不是原始4K尺寸');}));
 assert.deepEqual(report.errors,[]);
 if(phase!=='before'){
  const baseline=JSON.parse(await readFile(join(dir,'core-perf-before.json'),'utf8'));
  report.targets=report.flows.map((row,n)=>({name:row.name,longTask:row.maxMs<=100,heap:row.totalHeapAndBackingBytes<=(baseline.flows[n].totalHeapAndBackingBytes??baseline.flows[n].heapBytes)+50*1024**2,heapDelta:row.heapBytes-baseline.flows[n].heapBytes,totalHeapAndBackingDelta:row.totalHeapAndBackingBytes-(baseline.flows[n].totalHeapAndBackingBytes??baseline.flows[n].heapBytes)}));
  for(const row of report.targets){assert.ok(row.longTask,row.name+' 单个主线程长任务超过100ms');assert.ok(row.heap,row.name+' GC堆超过基线+50MB');}
 }
}catch(e){report.failure=e.stack;process.exitCode=1;}finally{if(browser)await browser.close();await server.close();await writeFile(join(dir,`core-perf-${phase}.json`),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
